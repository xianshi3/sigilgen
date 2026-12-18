import { describe, expect, it } from 'vitest'
import { CONSTRUCT_STYLES } from '../src/engines/construct'
import { generateLogo } from '../src/generate'

describe('construct engine', () => {
  it('offers three built accent styles', () => {
    expect(CONSTRUCT_STYLES).toEqual(['bar', 'keyline', 'tabs'])
  })

  it('draws a flat deterministic plate monogram with no pictogram', () => {
    const logo = generateLogo({
      name: 'Virtual Path MES',
      engine: 'construct',
      seed: 2,
      preferences: { style: 'bar' },
    })
    expect(logo.engine).toBe('construct')
    expect(logo.icon).toBeNull()
    expect(logo.svg).toContain('<svg')
    expect(logo.svg).not.toMatch(/Gradient|filter|mask|clipPath|pattern|<image|<script/i)
    expect(logo.conceptNotes.join('\n')).toContain('Construct plate')
    expect(logo.svg).toBe(
      generateLogo({
        name: 'Virtual Path MES',
        engine: 'construct',
        seed: 2,
        preferences: { style: 'bar' },
      }).svg
    )
  })

  it('makes a visibly different mark for each style', () => {
    const svgs = CONSTRUCT_STYLES.map(
      style =>
        generateLogo({
          name: 'Acme',
          engine: 'construct',
          seed: 1,
          preferences: { style },
        }).svg
    )
    expect(new Set(svgs).size).toBe(CONSTRUCT_STYLES.length)
  })

  it('ignores an unknown style preference instead of failing', () => {
    const fallback = generateLogo({ name: 'Acme', engine: 'construct', seed: 5 })
    const unknown = generateLogo({
      name: 'Acme',
      engine: 'construct',
      seed: 5,
      preferences: { style: 'wing' },
    })
    expect(unknown.svg).toBe(fallback.svg)
  })
})
