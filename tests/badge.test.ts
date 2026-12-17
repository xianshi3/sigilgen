import { describe, expect, it } from 'vitest'
import { ENGINES, engineWeights } from '../src/engine-router'
import { MoodResolver } from '../src/mood-resolver'
import { SeedResolver } from '../src/seed-resolver'
import { findFont, findIcon, findPalette } from '../src/brain/index'
import { normaliseConfig } from '../src/generate'
import { pathBounds } from '../src/path'
import type { EngineInput, SVGElement } from '../src/types'

const moodResolver = new MoodResolver()

/**
 * Builds a synthetic input for the badge engine.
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
    icon: findIcon('cube-scan')!,
    engine: 'badge',
    seed: new SeedResolver('badge-test', 'Virtual Path Vision'),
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

describe('badge', () => {
  it('centres the outer rim on the canvas inside its edges', () => {
    const input = makeInput({
      request: normaliseConfig({
        name: 'Virtual Path Vision',
        preferences: { mode: 'scale' },
      }),
    })
    const rim = boundsOf(ENGINES.badge(input)[0])
    expect(rim).not.toBeNull()
    const box = rim as NonNullable<typeof rim>
    expect((box.minX + box.maxX) / 2).toBeCloseTo(256, 0)
    expect((box.minY + box.maxY) / 2).toBeCloseTo(256, 0)
    expect(box.minX).toBeGreaterThanOrEqual(0)
    expect(box.maxX).toBeLessThanOrEqual(512)
  })

  it.each(['scale', 'segmented', 'reticle'])(
    'draws every mode with a centred symbol inside the core',
    mode => {
      const input = makeInput({
        request: normaliseConfig({
          name: 'Virtual Path Vision',
          preferences: { mode },
        }),
      })
      const elements = ENGINES.badge(input)
      const symbol = boundsOf(elements[elements.length - 1])
      expect(symbol).not.toBeNull()
      const box = symbol as NonNullable<typeof symbol>
      expect((box.minX + box.maxX) / 2).toBeCloseTo(256, 0)
      expect((box.minY + box.maxY) / 2).toBeCloseTo(256, 0)
      // The core disc has radius 0.282 × 512 = 144.4, so the symbol must stay inside it.
      expect(box.minX).toBeGreaterThan(256 - 144.4)
      expect(box.maxX).toBeLessThan(256 + 144.4)
      expect(box.minY).toBeGreaterThan(256 - 144.4)
      expect(box.maxY).toBeLessThan(256 + 144.4)
    }
  )

  it('uses the palette accent and ink as flat fills in every mode', () => {
    for (const mode of ['scale', 'segmented', 'reticle']) {
      const input = makeInput({
        request: normaliseConfig({ name: 'Virtual Path Vision', preferences: { mode } }),
      })
      const elements = ENGINES.badge(input)
      const fills = new Set(elements.map(element => String(element.attrs['fill']).toLowerCase()))
      expect(fills.has('#0a84ff')).toBe(true)
      expect(fills.has('#1c1c1e')).toBe(true)
      expect(fills.has('#f5f5f7')).toBe(true)
    }
  })

  it('draws initials in the core when no pictogram is available', () => {
    const input = makeInput({ icon: null })
    const elements = ENGINES.badge(input)
    expect(elements.length).toBeGreaterThan(2)
    expect(input.mood.notes.join(' ')).toContain('initials')
  })

  it('is deterministic and varies the tick count with the seed', () => {
    const first = ENGINES.badge(makeInput())
    const second = ENGINES.badge(makeInput())
    expect(JSON.stringify(first)).toBe(JSON.stringify(second))
    const counts = new Set(
      [0, 1, 2, 3, 4, 5].map(
        round => ENGINES.badge(makeInput({ seed: new SeedResolver('badge-seed', round) })).length
      )
    )
    expect(counts.size).toBeGreaterThan(1)
  })

  it('falls back to a seeded mode rather than failing on an unknown preference', () => {
    const input = makeInput({
      request: normaliseConfig({ name: 'Acme', preferences: { mode: 'nonsense' } }),
    })
    expect(ENGINES.badge(input).length).toBeGreaterThan(2)
  })

  it('resolves a machine-vision brief to the mood and its badge weight', () => {
    const match = moodResolver.resolve('machine vision, camera, inspection, 3d tracking')
    expect(match.mood.id).toBe('machine-vision')
    expect(match.mood.engineWeights['badge']).toBeGreaterThan(
      match.mood.engineWeights['plate'] ?? 0
    )
  })

  it('keeps a two-letter name out of the badge engine', () => {
    const weights = engineWeights(
      normaliseConfig({ name: 'QB' }),
      moodResolver.resolve('machine vision')
    )
    expect(weights.badge).toBe(0)
    expect(weights.monogram).toBeGreaterThan(weights.badge)
  })
})
