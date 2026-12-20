/**
 * The Model Context Protocol surface for Sigilgen.
 *
 * The server is a thin adapter: it validates the arguments a client sends, calls the library, and
 * formats the result as MCP content. Every design decision still comes from the JSON brain, so a
 * client that asks twice with the same input gets the same bytes — the protocol layer adds nothing
 * that could drift.
 *
 * Tools:
 *
 * - `generate_logo` — the whole generator, as one call.
 * - `explore_brand` — algorithmically synthesises labelled brand-meaning directions with QA.
 * - `render_scene` — validates and draws a scene document, optionally writing SVG, JSON and PNG.
 * - `render_scenes` — renders several scenes in one batch call.
 * - `import_logo` — runs the generator once and returns the concept as an editable scene.
 * - `measure_scene` — reports the painted ink bounds and text metrics of a scene.
 * - `lint_scene` — checks geometry, tidiness, contrast and canvas fit with field paths.
 * - `critique_scene` — adds coverage, balance and design notes to a lint report.
 * - `export_brand_kit` — builds light/dark, lockup, mono, icon, maskable and token assets.
 * - `list_options` — engine ids, palettes, fonts, pictograms, moods, recipes and concepts, plus cached synthesized recipes.
 * - `submit_concept_recipe` — validates, QA-checks, previews and optionally caches a recipe authored by the MCP client model.
 * - `sigilgen://options/*` — the same catalogues as JSON resources.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  CJK_FONT_INFO,
  CONCEPTS,
  ENGINE_NAMES,
  FONTS,
  ICONS,
  MOODS,
  PALETTES,
  RECIPES,
  RasterSupportError,
  SCENE_GUIDE,
  SCENE_JSON_SCHEMA,
  SceneError,
  SynthesisError,
  buildBrandKit,
  conceptFromRecipe,
  critiqueScene,
  generateBrandDirections,
  generateLogos,
  hasCjk,
  isCjkFontId,
  lintScene,
  loadCjkFonts,
  measureScene,
  normaliseRecipeCandidate,
  normaliseScene,
  rasterise,
  rasteriseBrandKit,
  rasterisePreviewSheet,
  rasteriseSizeSheet,
  renderRecipePreviewSvg,
  renderScene,
  reviewRecipeCandidate,
  sceneFromLogo,
  type BrandKit,
  type BrandKitInput,
  type BrandKitRasterFile,
  type EngineName,
  type GenerateOptions,
  type LogoResult,
  type LogoScene,
  type SymbolRecipe,
} from 'sigilgen'
import { sceneDocumentSchema } from './scene-zod.js'
import {
  readRecipeCache,
  recipeCachePath,
  writeRecipeCache,
  type CacheEnv,
} from './recipe-cache.js'

/** Name the server reports in the MCP handshake. */
export const SERVER_NAME = 'sigilgen'

/** Version the server reports in the MCP handshake. */
export const SERVER_VERSION = '0.3.0'

/** One-line gloss per engine, so a model can choose without guessing from the id. */
const ENGINE_HINTS: Record<EngineName, string> = {
  monogram: 'Initials inside a geometric container (circle, squircle, hexagon, shield, seal).',
  wordmark: 'The full brand name paired with a pictogram, horizontal or stacked.',
  lettermark: 'Letters only, no pictogram.',
  apparatus: 'Initials in a chamfered core framed by hairline arcs and ticks — technical signage.',
  construct:
    'Initials reversed out of a rigid chamfered plate with a built accent — industrial software, automation and manufacturing.',
  abstract: 'Pure geometry, no type at all: orbits, lattices, waves, portals and ten more modes.',
  emblem: 'Pictogram and name inside one frame — badge, label, hospitality.',
  pictogram: 'The pictogram alone: on the page, sealed in a ring, or reversed out of a disc.',
  badge:
    'A circular precision badge: concentric rim, bezel band, graduated scale and a centred icon, in scale, segmented or reticle mode.',
  plate:
    'A flat app-tile with concentric depth (solid, ring or lens) carrying a centred pictogram or initials.',
  halftone: 'The initial screened as a field of dots sized by how deep the ink is.',
  scanline: 'The initial cut into horizontal bars — terminal, signal, developer.',
  glyph:
    'A wordmark built from constructed geometric stroke letterforms — plain, on a tile or with an accent rule.',
  symbol: 'A composed geometric symbol (orbit, prism, interlock or lens) set above the brand name.',
  recipe:
    'A literal symbol drawn from a curated geometry recipe when the name or keywords match a concept such as fox, cat or whale.',
}

/** The catalogues a client can browse, keyed by the name both the tool and the resources use. */
type CatalogueKind = 'engines' | 'palettes' | 'fonts' | 'icons' | 'moods' | 'recipes' | 'concepts'

/** Every catalogue exposed by `list_options` and as a `sigilgen://options/*` resource. */
const CATALOGUE_KINDS = [
  'engines',
  'palettes',
  'fonts',
  'icons',
  'moods',
  'recipes',
  'concepts',
] as const

/** Scene input schema derived from the library's single-source JSON Schema. */
const SCENE_INPUT = sceneDocumentSchema.describe(
  'The scene document to draw. Call sigilgen://scene/schema for the grammar, JSON Schema and a worked example.'
)

/** Header line for a rendered scene. */
function sceneHeader(scene: LogoScene, files: readonly string[]): string {
  const palette = scene.palette ?? 'literal colours'
  const title = scene.title === undefined ? '' : `${scene.title} · `
  const suffix = files.length === 0 ? '' : ` · files: ${files.join(', ')}`
  return `${title}Scene ${scene.width}×${scene.height} · ${scene.elements.length} elements · ${palette}${suffix}`
}

/** A text content block. */
interface TextBlock {
  type: 'text'
  text: string
}

/** An image content block. */
interface ImageBlock {
  type: 'image'
  data: string
  mimeType: 'image/png'
}

/** One image content block from PNG bytes. */
function imageBlock(data: Uint8Array): ImageBlock {
  return { type: 'image', data: Buffer.from(data).toString('base64'), mimeType: 'image/png' }
}

/** Options for {@link createServer}. */
export interface ServerOptions {
  /** Environment map for the optional recipe cache path; defaults to `process.env`. */
  env?: CacheEnv
}

/**
 * Returns one catalogue as plain JSON.
 *
 * The brain is returned whole rather than summarised: the point of the resource is that a model can
 * read the same palette and pictogram ids the generator will accept, tags included, without a second
 * round trip for a detail the catalogue already holds. Cached synthesized recipes are included in the
 * recipes and concepts catalogues.
 *
 * @param kind - Which catalogue to return.
 * @param env - Environment map used to locate the recipe cache.
 * @returns A JSON-serialisable document.
 */
