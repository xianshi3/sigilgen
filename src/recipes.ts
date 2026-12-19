/**
 * Semantic symbol recipes: flat geometry that draws the object a brand names.
 *
 * The mood rules and pictogram catalogue answer "what kind of mark suits this brand". A recipe answers
 * a more literal question: the request says `fox`, so draw a fox. Recipes are authored on a 0..100
 * grid out of flat shapes and painted through palette roles, which keeps them deterministic,
 * scalable and compatible with the flat-SVG contract.
 */

import { RECIPES } from './brain/index'
import { scoreConceptTerm } from './concepts'
import { fmt } from './format'
import { discPath, ellipsePath, polygonPath, roundedRectPath } from './geometry'
import type {
  PaletteEntry,
  RecipeColourRole,
  RecipeShape,
  RecipeVariant,
  SVGElement,
  SymbolRecipe,
} from './types'

/** A recipe matched from the request words. */
export interface RecipeCue {
  /** The recipe that matched. */
  recipe: SymbolRecipe
  /** First request word that produced the match. */
  word: string
  /** Sum of each word's best match score. */
  score: number
}

/** Optional placement for drawing a recipe variant onto a canvas. */
export interface RecipeDrawOptions {
  /** Left edge of the 0..100 artboard in user units. */
  left: number
  /** Top edge of the 0..100 artboard in user units. */
  top: number
  /** Side length of the artboard in user units. */
  box: number
}

/**
 * Finds the symbol recipe most directly named by a set of request words.
 *
 * @param words - Lowercase words from the name, keywords and brief.
 * @returns The best matching recipe and word, or `null` when no recipe applies.
 */
export function findRecipeCue(words: readonly string[]): RecipeCue | null {
  const normalised = words.map(word => word.trim().toLowerCase()).filter(word => word.length > 0)
  if (normalised.length === 0) {
    return null
  }

  let best: RecipeCue | null = null
  for (const recipe of RECIPES) {
    const terms = [recipe.id, ...recipe.aliases]
    let score = 0
    let matchedWord = ''
    for (const word of normalised) {
      let bestForWord = 0
      for (const term of terms) {
        bestForWord = Math.max(bestForWord, scoreConceptTerm(word, term))
      }
      score += bestForWord
      if (bestForWord > 0 && matchedWord === '') {
        matchedWord = word
      }
    }
    if (score === 0) {
      continue
    }
    if (
      best === null ||
      score > best.score ||
      (score === best.score && recipe.id < best.recipe.id)
    ) {
      best = { recipe, word: matchedWord, score }
    }
  }
  return best
}

/**
 * Picks a recipe variant deterministically.
 *
 * A preference naming a variant id pins that variant. Otherwise the concept index rotates through
 * the recipe's variants, so `variations: 3` shows all three drawings instead of repeating one.
 *
 * @param recipe - The matched recipe.
 * @param index - Zero-based concept index.
 * @param preferred - Optional variant id from `preferences.mode`.
 * @returns The chosen variant.
 */
export function pickRecipeVariant(
  recipe: SymbolRecipe,
  index = 0,
  preferred?: string | null
): RecipeVariant {
  if (preferred !== null && preferred !== undefined) {
    const named = recipe.variants.find(variant => variant.id === preferred)
    if (named !== undefined) {
      return named
    }
  }
  const count = recipe.variants.length
  const safe = Number.isFinite(index) ? Math.trunc(index) : 0
  const at = ((safe % count) + count) % count
  return recipe.variants[at] as RecipeVariant
}

/**
 * Resolves a recipe colour role against a palette.
 *
 * @param role - The role named by a recipe shape, defaulting to `primary`.
 * @param palette - The palette to draw from.
 * @returns A hex colour or `none`.
 */
function roleColour(role: RecipeColourRole | undefined, palette: PaletteEntry): string {
  const background = palette.background === null ? null : palette.background.toLowerCase()
  const primary =
    background !== null && palette.primary.toLowerCase() === background
      ? (palette.highlight ?? palette.accent)
      : palette.primary
  switch (role ?? 'primary') {
    case 'primary':
      return primary
    case 'secondary':
      return background !== null && palette.secondary.toLowerCase() === background
        ? primary
        : palette.secondary
    case 'accent':
      return palette.accent
    case 'highlight':
      return palette.highlight ?? palette.accent
    case 'background':
      return palette.background ?? 'none'
    case 'none':
      return 'none'
  }
}

/**
 * Converts one recipe shape into path data placed on the canvas.
 *
 * @param shape - The shape on the 0..100 grid.
 * @param left - Canvas x of the grid origin.
 * @param top - Canvas y of the grid origin.
 * @param scale - User units per grid unit.
 * @returns SVG path data.
 */
function shapePath(shape: RecipeShape, left: number, top: number, scale: number): string {
  const mapX = (value: number): number => left + value * scale
  const mapY = (value: number): number => top + value * scale
  switch (shape.type) {
    case 'polygon':
      return polygonPath(shape.points.map(([x, y]) => ({ x: mapX(x), y: mapY(y) })))
    case 'circle':
      return discPath(mapX(shape.cx), mapY(shape.cy), shape.r * scale)
    case 'ellipse':
      return ellipsePath(mapX(shape.cx), mapY(shape.cy), shape.rx * scale, shape.ry * scale)
    case 'rect':
      return roundedRectPath(
        mapX(shape.x),
        mapY(shape.y),
        shape.width * scale,
        shape.height * scale,
        (shape.rx ?? 0) * scale
      )
  }
}

/**
 * Builds one SVG path element for a recipe shape.
 *
 * @param shape - The shape to draw.
 * @param palette - The palette to paint from.
 * @param left - Canvas x of the grid origin.
 * @param top - Canvas y of the grid origin.
 * @param scale - User units per grid unit.
 * @returns The element.
 */
function shapeElement(
  shape: RecipeShape,
  palette: PaletteEntry,
  left: number,
  top: number,
  scale: number
): SVGElement {
  const attrs: Record<string, string | number> = {
    d: shapePath(shape, left, top, scale),
    fill: roleColour(shape.fill, palette),
  }
  if (shape.stroke !== undefined && shape.stroke !== 'none') {
    attrs['stroke'] = roleColour(shape.stroke, palette)
    attrs['stroke-width'] = fmt((shape.strokeWidth ?? 2) * scale)
    attrs['stroke-linejoin'] = 'round'
  }
  if (shape.opacity !== undefined && shape.opacity < 1) {
    attrs['opacity'] = fmt(Math.max(0, Math.min(1, shape.opacity)))
  }
  return { tag: 'path', attrs }
}

/**
 * Draws one recipe variant onto a square artboard area.
 *
 * The shapes are emitted as individual flat paths in paint order. All coordinates are mapped through
 * `fmt`, so the result is byte-stable at any canvas size.
 *
 * @param variant - The variant to draw.
 * @param palette - The palette to paint from.
 * @param options - Artboard placement and size in user units.
 * @returns The SVG elements for the variant.
 */
export function drawRecipeVariant(
  variant: RecipeVariant,
  palette: PaletteEntry,
  options: RecipeDrawOptions
): SVGElement[] {
  const scale = options.box / 100
  return variant.shapes.map(shape => shapeElement(shape, palette, options.left, options.top, scale))
}
