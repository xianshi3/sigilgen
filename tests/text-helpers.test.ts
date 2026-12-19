import { describe, expect, it } from 'vitest'
import { findFont, loadCjkFonts } from '../src/brain/index'
import { pathBounds } from '../src/path'
import {
  measureText,
  measureTextInk,
  mergeFonts,
  normaliseBrandLetters,
  normaliseText,
  pairKerning,
  placeTextInk,
  runAdvance,
} from '../src/text'

const font = findFont('inter-regular')!

describe('text ink metrics and placement', () => {
  it('reports side bearings and a suggested centring offset', () => {
    const metrics = measureTextInk(font, 'AV', { scale: 0.1 })
    expect(metrics.advance).toBeGreaterThan(0)
    expect(metrics.ink.width).toBeGreaterThan(0)
    expect(metrics.ink.height).toBeGreaterThan(0)
    expect(metrics.bounds).not.toBeNull()
    expect(metrics.leftBearing).toBeCloseTo(metrics.ink.offsetX, 5)
    expect(metrics.rightBearing).toBeCloseTo(
      metrics.advance - (metrics.ink.offsetX + metrics.ink.width),
      5
    )
    expect(metrics.suggestedOffset.x).toBeCloseTo(-(metrics.ink.offsetX + metrics.ink.width / 2), 5)
    expect(metrics.suggestedOffset.y).toBeCloseTo(
      -(metrics.ink.offsetY + metrics.ink.height / 2),
      5
    )
  })

  it('anchors the painted ink edges at x for left, center and right', () => {
    const scale = 0.1
    const metrics = measureTextInk(font, 'j', { scale })
    for (const anchor of ['left', 'center', 'right'] as const) {
      const placed = placeTextInk(font, 'j', { x: 200, y: 100, anchor, scale })
      const bounds = pathBounds(placed.path)
      expect(bounds).not.toBeNull()
      if (anchor === 'left') {
        expect(bounds?.minX).toBeCloseTo(200, 3)
      } else if (anchor === 'center') {
        expect((bounds?.minX ?? 0) + ((bounds?.maxX ?? 0) - (bounds?.minX ?? 0)) / 2).toBeCloseTo(
          200,
          3
        )
      } else {
        expect(bounds?.maxX).toBeCloseTo(200, 3)
      }
      expect(placed.metrics.ink.width).toBeCloseTo(metrics.ink.width, 5)
    }
  })

  it('treats the baseline anchor as the baseline rather than the cap top', () => {
    const scale = 0.1
    const capTop = placeTextInk(font, 'A', { x: 0, y: 100, baseline: 'cap-top', scale })
    const baseline = placeTextInk(font, 'A', { x: 0, y: 100, baseline: 'baseline', scale })
    expect(capTop.baselineY).toBeCloseTo(100 + font.metrics.capHeight * scale, 3)
    expect(baseline.baselineY).toBeCloseTo(100, 3)
    expect(baseline.topY).toBeLessThan(capTop.topY)
  })
})

describe('kerning and script helpers', () => {
  it('applies pair kerning to measurement by default', () => {
    const pair = Object.keys(font.kerning ?? {}).find(key => (font.kerning?.[key] ?? 0) !== 0)
    expect(pair).toBeDefined()
    const text = pair ?? 'AV'
    const adjustment = pairKerning(font, ...(text.split('') as [string, string]))
    expect(adjustment).not.toBe(0)
    expect(runAdvance(font, text, 0, true) - runAdvance(font, text, 0, false)).toBe(adjustment)
    expect(measureText(font, text, 1, 0, true).width).not.toBe(
      measureText(font, text, 1, 0, false).width
    )
  })

  it('preserves case and curated Han characters in scene text helpers', () => {
    expect(normaliseText('Acme Studio')).toBe('Acme Studio')
    expect(normaliseBrandLetters('Acme Studio 99')).toBe('ACMESTUDIO')
    expect(normaliseBrandLetters('现实博客 Studio')).toBe('现实博客STUDIO')
    expect(normaliseText('现实𠀀博客')).toBe('现实博客')
  })

  it('merges a CJK fallback into a Latin primary and keeps its metrics', async () => {
    const cjk = await loadCjkFonts()
    const fallback = cjk.find(entry => entry.id === 'noto-sans-sc-bold')
    expect(fallback).toBeDefined()
    const merged = mergeFonts(font, fallback!)
    expect(merged.id).toBe(`${font.id}+${fallback!.id}`)
    expect(merged.metrics.capHeight).toBe(font.metrics.capHeight)
    expect(merged.glyphs['现']).toBe(fallback!.glyphs['现'])
    expect(merged.glyphs['A']).toBe(font.glyphs['A'])
    expect(measureTextInk(merged, '现A', { scale: 0.1 }).ink.width).toBeGreaterThan(0)
  })
})