async function catalogue(kind: CatalogueKind, env: CacheEnv): Promise<unknown> {
  switch (kind) {
    case 'engines':
      return ENGINE_NAMES.map(id => ({ id, hint: ENGINE_HINTS[id] }))
    case 'palettes':
      return PALETTES
    case 'fonts':
      return [
        ...FONTS.map(font => ({
          id: font.id,
          family: font.family,
          category: font.category,
          weight: font.weight,
          tags: font.tags,
        })),
        ...CJK_FONT_INFO.map(font => ({
          id: font.id,
          family: font.family,
          category: font.category,
          weight: font.weight,
          tags: font.tags,
          cjk: true,
        })),
      ]
    case 'icons':
      return ICONS
    case 'moods':
      return MOODS.map(mood => ({
        id: mood.id,
        keywords: mood.keywords,
        engineWeights: mood.engineWeights,
        paletteIds: mood.paletteIds,
        fontIds: mood.fontIds,
        iconKeys: mood.iconKeys,
      }))
    case 'recipes': {
      const cached = await readRecipeCache(env)
      return [
        ...RECIPES,
        ...cached.filter(recipe => !RECIPES.some(builtin => builtin.id === recipe.id)),
      ]
    }
    case 'concepts': {
      const cached = await readRecipeCache(env)
      return [
        ...CONCEPTS,
        ...cached
          .filter(recipe => !CONCEPTS.some(concept => concept.id === recipe.id))
          .map(recipe => conceptFromRecipe(recipe)),
      ]
    }
  }
}

/**
 * A file-safe stem for a brand name.
 *
 * The CLI names its files the same way — lower-case ASCII, runs of anything else collapsed to one
 * hyphen — so a file written by an assistant and a file written by `sigilgen --output` agree.
 *
 * @param name - The brand name.
 * @returns The stem, never empty.
 */
function fileStem(name: string): string {
  const stem = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return stem === '' ? 'logo' : stem
}

/**
 * Formats one concept for a text content block.
 *
 * @param logo - The generated concept.
 * @param index - Zero-based concept index.
 * @param total - How many concepts the call produced.
 * @param file - Where the SVG was written, when the caller asked for files.
 * @returns The header line and the SVG document.
 */
function formatConcept(
  logo: LogoResult,
  index: number,
  total: number,
  file: string | null
): string {
  const icon = logo.icon === null ? 'none' : logo.icon.key
  const header = [
    `Concept ${index + 1} of ${total}`,
    `engine: ${logo.engine}`,
    `concept: ${logo.concept?.id ?? 'none'}`,
    `palette: ${logo.palette.id}`,
    `typeface: ${logo.font.family} ${logo.font.weight}`,
    `pictogram: ${icon}`,
    `seed: ${logo.seed}`,
    `basis: ${logo.basis}`,
    ...(file === null ? [] : [`file: ${file}`]),
  ].join(' · ')
  return `${header}\n${logo.svg}`
}

/** Brand inputs shared by `generate_logo`, `import_logo`, `export_brand_kit`. */
const BRAND_FIELDS = {
  name: z
    .string()
    .min(1)
    .describe(
      'Brand name. Latin letters A–Z are used and curated Chinese characters are supported (load the CJK subset automatically). Its words also steer the mood and pictogram.'
    ),
  keywords: z
    .string()
    .optional()
    .describe('Comma or space separated keywords, e.g. "tech, minimal".'),
  brief: z
    .string()
    .optional()
    .describe('Free-text brief. Words from it are matched alongside the keywords.'),
  engine: z
    .enum(ENGINE_NAMES as [EngineName, ...EngineName[]])
    .optional()
    .describe('Force one engine instead of letting the mood route. See list_options.'),
  palette: z
    .string()
    .optional()
    .describe('Palette id, or a comma separated colour list such as "ink, copper".'),
  font: z.string().optional().describe('Force a typeface id. See list_options.'),
  icon: z.string().optional().describe('Force a pictogram key. See list_options.'),
  seed: z.number().int().optional().describe('Numeric seed mixed into the hash. Default 0.'),
  size: z
    .number()
    .int()
    .min(16)
    .max(4096)
    .optional()
    .describe('Square canvas size in user units. Default 512.'),
  background: z
    .boolean()
    .optional()
    .describe('Emit an opaque background rectangle. Default false (transparent).'),
  preferences: z
    .record(z.string())
    .optional()
    .describe(
      'Hold individual design decisions still across concepts, e.g. {"container":"hexagon", ' +
        '"mode":"ring"}. See list_options for the values each engine accepts.'
    ),
}

/** Formats `render_scene` can return. */
const RENDER_FORMATS = ['svg', 'png', 'both', 'summary'] as const

/** Formats `import_logo` can return. */
const IMPORT_FORMATS = ['scene', 'svg', 'png', 'both', 'summary'] as const

/** Formats `export_brand_kit` can return. */
const KIT_FORMATS = ['summary', 'svg', 'both'] as const

/** Preview options shared by scene tools. */
const PREVIEW_FIELDS = {
  previewSize: z
    .number()
    .int()
    .min(64)
    .max(1024)
    .optional()
    .describe('PNG preview longest edge in pixels. Default 512.'),
  previewSizes: z
    .array(z.number().int().min(16).max(1024))
    .min(1)
    .max(8)
    .optional()
    .describe('Render a multi-size comparison sheet at these pixel sizes instead of one preview.'),
  previewBackground: z
    .string()
    .optional()
    .describe(
      'Preview surface: "light", "dark", "both" (side-by-side sheet), "transparent", or a hex/CSS colour. Default transparent.'
    ),
}

/** Trim options for rendered scenes. */
const TRIM_FIELDS = {
  trim: z
    .boolean()
    .optional()
    .describe('Crop the exported viewBox to the visible ink instead of the whole canvas.'),
  padding: z
    .number()
    .min(0)
    .max(1024)
    .optional()
    .describe('Extra margin in user units around trimmed ink. Default 0.'),
  bleed: z
    .number()
    .min(0)
    .max(1024)
    .optional()
    .describe(
      'Extra bleed around the exported canvas, or added to trim padding; background fills it.'
    ),
}

/** Preview options passed through the scene renderer. */
interface ScenePreviewOptions {
  /** Whether any PNG preview was requested. */
  needsPng: boolean
  /** Longest edge of a single preview in pixels. */
  previewSize: number
  /** When set, render a size-comparison sheet instead of one preview. */
  previewSizes?: readonly number[]
  /** Preview surface, `both` or a colour. */
  previewBackground?: string
  /** Crop the exported SVG to its ink. */
  trim?: boolean
  /** Padding around trimmed ink. */
  padding?: number
  /** Bleed around the canvas or added to trim padding. */
  bleed?: number
}

/** A scene ready to be formatted for an MCP result. */
interface ScenePayload {
  scene: LogoScene
  svg: string
  images: Uint8Array[]
  files: string[]
  note: string | null
}

/**
 * Loads Japanese/Chinese outlines when a brand name or forced font needs them.
 *
 * @param name - The brand name.
 * @param font - Optional forced font id.
 * @returns Nothing; resolves once the curated CJK subset is ready.
 */
async function ensureBrandFonts(name: string, font?: string): Promise<void> {
  if (
    hasCjk(name) ||
    (typeof font === 'string' && font.trim() !== '' && isCjkFontId(font.trim()))
  ) {
    await loadCjkFonts()
  }
}

