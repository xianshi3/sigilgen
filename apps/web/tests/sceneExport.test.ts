import { describe, expect, it } from 'vitest'
import { ICON_SIZES, encodeIco } from '../src/lib/sceneExport'

describe('browser ICO encoding', () => {
  it('writes a deterministic ICO container with ascending directory entries', () => {
    const entries = [
      { size: 32, data: new Uint8Array([9, 8, 7]) },
      { size: 16, data: new Uint8Array([1, 2]) },
    ]
    const first = encodeIco(entries)
    const second = encodeIco(entries)
    expect(first.data).toEqual(second.data)
    expect(first.sizes).toEqual([16, 32])
    const view = new DataView(first.data.buffer, first.data.byteOffset, first.data.byteLength)
    expect(view.getUint16(0, true)).toBe(0)
    expect(view.getUint16(2, true)).toBe(1)
    expect(view.getUint16(4, true)).toBe(2)
    expect(first.data[6]).toBe(16)
    expect(first.data[22]).toBe(32)
    expect(ICON_SIZES).toEqual([16, 32, 48, 64])
  })

  it('rejects an empty icon set', () => {
    expect(() => encodeIco([])).toThrow(/at least one image/)
  })
})
