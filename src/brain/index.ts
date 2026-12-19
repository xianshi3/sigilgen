/**
 * Loads and validates the curated JSON brain.
 *
 * The brain is the design surface of the project: palettes, fonts, icons and mood rules that turn a
 * brand name into specific, explainable choices. It is bundled into the JavaScript at build time, so
 * loading costs nothing at runtime and works identically in Node, browsers and workers.
 *
 * Validation is deliberately strict. A dangling reference in a mood rule or a malformed colour is a
 * content bug that should fail loudly in development rather than silently produce a broken logo.
 */

import iconsData from './icons.json'
import colorsData from './colors.json'
import fontsData from './fonts.json'
import cjkCharactersData from './cjk-characters.json'
import conceptsData from './concepts.json'
import moodsData from './moods.json'
import palettesData from './palettes.json'
import recipesData from './recipes.json'
import {
  ENGINE_NAMES,
  type Brain,
  type FontCategory,
  type FontEntry,
  type IconEntry,
  type MoodRule,
  type PaletteEntry,
  type RecipeShape,
  type SymbolConcept,
  type SymbolRecipe,
} from '../types'
import { isSafePathData } from '../path'

/** Accepted colour literals: `#rgb`, `#rrggbb`, `#rrggbbaa`. */
const HEX_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Accepted ids and keys. */
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Every engine id, used to reject mood weights for unknown engines.
 *
 * Derived from the engine list rather than written out a second time. It used to be a literal copy here,
 * and adding an engine made every mood that named it fail integrity at import time — the copy is only
 * ever correct until the next engine.
 */
const ENGINE_IDS: ReadonlySet<string> = new Set(ENGINE_NAMES)

/**
 * Finds ids that appear more than once.
 *
 * @param ids - Candidate ids in declaration order.
 * @returns The repeated ids, sorted. Empty when every id is unique.
 */
function duplicateIds(ids: readonly string[]): string[] {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) {
      repeated.add(id)
    }
    seen.add(id)
  }
  return [...repeated].toSorted()
}

/**
 * Throws when the brain is internally inconsistent.
 *
 * @param brain - The assembled brain.
 * @throws {Error} On the first inconsistency found.
 */
function assertIntegrity(brain: Brain): void {
  const paletteIds = new Set(brain.palettes.map(entry => entry.id))
  const fontIds = new Set(brain.fonts.map(entry => entry.id))
  const iconKeys = new Set(brain.icons.map(entry => entry.key))

  const dupePalettes = duplicateIds(brain.palettes.map(entry => entry.id))
  if (dupePalettes.length > 0) {
    throw new Error(`duplicate palette ids: ${dupePalettes.join(', ')}`)
  }
  const dupeFonts = duplicateIds(brain.fonts.map(entry => entry.id))
  if (dupeFonts.length > 0) {
    throw new Error(`duplicate font ids: ${dupeFonts.join(', ')}`)
  }
  const dupeIcons = duplicateIds(brain.icons.map(entry => entry.key))
  if (dupeIcons.length > 0) {
    throw new Error(`duplicate icon keys: ${dupeIcons.join(', ')}`)
  }
  const dupeMoods = duplicateIds(brain.moods.map(entry => entry.id))
  if (dupeMoods.length > 0) {
    throw new Error(`duplicate mood ids: ${dupeMoods.join(', ')}`)
  }

  for (const font of brain.fonts) {
    for (const letter of Object.keys(font.glyphs).toSorted()) {
      const d = font.glyphs[letter]
      if (typeof d !== 'string' || d === '' || !isSafePathData(d)) {
        throw new Error(`font ${font.id}: glyph ${letter} has invalid path data`)
      }
    }
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:-/+&%#()') {
      if (font.glyphs[letter] === undefined) {
        throw new Error(`font ${font.id}: missing glyph ${JSON.stringify(letter)}`)
      }
    }
    for (const [pair, adjust] of Object.entries(font.kerning ?? {})) {
      if ([...pair].length !== 2 || !Number.isFinite(adjust)) {
        throw new Error(`font ${font.id}: malformed kerning pair ${JSON.stringify(pair)}`)
      }
    }
  }

  for (const icon of brain.icons) {
    if (typeof icon.path !== 'string' || icon.path === '') {
      throw new Error(`icon ${icon.key}: empty path`)
    }
  }

  assertRecipes(brain.recipes, paletteIds)
  assertConcepts(
    brain.concepts,
    paletteIds,
    iconKeys,
    new Set(brain.recipes.map(recipe => recipe.id))
  )
  for (const mood of brain.moods) {
    for (const id of mood.paletteIds) {
      if (!paletteIds.has(id)) {
        throw new Error(`mood ${mood.id}: unknown palette "${id}"`)
      }
    }
    for (const id of mood.fontIds) {
      if (!fontIds.has(id)) {
        throw new Error(`mood ${mood.id}: unknown font "${id}"`)
      }
    }
    for (const key of mood.iconKeys) {
      if (!iconKeys.has(key)) {
        throw new Error(`mood ${mood.id}: unknown icon "${key}"`)
      }
    }
    for (const engine of Object.keys(mood.engineWeights)) {
      if (!ENGINE_IDS.has(engine)) {
        throw new Error(`mood ${mood.id}: unknown engine "${engine}"`)
      }
    }
  }
}