/**
 * Loads CJK outlines when a raw scene mentions curated Han characters or a CJK font id.
 *
 * @param scene - Raw scene input from the client.
 * @returns Nothing; resolves once the curated CJK subset is ready when needed.
 */
async function ensureSceneFonts(scene: unknown): Promise<void> {
  let serialised = ''
  try {
    serialised = JSON.stringify(scene) ?? ''
  } catch {
    return
  }
  if (hasCjk(serialised) || serialised.includes('noto-sans-sc-')) {
    await loadCjkFonts()
  }
}

/** Resolves a preview background option to a colour, or `undefined` for transparent. */
function previewColour(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (trimmed === undefined || trimmed === '') {
    return undefined
  }
  const lowered = trimmed.toLowerCase()
  if (lowered === 'transparent' || lowered === 'none') {
    return undefined
  }
  if (lowered === 'light') {
    return '#FFFFFF'
  }
  if (lowered === 'dark') {
    return '#111318'
  }
  return trimmed
}

/**
 * Rasterises a scene preview, or explains why it could not.
 *
 * @param svg - The rendered document.
 * @param scene - The normalised scene, for aspect-correct output dimensions.
 * @param options - Preview size, size sheet and background requests.
 * @returns PNG bytes and an optional note.
 */
async function scenePreview(
  svg: string,
  scene: LogoScene,
  options: ScenePreviewOptions
): Promise<{ images: Uint8Array[]; note: string | null }> {
  try {
    const lowered = options.previewBackground?.trim().toLowerCase()
    if (options.previewSizes !== undefined && options.previewSizes.length > 0) {
      if (lowered === 'both') {
        const light = await rasteriseSizeSheet(svg, options.previewSizes, {
          tileBackground: '#FFFFFF',
        })
        const dark = await rasteriseSizeSheet(svg, options.previewSizes, {
          tileBackground: '#111318',
        })
        return {
          images: [light.data, dark.data],
          note: `Multi-size preview sheets: ${light.sizes.join(', ')} px (light, dark).`,
        }
      }
      const tileBackground = previewColour(options.previewBackground)
      const sheet = await rasteriseSizeSheet(
        svg,
        options.previewSizes,
        tileBackground === undefined ? {} : { tileBackground }
      )
      return {
        images: [sheet.data],
        note: `Multi-size preview sheet: ${sheet.sizes.join(', ')} px.`,
      }
    }
    if (lowered === 'both') {
      const sheet = await rasterisePreviewSheet(svg, { size: options.previewSize })
      return { images: [sheet.data], note: 'Light and dark previews side by side.' }
    }
    const background = previewColour(options.previewBackground)
    const longest = Math.max(scene.width, scene.height)
    const ratio = options.previewSize / (longest > 0 ? longest : 1)
    const width = Math.max(1, Math.round(scene.width * ratio))
    const height = Math.max(1, Math.round(scene.height * ratio))
    const result = await rasterise(svg, {
      width,
      height,
      ...(background === undefined ? {} : { background }),
    })
    return { images: [result.data], note: null }
  } catch (error) {
    const message =
      error instanceof RasterSupportError
        ? 'PNG preview needs the optional dependency "sharp"; the SVG is still valid.'
        : `PNG preview failed: ${error instanceof Error ? error.message : String(error)}`
    return { images: [], note: message }
  }
}

/**
 * Builds a scene payload and, when asked, writes its files.
 *
 * @param scene - A normalised scene.
 * @param preview - Preview and export options.
 * @param outputDir - Directory to write into, or `undefined`.
 * @returns The payload used by the result formatter.
 */
async function buildScenePayload(
  scene: LogoScene,
  preview: ScenePreviewOptions,
  outputDir: string | undefined
): Promise<ScenePayload> {
  const svg = renderScene(scene, {
    ...(preview.trim === undefined ? {} : { trim: preview.trim }),
    ...(preview.padding === undefined ? {} : { padding: preview.padding }),
    ...(preview.bleed === undefined ? {} : { bleed: preview.bleed }),
  })
  const rendered = preview.needsPng
    ? await scenePreview(svg, scene, preview)
    : { images: [], note: null }
  const files = await writeSceneFiles(svg, scene, rendered.images, outputDir)
  return { scene, svg, images: rendered.images, files, note: rendered.note }
}

/**
 * Formats a scene failure as an MCP error result.
 *
 * @param error - The thrown value.
 * @param action - Short description of what failed, e.g. `draw the scene`.
 * @returns An error result naming the problem and its field path when known.
 */
