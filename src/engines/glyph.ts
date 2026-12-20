/**
 * Glyph engine — a wordmark built from constructed geometric letterforms.
 *
 * Instead of fetching outlines from the font brain, this engine draws Latin capitals and digits from
 * a compact stroke table on a 4×6 grid: every letter is a set of capsules (filled segments), so the
 * alphabet stays open to any weight, grid and colour treatment. It is the engine for brands that want
 * a designed logotype rather than a typeface sample.
 *
 * Three treatments (`plain`, `tile`, `underline`) and a seeded accent swap give real variation per
 * seed while keeping every stroke aligned to the same grid. When a run contains Han characters the
 * engine switches to the curated Noto Sans SC outlines for that run, because a geometric Latin stroke
 * alphabet cannot construct Chinese glyphs.
 */

import { pathBounds, transformPath } from '../path'
import { contrastFill, readableOn } from '../resolvers/palette-resolver'
import { chamferedRectPath, roundedRectPath, segmentPath } from '../geometry'
import { hasCjk, textPath } from '../text'
import { fitText, opticalTracking } from './metrics'
import { centreOnInk, path, pick, wordmarkLetters } from './shared'
import type { Engine, EngineInput, SVGElement } from '../types'

/** Frame treatments available to the engine. */
export const GLYPH_TREATMENTS: readonly string[] = ['plain', 'tile', 'underline']

/** Thickness of one geometric stroke, in grid units. */
const STROKE = 0.86

/** Width of one glyph cell, in grid units. */
const CELL = 4

/** Gap between adjacent glyphs, in grid units. */
const GAP = 1.15

/** Advance of a word space, in grid units. */
const SPACE = 2.4

/** Stroke polylines, on a 4 × 6 grid with the top at y = 0. */
const GLYPH_LINES: Readonly<Record<string, readonly (readonly (readonly [number, number])[])[]>> = {
  A: [
    [
      [0, 6],
      [0, 2],
      [2, 0],
      [4, 2],
      [4, 6],
    ],
    [
      [0, 4],
      [4, 4],
    ],
  ],
  B: [
    [
      [0, 0],
      [0, 6],
    ],
    [
      [0, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [0, 3],
    ],
    [
      [0, 3],
      [3.2, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [0, 6],
    ],
  ],
  C: [
    [
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
    ],
  ],
  D: [
    [
      [0, 0],
      [0, 6],
    ],
    [
      [0, 0],
      [2.4, 0],
      [4, 1.5],
      [4, 4.5],
      [2.4, 6],
      [0, 6],
    ],
  ],
  E: [
    [
      [4, 0],
      [0, 0],
      [0, 6],
      [4, 6],
    ],
    [
      [0, 3],
      [3.1, 3],
    ],
  ],
  F: [
    [
      [4, 0],
      [0, 0],
      [0, 6],
    ],
    [
      [0, 3],
      [3, 3],
    ],
  ],
  G: [
    [
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 3.2],
      [2.4, 3.2],
    ],
  ],
  H: [
    [
      [0, 0],
      [0, 6],
    ],
    [
      [4, 0],
      [4, 6],
    ],
    [
      [0, 3],
      [4, 3],
    ],
  ],
  I: [
    [
      [1, 0],
      [3, 0],
    ],
    [
      [2, 0],
      [2, 6],
    ],
    [
      [1, 6],
      [3, 6],
    ],
  ],
  J: [
    [
      [1, 0],
      [3.2, 0],
    ],
    [
      [3, 0],
      [3, 5],
      [2, 6],
      [1, 5],
      [1, 4.2],
    ],
  ],
  K: [
    [
      [0, 0],
      [0, 6],
    ],
    [
      [4, 0],
      [0, 3.2],
      [4, 6],
    ],
  ],
  L: [
    [
      [0, 0],
      [0, 6],
      [4, 6],
    ],
  ],
  M: [
    [
      [0, 6],
      [0, 0],
      [2, 2.7],
      [4, 0],
      [4, 6],
    ],
  ],
  N: [
    [
      [0, 6],
      [0, 0],
      [4, 6],
      [4, 0],
    ],
  ],
  O: [
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 1],
      [1, 0],
    ],
  ],
  P: [
    [
      [0, 6],
      [0, 0],
    ],
    [
      [0, 0],
      [3, 0],
      [4, 1],
      [4, 2.4],
      [3, 3.4],
      [0, 3.4],
    ],
  ],
  Q: [
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 1],
      [1, 0],
    ],
    [
      [2.5, 4.4],
      [4.3, 6.2],
    ],
  ],
  R: [
    [
      [0, 6],
      [0, 0],
    ],
    [
      [0, 0],
      [3, 0],
      [4, 1],
      [4, 2.4],
      [3, 3.4],
      [0, 3.4],
    ],
    [
      [2, 3.4],
      [4, 6],
    ],
  ],
  S: [
    [
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
      [0, 2],
      [1, 3],
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  T: [
    [
      [0, 0],
      [4, 0],
    ],
    [
      [2, 0],
      [2, 6],
    ],
  ],
  U: [
    [
      [0, 0],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 0],
    ],
  ],
  V: [
    [
      [0, 0],
      [2, 6],
      [4, 0],
    ],
  ],
  W: [
    [
      [0, 0],
      [1, 6],
      [2, 3.2],
      [3, 6],
      [4, 0],
    ],
  ],
  X: [
    [
      [0, 0],
      [4, 6],
    ],
    [
      [4, 0],
      [0, 6],
    ],
  ],
  Y: [
    [
      [0, 0],
      [2, 3],
      [4, 0],
    ],
    [
      [2, 3],
      [2, 6],
    ],
  ],
  Z: [
    [
      [0, 0],
      [4, 0],
      [0, 6],
      [4, 6],
    ],
  ],
  '0': [
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 1],
      [1, 0],
    ],
    [
      [1.1, 4.8],
      [2.9, 1.2],
    ],
  ],
  '1': [
    [
      [1, 1.2],
      [2.1, 0],
      [2.1, 6],
    ],
    [
      [1, 6],
      [3.2, 6],
    ],
  ],
  '2': [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2.4],
      [0, 6],
      [4, 6],
    ],
  ],
  '3': [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [1.6, 3],
    ],
    [
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  '4': [
    [
      [3.1, 6],
      [3.1, 0],
      [0, 4.1],
      [4, 4.1],
    ],
  ],
  '5': [
    [
      [4, 0],
      [0, 0],
      [0, 2.8],
      [3, 2.8],
      [4, 3.8],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
    ],
  ],
  '6': [
    [
      [3.4, 0],
      [1, 0],
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 3.7],
      [3, 2.8],
      [0, 2.8],
    ],
  ],
  '7': [
    [
      [0, 0],
      [4, 0],
      [1.6, 6],
    ],
  ],
  '8': [
    [
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2.2],
      [3, 3],
      [1, 3],
      [0, 2.2],
      [0, 1],
      [1, 0],
    ],
    [
      [1, 3],
      [0, 4],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [3, 3],
    ],
  ],
  '9': [
    [
      [4, 3.2],
      [1, 3.2],
      [0, 2.3],
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 5],
      [3, 6],
      [0.6, 6],
    ],
  ],
}