/**
 * Normalises a colour literal to lowercase `#rrggbb`.
 *
 * @param value - The literal to normalise.
 * @returns The normalised colour, or `null` when the input was invalid.
 */
function normaliseColour(value: string): string | null {
  const lowered = value.trim().toLowerCase()
  if (lowered === 'transparent' || lowered === 'none') {
    return null
  }
  if (!HEX_PATTERN.test(lowered)) {
    return null
  }
  if (lowered.length === 4) {
    return `#${lowered[1]}${lowered[1]}${lowered[2]}${lowered[2]}${lowered[3]}${lowered[3]}`
  }
  return lowered.slice(0, 7)
}

/**
 * The colour name table used to resolve `--palette "#2B1B12,cream,rust"`.
 */
export const COLOR_NAMES: Readonly<Record<string, string | null>> = Object.freeze(
  Object.fromEntries(
    Object.entries(colorsData.colors).map(([name, value]) => [name, normaliseColour(value ?? '')])
  )
)

/** Every curated palette. */
export const PALETTES: readonly PaletteEntry[] = palettesData.palettes.map(entry => ({
  id: entry.id,
  primary: normaliseColour(entry.primary) ?? entry.primary,
  secondary: normaliseColour(entry.secondary) ?? entry.secondary,
  accent: normaliseColour(entry.accent) ?? entry.accent,
  highlight:
    entry.highlight === undefined
      ? undefined
      : (normaliseColour(entry.highlight) ?? entry.highlight),
  background: entry.background === null ? null : normaliseColour(entry.background),
  tags: [...entry.tags],
}))

/** Every curated typeface. */
export const FONTS: readonly FontEntry[] = fontsData.fonts.map(entry => ({
  id: entry.id,
  family: entry.family,
  category: entry.category as FontCategory,
  weight: entry.weight,
  letterSpacing: entry.letterSpacing,
  glyphs: { ...entry.glyphs },
  metrics: {
    capHeight: entry.metrics.capHeight,
    xHeight: entry.metrics.xHeight,
    ascender: entry.metrics.ascender,
    descender: entry.metrics.descender,
    advance: { ...entry.metrics.advance },
  },
  kerning: Object.fromEntries(
    Object.entries(entry.kerning ?? {}).filter(
      (pair): pair is [string, number] => pair[1] !== undefined
    )
  ),
  tags: [...entry.tags],
}))

/**
 * Ids of the curated CJK weights.
 *
 * Declared statically so validation can recognise a Chinese typeface id before the large outline
 * data has been loaded. The outlines themselves are loaded only when a caller asks for them with
 * {@link loadCjkFonts}.
 */
export const CJK_FONT_IDS = [
  'noto-sans-sc-regular',
  'noto-sans-sc-medium',
  'noto-sans-sc-bold',
] as const

/** Catalogue metadata for the curated CJK weights, available before their outlines are loaded. */
export const CJK_FONT_INFO: readonly {
  id: string
  family: string
  category: FontCategory
  weight: number
  tags: string[]
}[] = [
  {
    id: 'noto-sans-sc-regular',
    family: 'Noto Sans SC',
    category: 'humanist-sans',
    weight: 400,
    tags: ['chinese', 'cjk', 'simplified', 'han'],
  },
  {
    id: 'noto-sans-sc-medium',
    family: 'Noto Sans SC',
    category: 'humanist-sans',
    weight: 500,
    tags: ['chinese', 'cjk', 'simplified', 'han'],
  },
  {
    id: 'noto-sans-sc-bold',
    family: 'Noto Sans SC',
    category: 'humanist-sans',
    weight: 700,
    tags: ['chinese', 'cjk', 'simplified', 'han'],
  },
]

