/**
 * Synthesis support for MCP-authored symbol recipes.
 *
 * The generator itself stays deterministic and offline. This module provides the pure, dependency-free
 * half of the MCP-native synthesis loop: parse and validate a candidate `SymbolRecipe` authored by
 * the MCP client's model, turn a recipe variant into a `LogoScene` for the existing
 * critique/lint/measure tools, render a preview, and validate a cached recipe library. No network or
 * model call exists anywhere in this module.
 */

import { PALETTES, findPalette } from './brain/index'
import { clamp, round } from './format'
import { critiqueScene, renderScene, type LogoSceneSpec, type SceneElementSpec } from './scene'
import type {
  RecipeColourRole,
  RecipeShape,
  RecipeShapeBase,
  RecipeVariant,
  SymbolRecipe,
} from './types'

/** Error thrown when a synthesized recipe or cache document is invalid. */
export class SynthesisError extends Error {
  /** Field path of the failing value, e.g. `variants[0].shapes[2].points[1]`. */
  path?: string

  /**
   * @param message - Human-readable explanation.
   * @param path - Optional field path of the failing value.
   */
  constructor(message: string, path?: string) {
    super(message)
    this.name = 'SynthesisError'
    this.path = path
  }
}

/** Defaults a client can apply when the model omits identity fields. */
export interface RecipeCandidateDefaults {
  /** Requested concept id. */
  id?: string
  /** Requested human-readable title. */
  title?: string
  /** Aliases the caller wants on the recipe regardless of what the model returned. */
  aliases?: readonly string[]
  /** Tags to merge into the recipe. */
  tags?: readonly string[]
  /** Palette ids to use when the model omitted them. */
  paletteIds?: readonly string[]
}

/** Defaults that can be applied when the model omitted recipe fields. */
export interface RecipeSearchDefaults {
  /** Expected concept id. */
  id: string
  /** Expected title. */
  title: string
  /** Caller-supplied aliases. */
  aliases?: readonly string[]
  /** Allowed palette ids. */
  paletteIds: readonly string[]
}

/** Deterministic review result for one recipe variant. */
export interface RecipeVariantReview {
  /** Variant id. */
  variantId: string
  /** Whether the variant passed the deterministic gate. */
  ok: boolean
  /** Score from 0 to 100, higher is better. */
  score: number
  /** Visible ink coverage of the 512 canvas, 0 to 1. */
  coverage: number
  /** Whether the ink is balanced around the canvas centre. */
  balanced: boolean
  /** Shape count in the variant. */
  shapes: number
  /** Lint issue codes, severities and messages. */
  issues: { code: string; severity: string; message: string; path?: string }[]
  /** Human-readable feedback suitable for a model retry prompt. */
  feedback: string[]
}

/** Deterministic review result for a whole candidate recipe. */
export interface RecipeReview {
  /** Whether every variant passed. */
  ok: boolean
  /** Average variant score, 0 to 100. */
  score: number
  /** Per-variant review in recipe order. */
  variants: RecipeVariantReview[]
  /** Combined feedback suitable for a model retry prompt. */
  feedback: string[]
}

/** Accepted colour-role names in authored recipe shapes. */
const RECIPE_ROLES: ReadonlySet<string> = new Set([
  'primary',
  'secondary',
  'accent',
  'highlight',
  'background',
  'none',
])

/** Kebab-case id pattern, matching the brain's validation. */
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Caps that keep hostile model output bounded. */
const MAX_ALIASES = 40
const MAX_TAGS = 16
const MAX_VARIANTS = 6
const MAX_SHAPES = 64
const MAX_POINTS = 128

/** Preview canvas size in user units. */
const SCENE_SIZE = 512

/** Scale from the 0..100 recipe grid to the scene canvas. */
const GRID_SCALE = SCENE_SIZE / 100

/** Maps one grid coordinate onto the scene canvas. */
function sceneCoordinate(value: number): number {
  return round(value * GRID_SCALE)
}

