/**
 * Recipe engine — draws the object a brand names, from the curated recipe brain.
 *
 * When the request names a concept with a symbol recipe (`fox`, `狐狸`, `whale`), this engine draws
 * that recipe's flat geometry instead of a generic mood pictogram. A set of presentation modes keeps
 * the literal reading recognisable while allowing the brand name, a ring frame or an abstract mark:
 *
 * - `literal`: the recipe mark above the brand name.
 * - `hybrid`: the recipe mark enclosed in a ring above the brand name.
 * - `abstract`: the recipe mark alone, with no type.
 *
 * A brand whose words name no recipe still has to render when the engine is forced. It gets a seeded
 * geometric fallback with the same grid and type lockup, so the engine contract holds on every input.
 */

import { arcBandPath, discPath, ellipsePath, regularPolygonPath, ringPath } from '../geometry'
import { drawRecipeVariant, pickRecipeVariant } from '../recipes'
import { contrastFill, readableOn } from '../resolvers/palette-resolver'
import { textPath } from '../text'
import { fitText, opticalTracking } from './metrics'
import { centreOnInk, iconInkSize, path, placeIcon, wordmarkLetters } from './shared'
import type {
  Engine,
  EngineInput,
  IconEntry,
  RecipeShape,
  RecipeVariant,
  SVGElement,
} from '../types'

/** Presentation modes accepted through `preferences.mode`. */
export const RECIPE_MODES: readonly string[] = ['literal', 'hybrid', 'abstract']

/** Fraction of the canvas side the mark occupies in the literal lockup. */
const MARK_BOX = 0.58

/** Fraction of the canvas side the mark occupies in the hybrid lockup. */
const HYBRID_BOX = 0.48

/** Fraction of the canvas side the mark occupies on its own. */
const SOLO_BOX = 0.66

/** Top of the mark artboard in the named lockups, as a fraction of the side. */
const LOCKUP_TOP = 0.11

/** Vertical centre of the hybrid ring, as a fraction of the side. */
const HYBRID_CENTRE = 0.37

/** Top of the wordmark band, as a fraction of the side. */
const NAME_TOP = 0.735

/** Height of the wordmark band, as a fraction of the side. */
const NAME_HEIGHT = 0.12

/** Maximum width of the wordmark band, as a fraction of the side. */
const NAME_WIDTH = 0.78

/** Extra letterspacing for the wordmark, as a fraction of cap height. */
const NAME_TRACKING = 0.022

/** Fraction of a mark's box used as the hybrid ring radius. */
const RING_RADIUS = 0.62

/** Fraction of the ring radius used as the ring stroke. */
const RING_WEIGHT = 0.11

/** Clear space kept between a hybrid mark's ink and the ring's inner edge, as a fraction of it. */
const HYBRID_CLEARANCE = 0.08

/**
 * Measures how far a recipe shape's painted ink can reach from the 0..100 artboard centre.
 *
 * Stroke half-width is included because a centred stroke extends beyond its path. Ellipses use the
 * triangle-inequality bound so off-centre samples cannot be underestimated.
 *
 * @param shape - The recipe shape to measure.
 * @returns Radial reach in recipe grid units.
 */
function recipeShapeReach(shape: RecipeShape): number {
  const filled = (shape.fill ?? 'primary') !== 'none'
  const strokeWidth = shape.strokeWidth ?? 2
  const stroked = shape.stroke !== undefined && shape.stroke !== 'none' && strokeWidth > 0
  const stroke = stroked ? strokeWidth / 2 : 0
  if (!filled && !stroked) {
    return 0
  }
  switch (shape.type) {
    case 'polygon': {
      let reach = 0
      for (const [x, y] of shape.points) {
        reach = Math.max(reach, Math.hypot(x - 50, y - 50))
      }
      return reach + stroke
    }
    case 'circle':
      return Math.hypot(shape.cx - 50, shape.cy - 50) + shape.r + stroke
    case 'ellipse':
      return Math.hypot(shape.cx - 50, shape.cy - 50) + Math.max(shape.rx, shape.ry) + stroke
    case 'rect': {
      const cx = shape.x + shape.width / 2
      const cy = shape.y + shape.height / 2
      const halfDiagonal = Math.hypot(
        Math.abs(cx - 50) + shape.width / 2,
        Math.abs(cy - 50) + shape.height / 2
      )
      return halfDiagonal + stroke
    }
  }
}

