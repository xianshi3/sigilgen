/**
 * Monogram engine — initials set inside a geometric container.
 *
 * This is the default for short brand names, where a wordmark has no room to breathe. The engine
 * makes three structural decisions, each recorded in the concept notes: which container, which letter
 * layout, and which palette colour carries the container.
 *
 * Two rules are enforced rather than left to taste:
 *
 * - Never mix typefaces inside one mark. A monogram is a single voice.
 * - The container must not overpower the letters. It occupies at most 84% of the canvas, and the
 *   letter colour is chosen for contrast against the container so the mark survives at 16px.
 */

import { CONTAINERS, LETTER_LAYOUTS, containerPath, monogramLetters, path, pick } from './shared'
import { opticalTracking } from './metrics'
import { contrastFill } from '../resolvers/palette-resolver'
import { pathBounds, transformPath } from '../path'
import { flatten } from '../sample'
import { measureText, textInk, textPath } from '../text'
import type { Engine, EngineInput, SVGElement } from '../types'

export { contrastFill } from '../resolvers/palette-resolver'

/** Largest fraction of the canvas the container radius may occupy. */
const MAX_CONTAINER_RATIO = 0.42

/** Cap height as a fraction of the container radius. */
const CAP_RATIO = 0.94

/** Fraction of the natural width the letters are squeezed to when overlapping. */
const OVERLAP_TIGHTENING = 0.7

/**
 * Letterspacing a side-by-side monogram tightens, as a fraction of cap height.
 *
 * Two letters inside a container are one mark, so they are closed up more than a lettermark's are:
 * there is a border right beside them. Two and a half percent takes the tightest family in the brain
 * from 68/1000 down to 43, which still leaves air.
 */
const PAIR_TRACKING = -0.025

/**
 * Safety factor for a multi-letter run's width.
 *
 * A container is widest at the band through its centre, but the letters are not a line: their cap top
 * and baseline sit above and below that band, where a hexagon or shield has already narrowed. Budgeting
 * the run against the widest row is what let an `SG` monogram poke out through a hexagon's shoulders.
 * The factor leaves room for the slope at both ends of the cap height.
 */
const MULTI_LETTER_WIDTH_SAFETY = 0.82

/**
 * Starting fraction of a container's radius the letter run may use on each side before the final
 * silhouette fit. The run is still checked against the real container outline afterwards; these are
 * conservative starting ratios, so each layout keeps its established proportions on round containers.
 */
const CONTAINER_INNER: Record<string, number> = {
  circle: 1,
  squircle: 0.94,
  hexagon: 0.866,
  shield: 1,
  seal: 0.86,
}

/**
 * Widest a letter run may be, as a fraction of the container's radius.
 *
 * @param kind - One of {@link CONTAINERS}.
 * @returns The fraction of the radius available on each side of the centre.
 */
function innerWidthRatio(kind: string): number {
  return CONTAINER_INNER[kind] ?? 1
}

/** Superellipse exponent used by the squircle container, mirrored from `superellipsePath`. */
const SQUIRCLE_EXPONENT = 4.5

/** Fraction of the container radius the letters' ink may reach, leaving clear space inside. */
const CONTAINER_CLEARANCE = 0.9

/**
 * Unit-radius polygons for the angular containers, matching {@link containerPath}.
 *
 * `shieldPath` starts its taper at 45% of the height from the top, which puts the shoulder at
 * `y = -0.1r` when the shield is centred on the origin; the hexagon is pointy-topped.
 */
const CONTAINER_POLYGONS: Readonly<Record<string, readonly { x: number; y: number }[]>> = {
  shield: [
    { x: -1, y: -1 },
    { x: 1, y: -1 },
    { x: 1, y: -0.1 },
    { x: 0, y: 1 },
    { x: -1, y: -0.1 },
  ],
  hexagon: Array.from({ length: 6 }, (_, index) => {
    const radians = ((-90 + index * 60) * Math.PI) / 180
    return { x: Math.cos(radians), y: Math.sin(radians) }
  }),
}