/** Shape of one raw CJK font entry in `cjk.json`. */
interface RawCjkFont {
  id: string
  family: string
  category: string
  weight: number
  letterSpacing: number
  glyphs: Record<string, string>
  metrics: {
    capHeight: number
    xHeight: number
    ascender: number
    descender: number
    advance: Record<string, number>
  }
  kerning?: Record<string, number>
  tags: string[]
}

/** Loaded CJK weights, keyed by id; empty before any weight has been requested. */
const cjkFonts = new Map<string, FontEntry>()

/** In-flight loads per weight, so two concurrent callers share one import. */
const cjkLoads = new Map<string, Promise<FontEntry>>()

/** Dynamic imports for each curated weight, so bundlers emit one lazy chunk per weight. */
const CJK_LOADERS: Readonly<Record<(typeof CJK_FONT_IDS)[number], () => Promise<unknown>>> = {
  'noto-sans-sc-regular': () => import('./cjk-regular.json'),
  'noto-sans-sc-medium': () => import('./cjk-medium.json'),
  'noto-sans-sc-bold': () => import('./cjk-bold.json'),
}

/**
 * Parses and validates one raw CJK font entry.
 *
 * @param entry - Raw entry from the JSON data file.
 * @returns The runtime font entry.
 * @throws {Error} When a glyph has invalid path data or a required character is missing.
 */
function loadCjkEntry(entry: RawCjkFont): FontEntry {
  const font: FontEntry = {
    id: entry.id,
    family: entry.family,
    category: entry.category as FontCategory,
    weight: entry.weight,
    letterSpacing: entry.letterSpacing,
    glyphs: { ...entry.glyphs },
    metrics: {
      capHeight: entry.metrics.capHeight,
      xHeight: entry.metrics.xHeight,
      ascender: entry.metrics.ascender,
      descender: entry.metrics.descender,
      advance: { ...entry.metrics.advance },
    },
    kerning: { ...entry.kerning },
    tags: [...entry.tags],
  }
  for (const [letter, d] of Object.entries(font.glyphs)) {
    if (typeof d !== 'string' || d === '' || !isSafePathData(d)) {
      throw new Error(`font ${font.id}: glyph ${JSON.stringify(letter)} has invalid path data`)
    }
  }
  for (const letter of [
    ...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:-/+&%#()',
    ...cjkCharactersData.characters,
  ]) {
    if (font.glyphs[letter] === undefined) {
      throw new Error(`font ${font.id}: missing glyph ${JSON.stringify(letter)}`)
    }
  }
  return font
}

/**
 * Loads one curated CJK weight on demand.
 *
 * Each weight lives in its own lazy JSON chunk, so a Chinese run that asks for a single weight fetches
 * only that weight. Use {@link loadCjkFonts} when all three weights are needed (the default for
 * callers that let the generator pick a weight from the request).
 *
 * @param id - A curated CJK font id from {@link CJK_FONT_IDS}.
 * @returns The loaded weight.
 * @throws {Error} When the id is not a curated CJK weight.
 */
export async function loadCjkFont(id: string): Promise<FontEntry> {
  if (!isCjkFontId(id)) {
    throw new Error(`unknown CJK font "${id}"; expected one of ${CJK_FONT_IDS.join(', ')}`)
  }
  const cached = cjkFonts.get(id)
  if (cached !== undefined) {
    return cached
  }
  const key = id as (typeof CJK_FONT_IDS)[number]
  let pending = cjkLoads.get(key)
  if (pending === undefined) {
    pending = CJK_LOADERS[key]().then(module => {
      const data = module as { default?: { fonts?: RawCjkFont[] }; fonts?: RawCjkFont[] }
      const [raw] = data.default?.fonts ?? data.fonts ?? []
      if (raw === undefined || raw.id !== id) {
        throw new Error(`CJK data for "${id}" is missing or mislabelled`)
      }
      const loaded = loadCjkEntry(raw)
      cjkFonts.set(id, loaded)
      return loaded
    })
    pending = pending.catch(error => {
      cjkLoads.delete(key)
      throw error
    })
    cjkLoads.set(key, pending)
  }
  return pending
}