/** Checks whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reads an optional string. */
function optionalString(value: unknown, label: string, path: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new SynthesisError(`${label} must be a string`, path)
  }
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** Reads a finite number. */
function finiteNumber(value: unknown, label: string, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SynthesisError(`${label} must be a finite number`, path)
  }
  return value
}

/** Reads a coordinate on the 0..100 recipe grid. */
function gridCoordinate(value: unknown, label: string, path: string): number {
  const number = finiteNumber(value, label, path)
  if (number < 0 || number > 100) {
    throw new SynthesisError(`${label} must be between 0 and 100`, path)
  }
  return round(number)
}

/** Reads a positive dimension on the 0..100 recipe grid. */
function gridSize(value: unknown, label: string, path: string): number {
  const number = finiteNumber(value, label, path)
  if (number <= 0 || number > 100) {
    throw new SynthesisError(`${label} must be greater than 0 and at most 100`, path)
  }
  return round(number)
}

/** Reads a colour role. */
function colourRole(value: unknown, label: string, path: string): RecipeColourRole {
  if (typeof value !== 'string' || !RECIPE_ROLES.has(value)) {
    throw new SynthesisError(
      `${label} must be one of primary, secondary, accent, highlight, background, none`,
      path
    )
  }
  return value as RecipeColourRole
}

/** Reads an optional array field, rejecting non-arrays. */
function optionalArray(value: unknown, label: string, path: string): unknown[] {
  if (value === undefined || value === null) {
    return []
  }
  if (!Array.isArray(value)) {
    throw new SynthesisError(`${label} must be an array`, path)
  }
  return value
}

/** Reads optional list of strings with deduplication and bounds. */
function stringList(
  value: unknown,
  label: string,
  path: string,
  limit: number,
  lower = false
): string[] {
  if (!Array.isArray(value)) {
    throw new SynthesisError(`${label} must be an array of strings`, path)
  }
  const output: string[] = []
  const seen = new Set<string>()
  for (const [index, entry] of value.entries()) {
    if (typeof entry !== 'string') {
      throw new SynthesisError(`${label} entries must be strings`, `${path}[${index}]`)
    }
    const text = entry.trim()
    if (text === '') {
      continue
    }
    const normalised = lower ? text.toLowerCase() : text
    if (seen.has(normalised.toLowerCase())) {
      continue
    }
    seen.add(normalised.toLowerCase())
    output.push(normalised)
    if (output.length >= limit) {
      break
    }
  }
  return output
}

/** Reads a polygon point list. */
function polygonPoints(value: unknown, path: string): [number, number][] {
  if (!Array.isArray(value) || value.length < 3 || value.length > MAX_POINTS) {
    throw new SynthesisError(`points must contain 3 to ${MAX_POINTS} [x, y] pairs`, path)
  }
  const points: [number, number][] = []
  for (const [index, point] of value.entries()) {
    if (!Array.isArray(point) || point.length !== 2) {
      throw new SynthesisError('point must be an [x, y] pair', `${path}[${index}]`)
    }
    points.push([
      gridCoordinate(point[0], 'x coordinate', `${path}[${index}][0]`),
      gridCoordinate(point[1], 'y coordinate', `${path}[${index}][1]`),
    ])
  }
  return points
}

/** Reads shared paint fields. */
function paintFields(input: Record<string, unknown>, path: string): RecipeShapeBase {
  const paint: RecipeShapeBase = {}
  if (input['fill'] === undefined) {
    paint.fill = 'primary'
  } else {
    paint.fill = colourRole(input['fill'], 'fill', `${path}.fill`)
  }
  if (input['stroke'] !== undefined) {
    paint.stroke = colourRole(input['stroke'], 'stroke', `${path}.stroke`)
  }
  if (input['strokeWidth'] !== undefined) {
    const width = finiteNumber(input['strokeWidth'], 'strokeWidth', `${path}.strokeWidth`)
    if (width < 0 || width > 20) {
      throw new SynthesisError('strokeWidth must be between 0 and 20', `${path}.strokeWidth`)
    }
    paint.strokeWidth = round(width)
  }
  if (input['opacity'] !== undefined) {
    const opacity = finiteNumber(input['opacity'], 'opacity', `${path}.opacity`)
    if (opacity < 0 || opacity > 1) {
      throw new SynthesisError('opacity must be between 0 and 1', `${path}.opacity`)
    }
    paint.opacity = round(opacity)
  }
  return paint
}