/**
 * Largest multiplier `t` for which `t * (px, py)` stays inside a container of the given radius.
 *
 * The containers are all convex and centred on the origin, so each point can be scaled radially
 * against the real silhouette rather than against the container's square bounding box. For the
 * shield that is the difference between letters poking through the sloped flanks and letters that
 * sit cleanly inside the badge.
 *
 * @param kind - Container name.
 * @param px - Horizontal offset from the container centre.
 * @param py - Vertical offset from the container centre.
 * @param radius - Container radius.
 * @returns The maximum allowed radial multiplier, or `Infinity` at the centre.
 */
function containerRadialLimit(kind: string, px: number, py: number, radius: number): number {
  const r = Math.max(radius, 0.01)
  const distance = Math.hypot(px, py)
  if (distance === 0) {
    return Number.POSITIVE_INFINITY
  }
  if (kind === 'squircle') {
    return (
      r /
      (Math.abs(px) ** SQUIRCLE_EXPONENT + Math.abs(py) ** SQUIRCLE_EXPONENT) **
        (1 / SQUIRCLE_EXPONENT)
    )
  }
  const polygon = CONTAINER_POLYGONS[kind]
  if (polygon === undefined) {
    return r / distance
  }
  const qx = px / r
  const qy = py / r
  let limit = Number.POSITIVE_INFINITY
  for (let index = 0; index < polygon.length; index++) {
    const a = polygon[index] as { x: number; y: number }
    const b = polygon[(index + 1) % polygon.length] as { x: number; y: number }
    let nx = -(b.y - a.y)
    let ny = b.x - a.x
    // Point the edge normal towards the origin (the interior of every convex container).
    if (nx * -a.x + ny * -a.y < 0) {
      nx = -nx
      ny = -ny
    }
    const boundary = nx * a.x + ny * a.y
    const dot = nx * qx + ny * qy
    if (dot < 0) {
      limit = Math.min(limit, boundary / dot)
    }
  }
  return limit
}

/**
 * Scales a centred letter path down to stay inside the real container silhouette.
 *
 * A width estimate against a square box cannot protect letters in a shield whose flanks slope in
 * immediately below the shoulders, nor at the corners of a circle or squircle. Every flattened
 * point of the glyph runs is measured against the container boundary and the whole path is scaled
 * uniformly about the centre when any point would cross it, keeping 10% clear space inside.
 *
 * @param kind - Container name.
 * @param d - Centred letter path data.
 * @param centre - Container centre.
 * @param radius - Container radius.
 * @returns Path data that fits inside the container.
 */
function fitLettersInContainer(kind: string, d: string, centre: number, radius: number): string {
  let fit = 1
  for (const edge of flatten(d)) {
    for (const point of [
      { x: edge.x1, y: edge.y1 },
      { x: edge.x2, y: edge.y2 },
    ]) {
      const px = point.x - centre
      const py = point.y - centre
      if (px === 0 && py === 0) {
        continue
      }
      const limit = containerRadialLimit(kind, px, py, radius) * CONTAINER_CLEARANCE
      if (limit < fit) {
        fit = limit
      }
    }
  }
  if (!Number.isFinite(fit) || fit >= 0.999) {
    return d
  }
  return transformPath(d, fit, centre * (1 - fit), centre * (1 - fit))
}

/**
 * Draws a monogram.
 *
 * @param input - The engine input.
 * @returns The SVG elements that make up the mark.
 */
