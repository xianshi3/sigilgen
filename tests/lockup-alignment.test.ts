import { describe, expect, it } from 'vitest'
import { ENGINES } from '../src/engine-router'
import { GLYPH_TREATMENTS } from '../src/engines/glyph'
import { SYMBOL_MODES } from '../src/engines/symbol'
import { generateLogos, normaliseConfig } from '../src/generate'
import { ICON_CONCEPTS, RECIPES, findFont, findIcon, findPalette } from '../src/brain/index'
import { MoodResolver } from '../src/mood-resolver'
import { pathBounds, type Bounds } from '../src/path'
import { measureScene, sceneFromLogo } from '../src/scene'
import { SeedResolver } from '../src/seed-resolver'
import type { EngineInput, EngineName, SVGElement } from '../src/types'

/**
 * Lockup alignment across the named marks.
 *
 * Centring the union of a logo on the canvas can still hide a mark that sits off-axis, or a name
 * whose gap under the icon changes from one variant to the next. These cases assert the parts a
 * reader sees: the mark's ink and the wordmark share the canvas axis, the gap between them is the
 * same for every variant and icon, a ring and its mark share one centre, and the whole ink box stays
 * centred on the canvas.
 */

const SIZE = 512
const CENTRE = SIZE / 2
const TOLERANCE = 0.6
const GAP_SPREAD = 0.5

const moodResolver = new MoodResolver()
const palette = findPalette('ink-monolith')
const font = findFont('inter-regular')
const icon = findIcon('coffee-cup')

if (palette === undefined || font === undefined || icon === undefined) {
  throw new Error('the brain is missing the alignment fixtures')
}

/** Union of the bounds of a list of engine elements. */
function union(elements: readonly SVGElement[]): Bounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const element of elements) {
    const bounds = pathBounds(String(element.attrs['d'] ?? ''))
    if (bounds === null) {
      continue
    }
    minX = Math.min(minX, bounds.minX)
    minY = Math.min(minY, bounds.minY)
    maxX = Math.max(maxX, bounds.maxX)
    maxY = Math.max(maxY, bounds.maxY)
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
}

/** Horizontal centre of a bounds box. */
function centreX(box: Bounds): number {
  return (box.minX + box.maxX) / 2
}

/** Vertical centre of a bounds box. */
function centreY(box: Bounds): number {
  return (box.minY + box.maxY) / 2
}

/** Expects two measured positions to agree to within a sub-pixel tolerance. */
function expectClose(actual: number, expected: number, label: string): void {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(
    TOLERANCE
  )
}

/** Builds a synthetic engine input for direct engine calls. */
function makeInput(overrides: Partial<EngineInput> = {}): EngineInput {
  const request = normaliseConfig({ name: 'Acme', keywords: 'tech, minimal' })
  return {
    request,
    mood: { ...moodResolver.resolve('tech, minimal'), notes: [] },
    palette: palette!,
    font: font!,
    icon: icon!,
    recipe: null,
    concept: null,
    engine: 'recipe',
    seed: new SeedResolver('lockup-alignment', 0),
    index: 0,
    size: SIZE,
    letters: request.letters,
    ...overrides,
  }
}

/** Measured boxes of a generated logo, from the scene measurement the studio and QA use. */
function measuredParts(logo: ReturnType<typeof generateLogos>[number], title: string): Bounds[] {
  const measured = measureScene(sceneFromLogo(logo, title))
  return measured.elements.map(element => {
    const { bounds } = element
    if (bounds === null) {
      throw new Error('a scene element was reported without bounds')
    }
    return {
      minX: bounds.x,
      minY: bounds.y,
      maxX: bounds.x + bounds.width,
      maxY: bounds.y + bounds.height,
    }
  })
}

