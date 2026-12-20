import { describe, expect, it } from 'vitest'
import { ENGINES } from '../src/engine-router'
import { CONTAINERS, LETTER_LAYOUTS, containerPath } from '../src/engines/shared'
import { findFont, findIcon, findPalette } from '../src/brain/index'
import { normaliseConfig } from '../src/generate'
import { MoodResolver } from '../src/mood-resolver'
import { pathBounds } from '../src/path'
import { flatten, isPainted } from '../src/sample'
import { SeedResolver } from '../src/seed-resolver'
import type { EngineInput, FontEntry } from '../src/types'

/**
 * Monogram containment in the real container silhouette.
 *
 * A bounding-box check cannot see a two-letter run poking through a shield's sloped flanks or a
 * squircle's cut corners: the container's box is wider at every row than the container itself. These
 * cases flatten the actual glyph outlines and test every point against the painted container path,
 * across every container, every layout, several typefaces and letter pairs.
 */

const SIZE = 512
const CENTRE = SIZE / 2

/** Resolves a fixture font, failing loudly if the brain drops it. */
function giveFont(id: string): FontEntry {
  const font = findFont(id)
  if (font === undefined) {
    throw new Error(`missing fixture font ${id}`)
  }
  return font
}

const palette = findPalette('ink-monolith')!

/** A spread of typefaces: wide display, narrow geometric, serif and bold. */
const FIXTURE_FONTS = [
  giveFont('inter-regular'),
  giveFont('archivo-black'),
  giveFont('work-sans-medium'),
  giveFont('plex-serif-semibold'),
  giveFont('space-grotesk-bold'),
]

/** Pairs and single initials with wide and round shapes. */
const PAIRS = ['FO', 'MW', 'SG', 'II', 'OQ', 'AV', 'W', 'Q']

function makeMonogramInput(
  font: FontEntry,
  letters: string,
  container: string,
  layout: string
): EngineInput {
  const request = normaliseConfig({
    name: letters,
    size: SIZE,
    preferences: { container, layout },
  })
  const mood = new MoodResolver().resolve('tech, minimal')
  return {
    request,
    mood: { ...mood, notes: [] },
    palette,
    font,
    icon: findIcon('hexagon-node')!,
    engine: 'monogram',
    seed: new SeedResolver('monogram-containment', `${container}-${layout}-${letters}`),
    index: 0,
    size: SIZE,
    letters,
  }
}

/** Every flattened point of a path's edges. */
function pathPoints(d: string): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = []
  for (const edge of flatten(d)) {
    points.push({ x: edge.x1, y: edge.y1 }, { x: edge.x2, y: edge.y2 })
  }
  return points
}

describe('monogram containment', () => {
  it('keeps every glyph outline point inside the painted container', () => {
    for (const container of CONTAINERS) {
      const geometry = pathBounds(containerPath(container, CENTRE, CENTRE, SIZE * 0.42))
      expect(geometry, container).not.toBeNull()
      for (const layout of LETTER_LAYOUTS) {
        for (const font of FIXTURE_FONTS) {
          for (const letters of PAIRS) {
            const input = makeMonogramInput(font, letters, container, layout)
            const elements = ENGINES.monogram(input)
            expect(elements, `${container}/${layout}/${font.id}/${letters}`).toHaveLength(2)
            const containerD = String(elements[0]?.attrs['d'] ?? '')
            const letterD = String(elements[1]?.attrs['d'] ?? '')
            const containerEdges = flatten(containerD)
            const points = pathPoints(letterD)
            expect(points.length, `${container}/${letters}: no letter ink`).toBeGreaterThan(0)
            for (const point of points) {
              expect(
                isPainted(containerEdges, point.x, point.y),
                `${container}/${layout}/${font.id}/${letters} letter point (${point.x.toFixed(1)}, ${point.y.toFixed(1)}) escapes the container`
              ).toBe(true)
            }
            // Fitting scales uniformly about the container centre, so the letters stay centred on it.
            const lettersBox = pathBounds(letterD)
            const containerBox = pathBounds(containerD)
            if (lettersBox === null || containerBox === null) {
              throw new Error(`${container}/${letters}: missing bounds`)
            }
            expect(
              (lettersBox.minX + lettersBox.maxX) / 2,
              `${container}/${layout}/${font.id}/${letters} x`
            ).toBeCloseTo((containerBox.minX + containerBox.maxX) / 2, 0)
            expect(
              (lettersBox.minY + lettersBox.maxY) / 2,
              `${container}/${layout}/${font.id}/${letters} y`
            ).toBeCloseTo((containerBox.minY + containerBox.maxY) / 2, 0)
          }
        }
      }
    }
  })

  it('does not collapse the letters to fit a tapered container', () => {
    for (const container of CONTAINERS) {
      for (const letters of ['FO', 'MW', 'SG']) {
        const elements = ENGINES.monogram(
          makeMonogramInput(giveFont('inter-regular'), letters, container, 'side-by-side')
        )
        const lettersBox = pathBounds(String(elements[1]?.attrs['d'] ?? ''))
        const containerBox = pathBounds(String(elements[0]?.attrs['d'] ?? ''))
        if (lettersBox === null || containerBox === null) {
          throw new Error(`${container}/${letters}: missing bounds`)
        }
        const containerWidth = containerBox.maxX - containerBox.minX
        const containerHeight = containerBox.maxY - containerBox.minY
        const inkWidth = lettersBox.maxX - lettersBox.minX
        const inkHeight = lettersBox.maxY - lettersBox.minY
        expect(inkWidth, `${container}/${letters} width`).toBeGreaterThan(containerWidth * 0.25)
        expect(inkHeight, `${container}/${letters} height`).toBeGreaterThan(containerHeight * 0.2)
      }
    }
  })
})
