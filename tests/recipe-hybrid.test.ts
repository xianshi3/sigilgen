import { describe, expect, it } from 'vitest'
import { ICON_CONCEPTS, RECIPES, findFont, findIcon, findPalette } from '../src/brain/index'
import { ENGINES } from '../src/engine-router'
import { generateLogos, normaliseConfig } from '../src/generate'
import { MoodResolver } from '../src/mood-resolver'
import { pathBounds } from '../src/path'
import { SeedResolver } from '../src/seed-resolver'
import { flatten } from '../src/sample'
import type { EngineInput, SVGElement, SymbolRecipe } from '../src/types'

const moodResolver = new MoodResolver()

/** Largest radius reached by the flattened ink of a path around a centre. */
function maxRadius(d: string, cx: number, cy: number): number {
  let max = 0
  for (const edge of flatten(d)) {
    max = Math.max(
      max,
      Math.hypot(edge.x1 - cx, edge.y1 - cy),
      Math.hypot(edge.x2 - cx, edge.y2 - cy)
    )
  }
  return max
}

/** Smallest radius reached by the flattened ink of a path around a centre. */
function minRadius(d: string, cx: number, cy: number): number {
  let min = Number.POSITIVE_INFINITY
  for (const edge of flatten(d)) {
    min = Math.min(
      min,
      Math.hypot(edge.x1 - cx, edge.y1 - cy),
      Math.hypot(edge.x2 - cx, edge.y2 - cy)
    )
  }
  return min
}

/** Asserts that none of the mark's painted ink enters the ring band. */
function expectInsideRing(elements: readonly SVGElement[], markCount: number, label: string): void {
  const [ring] = elements
  expect(ring, `${label}: missing ring`).toBeDefined()
  const ringD = String(ring?.attrs['d'] ?? '')
  const ringBox = pathBounds(ringD)
  expect(ringBox, `${label}: ring has no bounds`).not.toBeNull()
  const cx = ((ringBox?.minX ?? 0) + (ringBox?.maxX ?? 0)) / 2
  const cy = ((ringBox?.minY ?? 0) + (ringBox?.maxY ?? 0)) / 2
  const outerRadius = ((ringBox?.maxX ?? 0) - (ringBox?.minX ?? 0)) / 2
  const innerRadius = minRadius(ringD, cx, cy)
  expect(innerRadius, `${label}: ring has no inner opening`).toBeGreaterThan(outerRadius * 0.8)
  expect(innerRadius, `${label}: ring opening is too thin`).toBeLessThan(outerRadius)

  const marks = elements.slice(1, 1 + markCount)
  expect(marks, `${label}: missing mark elements`).toHaveLength(markCount)
  for (const [index, mark] of marks.entries()) {
    const reach = maxRadius(String(mark.attrs['d'] ?? ''), cx, cy)
    expect(
      reach,
      `${label}: mark element ${index + 1} reaches ${reach.toFixed(2)}, inner ring is ${innerRadius.toFixed(2)}`
    ).toBeLessThanOrEqual(innerRadius * 0.95)
  }
}

/**
 * Builds a hybrid recipe-engine input directly so every catalog entry can be checked.
 *
 * @param overrides - Fields to override on the base input.
 * @returns The engine input.
 */
function hybridInput(overrides: Partial<EngineInput>): EngineInput {
  const request = normaliseConfig({
    name: 'Northwind Coffee',
    keywords: 'coffee',
    preferences: { mode: 'hybrid' },
  })
  return {
    request,
    mood: { ...moodResolver.resolve('coffee'), notes: [] },
    palette: findPalette('ember-roast')!,
    font: findFont('inter-regular')!,
    icon: findIcon('coffee-cup')!,
    recipe: null,
    concept: null,
    engine: 'recipe',
    seed: new SeedResolver('hybrid-clearance', 'Northwind'),
    index: 0,
    size: 512,
    letters: request.letters,
    ...overrides,
  }
}

/** Seeds that exercise the full wobble range and multiple placements. */
const SEEDS = ['0', '1', '2', '3', '4', '5']