function sceneFailure(
  error: unknown,
  action = 'draw the scene'
): {
  isError: true
  content: { type: 'text'; text: string }[]
} {
  const message =
    error instanceof SceneError || error instanceof Error ? error.message : String(error)
  const path = error instanceof SceneError && error.path !== undefined ? ` at ${error.path}` : ''
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Sigilgen could not ${action}${path}: ${message}` }],
  }
}

/**
 * Formats a scene payload for the MCP result envelope.
 *
 * @param payload - The rendered scene and its optional files.
 * @param format - Which representation the caller asked for.
 * @param bothText - When `both` is requested, whether the text block is SVG or the scene JSON.
 * @param label - Optional batch label prepended to the header.
 * @returns Tool content blocks.
 */
function sceneContent(
  payload: ScenePayload,
  format: (typeof RENDER_FORMATS)[number] | (typeof IMPORT_FORMATS)[number],
  bothText: 'svg' | 'scene',
  label?: string
): { content: (TextBlock | ImageBlock)[] } {
  const baseHeader = sceneHeader(payload.scene, payload.files)
  const header = label === undefined ? baseHeader : `${label} · ${baseHeader}`
  const blocks: (TextBlock | ImageBlock)[] = []
  if (format === 'summary') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              title: payload.scene.title ?? null,
              size: payload.scene.size,
              width: payload.scene.width,
              height: payload.scene.height,
              palette: payload.scene.palette,
              font: payload.scene.font,
              textCase: payload.scene.textCase,
              elementCount: payload.scene.elements.length,
              elements: payload.scene.elements.map(element => ({
                id: element.id,
                type: element.type,
                name: element.name ?? null,
                hidden: element.hidden === true,
              })),
              files: payload.files,
              note: payload.note,
            },
            null,
            2
          ),
        },
      ],
    }
  }
  const wantsScene = format === 'scene' || (format === 'both' && bothText === 'scene')
  const wantsSvg = format === 'svg' || (format === 'both' && bothText === 'svg')
  if (wantsScene) {
    blocks.push({ type: 'text', text: `${header}\n${JSON.stringify(payload.scene, null, 2)}` })
  } else if (wantsSvg) {
    blocks.push({ type: 'text', text: `${header}\n${payload.svg}` })
  } else {
    blocks.push({ type: 'text', text: header })
  }
  for (const image of payload.images) {
    blocks.push(imageBlock(image))
  }
  if (payload.note !== null) {
    blocks.push({ type: 'text', text: payload.note })
  }
  return { content: blocks }
}

/**
 * Creates the Sigilgen MCP server with every tool and resource registered.
 *
 * Kept separate from the transport entry point so tests can connect it over an in-memory transport
 * without spawning a process.
 *
 * @param options - Optional environment override for the local recipe cache path.
 * @returns An unconnected server; the caller supplies the transport.
 */
export function createServer(options: ServerOptions = {}): McpServer {
  const env = options.env ?? process.env
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        'Sigilgen draws deterministic, flat geometric SVG logo concepts from a brand name and ' +
        'keywords. The same input always returns byte-identical output — nothing here calls a model ' +
        'or the network. Call generate_logo with a name and, optionally, keywords or a brief. To draw ' +
        'a mark yourself, read sigilgen://scene/schema and call render_scene (or render_scenes for a ' +
        'batch); import_logo converts a generated concept into that editable scene format, ' +
        'measure_scene measures painted ink and text metrics, lint_scene and critique_scene catch ' +
        'off-canvas, contrast and tidiness issues, and export_brand_kit builds a full light/dark, ' +
        'lockup, icon and token kit. Read list_options (or the sigilgen://options/* resources) ' +
        'before pinning an engine, palette, font or pictogram id, so the value you pass is one the ' +
        'generator actually knows. The server never calls a model itself: your own model can author ' +
        'a SymbolRecipe and submit it to submit_concept_recipe for deterministic QA, preview and ' +
        'caching in the local recipe store.',
    }
  )

  server.registerTool(
    'generate_logo',
    {
      title: 'Generate logos',
      description:
        'Generate between one and six deterministic logo concepts for a brand. Returns each concept ' +
        'with its SVG (default), or a JSON summary without the SVG. Output is byte-identical for ' +
        'identical input. The brand name\'s own words are matched too: "Northwind Coffee" reaches the ' +
        'coffee mood and a coffee pictogram without repeating the word in keywords. Curated Chinese ' +
        'brand names load the Noto Sans SC subset automatically. Cached recipes from submit_concept_recipe ' +
        'participate in matching alongside the curated brain.',
      inputSchema: {
        ...BRAND_FIELDS,
        variations: z
          .number()
          .int()
          .min(1)
          .max(6)
          .optional()
          .describe('How many concepts to generate. Default 3.'),
        format: z
          .enum(['svg', 'summary'])
          .optional()
          .describe(
            'svg returns each concept with its markup; summary returns JSON metadata only.'
          ),
        outputDir: z
          .string()
          .optional()
          .describe('When set, each SVG is written into this directory as <stem>-<n>.svg.'),
      },
    },
    async ({ format, outputDir, ...config }) => {
      let logos: LogoResult[]
      try {
        await ensureBrandFonts(String(config.name), config.font)
        const cached = await readRecipeCache(env)
        logos = generateLogos({
          ...config,
          ...(cached.length === 0 ? {} : { extraRecipes: cached }),
        } as GenerateOptions)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          isError: true,
          content: [
            { type: 'text' as const, text: `Sigilgen could not generate a logo: ${message}` },
          ],
        }
      }

      const files = await writeConcepts(logos, config.name, outputDir)
      if (format === 'summary') {
        const summary = logos.map((logo, index) => ({
          index: index + 1,
          engine: logo.engine,
          concept:
            logo.concept === null ? null : { id: logo.concept.id, title: logo.concept.title },
          palette: logo.palette.id,
          typeface: `${logo.font.family} ${logo.font.weight}`,
          pictogram: logo.icon === null ? null : logo.icon.key,
          seed: logo.seed,
          basis: logo.basis,
          file: files[index] ?? null,
          notes: logo.conceptNotes,
        }))
        return { content: [{ type: 'text' as const, text: JSON.stringify(summary, null, 2) }] }
      }

      return {
        content: logos.map((logo, index) => ({
          type: 'text' as const,
          text: formatConcept(logo, index, logos.length, files[index] ?? null),
        })),
      }
    }
  )

  server.registerTool(
    'explore_brand',
    {
      title: 'Explore labelled brand-meaning directions',
      description:
        'Algorithmically synthesise one or more labelled brand directions, each tied to an explicit name ' +
        'meaning or hypothesis. Use this when the brand meaning is ambiguous or the user wants directions ' +
        'to choose from: first establish the meaning (actual word meaning, origin, homophone or ' +
        'positioning), then pass one direction per hypothesis with id, title, meaning and optional ' +
        'keywords/brief and design controls (engine, palette, font, preferences). The generator matches ' +
        'brain concepts/moods when the words reach them, honours explicit controls, and otherwise picks a ' +
        'deterministic procedural engine fallback from the direction text — no pre-authored recipe is ' +
        'required for each brand idea. Cached submit_concept_recipe symbols remain optional for literal ' +
        'pictograms. Every logo is checked with deterministic QA; QA failures are rejected. Use format ' +
        '"svg" for labelled SVG blocks or "summary" for JSON metadata.',
      inputSchema: {
        name: z.string().min(1).describe('Brand name shared by every direction.'),
        directions: z
          .array(
            z.object({
              id: z
                .string()
                .min(1)
                .max(64)
                .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
                .describe('Stable kebab-case id, unique within the call.'),
              title: z.string().min(1).max(80).describe('Short display title for the direction.'),
              meaning: z
                .string()
                .min(1)
                .max(400)
                .describe(
                  'The name meaning, origin or explicit brand hypothesis this direction tests; shown with the result.'
                ),
              keywords: z
                .string()
                .optional()
                .describe(
                  'Keyword string passed to the generator; can steer mood, palette, font and concept matching.'
                ),
              brief: z
                .string()
                .optional()
                .describe('Optional free-text brief; its words are matched by the generator too.'),
              engine: z
                .enum(ENGINE_NAMES as [EngineName, ...EngineName[]])
                .optional()
                .describe('Optional forced engine for this direction.'),
              palette: z.string().optional().describe('Optional palette id or colour list.'),
              font: z.string().optional().describe('Optional font id.'),
              icon: z.string().optional().describe('Optional pictogram key.'),
              preferences: z
                .record(z.string())
                .optional()
                .describe('Optional per-dimension design pins.'),
              variations: z
                .number()
                .int()
                .min(1)
                .max(6)
                .optional()
                .describe('Concepts to generate for this direction. Default 1.'),
            })
          )
          .min(1)
          .max(12)
          .describe('Meaning directions to render, each independent and labelled.'),
        seed: z.number().int().optional().describe('Optional shared seed.'),
        size: z
          .number()
          .int()
          .min(16)
          .max(4096)
          .optional()
          .describe('Optional shared square canvas size. Default 512.'),
        background: z
          .boolean()
          .optional()
          .describe('Optional shared opaque background flag. Default false.'),
        format: z
          .enum(['svg', 'summary'])
          .optional()
          .describe('svg returns labelled SVG blocks; summary returns JSON metadata with QA.'),
      },
    },
    async ({ name, directions, seed, size, background, format = 'svg' }) => {
      try {
        await ensureBrandFonts(name)
        for (const direction of directions) {
          if (direction.font !== undefined) {
            await ensureBrandFonts('', direction.font)
          }
        }
        const cached = await readRecipeCache(env)
        const results = generateBrandDirections({
          name,
          directions,
          ...(seed === undefined ? {} : { seed }),
          ...(size === undefined ? {} : { size }),
          ...(background === undefined ? {} : { background }),
          ...(cached.length === 0 ? {} : { extraRecipes: cached }),
        })

        const failedQa = results.filter(result => !result.qaOk)
        if (failedQa.length > 0) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(
                  {
                    ok: false,
                    stage: 'qa',
                    error:
                      'One or more generated directions failed deterministic QA (bounds, warnings or balance).',
                    failed: failedQa.map(result => ({
                      id: result.direction.id,
                      title: result.direction.title,
                      qa: result.qa,
                    })),
                  },
                  null,
                  2
                ),
              },
            ],
          }
        }

        if (format === 'summary') {
          const summary = {
            name,
            directionCount: results.length,
            conceptCount: results.reduce((sum, result) => sum + result.logos.length, 0),
            directions: results.map(result => ({
              id: result.direction.id,
              title: result.direction.title,
              meaning: result.direction.meaning,
              basis: result.basis,
              procedural: result.procedural,
              qaOk: result.qaOk,
              concepts: result.logos.map((logo, index) => ({
                index: index + 1,
                engine: logo.engine,
                concept:
                  logo.concept === null ? null : { id: logo.concept.id, title: logo.concept.title },
                palette: logo.palette.id,
                typeface: `${logo.font.family} ${logo.font.weight}`,
                pictogram: logo.icon === null ? null : logo.icon.key,
                seed: logo.seed,
                basis: logo.basis,
                notes: logo.conceptNotes,
                qa: result.qa[index],
              })),
            })),
          }
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(summary, null, 2) }],
          }
        }

        const blocks: { type: 'text'; text: string }[] = []
        for (const [directionIndex, result] of results.entries()) {
          for (const [logoIndex, logo] of result.logos.entries()) {
            const directionHeader = [
              `Direction ${directionIndex + 1} of ${results.length} · ${result.direction.id} · ${result.direction.title}`,
              `meaning: ${result.direction.meaning}`,
              `basis: ${result.basis}${result.procedural ? ' · procedural' : ''} · qa: ok`,
            ].join('\n')
            blocks.push({
              type: 'text' as const,
              text: `${directionHeader}\n${formatConcept(logo, logoIndex, result.logos.length, null)}`,
            })
          }
        }
        return { content: blocks }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({ ok: false, stage: 'validation', error: message }, null, 2),
            },
          ],
        }
      }
    }
  )

  server.registerTool(
    'render_scene',
    {
      title: 'Draw a scene',
      description:
        'Draw a flat SVG logo from a scene document: ordered rectangles (with rounded or cut ' +
        'corners), circles, ellipses, polygons (with holes), stars, rings, lines, polylines, arcs, ' +
        'sectors, dots, grids, boolean operations, groups, paths, text runs and pictograms. Returns ' +
        'the SVG and/or a PNG preview. The scene grammar, JSON Schema and a worked example are at ' +
        'sigilgen://scene/schema. Coordinates are user units on a square or rectangular canvas with ' +
        'the origin at the top-left; colours may be hex, a CSS colour name, or a palette role ' +
        '(primary, secondary, accent, highlight, background). Use trim/padding to export a viewBox ' +
        'cropped to the ink, previewBackground "light", "dark" or "both" to check surfaces, and ' +
        'previewSizes to get a multi-size comparison sheet. Text is compiled from the brain’s ' +
        'outlines, so no system font is involved; lowercase, mixed case and curated Chinese ' +
        'characters are supported.',
      inputSchema: {
        scene: SCENE_INPUT,
        format: z
          .enum(RENDER_FORMATS)
          .optional()
          .describe(
            'svg returns the document; png returns a preview image; both (default) returns SVG and a PNG; summary returns metadata only.'
          ),
        ...PREVIEW_FIELDS,
        ...TRIM_FIELDS,
        outputDir: z
          .string()
          .optional()
          .describe('When set, writes <title>.svg, <title>.scene.json and a PNG preview.'),
      },
    },
    async ({
      scene,
      format = 'both',
      previewSize = 512,
      previewSizes,
      previewBackground,
      trim,
      padding,
      bleed,
      outputDir,
    }) => {
      try {
        await ensureSceneFonts(scene)
        const normal = normaliseScene(scene)
        const payload = await buildScenePayload(
          normal,
          {
            needsPng: format === 'png' || format === 'both',
            previewSize,
            previewSizes,
            previewBackground,
            trim,
            padding,
            bleed,
          },
          outputDir
        )
        return sceneContent(payload, format, 'svg')
      } catch (error) {
        return sceneFailure(error)
      }
    }
  )

  server.registerTool(
    'render_scenes',
    {
      title: 'Draw several scenes',
      description:
        'Batch version of render_scene: validate and render up to 16 scenes in one call. Each scene ' +
        'gets its own labelled SVG (or scene JSON for format "scene") and preview; format "summary" ' +
        'returns one JSON array. Preview and trim options apply to every scene, and outputDir writes ' +
        'each scene’s files.',
      inputSchema: {
        scenes: z.array(SCENE_INPUT).min(1).max(16).describe('Scene documents to draw in order.'),
        format: z
          .enum(['svg', 'scene', 'png', 'both', 'summary'])
          .optional()
          .describe('Per-scene output format. Default both (SVG plus preview).'),
        ...PREVIEW_FIELDS,
        ...TRIM_FIELDS,
        outputDir: z
          .string()
          .optional()
          .describe('When set, writes each scene’s SVG, scene JSON and preview.'),
      },
    },
    async ({
      scenes,
      format = 'both',
      previewSize = 512,
      previewSizes,
      previewBackground,
      trim,
      padding,
      bleed,
      outputDir,
    }) => {
      const content: (TextBlock | ImageBlock)[] = []
      const summaries: Record<string, unknown>[] = []
      for (const [index, raw] of scenes.entries()) {
        try {
          await ensureSceneFonts(raw)
          const normal = normaliseScene(raw)
          const payload = await buildScenePayload(
            normal,
            {
              needsPng: format === 'png' || format === 'both',
              previewSize,
              previewSizes,
              previewBackground,
              trim,
              padding,
              bleed,
            },
            outputDir
          )
          const label = `Scene ${index + 1} of ${scenes.length}`
          if (format === 'summary') {
            summaries.push({
              index: index + 1,
              title: payload.scene.title ?? null,
              size: payload.scene.size,
              width: payload.scene.width,
              height: payload.scene.height,
              palette: payload.scene.palette,
              font: payload.scene.font,
              textCase: payload.scene.textCase,
              elementCount: payload.scene.elements.length,
              files: payload.files,
              note: payload.note,
            })
            continue
          }
          const blocks = sceneContent(payload, format, 'scene', label).content
          content.push(...blocks)
        } catch (error) {
          return sceneFailure(error, `draw scene ${index + 1}`)
        }
      }
      if (format === 'summary') {
        return { content: [{ type: 'text' as const, text: JSON.stringify(summaries, null, 2) }] }
      }
      return { content }
    }
  )

  server.registerTool(
    'measure_scene',
    {
      title: 'Measure a scene',
      description:
        'Measure the painted ink of a scene document. Returns JSON with the canvas width, height ' +
        'and centre, the union of all visible ink as { x, y, width, height }, the offset of that ink ' +
        'centre from the canvas centre, per-element ink bounds in paint order and detailed text ' +
        'metrics (cap height, x-height, baseline, advance, side bearings and a suggested centring ' +
        'offset) for every text run. Validates the scene the same way render_scene does.',
      inputSchema: {
        scene: SCENE_INPUT,
      },
    },
    async ({ scene }) => {
      try {
        await ensureSceneFonts(scene)
        const measured = measureScene(scene)
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(measured, null, 2) }],
        }
      } catch (error) {
        return sceneFailure(error, 'measure the scene')
      }
    }
  )

  server.registerTool(
    'lint_scene',
    {
      title: 'Lint a scene',
      description:
        'Check a scene for geometry and tidiness problems: duplicate elements, invisible or ' +
        'zero-stroke elements, degenerate geometry, shapes outside the canvas or ink outside it, ' +
        'tiny text, low contrast against an opaque background, empty scenes and overly busy ' +
        'compositions. Returns JSON with ok, score (0–100), issues carrying element id and field ' +
        'path, and the measured layout.',
      inputSchema: {
        scene: SCENE_INPUT,
      },
    },
    async ({ scene }) => {
      try {
        await ensureSceneFonts(scene)
        const report = lintScene(scene)
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(report, null, 2) }],
        }
      } catch (error) {
        return sceneFailure(error, 'lint the scene')
      }
    }
  )

  server.registerTool(
    'critique_scene',
    {
      title: 'Critique a scene',
      description:
        'Run lint_scene and add a design critique: measured ink coverage as a share of the canvas, ' +
        'whether the composition is balanced around the canvas centre, and human-readable notes on ' +
        'text inventory, optical centring, whitespace and scale. Returns JSON.',
      inputSchema: {
        scene: SCENE_INPUT,
      },
    },
    async ({ scene }) => {
      try {
        await ensureSceneFonts(scene)
        const critique = critiqueScene(scene)
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(critique, null, 2) }],
        }
      } catch (error) {
        return sceneFailure(error, 'critique the scene')
      }
    }
  )

  server.registerTool(
    'import_logo',
    {
      title: 'Import a generated logo as a scene',
      description:
        'Run the curated generator once, then return that concept as an editable scene. Use this to ' +
        'start from the generated mark and refine it with render_scene, rather than drawing from a ' +
        'blank canvas. Returns the scene JSON and a PNG preview by default; format "svg" returns the ' +
        'equivalent SVG, and "summary" returns metadata only.',
      inputSchema: {
        ...BRAND_FIELDS,
        format: z
          .enum(IMPORT_FORMATS)
          .optional()
          .describe(
            'scene returns the editable document; svg returns markup; png returns a preview; both (default) returns the scene and a PNG; summary returns metadata only.'
          ),
        ...PREVIEW_FIELDS,
        ...TRIM_FIELDS,
        outputDir: z
          .string()
          .optional()
          .describe('When set, writes <name>.svg, <name>.scene.json and a PNG preview.'),
      },
    },
    async ({
      format = 'both',
      previewSize = 512,
      previewSizes,
      previewBackground,
      trim,
      padding,
      bleed,
      outputDir,
      ...config
    }) => {
      let scene: LogoScene
      try {
        await ensureBrandFonts(String(config.name), config.font)
        const cached = await readRecipeCache(env)
        const [logo] = generateLogos({
          ...config,
          variations: 1,
          ...(cached.length === 0 ? {} : { extraRecipes: cached }),
        } as GenerateOptions)
        if (logo === undefined) {
          throw new Error('the generator returned no concept')
        }
        scene = sceneFromLogo(logo, config.name)
      } catch (error) {
        return sceneFailure(error)
      }
      try {
        const payload = await buildScenePayload(
          scene,
          {
            needsPng: format === 'png' || format === 'both' || format === 'scene',
            previewSize,
            previewSizes,
            previewBackground,
            trim,
            padding,
            bleed,
          },
          outputDir
        )
        return sceneContent(payload, format, 'scene')
      } catch (error) {
        return sceneFailure(error)
      }
    }
  )

  server.registerTool(
    'export_brand_kit',
    {
      title: 'Export a brand kit',
      description:
        'Build a deterministic brand kit from a brand name: light and dark primary logos, horizontal ' +
        'and vertical lockups with the wordmark, monochrome and inverse marks, icon mark, icon tile, ' +
        'maskable icon, safe-area guide, palette tokens, CSS custom properties, safe-area guidance ' +
        'and notes. Returns a JSON summary plus every SVG asset by default, or writes the files ' +
        '(including tokens.css and brand-kit.json) to outputDir.',
      inputSchema: {
        ...BRAND_FIELDS,
        format: z
          .enum(KIT_FORMATS)
          .optional()
          .describe(
            'summary returns metadata only; svg returns the asset documents; both is default.'
          ),
        raster: z
          .boolean()
          .optional()
          .describe(
            'Write the raster icon set too: favicon PNGs, favicon.ico, apple-touch-icon.png, maskable PNG and WebP asset previews. Requires sharp.'
          ),
        sizes: z
          .array(z.number().int().min(1).max(4096))
          .min(1)
          .max(12)
          .optional()
          .describe('Favicon PNG sizes for raster export. Defaults to 16, 32, 48, 64.'),
        ico: z.boolean().optional().describe('Include favicon.ico in raster export.'),
        webp: z
          .boolean()
          .optional()
          .describe('Include WebP previews of every SVG asset in raster export.'),
        outputDir: z
          .string()
          .optional()
          .describe(
            'When set, writes every asset SVG, optional raster files, tokens.css and brand-kit.json.'
          ),
      },
    },
    async ({ format = 'both', outputDir, raster, sizes, ico, webp, ...config }) => {
      let kit: BrandKit
      try {
        await ensureBrandFonts(config.name, config.font)
        const cached = await readRecipeCache(env)
        const input: BrandKitInput = {
          name: config.name,
          ...(config.keywords === undefined ? {} : { keywords: config.keywords }),
          ...(config.brief === undefined ? {} : { brief: config.brief }),
          ...(config.seed === undefined ? {} : { seed: config.seed }),
          ...(config.size === undefined ? {} : { size: config.size }),
          ...(config.engine === undefined ? {} : { engine: config.engine }),
          ...(config.palette === undefined ? {} : { palette: config.palette }),
          ...(config.font === undefined ? {} : { font: config.font }),
          ...(config.icon === undefined ? {} : { icon: config.icon }),
          ...(config.background === undefined ? {} : { background: config.background }),
          ...(config.preferences === undefined ? {} : { preferences: config.preferences }),
          ...(cached.length === 0 ? {} : { extraRecipes: cached }),
        }
        kit = buildBrandKit(input)
      } catch (error) {
        return sceneFailure(error, 'build the brand kit')
      }
      const wantsRaster = raster === true || sizes !== undefined || ico === true || webp === true
      let rasterFiles: BrandKitRasterFile[] = []
      let rasterNote: string | null = null
      if (wantsRaster) {
        try {
          rasterFiles = await rasteriseBrandKit(kit, {
            ...(sizes === undefined ? {} : { sizes }),
            ico: ico ?? raster === true,
            webp: webp === true || raster === true,
          })
        } catch (error) {
          if (error instanceof RasterSupportError) {
            rasterNote =
              'Raster brand-kit files need the optional dependency "sharp"; the SVG assets are still valid.'
          } else {
            rasterNote = `Brand-kit raster export failed: ${error instanceof Error ? error.message : String(error)}`
          }
        }
      }
      let files: string[] = []
      let rasterPaths: string[] = []
      try {
        files = await writeBrandKit(
          kit,
          rasterFiles.map(file => file.filename),
          outputDir
        )
        rasterPaths = await writeRasterFiles(rasterFiles, outputDir)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          isError: true,
          content: [
            { type: 'text' as const, text: `Sigilgen could not write the brand kit: ${message}` },
          ],
        }
      }
      const allFiles = [...files, ...rasterPaths]
      const blocks: (TextBlock | ImageBlock)[] = []
      if (format === 'summary' || format === 'both') {
        const summary = {
          name: kit.name,
          seed: kit.seed,
          palette: kit.palette,
          font: kit.font,
          concept: kit.concept,
          tokens: kit.tokens,
          cssVariables: kit.cssVariables,
          safeArea: kit.safeArea,
          notes: kit.notes,
          iconSizes: kit.iconSizes,
          assets: kit.assets.map(asset => ({
            id: asset.id,
            title: asset.title,
            description: asset.description,
            filename: asset.filename,
            kind: asset.kind,
            width: asset.width,
            height: asset.height,
            background: asset.background,
          })),
          rasterFiles: rasterFiles.map(file => ({
            filename: file.filename,
            format: file.format,
            asset: file.asset,
          })),
          rasterNote,
          files: allFiles,
        }
        blocks.push({ type: 'text', text: JSON.stringify(summary, null, 2) })
      }
      if (format === 'svg' || format === 'both') {
        for (const [index, asset] of kit.assets.entries()) {
          const file = files.find(
            path => path.endsWith(`/${asset.filename}`) || path.endsWith(`\\${asset.filename}`)
          )
          const header = [
            `Asset ${index + 1} of ${kit.assets.length}`,
            asset.id,
            `${asset.width}×${asset.height}`,
            asset.kind,
            ...(file === undefined ? [] : [`file: ${file}`]),
          ].join(' · ')
          blocks.push({ type: 'text', text: `${header}\n${asset.svg}` })
        }
      }
      if (format !== 'summary') {
        for (const file of rasterFiles) {
          if (file.format === 'png' && file.filename === 'maskable-icon-512.png') {
            blocks.push(imageBlock(file.data))
          }
        }
      }
      if (rasterNote !== null) {
        blocks.push({ type: 'text', text: rasterNote })
      }
      return { content: blocks }
    }
  )

  server.registerTool(
    'submit_concept_recipe',
    {
      title: 'Validate, preview and save a recipe authored by the MCP client model',
      description:
        'MCP-native synthesis loop: your own model authors a flat geometric SymbolRecipe JSON, then ' +
        'submits it here. The server is offline and never calls a model. It validates the recipe with ' +
        'field paths, runs deterministic scene QA (bounds, coverage, centring), renders an SVG and, ' +
        'when sharp is available, a PNG preview, and optionally saves the accepted recipe to the ' +
        'local cache (SIGILGEN_RECIPE_CACHE, default ~/.sigilgen/recipes.json). Tip: call once with ' +
        'save:false to inspect the QA feedback and preview image with your vision capabilities; if ' +
        'needed revise the shapes and resubmit, then call with save:true. Saved concepts are matched ' +
        'and rendered deterministically by generate_logo with no API key or external configuration.',
      inputSchema: {
        recipe: z
          .record(z.unknown())
          .describe(
            'Candidate SymbolRecipe JSON: { id, title, aliases, tags?, paletteIds, variants:[{ id, title?, shapes }] }. Shapes are polygon/circle/ellipse/rect on a 0..100 grid with palette roles (primary, secondary, accent, highlight, background, none), optional stroke, strokeWidth, opacity.'
          ),
        save: z
          .boolean()
          .optional()
          .describe(
            'Write the accepted recipe to the cache. Default true; use false for a draft preview.'
          ),
        overwrite: z
          .boolean()
          .optional()
          .describe(
            'Replace an existing cached recipe with this id. Curated brain ids stay reserved.'
          ),
      },
    },
    async ({ recipe: rawRecipe, save = true, overwrite = false }) => {
      let recipe: SymbolRecipe
      try {
        recipe = normaliseRecipeCandidate(rawRecipe)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const errorPath = error instanceof SynthesisError ? (error.path ?? null) : null
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  ok: false,
                  stage: 'validation',
                  error: message,
                  path: errorPath,
                  feedback: [`${message}${errorPath === null ? '' : ` at ${errorPath}`}`],
                },
                null,
                2
              ),
            },
          ],
        }
      }
      if (
        RECIPES.some(builtin => builtin.id === recipe.id) ||
        CONCEPTS.some(concept => concept.id === recipe.id)
      ) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  ok: false,
                  stage: 'id',
                  error: `concept id "${recipe.id}" is reserved by the curated brain`,
                },
                null,
                2
              ),
            },
          ],
        }
      }
      const cachePath = recipeCachePath(env)
      let cached: SymbolRecipe[] = []
      try {
        cached = await readRecipeCache(env)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({ ok: false, stage: 'cache', error: message }, null, 2),
            },
          ],
        }
      }
      if (save && cached.some(entry => entry.id === recipe.id) && !overwrite) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  ok: false,
                  stage: 'cache',
                  error: `concept id "${recipe.id}" already exists in the cache; pass overwrite: true to replace it`,
                },
                null,
                2
              ),
            },
          ],
        }
      }
      const review = reviewRecipeCandidate(recipe)
      if (!review.ok) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                { ok: false, stage: 'qa', review, feedback: review.feedback },
                null,
                2
              ),
            },
          ],
        }
      }
      let saved = false
      if (save) {
        await writeRecipeCache(env, [...cached.filter(entry => entry.id !== recipe.id), recipe])
        saved = true
      }
      const previewSvg = renderRecipePreviewSvg(recipe)
      let previewPng: Uint8Array | null = null
      try {
        const raster = await rasterise(previewSvg, { size: 512 })
        previewPng = raster.data
      } catch {
        // PNG preview is optional.
      }
      const blocks: (TextBlock | ImageBlock)[] = [
        {
          type: 'text',
          text: JSON.stringify({ ok: true, saved, cachePath, recipe, review }, null, 2),
        },
        { type: 'text', text: previewSvg },
      ]
      if (previewPng !== null) {
        blocks.push({
          type: 'image',
          data: Buffer.from(previewPng).toString('base64'),
          mimeType: 'image/png',
        })
      }
      return { content: blocks }
    }
  )

  server.registerTool(
    'list_options',
    {
      title: 'List generator options',
      description:
        'List the ids generate_logo accepts for one catalogue: engines, palettes, fonts, pictograms, ' +
        'moods, symbol recipes or semantic concepts. Returns JSON including cached synthesized recipes. ' +
        'The fonts catalogue includes the curated Noto Sans SC CJK weights.',
      inputSchema: {
        kind: z.enum(CATALOGUE_KINDS).describe('Which catalogue to return.'),
      },
    },
    async ({ kind }) => {
      try {
        return {
          content: [
            { type: 'text' as const, text: JSON.stringify(await catalogue(kind, env), null, 2) },
          ],
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Sigilgen could not list options: ${message}` }],
        }
      }
    }
  )

  for (const kind of CATALOGUE_KINDS) {
    server.registerResource(
      kind,
      `sigilgen://options/${kind}`,
      {
        title: `Sigilgen ${kind}`,
        description: `The ${kind} the generator accepts, as JSON.`,
        mimeType: 'application/json',
      },
      async (uri: URL) => {
        try {
          return {
            contents: [
              {
                uri: uri.href,
                mimeType: 'application/json',
                text: JSON.stringify(await catalogue(kind, env), null, 2),
              },
            ],
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return {
            contents: [
              {
                uri: uri.href,
                mimeType: 'application/json',
                text: JSON.stringify({ error: message }, null, 2),
              },
            ],
          }
        }
      }
    )
  }

  server.registerResource(
    'scene-schema',
    'sigilgen://scene/schema',
    {
      title: 'Sigilgen scene schema',
      description:
        'The scene document grammar, JSON Schema, shared element fields and a worked example for render_scene.',
      mimeType: 'application/json',
    },
    async (uri: URL) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({ ...SCENE_GUIDE, jsonSchema: SCENE_JSON_SCHEMA }, null, 2),
        },
      ],
    })
  )

  return server
}