/**
 * Measures the radial reach of a recipe variant when its 0..100 artboard is mapped onto a unit box.
 *
 * @param variant - The recipe variant.
 * @returns Fraction of the mark box the variant's painted ink can reach from its centre.
 */
function recipeVariantReach(variant: RecipeVariant): number {
  let reach = 0
  for (const shape of variant.shapes) {
    reach = Math.max(reach, recipeShapeReach(shape))
  }
  return reach / 100
}

/**
 * Measures the radial reach of an icon when its ink fills a unit box.
 *
 * `placeIcon` centres the icon's measured ink box in the box it is given, so the farthest any ink
 * can sit from the box centre is half that box's diagonal.
 *
 * @param icon - The icon to measure.
 * @returns Fraction of the icon box the ink can reach from its centre.
 */
function iconReach(icon: IconEntry): number {
  const { width, height } = iconInkSize(icon, 1)
  return Math.hypot(width, height) / 2
}

/**
 * Fits a hybrid mark inside its ring while preserving the ring's existing footprint.
 *
 * A mark placed in a square box can reach its corners, which lie outside a circle sized from the
 * box's side alone. Measuring the mark's real radial reach and fitting the inner circle around it
 * keeps the ring concentric and clear of the mark instead of letting a wide pictogram or recipe
 * cross the band.
 *
 * @param nominalBox - Ring-sizing box from the lockup layout, including seed wobble.
 * @param inkReach - Fraction of the mark box the ink can reach from its centre.
 * @returns The ring's outer radius and the mark box that fits inside it with clearance.
 */
function hybridLayout(
  nominalBox: number,
  inkReach: number
): { ringRadius: number; markBox: number } {
  const ringRadius = nominalBox * RING_RADIUS
  const innerRadius = ringRadius * (1 - RING_WEIGHT)
  const fitted = inkReach > 0 ? (innerRadius * (1 - HYBRID_CLEARANCE)) / inkReach : nominalBox
  return { ringRadius, markBox: Math.min(nominalBox, fitted) }
}

/**
 * Resolves a filled colour that would not vanish into an opaque background.
 *
 * Recipe palettes are designed for transparent output. When the caller asks for an opaque background,
 * a palette whose primary colour is its own background (such as `deep-ocean`) needs another role for
 * the main shapes, or the mark disappears.
 *
 * @param palette - The palette to draw from.
 * @returns A primary-like colour visible on the canvas.
 */
function primaryColour(palette: EngineInput['palette']): string {
  const { background } = palette
  if (background !== null && palette.primary.toLowerCase() === background.toLowerCase()) {
    return palette.highlight ?? palette.accent
  }
  return palette.primary
}

/**
 * Resolves a secondary colour that would not vanish into an opaque background.
 *
 * @param palette - The palette to draw from.
 * @returns A secondary-like colour visible on the canvas.
 */
function secondaryColour(palette: EngineInput['palette']): string {
  const { background } = palette
  if (background !== null && palette.secondary.toLowerCase() === background.toLowerCase()) {
    return primaryColour(palette)
  }
  return palette.secondary
}

/**
 * Turns a preference value into one of {@link RECIPE_MODES}.
 *
 * @param preferred - Lowercase preference value, or `null`.
 * @returns The presentation mode; defaults to `literal`.
 */
function presentationMode(preferred: string | null): string {
  if (preferred !== null && RECIPE_MODES.includes(preferred)) {
    return preferred
  }
  return 'literal'
}

/**
 * Chooses the presentation for an icon-backed concept.
 *
 * Without a pin, the concept index cycles through the three presentations so `variations: 3` shows
 * the literal lockup, the ringed hybrid and the abstract mark rather than three copies of one.
 *
 * @param preferred - Lowercase preference value, or `null`.
 * @param index - Zero-based concept index.
 * @returns The presentation mode.
 */
function iconPresentation(preferred: string | null, index: number): string {
  if (preferred !== null) {
    return RECIPE_MODES.includes(preferred) ? preferred : 'literal'
  }
  const count = RECIPE_MODES.length
  const safe = Number.isFinite(index) ? Math.trunc(index) : 0
  const at = ((safe % count) + count) % count
  return RECIPE_MODES[at] as string
}

/**
 * Draws a matched symbol recipe.
 *
 * @param input - Engine input carrying a matched recipe.
 * @returns The SVG elements for the lockup.
 */
