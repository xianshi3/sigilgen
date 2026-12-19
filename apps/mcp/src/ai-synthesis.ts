/**
 * Optional AI concept synthesis for the MCP server.
 *
 * The generator runtime stays offline and deterministic. This module is the opt-in bridge: it calls an
 * OpenAI-compatible chat-completions endpoint, validates the candidate recipe with the library's
 * pure synthesis helpers, runs deterministic geometry QA, optionally asks a vision model to review a
 * raster preview, and saves accepted recipes into the shared local recipe cache. Cached recipes are
 * ordinary `SymbolRecipe` data and are rendered byte-identically by the generator thereafter.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import {
  CONCEPTS,
  PALETTES,
  RECIPES,
  SynthesisError,
  normaliseRecipeLibrary,
  parseRecipeCandidateResponse,
  rasterise,
  renderRecipePreviewSvg,
  reviewRecipeCandidate,
  type RecipeReview,
  type SymbolRecipe,
} from 'sigilgen'

/** Environment variables read by the synthesis client. */
export type SynthesisEnv = Record<string, string | undefined>

/** Options passed by the server factory and tests. */
export interface SynthesisOptions {
  /** Environment map, normally `process.env`. */
  env: SynthesisEnv
  /** Optional fetch implementation; defaults to the global `fetch`. */
  fetch?: typeof fetch
}

/** Input accepted by `synthesizeConcept`. */
export interface SynthesizeConceptInput {
  /** Kebab-case concept id. */
  id: string
  /** Optional display title. */
  title?: string
  /** Visual description of the object to draw. */
  description?: string
  /** Additional aliases, including Chinese names. */
  aliases?: readonly string[]
  /** Allowed palette ids; defaults to a neutral four-palette set. */
  paletteIds?: readonly string[]
  /** Number of drawing variants to request, 1..3. */
  variants?: number
  /** Replace an existing cached recipe with the same id. */
  overwrite?: boolean
  /** Ask the configured vision model to review the raster preview. */
  visualReview?: boolean
  /** Save the accepted recipe into the cache file. Defaults to `true`. */
  save?: boolean
}

/** Visual review outcome returned by the configured vision model. */
export interface VisualReviewResult {
  /** Whether the vision model accepted the mark. */
  pass: boolean
  /** Optional score, 0..100. */
  score: number | null
  /** Issues the model named. */
  issues: string[]
  /** Model that produced the review. */
  model: string
}

/** Result of a successful synthesis call. */
export interface SynthesizedConcept {
  /** Accepted and validated recipe. */
  recipe: SymbolRecipe
  /** Deterministic QA report. */
  review: RecipeReview
  /** Optional visual review verdict. */
  visualReview: VisualReviewResult | null
  /** Non-fatal warnings, such as a skipped visual review. */
  warnings: string[]
  /** Whether the recipe was written to the cache. */
  saved: boolean
  /** Absolute cache file path. */
  cachePath: string
  /** SVG preview of the first variant. */
  previewSvg: string
  /** PNG preview bytes when the optional `sharp` dependency is available. */
  previewPng: Uint8Array | null
  /** Number of model attempts used. */
  attempts: number
}

/** Chat message content shape accepted by OpenAI-compatible providers. */
type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

/** One chat message. */
interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ChatContentPart[]
}

/** Default palettes used when the caller does not choose one. */
const DEFAULT_PALETTES = ['ink-monolith', 'graphite-signal', 'paper-ledger', 'cobalt-forge']

/** Kebab-case id validation shared with the library. */
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Maximum synthesis attempts before giving up. */
const MAX_ATTEMPTS = 3

/** Request timeout in milliseconds. */
const REQUEST_TIMEOUT = 120_000

/** Whether a value is a plain record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Resolves the recipe cache path used by MCP and CLI.
 *
 * @param env - Environment map.
 * @returns An absolute path; defaults to `~/.sigilgen/recipes.json`.
 */
export function recipeCachePath(env: SynthesisEnv): string {
  const configured = env['SIGILGEN_RECIPE_CACHE']
  if (configured !== undefined && configured.trim() !== '') {
    return resolve(configured.trim())
  }
  return join(homedir(), '.sigilgen', 'recipes.json')
}

/**
 * Reads and validates the cached recipe library.
 *
 * @param env - Environment map.
 * @returns Cached recipes, or an empty list when the file does not exist.
 */