/**
 * Writes each concept into a directory, when one was asked for.
 *
 * @param logos - The concepts to write.
 * @param name - Brand name, used for the file stem.
 * @param outputDir - Destination, or `undefined` to write nothing.
 * @returns One absolute path per concept, or an empty list.
 */
async function writeConcepts(
  logos: readonly LogoResult[],
  name: string,
  outputDir: string | undefined
): Promise<string[]> {
  if (outputDir === undefined) {
    return []
  }
  // Imported lazily so the stdio entry point stays free of filesystem work until a tool asks for it.
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { join, resolve } = await import('node:path')
  const directory = resolve(outputDir)
  await mkdir(directory, { recursive: true })
  const stem = fileStem(name)
  const paths: string[] = []
  for (const [index, logo] of logos.entries()) {
    const file = join(directory, `${stem}-${index + 1}.svg`)
    await writeFile(file, logo.svg, 'utf8')
    paths.push(file)
  }
  return paths
}

/**
 * Writes a scene's SVG, its editable JSON and, when available, its preview images.
 *
 * @param svg - The rendered SVG document.
 * @param scene - The normalised scene.
 * @param pngs - Preview PNGs in order, or an empty list.
 * @param outputDir - Destination, or `undefined` to write nothing.
 * @returns One absolute path per file, or an empty list.
 */