/** Reads one recipe shape. */
function normaliseShape(input: unknown, path: string): RecipeShape {
  if (!isRecord(input)) {
    throw new SynthesisError('shape must be an object', path)
  }
  const { type } = input
  const paint = paintFields(input, path)
  switch (type) {
    case 'polygon':
      return { type: 'polygon', points: polygonPoints(input['points'], `${path}.points`), ...paint }
    case 'circle':
      return {
        type: 'circle',
        cx: gridCoordinate(input['cx'], 'cx', `${path}.cx`),
        cy: gridCoordinate(input['cy'], 'cy', `${path}.cy`),
        r: gridSize(input['r'], 'r', `${path}.r`),
        ...paint,
      }
    case 'ellipse':
      return {
        type: 'ellipse',
        cx: gridCoordinate(input['cx'], 'cx', `${path}.cx`),
        cy: gridCoordinate(input['cy'], 'cy', `${path}.cy`),
        rx: gridSize(input['rx'], 'rx', `${path}.rx`),
        ry: gridSize(input['ry'], 'ry', `${path}.ry`),
        ...paint,
      }
    case 'rect':
      return {
        type: 'rect',
        x: gridCoordinate(input['x'], 'x', `${path}.x`),
        y: gridCoordinate(input['y'], 'y', `${path}.y`),
        width: gridSize(input['width'], 'width', `${path}.width`),
        height: gridSize(input['height'], 'height', `${path}.height`),
        ...(input['rx'] === undefined
          ? {}
          : { rx: gridCoordinate(input['rx'], 'rx', `${path}.rx`) }),
        ...paint,
      }
    default:
      throw new SynthesisError('type must be polygon, circle, ellipse or rect', `${path}.type`)
  }
}

/** Reads one recipe variant. */
function normaliseVariant(input: unknown, index: number, path: string): RecipeVariant {
  if (!isRecord(input)) {
    throw new SynthesisError('variant must be an object', path)
  }
  const id = optionalString(input['id'], 'variant id', `${path}.id`) ?? `variant-${index + 1}`
  if (!ID_PATTERN.test(id)) {
    throw new SynthesisError('variant id must be kebab-case', `${path}.id`)
  }
  const title =
    optionalString(input['title'], 'variant title', `${path}.title`) ?? `Variant ${index + 1}`
  if (!Array.isArray(input['shapes']) || input['shapes'].length === 0) {
    throw new SynthesisError('variant needs at least one shape', `${path}.shapes`)
  }
  if (input['shapes'].length > MAX_SHAPES) {
    throw new SynthesisError(`variant may have at most ${MAX_SHAPES} shapes`, `${path}.shapes`)
  }
  const shapes = input['shapes'].map((shape, shapeIndex) =>
    normaliseShape(shape, `${path}.shapes[${shapeIndex}]`)
  )
  return { id, title, shapes }
}

/**
 * Validates and copies an untrusted recipe candidate from model output or a cache file.
 *
 * @param input - Raw decoded JSON.
 * @param defaults - Caller-supplied identity, alias and palette defaults.
 * @returns A normalised recipe.
 * @throws {SynthesisError} When any field is invalid.
 */