describe('recipe lockups', () => {
  it('aligns every recipe variant on the axis with one constant gap', () => {
    for (const mode of ['literal', 'hybrid'] as const) {
      for (const recipe of RECIPES) {
        const logos = generateLogos({
          name: recipe.title,
          keywords: recipe.id,
          engine: 'recipe',
          variations: recipe.variants.length,
          seed: 0,
          preferences: { mode },
        })
        const gaps: number[] = []
        for (const [index, logo] of logos.entries()) {
          const boxes = measuredParts(logo, recipe.title)
          const text = boxes.at(-1)
          if (boxes.length < 2 || text === undefined) {
            throw new Error(`${recipe.id}/${mode}/${index}: expected mark and wordmark`)
          }
          const marks = mode === 'hybrid' ? boxes.slice(1, -1) : boxes.slice(0, -1)
          const markBox = unionBoundsOf(marks)
          const structure = mode === 'hybrid' ? boxes[0]! : markBox
          // Whole ink box is centred on the canvas.
          const all = unionBoundsOf(boxes)
          expectClose(centreX(all), CENTRE, `${recipe.id}/${mode}/${index} ink x`)
          expectClose(centreY(all), CENTRE, `${recipe.id}/${mode}/${index} ink y`)
          // The mark and the wordmark share the same vertical axis.
          expectClose(centreX(markBox), CENTRE, `${recipe.id}/${mode}/${index} mark x`)
          expectClose(centreX(text), CENTRE, `${recipe.id}/${mode}/${index} text x`)
          // A hybrid mark is centred inside its ring, not merely inside its bounds.
          if (mode === 'hybrid') {
            const ring = boxes[0]!
            expectClose(centreX(markBox), centreX(ring), `${recipe.id}/${index} ring x`)
            expectClose(centreY(markBox), centreY(ring), `${recipe.id}/${index} ring y`)
          }
          gaps.push(text.minY - structure.maxY)
        }
        expect(
          Math.max(...gaps) - Math.min(...gaps),
          `${recipe.id}/${mode} gap spread`
        ).toBeLessThanOrEqual(GAP_SPREAD)
        for (const gap of gaps) {
          expect(gap, `${recipe.id}/${mode} gap`).toBeGreaterThan(0.04 * SIZE)
          expect(gap, `${recipe.id}/${mode} gap`).toBeLessThan(0.08 * SIZE)
        }
      }
    }
  })

  it('centres every icon-backed concept in its ring or over its name with a constant gap', () => {
    const gaps = new Map<'literal' | 'hybrid', number[]>()
    gaps.set('literal', [])
    gaps.set('hybrid', [])
    for (const concept of ICON_CONCEPTS) {
      const conceptIcon = findIcon(concept.iconKey ?? '')
      const conceptPalette = findPalette(concept.paletteIds[0] ?? '')
      if (conceptIcon === undefined || conceptPalette === undefined) {
        throw new Error(`${concept.id}: missing icon or palette`)
      }
      for (const mode of ['literal', 'hybrid'] as const) {
        const request = normaliseConfig({
          name: 'Acme',
          keywords: 'coffee',
          preferences: { mode },
        })
        const elements = ENGINES.recipe(
          makeInput({
            request,
            icon: conceptIcon,
            concept,
            palette: conceptPalette,
            seed: new SeedResolver('lockup-icon', `${concept.id}-${mode}`),
          })
        )
        expect(elements, `${concept.id}/${mode}`).toHaveLength(mode === 'hybrid' ? 3 : 2)
        const all = union(elements)
        const mark = union(elements.slice(1, -1)) ?? union(elements.slice(0, -1))
        const text = union([elements.at(-1) as SVGElement])
        if (all === null || mark === null || text === null) {
          throw new Error(`${concept.id}/${mode}: missing ink`)
        }
        expectClose(centreX(all), CENTRE, `${concept.id}/${mode} ink x`)
        expectClose(centreY(all), CENTRE, `${concept.id}/${mode} ink y`)
        expectClose(centreX(mark), CENTRE, `${concept.id}/${mode} mark x`)
        expectClose(centreX(text), CENTRE, `${concept.id}/${mode} text x`)
        const structure = mode === 'hybrid' ? union([elements[0] as SVGElement]) : mark
        if (structure === null) {
          throw new Error(`${concept.id}/${mode}: missing ring`)
        }
        if (mode === 'hybrid') {
          expectClose(centreX(mark), centreX(structure), `${concept.id} ring x`)
          expectClose(centreY(mark), centreY(structure), `${concept.id} ring y`)
        }
        gaps.get(mode)!.push(text.minY - structure.maxY)
      }
    }
    for (const mode of ['literal', 'hybrid'] as const) {
      const values = gaps.get(mode)!
      expect(values.length).toBe(ICON_CONCEPTS.length)
      expect(
        Math.max(...values) - Math.min(...values),
        `${mode} icon gap spread`
      ).toBeLessThanOrEqual(GAP_SPREAD)
    }
  })

  it('aligns the seeded fallback with the same axis and gap', () => {
    const gaps: number[] = []
    for (let round = 0; round < 12; round++) {
      const elements = ENGINES.recipe(
        makeInput({
          recipe: null,
          icon: null,
          seed: new SeedResolver('fallback-align', round),
        })
      )
      const all = union(elements)
      const text = union([elements.at(-1) as SVGElement])
      const mark = union(elements.slice(0, -1))
      if (all === null || mark === null || text === null) {
        throw new Error(`fallback/${round}: missing ink`)
      }
      expectClose(centreX(all), CENTRE, `fallback/${round} ink x`)
      expectClose(centreY(all), CENTRE, `fallback/${round} ink y`)
      expectClose(centreX(mark), CENTRE, `fallback/${round} mark x`)
      expectClose(centreX(text), CENTRE, `fallback/${round} text x`)
      gaps.push(text.minY - mark.maxY)
    }
    expect(Math.max(...gaps) - Math.min(...gaps), 'fallback gap spread').toBeLessThanOrEqual(
      GAP_SPREAD
    )
  })

  it('centres a standalone recipe mark without a wordmark', () => {
    for (const mode of ['abstract', 'literal', 'hybrid'] as const) {
      for (const recipe of RECIPES) {
        const elements = ENGINES.recipe(
          makeInput({
            recipe,
            icon: null,
            letters: '',
            request: normaliseConfig({
              name: recipe.title,
              keywords: recipe.id,
              preferences: { mode },
            }),
          })
        )
        const all = union(elements)
        expect(all, `${recipe.id}/${mode}/mark-only`).not.toBeNull()
        if (all === null) {
          continue
        }
        expectClose(centreX(all), CENTRE, `${recipe.id}/${mode} mark-only x`)
        expectClose(centreY(all), CENTRE, `${recipe.id}/${mode} mark-only y`)
      }
    }
  })
})