async function writeSceneFiles(
  svg: string,
  scene: LogoScene,
  pngs: readonly Uint8Array[],
  outputDir: string | undefined
): Promise<string[]> {
  if (outputDir === undefined) {
    return []
  }
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { join, resolve } = await import('node:path')
  const directory = resolve(outputDir)
  await mkdir(directory, { recursive: true })
  const stem = fileStem(scene.title ?? 'scene')
  const files: string[] = []
  const svgFile = join(directory, `${stem}.svg`)
  await writeFile(svgFile, svg, 'utf8')
  files.push(svgFile)
  const sceneFile = join(directory, `${stem}.scene.json`)
  await writeFile(sceneFile, `${JSON.stringify(scene, null, 2)}\n`, 'utf8')
  files.push(sceneFile)
  for (const [index, png] of pngs.entries()) {
    const name = index === 0 ? `${stem}.png` : `${stem}-preview-${index + 1}.png`
    const pngFile = join(directory, name)
    await writeFile(pngFile, Buffer.from(png))
    files.push(pngFile)
  }
  return files
}

/**
 * Writes a brand kit's assets, tokens and manifest into a directory.
 *
 * @param kit - The built brand kit.
 * @param rasterNames - Raster file names produced beside the SVG assets, recorded in the manifest.
 * @param outputDir - Destination, or `undefined` to write nothing.
 * @returns One absolute path per file written.
 */
