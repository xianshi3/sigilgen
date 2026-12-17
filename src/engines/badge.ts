/**
 * Badge engine — a circular instrument badge built from concentric precision layers.
 *
 * Industrial software brands often want a seal rather than a tile: a closed outer rim, a graduated
 * bezel, an inner ring and a solid core, every layer sharing one centre and one set of modular
 * thicknesses. The badge engine draws that structure with flat fills only — no gradients, no shadows
 * — and puts the resolved pictogram (or the initials when there is no pictogram) at the exact centre
 * of the core.
 *
 * Three bezel modes change the grammar without changing the silhouette:
 *
 * - `scale`: a continuous blue band and a full graduated tick ring.
 * - `segmented`: the band breaks into four quadrant arcs and four ink index bars bridge the gaps.
 * - `reticle`: the band stays continuous while four accent arms align the rim to the core and the
 *   tick ring holds only diagonal marks.
 *
 * All geometry is a fixed fraction of the canvas and centred on its midpoint, so the badge cannot
 * drift off-axis at any output size.
 */

import { arcBandPath, discPath, polar, ringPath, segmentPath } from '../geometry'
import { contrastFill, contrastRatio } from '../resolvers/palette-resolver'
import { textPath } from '../text'
import { fitText, opticalTracking } from './metrics'
import { monogramLetters, path, pick, placeIcon } from './shared'
import type { Engine, EngineInput, PaletteEntry, SVGElement } from '../types'

/** Bezel modes available to the engine. */
export const BADGE_MODES: readonly string[] = ['scale', 'segmented', 'reticle']

/** Centreline radius and weight of the outer rim, as fractions of the canvas. */
const RIM_RATIO = 0.452
const RIM_WEIGHT = 0.024

/** Centreline radius and weight of the coloured bezel band, as fractions of the canvas. */
const BAND_RATIO = 0.418
const BAND_WEIGHT = 0.014

/** Heavier band used when the band is broken into quadrant arcs. */
const SEGMENT_WEIGHT = 0.021

/** Angular length of one quadrant arc in `segmented` mode, in degrees. */
const SEGMENT_LENGTH = 78

/** Inner and outer radii of the graduated tick ring, as fractions of the canvas. */
const TICK_INNER_RATIO = 0.342
const TICK_OUTER_RATIO = 0.392

/** Base thickness of one minor tick, as a fraction of the canvas. */
const TICK_WEIGHT = 0.0055

/** Tick counts the scale mode may use; multiples of four so cardinals are always majors. */
const TICK_COUNTS: readonly number[] = [32, 40]

/** Centreline radius and weight of the inner ring, as fractions of the canvas. */
const INNER_RING_RATIO = 0.312
const INNER_RING_WEIGHT = 0.014

/** Radius of the solid core disc, as a fraction of the canvas. */
const CORE_RATIO = 0.282

/** Side of the square the pictogram or initials must fit inside, as a fraction of the canvas. */
const CONTENT_RATIO = 0.32

/** Reticle arm weight, as a fraction of the canvas. */
const ARM_WEIGHT = 0.012

/** Fraction of cap height the initials tighten by when the core falls back to letters. */
const INITIAL_TRACKING = -0.025

/**
 * Picks the accent colour for the bezel band.
 *
 * The band is a large graphic surface, so it clears a lower floor than body text does. The palette's
 * primary is preferred because it carries the brand's own hue, with the highlight as a deeper
 * option; when neither reads against the canvas the engine falls back to the ink that already
 * contrasts with it.
 *
 * @param palette - The resolved palette.
 * @param canvas - The colour the badge sits on.
 * @param ink - The dominant contrast colour of the palette on that canvas.
 * @returns A fill for the bezel band.
 */
function accentFill(palette: PaletteEntry, canvas: string, ink: string): string {
  for (const candidate of [palette.primary, palette.highlight]) {
    if (candidate !== undefined && candidate !== ink && contrastRatio(candidate, canvas) >= 3) {
      return candidate
    }
  }
  return ink
}

/**
 * Draws the graduated tick ring.
 *
 * @param input - Geometry and colour inputs.
 * @param input.centre - Canvas centre.
 * @param input.size - Canvas size.
 * @param input.fill - Tick colour.
 * @param input.count - Number of ticks.
 * @param input.diagonalsOnly - Skip ticks on the four cardinals.
 * @returns The tick elements.
 */
function ticks(input: {
  centre: number
  size: number
  fill: string
  count: number
  diagonalsOnly: boolean
}): SVGElement[] {
  const { centre, size, fill, count, diagonalsOnly } = input
  const every = count / 4
  const elements: SVGElement[] = []
  for (let tick = 0; tick < count; tick += 1) {
    if (diagonalsOnly && tick % every === 0) {
      continue
    }
    const angle = (360 / count) * tick - 90
    const major = tick % every === 0
    const weight = size * TICK_WEIGHT * (major ? 1.9 : 1)
    const inner = size * (major ? TICK_INNER_RATIO - 0.006 : TICK_INNER_RATIO)
    const outer = size * (major ? TICK_OUTER_RATIO + 0.005 : TICK_OUTER_RATIO)
    const from = polar(centre, centre, inner, angle)
    const to = polar(centre, centre, outer, angle)
    elements.push(path(segmentPath(from.x, from.y, to.x, to.y, weight), fill))
  }
  return elements
}