export function normaliseRecipeCandidate(
  input: unknown,
  defaults: RecipeCandidateDefaults = {}
): SymbolRecipe {
  if (!isRecord(input)) {
    throw new SynthesisError('recipe must be a JSON object')
  }
  const id =
    optionalString(input['id'], 'recipe id', 'id') ??
    (defaults.id === undefined ? undefined : defaults.id.trim())
  if (id === undefined || id === '') {
    throw new SynthesisError('recipe needs an id', 'id')
  }
  if (!ID_PATTERN.test(id)) {
    throw new SynthesisError('recipe id must be kebab-case', 'id')
  }
  const title =
    optionalString(input['title'], 'recipe title', 'title') ??
    (defaults.title === undefined ? undefined : defaults.title.trim()) ??
    id
  if (title.length > 80) {
    throw new SynthesisError('recipe title must be at most 80 characters', 'title')
  }
  const inputAliases = optionalArray(input['aliases'], 'aliases', 'aliases')
  const aliases = stringList(
    [...(defaults.aliases ?? []), ...inputAliases],
    'aliases',
    'aliases',
    MAX_ALIASES
  )
  if (aliases.length === 0) {
    throw new SynthesisError('recipe needs at least one alias', 'aliases')
  }
  const inputTags = optionalArray(input['tags'], 'tags', 'tags')
  const tags = stringList([...(defaults.tags ?? []), ...inputTags], 'tags', 'tags', MAX_TAGS, true)
  const inputPalettes = optionalArray(input['paletteIds'], 'paletteIds', 'paletteIds')
  const rawPaletteIds = inputPalettes.length > 0 ? inputPalettes : (defaults.paletteIds ?? [])
  const paletteIds = stringList(rawPaletteIds, 'paletteIds', 'paletteIds', 8)
  if (paletteIds.length === 0) {
    throw new SynthesisError('recipe needs at least one paletteId', 'paletteIds')
  }
  for (const [index, paletteId] of paletteIds.entries()) {
    if (!PALETTES.some(palette => palette.id === paletteId)) {
      throw new SynthesisError(`unknown palette "${paletteId}"`, `paletteIds[${index}]`)
    }
  }
  if (!Array.isArray(input['variants']) || input['variants'].length === 0) {
    throw new SynthesisError('recipe needs at least one variant', 'variants')
  }
  if (input['variants'].length > MAX_VARIANTS) {
    throw new SynthesisError(`recipe may have at most ${MAX_VARIANTS} variants`, 'variants')
  }
  const variants = input['variants'].map((variant, index) =>
    normaliseVariant(variant, index, `variants[${index}]`)
  )
  const variantIds = new Set<string>()
  for (const [index, variant] of variants.entries()) {
    if (variantIds.has(variant.id)) {
      throw new SynthesisError(`duplicate variant id "${variant.id}"`, `variants[${index}].id`)
    }
    variantIds.add(variant.id)
  }
  return { id, title, aliases, tags, paletteIds, variants }
}

/**
 * Extracts and parses one recipe JSON object from a model response.
 *
 * @param text - Raw assistant message.
 * @param defaults - Caller-supplied defaults.
 * @returns The validated recipe.
 * @throws {SynthesisError} When the response holds no valid recipe JSON.
 */
export function parseRecipeCandidateResponse(
  text: string,
  defaults: RecipeCandidateDefaults = {}
): SymbolRecipe {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  let body = fenced?.[1] ?? text
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start === -1 || end <= start) {
    throw new SynthesisError('response did not contain a JSON object')
  }
  body = body.slice(start, end + 1)
  let parsed: unknown
  try {
    parsed = JSON.parse(body) as unknown
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new SynthesisError(`response was not valid JSON: ${message}`)
  }
  return normaliseRecipeCandidate(parsed, defaults)
}

/**
 * Validates a cached recipe library document.
 *
 * Accepts `{ version?: 1, recipes: SymbolRecipe[] }` or a bare recipe array.
 *
 * @param input - Parsed JSON from a cache file.
 * @returns Validated recipes in order.
 * @throws {SynthesisError} When the document or any recipe is invalid.
 */