/** Union of already-measured boxes, separate from the engine-element union helper. */
function unionBoundsOf(boxes: readonly Bounds[]): Bounds {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const box of boxes) {
    minX = Math.min(minX, box.minX)
    minY = Math.min(minY, box.minY)
    maxX = Math.max(maxX, box.maxX)
    maxY = Math.max(maxY, box.maxY)
  }
  return { minX, minY, maxX, maxY }
}

describe('symbol and glyph lockups', () => {
  const NAMES = ['Acme', 'Vela', 'Northwind Coffee', 'Ledgerly', 'IIII', 'Kite & Co']

  it('aligns the symbol ink with the wordmark on one axis and gap', () => {
    const gaps: number[] = []
    for (const mode of SYMBOL_MODES) {
      for (const name of NAMES) {
        for (const logo of generateLogos({
          name,
          keywords: 'tech, minimal',
          engine: 'symbol',
          variations: 1,
          seed: 0,
          preferences: { mode },
        })) {
          const boxes = measuredParts(logo, name)
          const text = boxes.at(-1)
          if (text === undefined || boxes.length < 2) {
            throw new Error(`symbol/${mode}/${name}: expected mark and wordmark`)
          }
          const mark = unionBoundsOf(boxes.slice(0, -1))
          const all = unionBoundsOf(boxes)
          expectClose(centreX(all), CENTRE, `symbol/${mode}/${name} ink x`)
          expectClose(centreY(all), CENTRE, `symbol/${mode}/${name} ink y`)
          expectClose(centreX(mark), CENTRE, `symbol/${mode}/${name} mark x`)
          expectClose(centreX(text), CENTRE, `symbol/${mode}/${name} text x`)
          gaps.push(text.minY - mark.maxY)
        }
      }
    }
    expect(Math.max(...gaps) - Math.min(...gaps), 'symbol gap spread').toBeLessThanOrEqual(
      GAP_SPREAD
    )
  })

  it('centres glyph text with its tile and underline across treatments', () => {
    for (const treatment of GLYPH_TREATMENTS) {
      for (const name of NAMES) {
        for (const logo of generateLogos({
          name,
          engine: 'glyph',
          variations: 3,
          seed: 0,
          preferences: { treatment },
        })) {
          const boxes = measuredParts(logo, name)
          const all = unionBoundsOf(boxes)
          expectClose(centreX(all), CENTRE, `glyph/${treatment}/${name} ink x`)
          expectClose(centreY(all), CENTRE, `glyph/${treatment}/${name} ink y`)
          for (const box of boxes) {
            expectClose(centreX(box), CENTRE, `glyph/${treatment}/${name} element x`)
            if (treatment === 'tile') {
              expectClose(centreY(box), CENTRE, `glyph/${treatment}/${name} element y`)
            }
          }
        }
      }
    }
  })
})