/** Cached path per character, so repeated letters reuse one constructed form. */
const GLYPH_PATH_CACHE = new Map<string, string>()

/** Builds the stroke path for one character, or `null` when the table has no entry. */
function strokeGlyph(letter: string): string | null {
  const cached = GLYPH_PATH_CACHE.get(letter)
  if (cached !== undefined) {
    return cached
  }
  const lines = GLYPH_LINES[letter]
  if (lines === undefined) {
    return null
  }
  const parts: string[] = []
  for (const line of lines) {
    for (let index = 1; index < line.length; index++) {
      const [x1, y1] = line[index - 1] as readonly [number, number]
      const [x2, y2] = line[index] as readonly [number, number]
      parts.push(segmentPath(x1, y1, x2, y2, STROKE))
    }
  }
  const d = parts.join(' ')
  GLYPH_PATH_CACHE.set(letter, d)
  return d
}

/** A constructed run in grid units, measured from its drawn ink. */
interface GlyphRun {
  /** Combined path data. */
  path: string
  /** Measured ink width in grid units. */
  width: number
  /** Measured ink height in grid units. */
  height: number
  /** Measured horizontal centre of the ink. */
  centreX: number
  /** Measured vertical centre of the ink. */
  centreY: number
}

/** Builds one combined path for the drawable characters of a run. */
function customGlyphRun(letters: string): GlyphRun | null {
  const parts: string[] = []
  let cursor = 0
  let previousGlyph = false
  for (const letter of letters.toUpperCase()) {
    if (letter === ' ') {
      cursor += SPACE
      previousGlyph = false
      continue
    }
    const glyph = strokeGlyph(letter)
    if (glyph === null) {
      continue
    }
    if (previousGlyph) {
      cursor += GAP
    }
    parts.push(transformPath(glyph, 1, cursor, 0))
    cursor += CELL
    previousGlyph = true
  }
  if (parts.length === 0) {
    return null
  }
  const data = parts.join(' ')
  // Measure the strokes themselves. Butt-ended segments do not extend past the last glyph's right
  // cell edge, and different glyphs carry different outer bounds, so the nominal cursor box is not
  // the ink box: placing on the cursor left short and terminal-letter runs visibly off the tile,
  // the underline and the axis beneath them.
  const bounds = pathBounds(data)
  if (bounds === null) {
    return null
  }
  return {
    path: data,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY,
    centreX: (bounds.minX + bounds.maxX) / 2,
    centreY: (bounds.minY + bounds.maxY) / 2,
  }
}