export function normaliseRecipeLibrary(input: unknown): SymbolRecipe[] {
  let raw: unknown[]
  if (Array.isArray(input)) {
    raw = input
  } else if (isRecord(input)) {
    const { version, recipes } = input
    if (version !== undefined && version !== 1) {
      throw new SynthesisError('cache version must be 1', 'version')
    }
    if (!Array.isArray(recipes)) {
      throw new SynthesisError('cache needs a recipes array', 'recipes')
    }
    raw = recipes
  } else {
    throw new SynthesisError('recipe cache must be an object or array')
  }
  if (raw.length > 64) {
    throw new SynthesisError('recipe cache may hold at most 64 recipes', 'recipes')
  }
  const seen = new Set<string>()
  const recipes: SymbolRecipe[] = []
  for (const [index, entry] of raw.entries()) {
    const recipe = normaliseRecipeCandidate(entry)
    if (seen.has(recipe.id)) {
      throw new SynthesisError(`duplicate recipe id "${recipe.id}"`, `recipes[${index}].id`)
    }
    seen.add(recipe.id)
    recipes.push(recipe)
  }
  return recipes
}

/** Maps one recipe shape into a scene element on the 512-unit preview canvas. */
function sceneShape(shape: RecipeShape): SceneElementSpec {
  const common: Record<string, unknown> = { fill: shape.fill ?? 'primary' }
  if (shape.stroke !== undefined && shape.stroke !== 'none') {
    common['stroke'] = shape.stroke
    if (shape.strokeWidth !== undefined) {
      common['strokeWidth'] = round(shape.strokeWidth * GRID_SCALE)
    }
  }
  if (shape.opacity !== undefined) {
    common['opacity'] = shape.opacity
  }
  const x = sceneCoordinate
  switch (shape.type) {
    case 'polygon':
      return {
        type: 'polygon',
        points: shape.points.map(([px, py]) => [x(px), x(py)]),
        ...common,
      } as SceneElementSpec
    case 'circle':
      return {
        type: 'circle',
        cx: x(shape.cx),
        cy: x(shape.cy),
        r: x(shape.r),
        ...common,
      } as SceneElementSpec
    case 'ellipse':
      return {
        type: 'ellipse',
        cx: x(shape.cx),
        cy: x(shape.cy),
        rx: x(shape.rx),
        ry: x(shape.ry),
        ...common,
      } as SceneElementSpec
    case 'rect':
      return {
        type: 'rect',
        x: x(shape.x),
        y: x(shape.y),
        width: x(shape.width),
        height: x(shape.height),
        ...(shape.rx === undefined ? {} : { rx: x(shape.rx) }),
        ...common,
      } as SceneElementSpec
  }
}

/**
 * Converts one recipe variant into a scene document for QA and preview.
 *
 * @param recipe - The recipe.
 * @param variantId - Variant id; defaults to the first variant.
 * @param paletteId - Palette override; defaults to the recipe's first palette.
 * @returns A scene specification on a 512×512 canvas.
 * @throws {SynthesisError} When the variant or palette is unknown.
 */
export function recipeVariantScene(
  recipe: SymbolRecipe,
  variantId?: string,
  paletteId?: string
): LogoSceneSpec {
  const variant =
    variantId === undefined
      ? recipe.variants[0]
      : recipe.variants.find(entry => entry.id === variantId)
  if (variant === undefined) {
    throw new SynthesisError(`unknown recipe variant "${variantId ?? ''}"`)
  }
  const palette = paletteId ?? recipe.paletteIds[0] ?? ''
  if (findPalette(palette) === undefined) {
    throw new SynthesisError(`unknown palette "${palette}"`)
  }
  return {
    version: 1,
    title: `${recipe.title} — ${variant.title}`,
    size: SCENE_SIZE,
    palette,
    background: null,
    elements: variant.shapes.map(shape => sceneShape(shape)),
  }
}

/**
 * Renders one recipe variant to a flat SVG preview through the scene renderer.
 *
 * @param recipe - The recipe.
 * @param variantId - Variant id; defaults to the first variant.
 * @param paletteId - Palette override; defaults to the recipe's first palette.
 * @returns The SVG document.
 */