describe('wordmark and emblem lockups', () => {
  const NAMES = ['Acme', 'Vela', 'Northwind Coffee', 'Ledgerly', 'IIII', 'Kite & Co']

  it('aligns wordmark pictogram and name on the same axis', () => {
    const verticalGaps: number[] = []
    for (const layout of ['horizontal', 'vertical'] as const) {
      for (const treatment of ['plain', 'badge', 'rule'] as const) {
        for (const name of NAMES) {
          for (const logo of generateLogos({
            name,
            keywords: 'tech, minimal',
            engine: 'wordmark',
            variations: 1,
            seed: 0,
            preferences: { layout, treatment },
          })) {
            const boxes = measuredParts(logo, name)
            const text = boxes.at(-1)
            if (text === undefined || boxes.length < 2) {
              throw new Error(`wordmark/${layout}/${treatment}/${name}: missing lockup parts`)
            }
            const mark = unionBoundsOf(boxes.slice(0, -1))
            const all = unionBoundsOf(boxes)
            expectClose(centreX(all), CENTRE, `wordmark/${layout}/${treatment}/${name} ink x`)
            expectClose(centreY(all), CENTRE, `wordmark/${layout}/${treatment}/${name} ink y`)
            if (layout === 'horizontal') {
              expectClose(centreY(mark), CENTRE, `wordmark/${treatment}/${name} mark y`)
              expectClose(centreY(text), CENTRE, `wordmark/${treatment}/${name} text y`)
            } else {
              expectClose(centreX(mark), CENTRE, `wordmark/${treatment}/${name} mark x`)
              expectClose(centreX(text), CENTRE, `wordmark/${treatment}/${name} text x`)
              verticalGaps.push(text.minY - mark.maxY)
            }
          }
        }
      }
    }
    expect(
      Math.max(...verticalGaps) - Math.min(...verticalGaps),
      'vertical wordmark gap spread'
    ).toBeLessThanOrEqual(GAP_SPREAD)
  })

  it('centres icon and name on one axis inside every emblem frame', () => {
    for (const frame of ['shield', 'hexagon', 'circle', 'banner'] as const) {
      const gaps: number[] = []
      for (const name of NAMES) {
        for (const logo of generateLogos({
          name,
          keywords: 'tech, minimal',
          engine: 'emblem',
          variations: 1,
          seed: 0,
          preferences: { frame },
        })) {
          const boxes = measuredParts(logo, name)
          const text = boxes.at(-1)
          if (text === undefined || boxes.length < 3) {
            throw new Error(`emblem/${frame}/${name}: expected frame, icon and name`)
          }
          const frameBox = boxes[0]!
          const iconBox = unionBoundsOf(boxes.slice(1, -1))
          const mark = unionBoundsOf([frameBox, iconBox])
          const all = unionBoundsOf(boxes)
          expectClose(centreX(all), CENTRE, `emblem/${frame}/${name} ink x`)
          expectClose(centreY(all), CENTRE, `emblem/${frame}/${name} ink y`)
          expectClose(centreX(frameBox), CENTRE, `emblem/${frame}/${name} frame x`)
          expectClose(centreX(iconBox), CENTRE, `emblem/${frame}/${name} icon x`)
          expectClose(centreX(text), CENTRE, `emblem/${frame}/${name} text x`)
          gaps.push(text.minY - iconBox.maxY)
          expect(mark.minX).toBeLessThanOrEqual(iconBox.minX)
          expect(mark.maxX).toBeGreaterThanOrEqual(iconBox.maxX)
        }
      }
      expect(
        Math.max(...gaps) - Math.min(...gaps),
        `emblem/${frame} gap spread`
      ).toBeLessThanOrEqual(GAP_SPREAD)
    }
  })
})

describe('all engines', () => {
  const ENGINES_TO_AUDIT: EngineName[] = [
    'monogram',
    'wordmark',
    'lettermark',
    'apparatus',
    'construct',
    'abstract',
    'emblem',
    'pictogram',
    'badge',
    'plate',
    'halftone',
    'scanline',
    'glyph',
    'symbol',
    'recipe',
  ]
  // A lettermark's accent hangs below the baseline on purpose and several apparatus styles sit
  // deliberately heavier on one vertical side; both are still horizontally centred. Every other
  // engine centres its whole ink box on both axes.
  const VERTICAL_INTENTIONAL = new Set<EngineName>(['lettermark', 'apparatus'])

  it('keeps every engine centred on the canvas', () => {
    for (const engine of ENGINES_TO_AUDIT) {
      for (const name of ['Acme', 'Northwind Coffee', 'IIII']) {
        for (const logo of generateLogos({
          name,
          keywords: 'tech, minimal',
          engine,
          variations: 3,
          seed: 0,
        })) {
          const measured = measureScene(sceneFromLogo(logo, name))
          const box = measured.ink
          if (box === null) {
            throw new Error(`${engine}/${name}: no ink`)
          }
          const cx = box.x + box.width / 2
          const cy = box.y + box.height / 2
          expectClose(cx, CENTRE, `${engine}/${name} ink x`)
          if (!VERTICAL_INTENTIONAL.has(engine)) {
            expectClose(cy, CENTRE, `${engine}/${name} ink y`)
          }
          expect(box.x, `${engine}/${name} escapes left`).toBeGreaterThanOrEqual(-0.5)
          expect(box.y, `${engine}/${name} escapes top`).toBeGreaterThanOrEqual(-0.5)
          expect(box.x + box.width, `${engine}/${name} escapes right`).toBeLessThanOrEqual(
            SIZE + 0.5
          )
          expect(box.y + box.height, `${engine}/${name} escapes bottom`).toBeLessThanOrEqual(
            SIZE + 0.5
          )
        }
      }
    }
  })
})
