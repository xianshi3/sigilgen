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
import { pathBounds } from './path'
import { flatten } from './sample'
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
  /** Left edge of the box the variant's measured ink is fitted into, in user units. */
  left: number
  /** Top edge of the box the variant's measured ink is fitted into, in user units. */
  top: number
  /** Side length of that box. The variant is scaled to fill its larger dimension and centred. */
  box: number
}

/** Measured painted ink of one recipe variant, in the recipe's 0..100 grid units. */
export interface RecipeVariantInk {
  /** Left edge of the ink, including stroke half-width. */
  minX: number
  /** Top edge of the ink, including stroke half-width. */
  minY: number
  /** Right edge of the ink, including stroke half-width. */
  maxX: number
  /** Bottom edge of the ink, including stroke half-width. */
  maxY: number
  /** Ink width in grid units. */
  width: number
  /** Ink height in grid units. */
  height: number
  /** Largest distance from the ink centre to a painted point, including stroke. */
  reach: number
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
 * Measures a recipe variant's painted ink on the 0..100 grid.
 *
 * The grid is an authoring aid, not a bounding box: a fox with a tail or a whale with a fluke
 * occupies only part of it, and often not symmetrically. Lockup layout needs the actual painted
 * extent — including visible strokes — to centre the mark on its ink, fit it into a ring and keep
 * the gap to the wordmark identical from one variant to the next.
 *
 * @param variant - The variant to measure.
 * @param palette - The palette it will be painted with, because a background role resolves to `none` on a transparent palette.
 * @returns The ink box and radial reach in grid units, or `null` when no shape paints.
 */
export function measureRecipeVariant(
  variant: RecipeVariant,
  palette: PaletteEntry
): RecipeVariantInk | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const points: { x: number; y: number; pad: number }[] = []
  for (const shape of variant.shapes) {
    const element = shapeElement(shape, palette, 0, 0, 1)
    const { d, fill, stroke, 'stroke-width': rawStrokeWidth } = element.attrs
    if (typeof d !== 'string') {
      continue
    }
    const strokeWidth = typeof stroke === 'string' && stroke !== 'none' ? Number(rawStrokeWidth) : 0
    const hasFill = typeof fill === 'string' && fill !== 'none'
    const hasStroke = typeof stroke === 'string' && stroke !== 'none' && strokeWidth > 0
    if (!hasFill && !hasStroke) {
      continue
    }
    const bounds = pathBounds(d)
    if (bounds === null) {
      continue
    }
    const pad = hasStroke && Number.isFinite(strokeWidth) ? strokeWidth / 2 : 0
    minX = Math.min(minX, bounds.minX - pad)
    minY = Math.min(minY, bounds.minY - pad)
    maxX = Math.max(maxX, bounds.maxX + pad)
    maxY = Math.max(maxY, bounds.maxY + pad)
    for (const edge of flatten(d)) {
      points.push({ x: edge.x1, y: edge.y1, pad }, { x: edge.x2, y: edge.y2, pad })
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null
  }
  const centreX = (minX + maxX) / 2
  const centreY = (minY + maxY) / 2
  let reach = 0
  for (const point of points) {
    reach = Math.max(reach, Math.hypot(point.x - centreX, point.y - centreY) + point.pad)
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    reach,
  }
}

/**
 * Draws one recipe variant onto a square box.
 *
 * The variant's measured ink — not its nominal 0..100 artboard — is placed in the box: scaled to
 * fill the box's larger dimension while preserving the drawing's proportions, and centred on the
 * box's centre on both axes. This makes variants with different authoring margins and asymmetric
 * silhouettes sit on the same axis as the wordmark and inside the same ring.
 *
 * The shapes are emitted as individual flat paths in paint order. All coordinates are mapped through
 * `fmt`, so the result is byte-stable at any canvas size.
 *
 * @param variant - The variant to draw.
 * @param palette - The palette to paint from.
 * @param options - Box placement and size in user units.
 * @returns The SVG elements for the variant.
 */
export function drawRecipeVariant(
  variant: RecipeVariant,
  palette: PaletteEntry,
  options: RecipeDrawOptions
): SVGElement[] {
  const { left: boxLeft, top: boxTop, box } = options
  const ink = measureRecipeVariant(variant, palette)
  let scale = box / 100
  let left = boxLeft
  let top = boxTop
  if (ink !== null && ink.width > 0 && ink.height > 0) {
    const extent = Math.max(ink.width, ink.height)
    scale = box / extent
    left = boxLeft + (box - ink.width * scale) / 2 - ink.minX * scale
    top = boxTop + (box - ink.height * scale) / 2 - ink.minY * scale
  }
  return variant.shapes.map(shape => shapeElement(shape, palette, left, top, scale))
}