function drawRecipe(input: EngineInput): SVGElement[] {
  const { recipe } = input
  if (recipe === null || recipe === undefined) {
    return []
  }
  const { palette, font, seed, size } = input
  const preferred = input.request.preferences.mode?.toLowerCase() ?? null
  const variant = pickRecipeVariant(recipe, input.index, preferred)
  const presentation = presentationMode(preferred)
  const letters = wordmarkLetters(input)
  const showName = presentation !== 'abstract' && letters !== ''
  const centre = size / 2
  const canvas = palette.background ?? '#ffffff'
  const elements: SVGElement[] = []
  const wobble = seed.range(0.95, 1)

  if (presentation === 'abstract') {
    const box = size * SOLO_BOX * wobble
    const left = centre - box / 2
    const top = centre - box / 2
    elements.push(...drawRecipeVariant(variant, palette, { left, top, box }))
  } else if (presentation === 'hybrid') {
    const nominalBox = size * (showName ? HYBRID_BOX : 0.54) * wobble
    const markCentre = showName ? size * HYBRID_CENTRE : centre
    const { ringRadius, markBox } = hybridLayout(nominalBox, recipeVariantReach(variant))
    const left = centre - markBox / 2
    const top = markCentre - markBox / 2
    elements.push(
      path(
        ringPath(centre, markCentre, ringRadius, ringRadius, ringRadius * RING_WEIGHT),
        secondaryColour(palette)
      ),
      ...drawRecipeVariant(variant, palette, { left, top, box: markBox })
    )
  } else if (showName) {
    const box = size * MARK_BOX * wobble
    const left = centre - box / 2
    const top = size * LOCKUP_TOP
    elements.push(...drawRecipeVariant(variant, palette, { left, top, box }))
  } else {
    const box = size * SOLO_BOX * wobble
    const left = centre - box / 2
    const top = centre - box / 2
    elements.push(...drawRecipeVariant(variant, palette, { left, top, box }))
  }

  if (showName) {
    const tracking = opticalTracking(font, NAME_TRACKING)
    const fitted = fitText(
      font,
      letters,
      centre,
      size * NAME_TOP,
      size * NAME_WIDTH,
      size * NAME_HEIGHT,
      tracking
    )
    elements.push(
      path(
        textPath(font, letters, fitted.left, fitted.top, fitted.scale, tracking),
        contrastFill(palette, canvas)
      )
    )
  }

  input.mood.notes.push(
    `Semantic recipe "${recipe.id}" (${variant.title}) in ${presentation} mode${showName ? ` over "${letters}" set in ${font.family}` : ''}; ${recipe.variants.length} curated ${recipe.variants.length === 1 ? 'variant' : 'variants'}.`
  )

  return centreOnInk(elements, size)
}

/**
 * Draws an icon-backed semantic concept as a literal mark.
 *
 * @param input - Engine input carrying a resolved concept pictogram.
 * @returns The SVG elements for the lockup.
 */
function drawIconConcept(input: EngineInput): SVGElement[] {
  const { icon, palette, font, seed, size, concept } = input
  if (icon === null) {
    return []
  }
  const preferred = input.request.preferences.mode?.toLowerCase() ?? null
  const presentation = iconPresentation(preferred, input.index)
  const letters = wordmarkLetters(input)
  const showName = presentation !== 'abstract' && letters !== ''
  const centre = size / 2
  const canvas = palette.background ?? '#ffffff'
  const fill = contrastFill(palette, canvas)
  const elements: SVGElement[] = []
  const wobble = seed.range(0.94, 1)
  let box = size * SOLO_BOX * wobble
  let left = centre - box / 2
  let top = centre - box / 2

  if (presentation === 'hybrid') {
    const nominalBox = size * (showName ? HYBRID_BOX : 0.54) * wobble
    const markCentre = showName ? size * HYBRID_CENTRE : centre
    const layout = hybridLayout(nominalBox, iconReach(icon))
    box = layout.markBox
    left = centre - box / 2
    top = markCentre - box / 2
    elements.push(
      path(
        ringPath(
          centre,
          markCentre,
          layout.ringRadius,
          layout.ringRadius,
          layout.ringRadius * RING_WEIGHT
        ),
        secondaryColour(palette)
      )
    )
  } else if (showName) {
    box = size * MARK_BOX * wobble
    left = centre - box / 2
    top = size * LOCKUP_TOP
  }

  elements.push(placeIcon(icon, left, top, box, fill))

  if (showName) {
    const tracking = opticalTracking(font, NAME_TRACKING)
    const fitted = fitText(
      font,
      letters,
      centre,
      size * NAME_TOP,
      size * NAME_WIDTH,
      size * NAME_HEIGHT,
      tracking
    )
    elements.push(
      path(textPath(font, letters, fitted.left, fitted.top, fitted.scale, tracking), fill)
    )
  }

  const label = concept?.title ?? icon.key
  const id = concept?.id ?? icon.key
  input.mood.notes.push(
    `Semantic concept "${id}" (${label}) via pictogram "${icon.key}" in ${presentation} mode${showName ? ` over "${letters}" set in ${font.family}` : ''}.`
  )

  return centreOnInk(elements, size)
}