/**
 * Reports whether an id names a curated CJK weight.
 *
 * @param id - Font id to test.
 * @returns `true` for one of the three Noto Sans SC weights.
 */
export function isCjkFontId(id: string): boolean {
  return (CJK_FONT_IDS as readonly string[]).includes(id)
}

/**
 * Reports whether an id names a font the brain can supply, loaded or not.
 *
 * @param id - Font id to test.
 * @returns `true` when the id is a Latin family or a known CJK weight.
 */
export function isKnownFontId(id: string): boolean {
  return findFont(id) !== undefined || isCjkFontId(id)
}

/**
 * Loads curated CJK outlines on demand.
 *
 * Each Noto Sans SC weight carries the 512 curated Han characters plus the Latin and punctuation set
 * in its own lazy chunk. Without arguments all three weights are loaded; pass explicit ids to fetch
 * only those weights. Callers that render synchronously and know they need Chinese text should await
 * this before calling `generateLogos` or `renderScene`.
 *
 * @param ids - Curated CJK font ids to load. Defaults to all three weights.
 * @returns The loaded weights in canonical order.
 */
export async function loadCjkFonts(
  ids: readonly string[] = CJK_FONT_IDS
): Promise<readonly FontEntry[]> {
  for (const id of ids) {
    if (!isCjkFontId(id)) {
      throw new Error(`unknown CJK font "${id}"; expected one of ${CJK_FONT_IDS.join(', ')}`)
    }
  }
  await Promise.all(ids.map(id => loadCjkFont(id)))
  const loaded: FontEntry[] = []
  for (const id of CJK_FONT_IDS) {
    const font = cjkFonts.get(id)
    if (font !== undefined) {
      loaded.push(font)
    }
  }
  return loaded
}

/**
 * Every typeface currently available, Latin plus any CJK weights already loaded.
 *
 * @returns The fonts in brain order.
 */
export function allFonts(): readonly FontEntry[] {
  const loaded: FontEntry[] = []
  for (const id of CJK_FONT_IDS) {
    const font = cjkFonts.get(id)
    if (font !== undefined) {
      loaded.push(font)
    }
  }
  return loaded.length === 0 ? FONTS : [...FONTS, ...loaded]
}

/**
 * Picks the loaded CJK weight closest to a nominal weight.
 *
 * @param weight - Desired weight on the 100–900 scale.
 * @returns The closest loaded CJK weight, or `undefined` when no weight has been loaded.
 */
export function findCjkFont(weight = 400): FontEntry | undefined {
  let best: FontEntry | undefined
  for (const id of CJK_FONT_IDS) {
    const font = cjkFonts.get(id)
    if (font === undefined) {
      continue
    }
    if (best === undefined || Math.abs(font.weight - weight) < Math.abs(best.weight - weight)) {
      best = font
    }
  }
  return best
}

/** Every curated pictogram. */
export const ICONS: readonly IconEntry[] = iconsData.icons.map(entry => ({
  key: entry.key,
  path: entry.path,
  viewBox: entry.viewBox,
  category: entry.category,
  tags: [...entry.tags],
}))

/**
 * Copies one recipe shape and defuses the coordinate tuples.
 *
 * @param shape - The shape to copy.
 * @returns A detached copy.
 */
function copyRecipeShape(shape: RecipeShape): RecipeShape {
  if (shape.type === 'polygon') {
    return {
      ...shape,
      points: shape.points.map(([x, y]) => [x, y] as [number, number]),
    }
  }
  return { ...shape }
}

/**
 * Returns every numeric coordinate a recipe shape declares.
 *
 * @param shape - The shape to inspect.
 * @returns Its finite-precision coordinates in a flat list.
 */
function shapeCoordinates(shape: RecipeShape): number[] {
  switch (shape.type) {
    case 'polygon':
      return shape.points.flat()
    case 'circle':
      return [shape.cx, shape.cy, shape.r]
    case 'ellipse':
      return [shape.cx, shape.cy, shape.rx, shape.ry]
    case 'rect':
      return [shape.x, shape.y, shape.width, shape.height, shape.rx ?? 0]
  }
}

