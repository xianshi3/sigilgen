import { describe, expect, it } from 'vitest'
import {
  brandKitTokenMap,
  buildBrandKit,
  hasRasterSupport,
  loadCjkFonts,
  rasteriseBrandKit,
} from '../src/index'

/** Patterns the flat-SVG contract forbids. */
const FORBIDDEN = [
  /<linearGradient/i,
  /<radialGradient/i,
  /<filter/i,
  /<mask/i,
  /<clipPath/i,
  /<pattern/i,
  /<image/i,
  /<foreignObject/i,
  /<script/i,
]

describe('buildBrandKit', () => {
  it('builds a deterministic complete kit', () => {
    const first = buildBrandKit({ name: 'Northwind', keywords: 'industrial software', seed: 3 })
    const second = buildBrandKit({ name: 'Northwind', keywords: 'industrial software', seed: 3 })
    expect(first).toEqual(second)

    const kinds = first.assets.map(asset => asset.kind)
    expect(kinds).toContain('primary')
    expect(kinds).toContain('dark')
    expect(kinds).toContain('lockup')
    expect(kinds).toContain('mono')
    expect(kinds).toContain('icon')
    expect(kinds).toContain('apple')
    expect(kinds).toContain('maskable')
    expect(kinds).toContain('guide')

    const ids = first.assets.map(asset => asset.id)
    expect(ids).toContain('logo-light')
    expect(ids).toContain('logo-dark')
    expect(ids).toContain('lockup-horizontal-light')
    expect(ids).toContain('lockup-vertical-light')
    expect(ids).toContain('icon-apple')
    expect(ids).toContain('icon-maskable')
    expect(ids).toContain('icon-safe-area')

    for (const asset of first.assets) {
      expect(asset.svg, asset.id).toContain('<svg')
      for (const pattern of FORBIDDEN) {
        expect(asset.svg, `${asset.id} forbidden ${pattern}`).not.toMatch(pattern)
      }
      expect(asset.filename).toBe(`${asset.id}.svg`)
      expect(asset.width).toBeGreaterThan(0)
      expect(asset.height).toBeGreaterThan(0)
    }
    expect(first.tokens.map(token => token.name)).toContain('primary')
    expect(first.cssVariables).toContain('--brand-primary:')
    expect(first.safeArea.maskableRatio).toBe(0.8)
    expect(first.notes.length).toBeGreaterThan(0)
    expect(first.iconSizes).toContain(512)
  })

  it('exposes tokens as a map and varies with the seed', () => {
    const first = buildBrandKit({ name: 'Northwind', seed: 1 })
    const second = buildBrandKit({ name: 'Northwind', seed: 2 })
    expect(brandKitTokenMap(first)['primary']).toBe(first.palette.primary)
    expect(
      first.palette.id === second.palette.id && first.concept.engine === second.concept.engine
    ).toBe(false)
  })

  it('passes design preferences into the base concept', () => {
    const kit = buildBrandKit({
      name: 'Northwind',
      engine: 'monogram',
      preferences: { container: 'hexagon' },
    })
    expect(kit.concept.engine).toBe('monogram')
    expect(kit.concept.notes.join(' ')).toContain('hexagon')
  })

  it('rasterises the icon set, ICO, apple, maskable and WebP when sharp is present', async () => {
    if (!(await hasRasterSupport())) {
      return
    }
    const kit = buildBrandKit({ name: 'Northwind', seed: 3 })
    const files = await rasteriseBrandKit(kit, { webp: true })
    const names = files.map(file => file.filename)
    expect(names).toContain('favicon-16.png')
    expect(names).toContain('favicon-32.png')
    expect(names).toContain('favicon-48.png')
    expect(names).toContain('favicon-64.png')
    expect(names).toContain('favicon.ico')
    expect(names).toContain('apple-touch-icon.png')
    expect(names).toContain('maskable-icon-512.png')
    expect(names).toContain('logo-light.webp')
    expect(files.find(file => file.filename === 'favicon.ico')?.format).toBe('ico')
    expect(files.find(file => file.filename === 'logo-light.webp')?.format).toBe('webp')
    for (const file of files) {
      expect(file.data.length).toBeGreaterThan(20)
    }
    const ico = files.find(file => file.filename === 'favicon.ico')
    expect(ico === undefined ? [] : [...ico.data.subarray(0, 4)]).toEqual([0, 0, 1, 0])
  })

  it('builds a lockup for a Chinese brand name after loading CJK fonts', async () => {
    await loadCjkFonts()
    const kit = buildBrandKit({
      name: '现实博客',
      keywords: 'technology design',
      seed: 1,
    })
    const lockup = kit.assets.find(asset => asset.id === 'lockup-horizontal-light')
    expect(lockup).toBeDefined()
    expect(lockup?.svg).toContain('<path')
    expect(kit.notes.join(' ')).toContain('Noto Sans SC')
  })
})