/**
 * Draws a seeded geometric fallback when no recipe or concept matched.
 *
 * The routing weight for this engine is zero unless a recipe matches, so this path is only reached
 * when the caller forces `recipe` on an unrelated brand. It still has to produce a valid, varied mark
 * that satisfies the shared engine contract.
 *
 * @param input - Engine input without a recipe.
 * @returns The SVG elements for the fallback.
 */
function drawFallback(input: EngineInput): SVGElement[] {
  const { palette, font, seed, size } = input
  const letters = wordmarkLetters(input)
  const centre = size / 2
  const canvas = palette.background ?? '#ffffff'
  const lead = contrastFill(palette, canvas)
  const second = readableOn(palette.secondary, canvas, lead)
  const accent = readableOn(palette.accent, canvas, lead)
  const mode = seed.choice(['facet', 'orbit', 'lens'])
  const radius = size * seed.range(0.17, 0.24)
  const markCentre = letters === '' ? centre : centre - size * 0.08
  const angle = seed.range(-35, 35)
  const elements: SVGElement[] = []

  if (mode === 'orbit') {
    elements.push(
      path(ringPath(centre, markCentre, radius, radius, radius * seed.range(0.16, 0.28)), lead),
      path(
        discPath(
          centre + seed.range(-radius * 0.3, radius * 0.3),
          markCentre + seed.range(-radius * 0.3, radius * 0.3),
          radius * seed.range(0.32, 0.5)
        ),
        accent
      ),
      path(
        arcBandPath(
          centre,
          markCentre,
          radius * 0.72,
          radius * 0.72,
          radius * 0.1,
          angle,
          angle + seed.range(90, 160)
        ),
        second
      )
    )
  } else if (mode === 'facet') {
    elements.push(
      path(regularPolygonPath(centre, markCentre, radius, seed.int(3, 6), angle), lead),
      path(
        discPath(
          centre + seed.range(-radius * 0.24, radius * 0.24),
          markCentre + seed.range(-radius * 0.24, radius * 0.24),
          radius * seed.range(0.26, 0.4)
        ),
        accent
      )
    )
  } else {
    elements.push(
      path(discPath(centre - radius * 0.22, markCentre, radius * 0.62), lead),
      path(discPath(centre + radius * 0.28, markCentre, radius * seed.range(0.42, 0.55)), second),
      path(ellipsePath(centre, markCentre, radius * seed.range(0.14, 0.24), radius * 0.62), accent)
    )
  }

  if (letters !== '') {
    const tracking = opticalTracking(font, NAME_TRACKING)
    const fitted = fitText(
      font,
      letters,
      centre,
      size * NAME_TOP,
      size * NAME_WIDTH,
      size * NAME_HEIGHT,
      tracking
    )
    elements.push(
      path(textPath(font, letters, fitted.left, fitted.top, fitted.scale, tracking), lead)
    )
  }

  input.mood.notes.push(
    `No symbol recipe matched, so the recipe engine drew a seeded ${mode} fallback${letters === '' ? '.' : ` over "${letters}" set in ${font.family}.`}`
  )

  return centreOnInk(elements, size)
}

/**
 * Draws a semantic concept — recipe geometry or an icon-backed mark — or a seeded fallback.
 *
 * @param input - The engine input.
 * @returns The SVG elements that make up the mark.
 */
export const recipe: Engine = (input: EngineInput): SVGElement[] => {
  const { recipe: matched, icon } = input
  if (matched !== null && matched !== undefined) {
    return drawRecipe(input)
  }
  if (icon !== null) {
    return drawIconConcept(input)
  }
  return drawFallback(input)
}