export const monogram: Engine = (input: EngineInput): SVGElement[] => {
  const { palette, font, seed, size } = input
  const letters = monogramLetters(input)
  if (letters === '') {
    return []
  }

  const kind = pick(CONTAINERS, seed, input.request.preferences.container)
  const layout =
    letters.length > 1 ? pick(LETTER_LAYOUTS, seed, input.request.preferences.layout) : 'single'

  const centre = size / 2
  const radius = size * MAX_CONTAINER_RATIO
  const capHeight = radius * CAP_RATIO
  const scale = capHeight / font.metrics.capHeight

  // Container colour: the mood's palette leads with primary, so it wins unless the seed says otherwise.
  const containerColours = [palette.primary, palette.secondary, palette.accent]
  const containerFill = pick(containerColours, seed)
  const letterFill = contrastFill(palette, containerFill)

  const elements: SVGElement[] = [path(containerPath(kind, centre, centre, radius), containerFill)]

  if (layout === 'stacked' && letters.length === 2) {
    // Two half-height letters read as one block, so the stack occupies the same cap height as a
    // single letter would.
    const singleHeight = capHeight / 2.02
    const baseScale = singleHeight / font.metrics.capHeight
    const first = letters[0] as string
    const second = letters[1] as string
    const firstWidth = textInk(font, first, baseScale).width
    const secondWidth = textInk(font, second, baseScale).width
    // A stacked pair is tall rather than wide, but a hexagon's shoulders can still catch a wide run.
    const available = radius * 2 * innerWidthRatio(kind) * MULTI_LETTER_WIDTH_SAFETY
    const widest = Math.max(firstWidth, secondWidth)
    const fit = widest > available ? available / widest : 1
    const oneScale = baseScale * fit
    const step = singleHeight * fit
    let combined = ''
    for (const [index, letter] of [first, second].entries()) {
      const ink = textInk(font, letter, oneScale)
      // Centre each line on its own ink, not on its advance box, so side bearings cannot make the
      // upper or lower initial drift off the container axis.
      const x = -ink.width / 2 - ink.offsetX
      combined += textPath(font, letter, x, index * step, oneScale)
    }
    const bounds = pathBounds(combined)
    const centred =
      bounds === null
        ? combined
        : transformPath(
            combined,
            1,
            centre - (bounds.minX + bounds.maxX) / 2,
            centre - (bounds.minY + bounds.maxY) / 2
          )
    elements.push(path(fitLettersInContainer(kind, centred, centre, radius), letterFill))
  } else {
    const overlap = layout === 'overlap'
    const natural = measureText(font, letters, scale).width
    // Overlap is produced by the tracking, not by moving the run's origin. Centring on a narrower box
    // than the one actually drawn shifts the letters off centre and can push them past the canvas edge.
    // `textPath` adds tracking after every glyph, so the run has one gap per letter.
    let tracking = 0
    if (overlap) {
      tracking = (natural * OVERLAP_TIGHTENING - natural) / letters.length
    } else if (letters.length > 1) {
      tracking = opticalTracking(font, PAIR_TRACKING)
    }
    const metrics = measureText(font, letters, scale, tracking)
    // Two wide letters can be wider than the container is across the band they occupy. Scaling the whole
    // run down is the only remedy that keeps it centred, since the tracking is in font units and scales
    // with everything else.
    const available =
      radius * 2 * innerWidthRatio(kind) * (letters.length > 1 ? MULTI_LETTER_WIDTH_SAFETY : 1)
    const runScale = metrics.width > available ? (available / metrics.width) * scale : scale
    // Centred on the ink, not on the advance box. A real typeface gives a letter different side
    // bearings on each side — `B` in Inter has 96 units on the left and 63 on the right — so centring the
    // box puts the drawn mark a bearing's width off centre. The synthetic families this replaced had
    // symmetric bearings by construction, which is why the difference never showed.
    const ink = textInk(font, letters, runScale, tracking)
    const x = centre - ink.width / 2 - ink.offsetX
    // `textPath` takes the top of the caps, so the run is centred by offsetting the cap top.
    const capTop = centre - ink.height / 2 - ink.offsetY
    const raw = textPath(font, letters, x, capTop, runScale, tracking)
    elements.push(path(fitLettersInContainer(kind, raw, centre, radius), letterFill))
  }

  input.mood.notes.push(
    `Monogram in a ${kind} container, ${layout} lettering, ${containerFill} reversed out in ${letterFill}.`
  )

  return elements
}