/**
 * Draws a custom geometric wordmark.
 *
 * @param input - The engine input.
 * @returns The SVG elements that make up the mark.
 */
export const glyph: Engine = (input: EngineInput): SVGElement[] => {
  const { palette, font, seed, size } = input
  const letters = wordmarkLetters(input)
  if (letters === '') {
    return []
  }

  const treatment = pick(GLYPH_TREATMENTS, seed, input.request.preferences.treatment)
  const accentLeads = seed.chance(0.45)
  const centre = size / 2
  const canvas = palette.background ?? '#ffffff'
  const baseInk = contrastFill(palette, canvas)
  const accentInk = readableOn(palette.accent, canvas, baseInk)
  const elements: SVGElement[] = []

  const tileHalf = size * 0.32
  const tilePadding = size * 0.07
  const inner = tileHalf * 2 - tilePadding * 2
  const maxWidth = treatment === 'tile' ? inner : size * 0.76
  const maxHeight = treatment === 'tile' ? inner : size * 0.34

  let textFill = accentLeads ? accentInk : baseInk
  let tileFill: string | null = null
  if (treatment === 'tile') {
    const tileRole = pick(['primary', 'accent'] as const, seed)
    tileFill =
      tileRole === 'accent'
        ? readableOn(palette.accent, canvas, baseInk)
        : readableOn(palette.primary, canvas, baseInk)
    textFill = contrastFill(palette, tileFill)
    const tile = seed.chance(0.5)
      ? roundedRectPath(
          centre - tileHalf,
          centre - tileHalf,
          tileHalf * 2,
          tileHalf * 2,
          size * seed.range(0.03, 0.09)
        )
      : chamferedRectPath(centre, centre, tileHalf, tileHalf * seed.range(0.16, 0.3))
    elements.push(path(tile, tileFill))
  }

  let inkBottom = centre
  let inkWidth = 0
  if (hasCjk(letters)) {
    const tracking = opticalTracking(font, 0.01)
    const fitted = fitText(
      font,
      letters,
      centre,
      centre - maxHeight / 2,
      maxWidth,
      maxHeight,
      tracking
    )
    elements.push(
      path(textPath(font, letters, fitted.left, fitted.top, fitted.scale, tracking), textFill)
    )
    inkWidth = fitted.ink.width
    inkBottom = fitted.top + fitted.ink.offsetY + fitted.ink.height
  } else {
    const run = customGlyphRun(letters)
    if (run === null) {
      return elements
    }
    const scale = Math.min(maxWidth / run.width, maxHeight / run.height)
    const placed = transformPath(
      run.path,
      scale,
      centre - run.centreX * scale,
      centre - run.centreY * scale
    )
    elements.push(path(placed, textFill))
    inkWidth = run.width * scale
    inkBottom = centre + (run.height * scale) / 2
  }

  if (treatment === 'underline') {
    const thickness = size * 0.022
    const underlineWidth = Math.min(inkWidth, size * 0.56)
    const gap = size * 0.032
    elements.push(
      path(
        roundedRectPath(
          centre - underlineWidth / 2,
          inkBottom + gap,
          underlineWidth,
          thickness,
          thickness / 2
        ),
        accentInk
      )
    )
  }

  const tileNote = tileFill === null ? '' : ` reversed out of a ${tileFill} tile`
  const underlineNote = treatment === 'underline' ? ' with an accent rule beneath' : ''
  input.mood.notes.push(
    `Glyph wordmark: ${letters} constructed from geometric strokes in ${textFill}${tileNote}${underlineNote}, ${treatment} treatment.${
      hasCjk(letters) ? ' Han characters use the curated Noto Sans SC outlines.' : ''
    }`
  )

  return centreOnInk(elements, size)
}
