import { describe, expect, it } from 'vitest'
import { DIRECTION_FALLBACK_ENGINES, generateBrandDirections } from '../src/directions'
import { generateLogos } from '../src/generate'
import type { SymbolRecipe } from '../src/types'

/** A minimal custom symbol used to exercise cached-recipe grounding. */
const CRYSTAL: SymbolRecipe = {
  id: 'crystal-test',
  title: 'Crystal Test',
  aliases: ['crystal test'],
  tags: ['test'],
  paletteIds: ['ink-monolith'],
  variants: [
    {
      id: 'facet',
      title: 'Facet',
      shapes: [
        {
          type: 'polygon',
          points: [
            [50, 8],
            [92, 50],
            [50, 92],
            [8, 50],
          ],
          fill: 'primary',
        },
        { type: 'circle', cx: 50, cy: 50, r: 18, fill: 'accent' },
        { type: 'circle', cx: 50, cy: 50, r: 8, fill: 'secondary' },
      ],
    },
  ],
}

describe('LogoResult.basis', () => {
  it('distinguishes concept, mood and neutral grounding', () => {
    expect(generateLogos({ name: 'Coffee', keywords: 'coffee' })[0]?.basis).toBe('concept')
    expect(generateLogos({ name: 'Acme', keywords: 'minimal' })[0]?.basis).toBe('mood')
    expect(generateLogos({ name: 'Zephyr' })[0]?.basis).toBe('neutral')
  })
})