export async function readRecipeCache(env: SynthesisEnv): Promise<SymbolRecipe[]> {
  const path = recipeCachePath(env)
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return normaliseRecipeLibrary(parsed)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`recipe cache ${path} is invalid: ${message}`, { cause: error })
  }
}

/**
 * Writes a validated recipe library to the cache path.
 *
 * @param env - Environment map.
 * @param recipes - Recipes to write.
 */
async function writeRecipeCache(
  env: SynthesisEnv,
  recipes: readonly SymbolRecipe[]
): Promise<void> {
  const path = recipeCachePath(env)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify({ version: 1, recipes }, null, 2)}\n`, 'utf8')
}

/** Resolved provider settings. */
interface AiConfig {
  baseUrl: string
  apiKey: string
  model: string
  visionModel: string | null
}

/** Reads and validates AI provider settings from the environment. */
function readAiConfig(env: SynthesisEnv): AiConfig {
  const baseUrl = (env['SIGILGEN_AI_BASE_URL']?.trim() || 'https://api.openai.com/v1').replace(
    /\/+$/,
    ''
  )
  const apiKey = env['SIGILGEN_AI_API_KEY']?.trim() ?? ''
  const model = env['SIGILGEN_AI_MODEL']?.trim() ?? ''
  const visionModel = env['SIGILGEN_AI_VISION_MODEL']?.trim() || null
  if (model === '') {
    throw new Error(
      'AI synthesis needs SIGILGEN_AI_MODEL (and SIGILGEN_AI_API_KEY unless the endpoint is local)'
    )
  }
  const local = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(baseUrl)
  if (apiKey === '' && !local) {
    throw new Error(
      'AI synthesis needs SIGILGEN_AI_API_KEY for a non-local endpoint (set SIGILGEN_AI_BASE_URL for Ollama or another local OpenAI-compatible server)'
    )
  }
  return { baseUrl, apiKey, model, visionModel }
}

/** Extracts the assistant text from a chat-completions payload. */
function extractMessageContent(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload['choices'])) {
    return null
  }
  const first: unknown = payload['choices'][0]
  if (!isRecord(first) || !isRecord(first['message'])) {
    return null
  }
  const { content } = first['message']
  if (typeof content === 'string') {
    return content
  }
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const part of content) {
      if (isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string') {
        parts.push(part['text'])
      }
    }
    return parts.join('\n')
  }
  return null
}

/** Calls one chat-completions request and returns the assistant text. */
async function chatCompletion(
  config: AiConfig,
  model: string,
  messages: ChatMessage[],
  fetchImpl: typeof fetch
): Promise<string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (config.apiKey !== '') {
    headers['authorization'] = `Bearer ${config.apiKey}`
  }
  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages, temperature: 0.2 }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  })
  const raw = await response.text()
  if (!response.ok) {
    throw new Error(`AI provider returned HTTP ${response.status}: ${raw.slice(0, 400)}`)
  }
  let payload: unknown
  try {
    payload = JSON.parse(raw) as unknown
  } catch {
    throw new Error('AI provider returned invalid JSON')
  }
  const content = extractMessageContent(payload)
  if (content === null || content.trim() === '') {
    throw new Error('AI provider response contained no assistant message')
  }
  return content
}

/** Builds the recipe-design system prompt. */
function systemPrompt(): string {
  return [
    "You are Sigilgen's symbol recipe designer. You create flat, geometric logo marks as JSON only.",
    'Return exactly one JSON object and no markdown or commentary.',
    'Schema:',
    '{"id":"kebab-case","title":"Title","aliases":["english","synonyms","中文别名"],"tags":["tag"],"paletteIds":["palette-id"],"variants":[{"id":"variant-id","title":"Variant title","shapes":[...]}]}',
    'Shapes are painted in order on a 0..100 square grid, origin at the top-left:',
    '- {"type":"polygon","points":[[x,y],[x,y],[x,y]],"fill":"primary"}',
    '- {"type":"circle","cx":50,"cy":50,"r":20,"fill":"primary"}',
    '- {"type":"ellipse","cx":50,"cy":50,"rx":24,"ry":18,"fill":"primary"}',
    '- {"type":"rect","x":20,"y":20,"width":60,"height":60,"rx":8,"fill":"primary"}',
    'Fill, stroke roles: primary, secondary, accent, highlight, background, none.',
    'Optional paint fields: "stroke", "strokeWidth" (1..12), "opacity" (0..1).',
    'Rules:',
    '- Use 3 to 24 shapes per variant and 3 to 24 points per polygon; all coordinates 0..100.',
    '- Keep the complete silhouette inside 4..96 and centred around (50, 50).',
    '- Build a recognisable, bold silhouette of the requested concept, not abstract decoration.',
    '- All fills are flat; no text, gradients, filters, images, masks or external references.',
    '- Each variant must be a distinct composition of the same concept.',
    '- aliases must include English names/synonyms and at least one Chinese alias.',
    '- paletteIds may use only palette ids from the allowed list.',
  ].join('\n')
}

/** Builds the initial user prompt. */
function userPrompt(
  input: SynthesizeConceptInput,
  defaults: { title: string; paletteIds: readonly string[]; aliases: readonly string[] },
  variantCount: number
): string {
  return [
    `Design a symbol recipe for concept id "${input.id}".`,
    `Title: ${defaults.title}`,
    input.description === undefined || input.description.trim() === ''
      ? 'Description: draw the most recognisable geometric silhouette of the concept.'
      : `Description: ${input.description.trim()}`,
    `Aliases to include: ${defaults.aliases.join(', ')}`,
    `Allowed paletteIds: ${defaults.paletteIds.join(', ')}`,
    `Create ${variantCount} distinct variant${variantCount === 1 ? '' : 's'}.`,
    'Return only the JSON object.',
  ].join('\n')
}

/** Extracts the first JSON object from a visual-review response. */
function parseVisualReview(text: string): {
  pass: boolean
  score: number | null
  issues: string[]
} {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  let body = fenced?.[1] ?? text
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start === -1 || end <= start) {
    throw new SynthesisError('visual review did not contain a JSON object')
  }
  body = body.slice(start, end + 1)
  let parsed: unknown
  try {
    parsed = JSON.parse(body) as unknown
  } catch {
    throw new SynthesisError('visual review was not valid JSON')
  }
  if (!isRecord(parsed)) {
    throw new SynthesisError('visual review must be a JSON object')
  }
  const pass = parsed['pass'] === true
  const score = typeof parsed['score'] === 'number' ? parsed['score'] : null
  const issues = Array.isArray(parsed['issues'])
    ? parsed['issues'].filter((entry): entry is string => typeof entry === 'string')
    : []
  return { pass, score, issues }
}

/** Validates caller input before spending a model call. */
function validateInput(input: SynthesizeConceptInput, env: SynthesisEnv): void {
  if (!ID_PATTERN.test(input.id)) {
    throw new Error('concept id must be kebab-case, e.g. "owl" or "snow-leopard"')
  }
  if (input.paletteIds !== undefined) {
    for (const paletteId of input.paletteIds) {
      if (!PALETTES.some(palette => palette.id === paletteId)) {
        throw new Error(`unknown palette "${paletteId}"`)
      }
    }
  }
  if (
    input.variants !== undefined &&
    (!Number.isInteger(input.variants) || input.variants < 1 || input.variants > 3)
  ) {
    throw new Error('variants must be an integer between 1 and 3')
  }
  const cache = recipeCachePath(env)
  if (cache === '') {
    throw new Error('recipe cache path is empty')
  }
}

/**
 * Runs the optional LLM/VLM synthesis loop and optionally saves the accepted recipe.
 *
 * @param input - Concept request.
 * @param options - Environment and fetch implementation.
 * @returns The accepted recipe, QA report, visual review, preview and save metadata.
 */
export async function synthesizeConcept(
  input: SynthesizeConceptInput,
  options: SynthesisOptions
): Promise<SynthesizedConcept> {
  validateInput(input, options.env)
  const config = readAiConfig(options.env)
  const fetchImpl = options.fetch ?? globalThis.fetch
  const cachePath = recipeCachePath(options.env)
  const cached = await readRecipeCache(options.env)
  if (
    RECIPES.some(recipe => recipe.id === input.id) ||
    CONCEPTS.some(concept => concept.id === input.id)
  ) {
    throw new Error(`concept id "${input.id}" is reserved by the curated brain`)
  }
  if (cached.some(recipe => recipe.id === input.id) && input.overwrite !== true) {
    throw new Error(
      `concept id "${input.id}" already exists in the cache; pass overwrite: true to replace it`
    )
  }
  const variantCount = input.variants ?? 2
  const paletteIds =
    input.paletteIds !== undefined && input.paletteIds.length > 0
      ? [...input.paletteIds]
      : DEFAULT_PALETTES
  const title =
    input.title?.trim() ||
    input.id
      .split('-')
      .map(part => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  const aliases = [input.id, ...(input.aliases ?? [])]
  const defaults = { id: input.id, title, aliases, tags: [input.id], paletteIds }
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt() },
    { role: 'user', content: userPrompt(input, { title, paletteIds, aliases }, variantCount) },
  ]
  const warnings: string[] = []
  let accepted: {
    recipe: SymbolRecipe
    review: RecipeReview
    visual: VisualReviewResult | null
    attempts: number
  } | null = null
  let lastFeedback = ''
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const content = await chatCompletion(config, config.model, messages, fetchImpl)
    messages.push({ role: 'assistant', content })
    let recipe: SymbolRecipe
    try {
      recipe = parseRecipeCandidateResponse(content, defaults)
    } catch (error) {
      lastFeedback = error instanceof Error ? error.message : String(error)
      messages.push({
        role: 'user',
        content: `That response failed validation: ${lastFeedback}. Return a corrected JSON object only.`,
      })
      continue
    }
    const review = reviewRecipeCandidate(recipe)
    if (!review.ok) {
      lastFeedback =
        review.feedback.length > 0 ? review.feedback.join('; ') : `review score ${review.score}`
      messages.push({
        role: 'user',
        content: `Deterministic geometry QA failed: ${lastFeedback}. Fix every issue and return the full corrected JSON object only.`,
      })
      continue
    }
    let visual: VisualReviewResult | null = null
    if (input.visualReview === true) {
      if (config.visionModel === null) {
        warnings.push(
          'Visual review requested but SIGILGEN_AI_VISION_MODEL is not configured; deterministic QA used.'
        )
      } else {
        try {
          const preview = renderRecipePreviewSvg(recipe)
          const raster = await rasterise(preview, { size: 512 })
          const base64 = Buffer.from(raster.data).toString('base64')
          const description =
            input.description?.trim() || `the concept "${recipe.title}" (${recipe.id})`
          const visionText = await chatCompletion(
            config,
            config.visionModel,
            [
              {
                role: 'system',
                content:
                  'You are a strict logo art director. Review the image and return JSON only: {"pass":true|false,"score":0-100,"issues":["..."]}.',
              },
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: `Does this flat geometric mark clearly read as ${description}? Check recognisability, silhouette clarity, centring and flatness (no text, gradients or clutter). Reject it if the concept is not recognisable.`,
                  },
                  {
                    type: 'image_url',
                    image_url: { url: `data:image/png;base64,${base64}` },
                  },
                ],
              },
            ],
            fetchImpl
          )
          const verdict = parseVisualReview(visionText)
          visual = {
            pass: verdict.pass,
            score: verdict.score,
            issues: verdict.issues,
            model: config.visionModel,
          }
          if (!verdict.pass) {
            lastFeedback = `visual review rejected the mark${verdict.issues.length > 0 ? `: ${verdict.issues.join('; ')}` : ''}`
            messages.push({
              role: 'user',
              content: `${lastFeedback}. Redraw the mark so the requested concept is clearly recognisable and return the full corrected JSON object only.`,
            })
            continue
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          warnings.push(`Visual review skipped: ${message}`)
        }
      }
    }
    accepted = { recipe, review, visual, attempts: attempt }
    break
  }
  if (accepted === null) {
    throw new Error(
      `AI synthesis failed after ${MAX_ATTEMPTS} attempts${lastFeedback === '' ? '' : `: ${lastFeedback}`}`
    )
  }
  const { recipe, review, visual, attempts } = accepted
  const previewSvg = renderRecipePreviewSvg(recipe)
  if (input.save !== false) {
    await writeRecipeCache(options.env, [...cached.filter(entry => entry.id !== recipe.id), recipe])
  }
  let previewPng: Uint8Array | null = null
  try {
    const raster = await rasterise(previewSvg, { size: 512 })
    previewPng = raster.data
  } catch {
    // PNG preview is optional; the SVG preview is always returned.
  }
  return {
    recipe,
    review,
    visualReview: visual,
    warnings,
    saved: input.save !== false,
    cachePath,
    previewSvg,
    previewPng,
    attempts,
  }
}
