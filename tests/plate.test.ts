import { describe, expect, it } from 'vitest'
import { ENGINES } from '../src/engine-router'
import { MoodResolver } from '../src/mood-resolver'
import { SeedResolver } from '../src/seed-resolver'
import { findFont, findIcon, findPalette } from '../src/brain/index'
import { normaliseConfig } from '../src/generate'
import { pathBounds } from '../src/path'
import type { EngineInput, SVGElement } from '../src/types'

const moodResolver = new MoodResolver()

/**
 * Builds a synthetic input for the plate engine.
 *
 * @param overrides - Fields to override.
 * @returns The input.
 */
function makeInput(overrides: Partial<EngineInput> = {}): EngineInput {
  const request = normaliseConfig({ name: 'Virtual Path Vision', keywords: 'machine vision' })
  const mood = moodResolver.resolve('machine vision')
  return {
    request,
    mood: { ...mood, notes: [] },
    palette: findPalette('vision-blue')!,
    font: findFont('inter-semibold')!,
    icon: findIcon('focus-frame')!,
    engine: 'plate',
    seed: new SeedResolver('plate-test', 'Virtual Path Vision'),
    index: 0,
    size: 512,
    letters: request.letters,
    ...overrides,
  }
}

/** The measured bounds of one element's path data. */
function boundsOf(element: SVGElement | undefined) {
  return pathBounds(String(element?.attrs['d'] ?? ''))
}

describe('plate', () => {
  it('draws a tile centred on the canvas', () => {
    const input = makeInput({
      request: normaliseConfig({ name: 'Acme', preferences: { mode: 'solid' } }),
    })
    const tile = boundsOf(ENGINES.plate(input)[0])
    expect(tile).not.toBeNull()
    const box = tile as NonNullable<typeof tile>
    expect((box.minX + box.maxX) / 2).toBeCloseTo(256, 0)
    expect((box.minY + box.maxY) / 2).toBeCloseTo(256, 0)
    expect(box.minX).toBeGreaterThanOrEqual(0)
    expect(box.maxX).toBeLessThanOrEqual(512)
  })

  it('keeps the pictogram inside the tile in solid mode', () => {
    const input = makeInput({
      request: normaliseConfig({ name: 'Acme', preferences: { mode: 'solid' } }),
    })
    const elements = ENGINES.plate(input)
    expect(elements).toHaveLength(2)
    const tile = boundsOf(elements[0])
    const icon = boundsOf(elements[1])
    expect(tile).not.toBeNull()
    expect(icon).not.toBeNull()
    expect((icon as NonNullable<typeof icon>).minX).toBeGreaterThan(
      (tile as NonNullable<typeof tile>).minX
    )
    expect((icon as NonNullable<typeof icon>).maxX).toBeLessThan(
      (tile as NonNullable<typeof tile>).maxX
    )
    expect((icon as NonNullable<typeof icon>).minY).toBeGreaterThan(
      (tile as NonNullable<typeof tile>).minY
    )
    expect((icon as NonNullable<typeof icon>).maxY).toBeLessThan(
      (tile as NonNullable<typeof tile>).maxY
    )
  })

  it('nests the lens disc inside the tile and the content inside the disc', () => {
    const input = makeInput({
      request: normaliseConfig({ name: 'Acme', preferences: { mode: 'lens' } }),
    })
    const elements = ENGINES.plate(input)
    expect(elements).toHaveLength(3)
    const tile = boundsOf(elements[0])
    const lens = boundsOf(elements[1])
    const icon = boundsOf(elements[2])
    expect(tile).not.toBeNull()
    expect(lens).not.toBeNull()
    expect(icon).not.toBeNull()
    expect((lens as NonNullable<typeof lens>).minX).toBeGreaterThan(
      (tile as NonNullable<typeof tile>).minX
    )
    expect((lens as NonNullable<typeof lens>).maxX).toBeLessThan(
      (tile as NonNullable<typeof tile>).maxX
    )
    expect((icon as NonNullable<typeof icon>).minX).toBeGreaterThan(
      (lens as NonNullable<typeof lens>).minX
    )
    expect((icon as NonNullable<typeof icon>).maxX).toBeLessThan(
      (lens as NonNullable<typeof lens>).maxX
    )
  })

  it('draws a concentric ring inside the tile in ring mode', () => {
    const input = makeInput({
      request: normaliseConfig({ name: 'Acme', preferences: { mode: 'ring' } }),
    })
    const elements = ENGINES.plate(input)
    expect(elements).toHaveLength(3)
    const tile = boundsOf(elements[0])
    const ring = boundsOf(elements[1])
    expect(tile).not.toBeNull()
    expect(ring).not.toBeNull()
    expect((ring as NonNullable<typeof ring>).minX).toBeGreaterThan(
      (tile as NonNullable<typeof tile>).minX
    )
    expect((ring as NonNullable<typeof ring>).maxX).toBeLessThan(
      (tile as NonNullable<typeof tile>).maxX
    )
  })

  it('draws initials when no pictogram is available', () => {
    const input = makeInput({ icon: null })
    expect(ENGINES.plate(input).length).toBeGreaterThan(1)
    expect(input.mood.notes.join(' ')).toContain('initials')
  })

  it('falls back to a seeded mode rather than failing on an unknown preference', () => {
    const input = makeInput({
      request: normaliseConfig({
        name: 'Acme',
        preferences: { container: 'nonsense', mode: 'nonsense' },
      }),
    })
    expect(ENGINES.plate(input).length).toBeGreaterThan(1)
  })

  it('resolves a machine-vision brief to the machine-vision mood and its plate engine', () => {
    const match = moodResolver.resolve('machine vision, camera, inspection, 3d tracking')
    expect(match.mood.id).toBe('machine-vision')
    expect(match.mood.engineWeights['plate']).toBeGreaterThan(
      match.mood.engineWeights['abstract'] ?? 0
    )
  })
})