describe('hybrid recipe-ring clearance', () => {
  it('keeps every icon-backed concept inside the ring with clear space', () => {
    for (const concept of ICON_CONCEPTS) {
      const icon = findIcon(concept.iconKey ?? '')
      expect(icon, concept.id).toBeDefined()
      const palette = findPalette(concept.paletteIds[0] ?? '')!
      for (const seed of SEEDS) {
        const input = hybridInput({
          concept,
          icon: icon!,
          palette,
          seed: new SeedResolver('icon-hybrid', `${concept.id}-${seed}`),
        })
        const elements = ENGINES.recipe(input)
        expectInsideRing(elements, 1, `${concept.id}/${seed}`)
      }
      // Also check the mark-only hybrid (no wordmark), where the ring is larger.
      const markOnly = ENGINES.recipe(
        hybridInput({
          concept,
          icon: icon!,
          palette,
          letters: '',
          seed: new SeedResolver('icon-hybrid', `${concept.id}-mark-only`),
        })
      )
      expectInsideRing(markOnly, 1, `${concept.id}/mark-only`)
    }
  })

  it('keeps every recipe variant inside the ring with clear space', () => {
    for (const recipe of RECIPES) {
      const palette = findPalette(recipe.paletteIds[0] ?? '')!
      for (const [variantIndex, variant] of recipe.variants.entries()) {
        for (const seed of SEEDS.slice(0, 3)) {
          const request = normaliseConfig({
            name: recipe.title,
            keywords: recipe.id,
            preferences: { mode: 'hybrid' },
          })
          const input = hybridInput({
            request,
            recipe,
            icon: null,
            palette,
            index: variantIndex,
            seed: new SeedResolver('recipe-hybrid', `${variant.id}-${seed}`),
            letters: request.letters,
          })
          const elements = ENGINES.recipe(input)
          expectInsideRing(elements, variant.shapes.length, `${recipe.id}/${variant.id}/${seed}`)
        }
        const request = normaliseConfig({
          name: recipe.title,
          keywords: recipe.id,
          preferences: { mode: 'hybrid' },
        })
        const markOnly = ENGINES.recipe(
          hybridInput({
            request,
            recipe,
            icon: null,
            palette,
            index: variantIndex,
            letters: '',
            seed: new SeedResolver('recipe-hybrid', `${variant.id}-mark-only`),
          })
        )
        expectInsideRing(markOnly, variant.shapes.length, `${recipe.id}/${variant.id}/mark-only`)
      }
    }
  })

  it('keeps the Northwind Coffee hybrid concepts clear of their rings end to end', () => {
    const logos = generateLogos({
      name: 'Northwind Coffee',
      keywords: 'warm, artisan',
      variations: 6,
    })
    const hybrids = logos.filter(logo =>
      logo.conceptNotes.some(note => note.includes('in hybrid mode'))
    )
    expect(hybrids.length).toBe(2)
    for (const [position, logo] of hybrids.entries()) {
      const paths = [...logo.svg.matchAll(/<path[^>]*\bd="([^"]+)"/g)].map(match => match[1] ?? '')
      // Ring, coffee pictogram, wordmark.
      expect(paths.length, `hybrid ${position + 1}`).toBe(3)
      const ringD = paths[0] ?? ''
      const box = pathBounds(ringD)!
      const cx = (box.minX + box.maxX) / 2
      const cy = (box.minY + box.maxY) / 2
      const innerRadius = minRadius(ringD, cx, cy)
      expect(maxRadius(paths[1] ?? '', cx, cy)).toBeLessThanOrEqual(innerRadius * 0.95)
    }
  })

  it('includes strokes and every recipe shape primitive in the reach measurement', () => {
    const recipe: SymbolRecipe = {
      id: 'mixed-shapes',
      title: 'Mixed shapes',
      aliases: ['mixed-shapes'],
      tags: [],
      paletteIds: ['ember-roast'],
      variants: [
        {
          id: 'stroked-rect',
          title: 'Stroked rectangle',
          shapes: [
            {
              type: 'rect',
              x: 10,
              y: 10,
              width: 80,
              height: 80,
              rx: 6,
              fill: 'none',
              stroke: 'primary',
              strokeWidth: 4,
            },
            { type: 'circle', cx: 50, cy: 50, r: 8, fill: 'accent' },
            { type: 'ellipse', cx: 50, cy: 50, rx: 18, ry: 8, fill: 'secondary' },
            {
              type: 'polygon',
              points: [
                [50, 30],
                [58, 48],
                [42, 48],
              ],
              fill: 'highlight',
            },
          ],
        },
        {
          id: 'invisible',
          title: 'Invisible shapes',
          shapes: [
            { type: 'circle', cx: 50, cy: 50, r: 35, fill: 'none' },
            { type: 'rect', x: 20, y: 20, width: 60, height: 60, fill: 'primary', opacity: 0 },
          ],
        },
      ],
    }
    const stroked = ENGINES.recipe(
      hybridInput({
        recipe,
        icon: null,
        concept: null,
        index: 0,
        letters: 'TEST',
      })
    )
    expectInsideRing(stroked, 4, 'mixed-shapes/stroked-rect')

    const invisible = ENGINES.recipe(
      hybridInput({
        recipe,
        icon: null,
        concept: null,
        index: 1,
        letters: 'TEST',
      })
    )
    expectInsideRing(invisible, 2, 'mixed-shapes/invisible')
  })
})