/** Every curated symbol recipe. */
export const RECIPES: readonly SymbolRecipe[] = (
  recipesData.recipes as unknown as SymbolRecipe[]
).map(recipe => ({
  id: recipe.id,
  title: recipe.title,
  aliases: [...recipe.aliases],
  tags: [...recipe.tags],
  paletteIds: [...recipe.paletteIds],
  variants: recipe.variants.map(variant => ({
    id: variant.id,
    title: variant.title,
    shapes: variant.shapes.map(shape => copyRecipeShape(shape)),
  })),
}))

/** Allowed colour-role names in recipe shapes. */
const RECIPE_ROLES: ReadonlySet<string> = new Set([
  'primary',
  'secondary',
  'accent',
  'highlight',
  'background',
  'none',
])

/**
 * Looks up a symbol recipe by id.
 *
 * @param id - Recipe id.
 * @returns The recipe, or `undefined` when unknown.
 */
export function findRecipe(id: string): SymbolRecipe | undefined {
  return RECIPES.find(entry => entry.id === id)
}

/**
 * Throws when the recipe data is internally inconsistent.
 *
 * @param recipes - Recipes to validate.
 * @param paletteIds - Known palette ids.
 */
function assertRecipes(recipes: readonly SymbolRecipe[], paletteIds: ReadonlySet<string>): void {
  const dupeRecipes = duplicateIds(recipes.map(entry => entry.id))
  if (dupeRecipes.length > 0) {
    throw new Error(`duplicate recipe ids: ${dupeRecipes.join(', ')}`)
  }
  for (const recipe of recipes) {
    if (recipe.aliases.length === 0 || recipe.variants.length === 0) {
      throw new Error(`recipe ${recipe.id}: needs aliases and at least one variant`)
    }
    for (const paletteId of recipe.paletteIds) {
      if (!paletteIds.has(paletteId)) {
        throw new Error(`recipe ${recipe.id}: unknown palette "${paletteId}"`)
      }
    }
    const dupeVariants = duplicateIds(recipe.variants.map(variant => variant.id))
    if (dupeVariants.length > 0) {
      throw new Error(`recipe ${recipe.id}: duplicate variants ${dupeVariants.join(', ')}`)
    }
    for (const variant of recipe.variants) {
      if (variant.shapes.length === 0) {
        throw new Error(`recipe ${recipe.id}/${variant.id}: no shapes`)
      }
      for (const shape of variant.shapes) {
        for (const role of [shape.fill, shape.stroke]) {
          if (role !== undefined && !RECIPE_ROLES.has(role)) {
            throw new Error(`recipe ${recipe.id}/${variant.id}: unknown colour role "${role}"`)
          }
        }
        const values = shapeCoordinates(shape)
        if (values.some(value => !Number.isFinite(value))) {
          throw new Error(`recipe ${recipe.id}/${variant.id}: shape has a non-finite coordinate`)
        }
      }
    }
  }
}

/**
 * Concepts backed by a brain pictogram, authored in `concepts.json`.
 *
 * These are the semantic surface over the local vector library: each entry gives bilingual aliases
 * and palette hints for one pictogram key.
 */
export const ICON_CONCEPTS: readonly SymbolConcept[] = conceptsData.concepts.map(entry => ({
  id: entry.id,
  title: entry.title,
  aliases: [...entry.aliases],
  tags: [...entry.tags],
  paletteIds: [...entry.paletteIds],
  iconKey: entry.iconKey,
  recipeId: null,
}))

/**
 * Every semantic concept: recipe-backed geometry first, then icon-backed concepts.
 *
 * Both kinds share one shape so matching, palette preference and notes do not care which renderer
 * ultimately draws the mark.
 */
export const CONCEPTS: readonly SymbolConcept[] = [
  ...RECIPES.map(recipe => ({
    id: recipe.id,
    title: recipe.title,
    aliases: [...recipe.aliases],
    tags: [...recipe.tags],
    paletteIds: [...recipe.paletteIds],
    iconKey: null,
    recipeId: recipe.id,
  })),
  ...ICON_CONCEPTS,
]

/**
 * Throws when the semantic concept catalogue is internally inconsistent.
 *
 * @param concepts - Concepts to validate.
 * @param paletteIds - Known palette ids.
 * @param iconKeys - Known pictogram keys.
 * @param recipeIds - Known recipe ids.
 */
