/**
 * Symbol engine — a composed geometric symbol with a wordmark below.
 *
 * Where `abstract` draws pure geometry and `emblem` frames a pictogram, this engine builds a small
 * symbol language out of overlapping primitives — orbit, prism, interlock and lens — and sets the
 * brand name beneath it as one lockup. Every mode shares the same grid and palette roles, so a run
 * of variations reads as one family of symbols rather than unrelated marks.
 *
 * The symbol is constructed from flat paths only: discs, rings, a triangle and an ellipse, arranged
 * around the canvas centre and then centred on measured ink.
 */

import {
  arcBandPath,
  discPath,
  ellipsePath,
  polar,
  regularPolygonPath,
  ringPath,
} from '../geometry'
import { contrastFill, readableOn } from '../resolvers/palette-resolver'
import { opticalTracking } from './metrics'
import {
  centreOnInk,
  inkBounds,
  path,
  pick,
  translateElements,
  wordmarkAtInkTop,
  wordmarkLetters,
} from './shared'
import type { Engine, EngineInput, SVGElement } from '../types'

/** Symbol compositions available to the engine. */
export const SYMBOL_MODES: readonly string[] = ['orbit', 'prism', 'interlock', 'lens']

/** Symbol radius as a fraction of the canvas side. */
const RADIUS = 0.25

/** Vertical offset of the symbol construction above the canvas centre, as a fraction of the side. */
const SYMBOL_LIFT = 0.09

/** Vertical gap between the symbol's ink and the wordmark's ink, as a fraction of the side. */
const SYMBOL_GAP = 0.07

/** Wordmark band height as a fraction of the canvas side. */
const NAME_HEIGHT = 0.13

/** Maximum wordmark width as a fraction of the canvas side. */
const NAME_WIDTH = 0.78

/**
 * Draws a composed symbol over a wordmark.
 *
 * @param input - The engine input.
 * @returns The SVG elements that make up the mark.
 */
export const symbol: Engine = (input: EngineInput): SVGElement[] => {
  const { palette, font, seed, size } = input
  const mode = pick(SYMBOL_MODES, seed, input.request.preferences.mode)
  const letters = wordmarkLetters(input)
  const centre = size / 2
  const cy = centre - size * SYMBOL_LIFT
  const radius = size * RADIUS
  const canvas = palette.background ?? '#ffffff'
  const lead = contrastFill(palette, canvas)
  const second = readableOn(palette.secondary, canvas, lead)
  const accent = readableOn(palette.accent, canvas, lead)
  const elements: SVGElement[] = []

  switch (mode) {
    case 'prism': {
      const rotation = -90 + seed.range(-18, 18)
      elements.push(
        path(regularPolygonPath(centre, cy, radius, 3, rotation), lead),
        path(discPath(centre + radius * 0.28, cy + radius * 0.18, radius * 0.44), second),
        path(discPath(centre - radius * 0.3, cy - radius * 0.18, radius * 0.2), accent)
      )
      break
    }
    case 'interlock': {
      const dy = seed.range(-radius * 0.12, radius * 0.12)
      elements.push(
        path(
          ringPath(centre - radius * 0.32, cy + dy, radius * 0.64, radius * 0.64, radius * 0.18),
          lead
        ),
        path(
          ringPath(centre + radius * 0.32, cy - dy, radius * 0.64, radius * 0.64, radius * 0.18),
          second
        ),
        path(discPath(centre, cy, radius * 0.2), accent)
      )
      break
    }
    case 'lens': {
      const spread = radius * seed.range(0.26, 0.38)
      elements.push(
        path(discPath(centre - spread, cy, radius * 0.62), lead),
        path(discPath(centre + spread, cy, radius * 0.62), second),
        path(ellipsePath(centre, cy, radius * 0.17, radius * 0.44), accent)
      )
      break
    }
    case 'orbit':
    default: {
      const angle = seed.range(-35, 35)
      elements.push(
        path(ringPath(centre, cy, radius, radius, radius * 0.16), lead),
        path(discPath(centre, cy, radius * 0.4), accent),
        path(
          arcBandPath(centre, cy, radius * 0.74, radius * 0.74, radius * 0.1, angle, angle + 140),
          second
        )
      )
      for (const [index, offset] of [-90, 25].entries()) {
        const spot = polar(centre, cy, radius * 0.86, angle + 180 + offset)
        elements.push(path(discPath(spot.x, spot.y, radius * (index === 0 ? 0.17 : 0.12)), second))
      }
      break
    }
  }

  // Several modes build asymmetric ink around their construction centre (a shifted prism, an arc
  // and its satellites). Move the mark so its measured ink sits on the canvas axis, then set the
  // name on that same axis with a constant gap below the mark's measured bottom; the whole lockup
  // is centred vertically at the end.
  const rawInk = inkBounds(elements)
  if (rawInk !== null) {
    const dx = centre - (rawInk.minX + rawInk.maxX) / 2
    if (dx !== 0) {
      elements.splice(0, elements.length, ...translateElements(elements, dx, 0))
    }
  }
  if (letters !== '') {
    const markInk = inkBounds(elements)
    const tracking = opticalTracking(font, 0.024)
    elements.push(
      wordmarkAtInkTop(
        font,
        letters,
        centre,
        (markInk?.maxY ?? centre) + size * SYMBOL_GAP,
        size * NAME_WIDTH,
        size * NAME_HEIGHT,
        tracking,
        lead
      )
    )
  }

  input.mood.notes.push(
    `Symbol composition: ${mode} mode built from geometric primitives in ${lead}, ${second} and ${accent}${letters === '' ? '.' : ` over "${letters}" set in ${font.family}.`}`
  )

  return centreOnInk(elements, size)
}
