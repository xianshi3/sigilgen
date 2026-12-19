import { describe, expect, it } from 'vitest'
import {
  FAVICON_SIZES,
  contactSheet,
  encodeIco,
  hasRasterSupport,
  rasteriseIco,
  rasterisePreviewSheet,
  rasteriseSizeSheet,
  rasteriseSizes,
  rasteriseWebp,
} from '../src/index'

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect x="8" y="8" width="48" height="48" fill="#181A20"/></svg>'

describe('ICO encoding', () => {
  it('writes a deterministic ICO header with one directory entry per image', () => {
    const entries = [
      { size: 32, data: new Uint8Array([1, 2, 3]) },
      { size: 16, data: new Uint8Array([4, 5]) },
    ]
    const first = encodeIco(entries)
    const second = encodeIco(entries)
    expect(first.data).toEqual(second.data)
    expect(first.sizes).toEqual([16, 32])
    const view = new DataView(first.data.buffer, first.data.byteOffset, first.data.byteLength)
    expect(view.getUint16(0, true)).toBe(0)
    expect(view.getUint16(2, true)).toBe(1)
    expect(view.getUint16(4, true)).toBe(2)
    // First directory entry is the 16px image, second is 32px; 256+ is stored as 0.
    expect(first.data[6]).toBe(16)
    expect(first.data[6 + 16]).toBe(32)
    expect(view.getUint32(6 + 8, true)).toBe(2)
    expect(view.getUint32(6 + 16 + 8, true)).toBe(3)
    expect([...first.data.subarray(first.data.length - 5)]).toEqual([4, 5, 1, 2, 3])
  })

  it('rejects an empty ICO', () => {
    expect(() => encodeIco([])).toThrow(/at least one image/)
  })
})

describe('raster extensions', () => {
  it('rasterises multiple sizes and an ICO when sharp is available', async () => {
    if (!(await hasRasterSupport())) {
      return
    }
    const sizes = await rasteriseSizes(SVG, [32, 16, 32])
    expect(sizes.map(result => result.edge)).toEqual([16, 32])
    expect(sizes[0]?.width).toBe(16)
    expect(sizes[1]?.width).toBe(32)
    const ico = await rasteriseIco(SVG, { sizes: FAVICON_SIZES })
    expect(ico.sizes).toEqual([...FAVICON_SIZES])
    expect([...ico.data.subarray(0, 4)]).toEqual([0, 0, 1, 0])
    const webp = await rasteriseWebp(SVG, { size: 64 })
    expect(webp.format).toBe('webp')
    expect(Buffer.from(webp.data.subarray(0, 4)).toString('ascii')).toBe('RIFF')
  })

  it('lays out contact sheets, preview sheets and size sheets', async () => {
    if (!(await hasRasterSupport())) {
      return
    }
    const sheet = await contactSheet([SVG, { svg: SVG, background: '#111318' }], {
      columns: 2,
      cellSize: 64,
      gap: 8,
      padding: 8,
    })
    expect(sheet.columns).toBe(2)
    expect(sheet.rows).toBe(1)
    expect(sheet.width).toBe(8 * 2 + 64 * 2 + 8)
    expect(sheet.data.length).toBeGreaterThan(100)

    const preview = await rasterisePreviewSheet(SVG, { size: 64 })
    expect(preview.columns).toBe(2)
    expect(preview.backgrounds.map(entry => entry.name)).toEqual(['light', 'dark'])

    const sizes = await rasteriseSizeSheet(SVG, [16, 32])
    expect(sizes.sizes).toEqual([16, 32])
    expect(sizes.columns).toBe(2)
  })

  it('rejects an empty size sheet', async () => {
    if (!(await hasRasterSupport())) {
      return
    }
    await expect(rasteriseSizeSheet(SVG, [])).rejects.toThrow(/at least one size/)
  })
})
