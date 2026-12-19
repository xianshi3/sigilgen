import { describe, expect, it } from 'vitest'
import { ENGINES } from '../src/engine-router'
import { findFont, findIcon, findPalette, loadCjkFonts } from '../src/brain/index'
import { normaliseConfig } from '../src/generate'
import { MoodResolver } from '../src/mood-resolver'
import { pathBounds } from '../src/path'
import { SeedResolver } from '../src/seed-resolver'
import { GLYPH_TREATMENTS } from '../src/engines/glyph'
import { SYMBOL_MODES } from '../src/engines/symbol'
import type { EngineInput } from '../src/types'

/** Builds a synthetic engine input for the new engines. */
function makeInput(engine: 'glyph' | 'symbol', overrides: Partial<EngineInput> = {}): EngineInput {
  const request = normaliseConfig({ name: 'Northwind', keywords: 'tech, minimal' })
  const mood = new MoodResolver().resolve('tech, minimal')
  return {
    request,
    mood: { ...mood, notes: [] },
    palette: findPalette('ink-monolith')!,
    font: findFont('inter-bold')!,
    icon: findIcon('hexagon-node')!,
    engine,
    seed: new SeedResolver('glyph-symbol', 0),
    index: 0,
    size: 512,
    letters: request.letters,
    ...overrides,
  }
}

/** Union of path bounds for an element list. */
function ink(elements: ReturnType<(typeof ENGINES)['glyph']>) {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const element of elements) {
    const { d } = element.attrs
    if (typeof d !== 'string') {
      continue
    }
    const box = pathBounds(d)
    if (box === null) {
      continue
    }
    minX = Math.min(minX, box.minX)
    minY = Math.min(minY, box.minY)
    maxX = Math.max(maxX, box.maxX)
    maxY = Math.max(maxY, box.maxY)
  }
  return { minX, minY, maxX, maxY }
}

/** Serialises the symbol engine output for a seed round. */
function drawSymbol(round: number): string {
  return JSON.stringify(
    ENGINES.symbol(makeInput('symbol', { seed: new SeedResolver('symbol', round) }))
  )
}

describe('glyph engine', () => {
  it('constructs geometric wordmark paths without font outlines', () => {
    const elements = ENGINES.glyph(makeInput('glyph'))
    expect(elements.length).toBeGreaterThan(0)
    expect(elements.every(element => element.tag === 'path')).toBe(true)
    expect(elements.map(element => element.attrs['d']).join('')).toMatch(/M/)
    // The constructed alphabet is not a transformed font glyph: the letter A in Inter has its own
    // advance-based outline, while the stroke wordmark draws the whole run in one path.
    const input = makeInput('glyph', {
      request: normaliseConfig({ name: 'A', preferences: { treatment: 'plain' } }),
      letters: 'A',
    })
    expect(ENGINES.glyph(input)).toHaveLength(1)
    expect(input.mood.notes.join(' ')).toContain('constructed from geometric strokes')
  })

  it('honours each treatment and varies with the seed', () => {
    const seen = new Set<string>()
    for (let round = 0; round < 30; round++) {
      const input = makeInput('glyph', {
        seed: new SeedResolver('variation', round),
        request: normaliseConfig({
          name: 'Northwind',
          preferences: { treatment: GLYPH_TREATMENTS[round % GLYPH_TREATMENTS.length] },
        }),
      })
      const elements = ENGINES.glyph(input)
      seen.add(JSON.stringify(elements))
      const note = input.mood.notes.join(' ')
      expect(note).toMatch(/plain|tile|underline/)
      const box = ink(elements)
      expect(box.minX).toBeGreaterThanOrEqual(-0.5)
      expect(box.minY).toBeGreaterThanOrEqual(-0.5)
      expect(box.maxX).toBeLessThanOrEqual(512.5)
      expect(box.maxY).toBeLessThanOrEqual(512.5)
    }
    expect(seen.size).toBeGreaterThan(3)
  })

  it('falls back to curated CJK outlines for Han runs', async () => {
    await loadCjkFonts()
    const input = makeInput('glyph', {
      request: normaliseConfig({ name: '现实博客' }),
      letters: '现实博客',
      font: findFont('noto-sans-sc-bold')!,
    })
    const elements = ENGINES.glyph(input)
    expect(elements.length).toBeGreaterThan(0)
    expect(input.mood.notes.join(' ')).toContain('Noto Sans SC')
  })

  it('returns no elements for an empty letter run', () => {
    expect(ENGINES.glyph(makeInput('glyph', { letters: '' }))).toEqual([])
  })
})

describe('symbol engine', () => {
  it('draws every composition mode and keeps ink inside the canvas', () => {
    expect(SYMBOL_MODES).toEqual(['orbit', 'prism', 'interlock', 'lens'])
    for (const mode of SYMBOL_MODES) {
      const input = makeInput('symbol', {
        request: normaliseConfig({ name: 'Northwind', preferences: { mode } }),
      })
      const elements = ENGINES.symbol(input)
      expect(elements.length).toBeGreaterThan(0)
      expect(input.mood.notes.join(' ')).toContain(`${mode} mode`)
      const box = ink(elements)
      expect(box.minX).toBeGreaterThanOrEqual(-0.5)
      expect(box.minY).toBeGreaterThanOrEqual(-0.5)
      expect(box.maxX).toBeLessThanOrEqual(512.5)
      expect(box.maxY).toBeLessThanOrEqual(512.5)
    }
  })

  it('varies with the seed and remains deterministic', () => {
    expect(drawSymbol(3)).toBe(drawSymbol(3))
    const variants = new Set<string>()
    for (let round = 0; round < 40; round++) {
      variants.add(drawSymbol(round))
    }
    expect(variants.size).toBeGreaterThan(3)
  })

  it('draws the symbol alone when the run is empty', () => {
    const elements = ENGINES.symbol(makeInput('symbol', { letters: '' }))
    expect(elements.length).toBeGreaterThan(0)
  })
})

describe('Chinese mood aliases', () => {
  it('maps Chinese keywords to the curated mood vocabulary', () => {
    const resolver = new MoodResolver()
    expect(resolver.resolve('极简').mood.id).toBe('minimal')
    expect(resolver.resolve('咖啡').mood.id).toBe('coffee')
    expect(resolver.resolve('设计, 博客').mood.id).toBe('media')
    expect(resolver.resolve('', '', '现实博客').mood.id).toBe('media')
  })

  it('keeps Latin mood resolution unchanged', () => {
    const resolver = new MoodResolver()
    expect(resolver.resolve('minimal, clean').mood.id).toBe('minimal')
    expect(resolver.resolve('coffee').mood.id).toBe('coffee')
  })
})