describe('generateBrandDirections', () => {
  it('renders a grounded concept direction with deterministic QA', () => {
    const input = {
      name: 'Acme',
      directions: [
        {
          id: 'coffee',
          title: 'Coffee',
          meaning: 'A coffee-house brand',
          keywords: 'coffee',
          variations: 2,
        },
      ],
    }
    const first = generateBrandDirections(input)
    const second = generateBrandDirections(input)
    expect(first).toHaveLength(1)
    const [result] = first
    expect(result?.basis).toBe('concept')
    expect(result?.procedural).toBe(false)
    expect(result?.qaOk).toBe(true)
    expect(result?.logos).toHaveLength(2)
    expect(result?.logos.every(logo => logo.basis === 'concept')).toBe(true)
    expect(result?.logos[0]?.concept?.id).toBe('coffee')
    expect(result?.qa).toEqual([
      expect.objectContaining({ ok: true, balanced: true, errors: 0, warnings: 0 }),
      expect.objectContaining({ ok: true, balanced: true, errors: 0, warnings: 0 }),
    ])
    expect(result?.qa[0]?.issues).toEqual([])
    expect(first.flatMap(entry => entry.logos.map(logo => logo.svg))).toEqual(
      second.flatMap(entry => entry.logos.map(logo => logo.svg))
    )
  })

  it('synthesises an uncurated meaning algorithmically without a pre-made recipe', () => {
    const [result] = generateBrandDirections({
      name: 'Acme',
      directions: [
        {
          id: 'uncurated',
          title: 'Uncurated idea',
          meaning: 'Xyzzy plugh quux',
        },
      ],
    })
    expect(result?.basis).toBe('direction')
    expect(result?.procedural).toBe(true)
    expect(result?.qaOk).toBe(true)
    expect(result?.logos).toHaveLength(1)
    expect(result?.logos[0]?.basis).toBe('direction')
    expect(result?.logos[0]?.engine).toBeDefined()
    expect(DIRECTION_FALLBACK_ENGINES).toContain(result?.logos[0]?.engine)
    expect(result?.logos[0]?.conceptNotes.join(' ')).toContain(
      'Direction "Uncurated idea" (uncurated): Xyzzy plugh quux'
    )
    expect(result?.logos[0]?.conceptNotes.join(' ')).toContain(
      'synthesised the mark algorithmically'
    )
  })

  it('honours explicit design controls without requiring a brain concept match', () => {
    const [result] = generateBrandDirections({
      name: 'Acme',
      directions: [
        {
          id: 'explicit',
          title: 'Explicit controls',
          meaning: 'Xyzzy plugh quux',
          engine: 'symbol',
          palette: 'neon-synth',
          preferences: { mode: 'prism' },
          variations: 2,
        },
      ],
    })
    expect(result?.basis).toBe('direction')
    expect(result?.procedural).toBe(false)
    expect(result?.logos).toHaveLength(2)
    expect(result?.logos.every(logo => logo.engine === 'symbol')).toBe(true)
    expect(result?.logos.every(logo => logo.palette.id === 'neon-synth')).toBe(true)
    expect(result?.logos.every(logo => logo.basis === 'direction')).toBe(true)
    expect(result?.qaOk).toBe(true)
  })

  it('uses prose meaning for mood matching without triggering literal concepts', () => {
    const [result] = generateBrandDirections({
      name: 'Acme',
      directions: [
        {
          id: 'minimal',
          title: 'Minimal',
          meaning: 'A quiet editorial direction',
          keywords: 'minimal',
          engine: 'lettermark',
        },
      ],
    })
    expect(result?.basis).toBe('mood')
    expect(result?.procedural).toBe(false)
    expect(result?.logos[0]?.concept).toBeNull()
    expect(result?.logos[0]?.engine).toBe('lettermark')
  })

  it('lets meaning words steer mood rules when no explicit keywords are given', () => {
    const [result] = generateBrandDirections({
      name: 'Acme',
      directions: [
        {
          id: 'premium',
          title: 'Premium',
          meaning: 'A luxury boutique jewellery atelier',
        },
      ],
    })
    expect(result?.basis).toBe('mood')
    expect(result?.procedural).toBe(false)
    expect(result?.logos[0]?.concept).toBeNull()
  })

  it('grounds bespoke hypotheses through cached extra recipes', () => {
    const [result] = generateBrandDirections({
      name: 'Acme',
      extraRecipes: [CRYSTAL],
      directions: [
        {
          id: 'crystal-test',
          title: 'Crystal test',
          meaning: 'A bespoke crystal hypothesis',
          keywords: 'crystal test',
          engine: 'recipe',
        },
      ],
    })
    expect(result?.basis).toBe('concept')
    expect(result?.procedural).toBe(false)
    expect(result?.logos[0]?.concept?.id).toBe('crystal-test')
    expect(result?.qaOk).toBe(true)
  })

  it('applies per-direction overrides and shared generation options', () => {
    const results = generateBrandDirections({
      name: 'Acme',
      seed: 7,
      size: 256,
      directions: [
        {
          id: 'coffee',
          title: 'Coffee',
          meaning: 'Coffee',
          keywords: 'coffee',
          engine: 'recipe',
          palette: 'gold-atelier',
          font: 'plex-serif-semibold',
        },
        {
          id: 'editorial',
          title: 'Editorial',
          meaning: 'Minimal editorial',
          keywords: 'minimal',
          engine: 'lettermark',
          palette: 'ink-monolith',
        },
      ],
    })
    expect(results.map(result => result.direction.id)).toEqual(['coffee', 'editorial'])
    expect(results[0]?.logos[0]?.palette.id).toBe('gold-atelier')
    expect(results[0]?.logos[0]?.font.id).toBe('plex-serif-semibold')
    expect(results[1]?.logos[0]?.engine).toBe('lettermark')
    expect(results[1]?.logos[0]?.palette.id).toBe('ink-monolith')
    expect(results[0]?.logos[0]?.svg).toContain('viewBox="0 0 256 256"')
  })

  it('validates direction definitions with field-oriented errors', () => {
    expect(() => generateBrandDirections(null as never)).toThrow(/requires an object/)
    expect(() => generateBrandDirections({ name: 'Acme', directions: [null as never] })).toThrow(
      /directions\[0\] must be an object/
    )
    expect(() => generateBrandDirections({ name: 'Acme', directions: [] })).toThrow(
      /at least one direction/
    )
    expect(() =>
      generateBrandDirections({
        name: 'Acme',
        directions: Array.from({ length: 13 }, (_, index) => ({
          id: `direction-${index}`,
          title: 'Direction',
          meaning: 'Meaning',
        })),
      })
    ).toThrow(/at most 12 directions/)
    expect(() =>
      generateBrandDirections({
        name: 'Acme',
        directions: [
          { id: 'dup', title: 'A', meaning: 'A' },
          { id: 'dup', title: 'B', meaning: 'B' },
        ],
      })
    ).toThrow(/duplicated/)
    expect(() =>
      generateBrandDirections({
        name: 'Acme',
        directions: [{ id: 'Not Kebab', title: 'A', meaning: 'A' }],
      })
    ).toThrow(/kebab-case/)
    expect(() =>
      generateBrandDirections({
        name: 'Acme',
        directions: [{ id: 'missing-title', title: '  ', meaning: 'A' }],
      })
    ).toThrow(/title must be a non-empty string/)
    expect(() =>
      generateBrandDirections({
        name: 'Acme',
        directions: [{ id: 'missing-meaning', title: 'A', meaning: '  ' }],
      })
    ).toThrow(/meaning must explain/)
    expect(() =>
      generateBrandDirections({
        name: 'Acme',
        directions: [{ id: 'bad-variations', title: 'A', meaning: 'A', variations: 9 }],
      })
    ).toThrow(/variations must be an integer from 1 to 6/)
  })
})
