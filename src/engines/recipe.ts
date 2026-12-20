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
import { drawRecipeVariant, measureRecipeVariant, pickRecipeVariant } from '../recipes'
import { contrastFill, readableOn } from '../resolvers/palette-resolver'
import { opticalTracking } from './metrics'
import {
  centreOnInk,
  iconInkSize,
  inkBounds,
  path,
  placeIcon,
  translateElements,
  wordmarkAtInkTop,
  wordmarkLetters,
} from './shared'
import type { Engine, EngineInput, IconEntry, RecipeVariant, SVGElement } from '../types'

/** Presentation modes accepted through `preferences.mode`. */
export const RECIPE_MODES: readonly string[] = ['literal', 'hybrid', 'abstract']

/** Fraction of the canvas side the fitted mark occupies in the literal lockup. */
const MARK_BOX = 0.5

/** Fraction of the canvas side the ring-sizing box occupies in the hybrid lockup. */
const HYBRID_BOX = 0.48

/** Fraction of the canvas side the fitted mark occupies on its own. */
const SOLO_BOX = 0.58

/** Vertical gap between the mark's ink and the wordmark's ink in the literal lockup. */
const LOCKUP_GAP = 0.07

/** Vertical gap between the ring's outer edge and the wordmark's ink in the hybrid lockup. */
const HYBRID_GAP = 0.06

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
 * Measures the radial reach of a recipe variant once its ink has been fitted into a unit box.
 *
 * The variant is centred on its measured ink and scaled so its larger dimension fills the box, so
 * the largest distance any painted point reaches from the box centre is its measured reach divided
 * by that larger ink dimension.
 *
 * @param variant - The recipe variant.
 * @param palette - The palette it will be painted with.
 * @returns Fraction of the mark box the variant's painted ink can reach from its centre.
 */
function recipeVariantReach(variant: RecipeVariant, palette: EngineInput['palette']): number {
  const ink = measureRecipeVariant(variant, palette)
  if (ink === null) {
    return 0
  }
  const extent = Math.max(ink.width, ink.height)
  return extent > 0 ? ink.reach / extent : 0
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
 * Builds the wordmark path for a lockup, centred on an axis with its ink top at a chosen row.
 *
 * @param font - Typeface.
 * @param letters - Uppercase wordmark letters.
 * @param centre - Horizontal axis.
 * @param inkTop - Top edge of the wordmark ink.
 * @param size - Canvas side.
 * @param fill - Fill colour.
 * @returns The wordmark path element.
 */
function recipeName(
  font: EngineInput['font'],
  letters: string,
  centre: number,
  inkTop: number,
  size: number,
  fill: string
): SVGElement {
  const tracking = opticalTracking(font, NAME_TRACKING)
  return wordmarkAtInkTop(
    font,
    letters,
    centre,
    inkTop,
    size * NAME_WIDTH,
    size * NAME_HEIGHT,
    tracking,
    fill
  )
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
  const fill = contrastFill(palette, canvas)
  const elements: SVGElement[] = []
  const wobble = seed.range(0.95, 1)

  if (presentation === 'abstract') {
    const box = size * SOLO_BOX * wobble
    elements.push(
      ...drawRecipeVariant(variant, palette, { left: centre - box / 2, top: centre - box / 2, box })
    )
  } else if (presentation === 'hybrid') {
    const nominalBox = size * (showName ? HYBRID_BOX : 0.54) * wobble
    const { ringRadius, markBox } = hybridLayout(nominalBox, recipeVariantReach(variant, palette))
    const ring = path(
      ringPath(centre, centre, ringRadius, ringRadius, ringRadius * RING_WEIGHT),
      secondaryColour(palette)
    )
    const markElements = drawRecipeVariant(variant, palette, {
      left: centre - markBox / 2,
      top: centre - markBox / 2,
      box: markBox,
    })
    elements.push(ring, ...markElements)
    if (showName) {
      const markInk = inkBounds([ring, ...markElements])
      const markBottom = markInk?.maxY ?? centre + ringRadius
      elements.push(recipeName(font, letters, centre, markBottom + size * HYBRID_GAP, size, fill))
    }
  } else if (showName) {
    const box = size * MARK_BOX * wobble
    const markElements = drawRecipeVariant(variant, palette, {
      left: centre - box / 2,
      top: centre - box / 2,
      box,
    })
    const markInk = inkBounds(markElements)
    elements.push(...markElements)
    if (markInk !== null) {
      elements.push(recipeName(font, letters, centre, markInk.maxY + size * LOCKUP_GAP, size, fill))
    }
  } else {
    const box = size * SOLO_BOX * wobble
    elements.push(
      ...drawRecipeVariant(variant, palette, { left: centre - box / 2, top: centre - box / 2, box })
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

  if (presentation === 'abstract') {
    const box = size * SOLO_BOX * wobble
    elements.push(placeIcon(icon, centre - box / 2, centre - box / 2, box, fill))
  } else if (presentation === 'hybrid') {
    const nominalBox = size * (showName ? HYBRID_BOX : 0.54) * wobble
    const layout = hybridLayout(nominalBox, iconReach(icon))
    const ring = path(
      ringPath(
        centre,
        centre,
        layout.ringRadius,
        layout.ringRadius,
        layout.ringRadius * RING_WEIGHT
      ),
      secondaryColour(palette)
    )
    const mark = placeIcon(
      icon,
      centre - layout.markBox / 2,
      centre - layout.markBox / 2,
      layout.markBox,
      fill
    )
    elements.push(ring, mark)
    if (showName) {
      const markInk = inkBounds([ring, mark])
      const markBottom = markInk?.maxY ?? centre + layout.ringRadius
      elements.push(recipeName(font, letters, centre, markBottom + size * HYBRID_GAP, size, fill))
    }
  } else if (showName) {
    const box = size * MARK_BOX * wobble
    const mark = placeIcon(icon, centre - box / 2, centre - box / 2, box, fill)
    const markInk = inkBounds([mark])
    elements.push(mark)
    if (markInk !== null) {
      elements.push(recipeName(font, letters, centre, markInk.maxY + size * LOCKUP_GAP, size, fill))
    }
  } else {
    const box = size * SOLO_BOX * wobble
    elements.push(placeIcon(icon, centre - box / 2, centre - box / 2, box, fill))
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

  // The mark's own ink can sit to one side of the construction centre (an arc band, an off-centre
  // lens). Put the mark's ink centre on the axis first, then hang the name off its measured bottom.
  const rawInk = inkBounds(elements)
  if (rawInk !== null) {
    const dx = centre - (rawInk.minX + rawInk.maxX) / 2
    if (dx !== 0) {
      elements.splice(0, elements.length, ...translateElements(elements, dx, 0))
    }
  }
  const markInk = inkBounds(elements)

  if (letters !== '' && markInk !== null) {
    elements.push(recipeName(font, letters, centre, markInk.maxY + size * LOCKUP_GAP, size, lead))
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