/**
 * Draws the bezel grammar for one mode.
 *
 * @param mode - One of {@link BADGE_MODES}.
 * @param centre - Canvas centre.
 * @param size - Canvas size.
 * @param ink - Dark structural colour.
 * @param accent - Brand accent colour.
 * @param seed - Deterministic stream.
 * @returns The rim, band, tick and arm elements, in paint order.
 */
function bezel(
  mode: string,
  centre: number,
  size: number,
  ink: string,
  accent: string,
  seed: EngineInput['seed']
): SVGElement[] {
  const elements: SVGElement[] = [
    path(ringPath(centre, centre, size * RIM_RATIO, size * RIM_RATIO, size * RIM_WEIGHT), ink),
  ]

  if (mode === 'segmented') {
    for (let quadrant = 0; quadrant < 4; quadrant += 1) {
      const from = quadrant * 90 - 90 + 6
      elements.push(
        path(
          arcBandPath(
            centre,
            centre,
            size * BAND_RATIO,
            size * BAND_RATIO,
            size * SEGMENT_WEIGHT,
            from,
            from + SEGMENT_LENGTH
          ),
          accent
        )
      )
    }
    elements.push(...ticks({ centre, size, fill: ink, count: 32, diagonalsOnly: false }))
    // Four index bars bridge the gaps in the band, locking the rim to the inner ring on the
    // cardinals rather than leaving the breaks as decoration.
    for (const angle of [-90, 0, 90, 180]) {
      const from = polar(centre, centre, size * 0.302, angle)
      const to = polar(centre, centre, size * 0.438, angle)
      elements.push(path(segmentPath(from.x, from.y, to.x, to.y, size * 0.02), ink))
    }
    return elements
  }

  elements.push(
    path(ringPath(centre, centre, size * BAND_RATIO, size * BAND_RATIO, size * BAND_WEIGHT), accent)
  )
  const count = pick(TICK_COUNTS, seed)
  elements.push(
    ...ticks({
      centre,
      size,
      fill: ink,
      count,
      diagonalsOnly: mode === 'reticle',
    })
  )

  if (mode === 'reticle') {
    for (const angle of [-90, 0, 90, 180]) {
      const from = polar(centre, centre, size * 0.303, angle)
      const to = polar(centre, centre, size * 0.438, angle)
      elements.push(path(segmentPath(from.x, from.y, to.x, to.y, size * ARM_WEIGHT), accent))
    }
  }

  return elements
}

/**
 * Draws the core symbol: the resolved pictogram, or the initials when there is no pictogram.
 *
 * @param input - The engine input.
 * @param centre - Canvas centre.
 * @param box - Side of the square the symbol must fit.
 * @param fill - Symbol colour.
 * @returns The symbol element, or `null` when there is nothing to draw.
 */
function coreSymbol(
  input: EngineInput,
  centre: number,
  box: number,
  fill: string
): SVGElement | null {
  if (input.icon !== null) {
    return placeIcon(input.icon, centre - box / 2, centre - box / 2, box, fill)
  }
  const letters = monogramLetters(input)
  if (letters === '') {
    return null
  }
  const tracking = letters.length > 1 ? opticalTracking(input.font, INITIAL_TRACKING) : 0
  const fitted = fitText(input.font, letters, centre, centre - box / 2, box, box, tracking)
  return path(textPath(input.font, letters, fitted.left, fitted.top, fitted.scale, tracking), fill)
}

/**
 * Draws a circular precision badge.
 *
 * @param input - The engine input.
 * @returns The SVG elements that make up the mark.
 */
export const badge: Engine = (input: EngineInput): SVGElement[] => {
  const { palette, seed, size } = input
  const centre = size / 2
  const canvas = palette.background ?? '#ffffff'
  const mode = pick(BADGE_MODES, seed, input.request.preferences.mode)

  const ink = contrastFill(palette, canvas)
  const paper = contrastFill(palette, ink)
  const accent = accentFill(palette, canvas, ink)

  const elements = bezel(mode, centre, size, ink, accent, seed)
  elements.push(
    path(
      ringPath(
        centre,
        centre,
        size * INNER_RING_RATIO,
        size * INNER_RING_RATIO,
        size * INNER_RING_WEIGHT
      ),
      ink
    ),
    path(discPath(centre, centre, size * CORE_RATIO), ink)
  )

  const symbol = coreSymbol(input, centre, size * CONTENT_RATIO, paper)
  elements.push(symbol ?? path(discPath(centre, centre, size * 0.09), paper))

  const subject = input.icon === null ? 'initials' : `pictogram "${input.icon.key}"`
  input.mood.notes.push(
    `Badge in ${mode} mode: concentric rim, bezel band, graduated scale and core carrying the ${subject}, drawn in flat fills.`
  )
  return elements
}