function assertConcepts(
  concepts: readonly SymbolConcept[],
  paletteIds: ReadonlySet<string>,
  iconKeys: ReadonlySet<string>,
  recipeIds: ReadonlySet<string>
): void {
  const duplicates = duplicateIds(concepts.map(entry => entry.id))
  if (duplicates.length > 0) {
    throw new Error(`duplicate concept ids: ${duplicates.join(', ')}`)
  }
  for (const concept of concepts) {
    if (concept.aliases.length === 0) {
      throw new Error(`concept ${concept.id}: needs at least one alias`)
    }
    if (concept.paletteIds.length === 0) {
      throw new Error(`concept ${concept.id}: needs at least one palette`)
    }
    for (const paletteId of concept.paletteIds) {
      if (!paletteIds.has(paletteId)) {
        throw new Error(`concept ${concept.id}: unknown palette "${paletteId}"`)
      }
    }
    const iconKey = typeof concept.iconKey === 'string' && concept.iconKey !== ''
    const recipeId = typeof concept.recipeId === 'string' && concept.recipeId !== ''
    if (iconKey === recipeId) {
      throw new Error(`concept ${concept.id}: needs exactly one iconKey or recipeId`)
    }
    if (iconKey && !iconKeys.has(concept.iconKey as string)) {
      throw new Error(`concept ${concept.id}: unknown icon "${concept.iconKey}"`)
    }
    if (recipeId && !recipeIds.has(concept.recipeId as string)) {
      throw new Error(`concept ${concept.id}: unknown recipe "${concept.recipeId}"`)
    }
  }
}

/** Every curated mood rule. */
export const MOODS: readonly MoodRule[] = moodsData.moods.map(entry => ({
  id: entry.id,
  keywords: [...entry.keywords],
  paletteIds: [...entry.paletteIds],
  fontIds: [...entry.fontIds],
  iconKeys: [...entry.iconKeys],
  engineWeights: { ...entry.engineWeights },
}))

/** The assembled brain. */
export const BRAIN: Brain = {
  palettes: PALETTES as PaletteEntry[],
  fonts: FONTS as FontEntry[],
  icons: ICONS as IconEntry[],
  moods: MOODS as MoodRule[],
  recipes: RECIPES as SymbolRecipe[],
  concepts: CONCEPTS as SymbolConcept[],
}

assertIntegrity(BRAIN)

/**
 * Returns the mood used when no keyword matches anything.
 *
 * @returns The `neutral` mood rule.
 * @throws {Error} When the brain has no `neutral` mood.
 */
export function fallbackMood(): MoodRule {
  const mood = MOODS.find(entry => entry.id === 'neutral')
  if (!mood) {
    throw new Error('brain is missing the required "neutral" mood rule')
  }
  return mood
}

/**
 * Looks up a palette by id.
 *
 * @param id - The palette id.
 * @returns The palette, or `undefined` when no palette matches.
 */
export function findPalette(id: string): PaletteEntry | undefined {
  return PALETTES.find(entry => entry.id === id)
}

/**
 * Looks up a font by id.
 *
 * @param id - The font id.
 * @returns The font, or `undefined` when no font matches.
 */
export function findFont(id: string): FontEntry | undefined {
  const latin = FONTS.find(entry => entry.id === id)
  if (latin !== undefined) {
    return latin
  }
  return cjkFonts.get(id)
}

/**
 * Looks up an icon by key.
 *
 * @param key - The icon key.
 * @returns The icon, or `undefined` when no icon matches.
 */
export function findIcon(key: string): IconEntry | undefined {
  return ICONS.find(entry => entry.key === key)
}

/**
 * Looks up a semantic concept by id.
 *
 * @param id - Concept id.
 * @returns The concept, or `undefined` when unknown.
 */
export function findConcept(id: string): SymbolConcept | undefined {
  return CONCEPTS.find(entry => entry.id === id)
}

/**
 * Reports whether a string looks like a brain id or key.
 *
 * @param value - The string to test.
 * @returns `true` when the value is a valid lowercase kebab-case identifier.
 */
export function isIdLike(value: string): boolean {
  return ID_PATTERN.test(value)
}

export { normaliseColour }
