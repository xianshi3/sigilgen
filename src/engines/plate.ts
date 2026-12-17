/**
 * Plate engine — flat app-tile compositions with layered depth.
 *
 * Modern product brands are often built from a single rounded tile: one solid field, one pictogram or
 * pair of initials, and depth created by concentric layers rather than by gradients or shadows. The
 * plate engine is that pattern, drawn deterministically.
 *
 * Three shapes (`squircle`, `circle`, `hexagon`) and three depth modes (`solid`, `ring`, `lens`) are
 * enough to cover the common tile grammars without ever leaving the flat contract:
 *
 * - `solid`: one filled tile with the pictogram or initials centred inside it.
 * - `ring`: the same tile with a concentric ring drawn around the content, leaving the field visible
 *   between the two rings.
 * - `lens`: an inset disc in the contrasting palette colour, so the content sits inside a portal.
 *
 * Every layer is centred on the canvas centre, so the composition cannot drift off-axis. The tile fill
 * is chosen from the palette colours that actually read against the canvas, and the content colour is
 * chosen for contrast against the layer it sits on, so the mark survives at 16px.
 */

import { discPath, ringPath } from '../geometry'
import { contrastFill, contrastRatio } from '../resolvers/palette-resolver'
import { textPath } from '../text'
import { fitText, opticalTracking } from './metrics'
import { containerPath, monogramLetters, path, pick, placeIcon } from './shared'
import type { Engine, EngineInput, PaletteEntry, SVGElement } from '../types'

/** Tile shapes available to the engine. */
export const PLATE_SHAPES: readonly string[] = ['squircle', 'circle', 'hexagon']

/** Depth modes available to the engine. */
export const PLATE_MODES: readonly string[] = ['solid', 'ring', 'lens']

/** Fraction of the canvas the tile radius occupies. */
const PLATE_RATIO = 0.41

/** Content box in solid mode, as a fraction of the canvas. */
const SOLID_BOX = 0.4

/** Ring radius and weight in ring mode, as fractions of the tile radius. */
const RING_RADIUS = 0.7
const RING_WEIGHT = 0.05

/** Content box in ring mode, as a fraction of the canvas. */
const RING_BOX = 0.34

/** Lens disc radius in lens mode, as a fraction of the tile radius. */
const LENS_RATIO = 0.63

/** Content box in lens mode, as a fraction of the canvas. */
const LENS_BOX = 0.31

/** Minimum contrast ratio a tile fill must clear against the canvas. */
const MIN_TILE_CONTRAST = 2

/**
 * Palette colours usable as a tile fill on the given canvas.
 *
 * A palette colour equal to the canvas vanishes, and a near-canvas tint (an accent on its own paper)
 * reads as a printing mistake rather than a tile. When no palette colour clears the floor, the
 * resolver's contrast pick keeps the plate visible instead of dropping the mark.
 *
 * @param palette - The resolved palette.
 * @param canvas - The canvas colour the output sits on.
 * @returns One or more candidate tile fills.
 */
function tileCandidates(palette: PaletteEntry, canvas: string): string[] {
  const raw = [palette.primary, palette.secondary, palette.accent, palette.highlight]
  const seen = new Set<string>()
  const usable: string[] = []
  for (const candidate of raw) {
    if (candidate === undefined || seen.has(candidate) || candidate === canvas) {
      continue
    }
    seen.add(candidate)
    if (contrastRatio(candidate, canvas) >= MIN_TILE_CONTRAST) {
      usable.push(candidate)
    }
  }
  return usable.length > 0 ? usable : [contrastFill(palette, canvas)]
}

/**
 * Draws the tile's content: the resolved pictogram, or the initials when there is no pictogram.
 *
 * @param input - The engine input.
 * @param centre - Canvas centre.
 * @param box - Side length of the square the content must fit.
 * @param fill - Content colour.
 * @returns The content element, or `null` when neither pictogram nor letters exist.
 */
function content(input: EngineInput, centre: number, box: number, fill: string): SVGElement | null {
  if (input.icon !== null) {
    return placeIcon(input.icon, centre - box / 2, centre - box / 2, box, fill)
  }
  const letters = monogramLetters(input)
  if (letters === '') {
    return null
  }
  const tracking = letters.length > 1 ? opticalTracking(input.font, -0.025) : 0
  const fitted = fitText(input.font, letters, centre, centre - box / 2, box, box, tracking)
  return path(textPath(input.font, letters, fitted.left, fitted.top, fitted.scale, tracking), fill)
}

/**
 * Draws a flat tile mark with concentric depth.
 *
 * @param input - The engine input.
 * @returns The SVG elements that make up the mark.
 */
export const plate: Engine = (input: EngineInput): SVGElement[] => {
  const { palette, seed, size } = input
  const centre = size / 2
  const radius = size * PLATE_RATIO
  const canvas = palette.background ?? '#ffffff'
  const shape = pick(PLATE_SHAPES, seed, input.request.preferences.container)
  const mode = pick(PLATE_MODES, seed, input.request.preferences.mode)
  const tileFill = pick(tileCandidates(palette, canvas), seed)
  const elements: SVGElement[] = [path(containerPath(shape, centre, centre, radius), tileFill)]

  if (mode === 'ring') {
    const ringFill = contrastFill(palette, tileFill)
    elements.push(
      path(
        ringPath(centre, centre, radius * RING_RADIUS, radius * RING_RADIUS, radius * RING_WEIGHT),
        ringFill
      )
    )
    const inner = content(input, centre, size * RING_BOX, ringFill)
    elements.push(inner ?? path(discPath(centre, centre, radius * 0.2), ringFill))
  } else if (mode === 'lens') {
    const lensFill = contrastFill(palette, tileFill)
    elements.push(path(discPath(centre, centre, radius * LENS_RATIO), lensFill))
    const innerFill = contrastFill(palette, lensFill)
    const inner = content(input, centre, size * LENS_BOX, innerFill)
    elements.push(inner ?? path(discPath(centre, centre, radius * 0.14), innerFill))
  } else {
    const fill = contrastFill(palette, tileFill)
    const inner = content(input, centre, size * SOLID_BOX, fill)
    elements.push(inner ?? path(discPath(centre, centre, radius * 0.24), fill))
  }

  const subject = input.icon === null ? 'initials' : `pictogram "${input.icon.key}"`
  input.mood.notes.push(
    `Plate in ${mode} mode: a ${shape} tile in ${tileFill} carrying the ${subject}, with concentric flat layers and no gradient.`
  )
  return elements
}
