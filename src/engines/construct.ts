/**
 * Construct engine — a machined plate carrying a constructed monogram.
 *
 * The industrial-software register: one solid chamfered plate, the initials reversed out of it at
 * full contrast, and one built accent that gives the silhouette a purpose. Letterforms are measured
 * and fitted so the ink stays optically centred; the accent is a rolled bar, an inset keyline or a
 * pair of side tabs, picked deterministically like every other engine's candidates.
 *
 * Unlike `monogram`, which places letters inside soft or radial containers, the container here is a
 * rigid octagonal plate cut at 45°, and the mark stays typographic: no pictogram is drawn.
 */

import { fmt } from '../format'
import { chamferedRectPath, polygonPath } from '../geometry'
import { contrastFill, readableOn } from '../resolvers/palette-resolver'
import { fitText, opticalTracking } from './metrics'
import { centreOnInk, monogramLetters, path, pick } from './shared'
import { textPath } from '../text'
import type { Engine, EngineInput, SVGElement } from '../types'

/** Accent treatments available to the engine. */
export const CONSTRUCT_STYLES: readonly string[] = ['bar', 'keyline', 'tabs']

/** Half the plate's side, as a fraction of the canvas. */
const PLATE_HALF = 0.34

/** How far each plate corner is cut back, as a fraction of the canvas. */
const PLATE_CUT = 0.09

/** Air between the letters' box and the plate's flat sides, as a fraction of the canvas. */
const TEXT_PADDING = 0.035

/** Largest cap height the letters may take, as a fraction of the canvas. */
const MAX_CAP = 0.38

/** Tightening applied to a two-letter pair, as a fraction of cap height. */
const PAIR_TRACKING = -0.03

/** Gap between the plate and the rolled bar, as a fraction of the canvas. */
const BAR_GAP = 0.035

/** Thickness of the rolled bar, as a fraction of the canvas. */
const BAR_THICKNESS = 0.055

/** Inset of the keyline from the plate edge, as a fraction of the canvas. */
const KEYLINE_INSET = 0.04

/** Weight of the keyline stroke, as a fraction of the canvas. */
const KEYLINE_WEIGHT = 0.02

/** Gap between the plate and each side tab, as a fraction of the canvas. */
const TAB_GAP = 0.035

/** Width of each side tab, as a fraction of the canvas. */
const TAB_WIDTH = 0.055

/** Axis-aligned rectangle path. */
function rectanglePath(cx: number, cy: number, halfWidth: number, halfHeight: number): string {
  return polygonPath([
    { x: cx - halfWidth, y: cy - halfHeight },
    { x: cx + halfWidth, y: cy - halfHeight },
    { x: cx + halfWidth, y: cy + halfHeight },
    { x: cx - halfWidth, y: cy + halfHeight },
  ])
}

/**
 * A chamfered ring: the plate outline inset by {@link KEYLINE_INSET}, with an inner chamfered hole
 * wound the other way so `fill-rule: nonzero` cuts it out.
 *
 * The inner cutback shrinks by `thickness * (sqrt(2) - 1)` rather than by the full thickness: that is
 * the offset of a 45° edge, and it keeps the ring the same weight all the way round instead of
 * pinching at the corners.
 */
function keylineRing(centre: number, half: number, cut: number, thickness: number): string {
  const outer = chamferedRectPath(centre, centre, half, cut)
  const innerHalf = half - thickness
  const innerCut = Math.max(0, cut - thickness * (Math.SQRT2 - 1))
  const h = innerHalf
  const c = innerCut
  const left = centre - h
  const right = centre + h
  const top = centre - h
  const bottom = centre + h
  const inner = polygonPath([
    { x: left + c, y: top },
    { x: left, y: top + c },
    { x: left, y: bottom - c },
    { x: left + c, y: bottom },
    { x: right - c, y: bottom },
    { x: right, y: bottom - c },
    { x: right, y: top + c },
    { x: right - c, y: top },
  ])
  return `${outer} ${inner}`
}

/**
 * Draws a construct plate monogram.
 *
 * @param input - The engine input.
 * @returns The SVG elements that make up the mark.
 */
export const construct: Engine = (input: EngineInput): SVGElement[] => {
  const { palette, font, seed, size } = input
  const letters = monogramLetters(input)
  if (letters === '') {
    return []
  }

  const style = pick(CONSTRUCT_STYLES, seed, input.request.preferences.style)
  const centre = size / 2
  const plateHalf = size * PLATE_HALF
  const cut = size * PLATE_CUT
  const canvas = palette.background ?? '#ffffff'
  const plateFill = pick([palette.primary, palette.secondary, palette.accent], seed)
  const letterFill = contrastFill(palette, plateFill)
  const canvasAccent = readableOn(palette.accent, canvas, contrastFill(palette, canvas))
  const plateAccent = readableOn(palette.accent, plateFill, letterFill)

  const elements: SVGElement[] = [
    path(chamferedRectPath(centre, centre, plateHalf, cut), plateFill),
  ]

  // The keyline takes its own band of room inside the plate, so the letters shorten to clear it.
  const textHalf =
    style === 'keyline'
      ? plateHalf - size * (KEYLINE_INSET + KEYLINE_WEIGHT + 0.025)
      : plateHalf - size * TEXT_PADDING
  const tracking = letters.length > 1 ? opticalTracking(font, PAIR_TRACKING) : 0
  const capTarget = size * MAX_CAP
  const fitted = fitText(
    font,
    letters,
    centre,
    centre - capTarget / 2,
    textHalf * 2,
    capTarget,
    tracking
  )
  elements.push(
    path(textPath(font, letters, fitted.left, fitted.top, fitted.scale, tracking), letterFill)
  )

  let accentNote = ''
  switch (style) {
    case 'bar': {
      const gap = size * BAR_GAP
      const thickness = size * BAR_THICKNESS
      const y = centre + plateHalf + gap + thickness / 2
      elements.push(path(rectanglePath(centre, y, plateHalf, thickness / 2), canvasAccent))
      accentNote = `a ${fmt(thickness)}-unit base bar below the plate`
      break
    }
    case 'keyline': {
      const weight = size * KEYLINE_WEIGHT
      const inset = size * KEYLINE_INSET
      elements.push(
        path(
          keylineRing(
            centre,
            plateHalf - inset,
            Math.max(0, cut - inset * (Math.SQRT2 - 1)),
            weight
          ),
          plateAccent
        )
      )
      accentNote = `a ${fmt(weight)}-unit inset keyline`
      break
    }
    case 'tabs': {
      const gap = size * TAB_GAP
      const width = size * TAB_WIDTH
      const railHalf = (plateHalf - cut) / Math.SQRT2
      const offset = plateHalf + gap + width / 2
      elements.push(
        path(rectanglePath(centre - offset, centre, width / 2, railHalf), canvasAccent),
        path(rectanglePath(centre + offset, centre, width / 2, railHalf), canvasAccent)
      )
      accentNote = 'two side tabs flanking the plate'
      break
    }
    default:
      break
  }

  input.mood.notes.push(
    `Construct plate in ${plateFill}, ${letters} reversed in ${letterFill}, ${accentNote || 'no accent'}.`
  )

  return centreOnInk(elements, size)
}