export function renderRecipePreviewSvg(
  recipe: SymbolRecipe,
  variantId?: string,
  paletteId?: string
): string {
  return renderScene(recipeVariantScene(recipe, variantId, paletteId))
}

/**
 * Runs deterministic geometry and critique checks over every variant of a candidate recipe.
 *
 * @param recipe - The candidate recipe.
 * @returns The review with per-variant feedback and an aggregate score.
 */
export function reviewRecipeCandidate(recipe: SymbolRecipe): RecipeReview {
  const paletteId =
    recipe.paletteIds.find(id => findPalette(id) !== undefined) ?? PALETTES[0]?.id ?? ''
  const variants: RecipeVariantReview[] = []
  const feedback: string[] = []
  for (const variant of recipe.variants) {
    const shapeCount = variant.shapes.length
    const scene = recipeVariantScene(recipe, variant.id, paletteId)
    let critique
    try {
      critique = critiqueScene(scene)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const review: RecipeVariantReview = {
        variantId: variant.id,
        ok: false,
        score: 0,
        coverage: 0,
        balanced: false,
        shapes: shapeCount,
        issues: [{ code: 'invalid-scene', severity: 'error', message }],
        feedback: [`variant "${variant.id}" could not be validated: ${message}`],
      }
      variants.push(review)
      feedback.push(...review.feedback)
      continue
    }
    const { lint, measure, coverage } = critique
    const { offset } = measure
    const tolerance = SCENE_SIZE * 0.045
    const balanced = Math.abs(offset.x) <= tolerance && Math.abs(offset.y) <= tolerance
    const hardIssues = lint.issues.filter(
      issue =>
        issue.severity === 'error' ||
        issue.code === 'outside-canvas' ||
        issue.code === 'ink-outside-canvas' ||
        issue.code === 'degenerate-element' ||
        issue.code === 'empty-scene'
    )
    const issues = lint.issues.map(issue => ({
      code: issue.code,
      severity: issue.severity,
      message: issue.message,
      ...(issue.path === undefined ? {} : { path: issue.path }),
    }))
    const variantFeedback: string[] = []
    if (shapeCount < 3) {
      variantFeedback.push(
        `variant "${variant.id}" has only ${shapeCount} shape(s); use at least 3 shapes to make a recognisable mark`
      )
    }
    if (coverage < 0.1 || coverage > 0.9) {
      variantFeedback.push(
        `variant "${variant.id}" ink covers ${Math.round(coverage * 1000) / 10}% of the canvas; keep coverage between 10% and 90%`
      )
    }
    if (!balanced) {
      variantFeedback.push(
        `variant "${variant.id}" ink is off centre by (${round(offset.x)}, ${round(offset.y)}) units; centre it around (50, 50) on the 0..100 grid`
      )
    }
    for (const issue of hardIssues) {
      variantFeedback.push(`variant "${variant.id}" ${issue.code}: ${issue.message}`)
    }
    const warningCount = lint.issues.filter(issue => issue.severity === 'warning').length
    const errorCount = lint.issues.filter(issue => issue.severity === 'error').length
    const ok =
      shapeCount >= 3 && hardIssues.length === 0 && balanced && coverage >= 0.1 && coverage <= 0.9
    const score = clamp(
      Math.round(
        100 -
          errorCount * 30 -
          warningCount * 8 -
          (balanced ? 0 : 15) -
          Math.abs(coverage - 0.55) * 35 -
          (shapeCount < 3 ? 20 : 0)
      ),
      0,
      100
    )
    variants.push({
      variantId: variant.id,
      ok,
      score,
      coverage,
      balanced,
      shapes: shapeCount,
      issues,
      feedback: variantFeedback,
    })
    feedback.push(...variantFeedback)
  }
  const average =
    variants.length === 0
      ? 0
      : Math.round(variants.reduce((sum, variant) => sum + variant.score, 0) / variants.length)
  return {
    ok: variants.length > 0 && variants.every(variant => variant.ok),
    score: average,
    variants,
    feedback,
  }
}