async function writeBrandKit(
  kit: BrandKit,
  rasterNames: readonly string[],
  outputDir: string | undefined
): Promise<string[]> {
  if (outputDir === undefined) {
    return []
  }
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { join, resolve } = await import('node:path')
  const directory = resolve(outputDir)
  await mkdir(directory, { recursive: true })
  const files: string[] = []
  for (const asset of kit.assets) {
    const file = join(directory, asset.filename)
    await writeFile(file, asset.svg, 'utf8')
    files.push(file)
  }
  const cssFile = join(directory, 'tokens.css')
  await writeFile(cssFile, `${kit.cssVariables}\n`, 'utf8')
  files.push(cssFile)
  const manifest = {
    name: kit.name,
    seed: kit.seed,
    palette: kit.palette,
    font: kit.font,
    concept: kit.concept,
    tokens: kit.tokens,
    cssVariables: kit.cssVariables,
    safeArea: kit.safeArea,
    notes: kit.notes,
    iconSizes: kit.iconSizes,
    rasterFiles: [...rasterNames],
    assets: kit.assets.map(asset => ({
      id: asset.id,
      title: asset.title,
      description: asset.description,
      filename: asset.filename,
      kind: asset.kind,
      width: asset.width,
      height: asset.height,
      background: asset.background,
    })),
  }
  const manifestFile = join(directory, 'brand-kit.json')
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  files.push(manifestFile)
  return files
}

/**
 * Writes encoded raster files produced by `rasteriseBrandKit` into a directory.
 *
 * @param rasterFiles - Encoded files with suggested names.
 * @param outputDir - Destination, or `undefined` to write nothing.
 * @returns One absolute path per file written.
 */
async function writeRasterFiles(
  rasterFiles: readonly BrandKitRasterFile[],
  outputDir: string | undefined
): Promise<string[]> {
  if (outputDir === undefined || rasterFiles.length === 0) {
    return []
  }
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { join, resolve } = await import('node:path')
  const directory = resolve(outputDir)
  await mkdir(directory, { recursive: true })
  const paths: string[] = []
  for (const file of rasterFiles) {
    const target = join(directory, file.filename)
    await writeFile(target, Buffer.from(file.data))
    paths.push(target)
  }
  return paths
}
