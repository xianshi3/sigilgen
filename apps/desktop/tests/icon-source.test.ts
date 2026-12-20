import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * The shipped brand mark.
 *
 * `icon-source.svg` is the reviewed MCP `render_scene` output; the browser favicon and the desktop
 * icons are derived from it. These checks keep the three copies in step and catch a mark that drifts
 * off-centre, grows a forbidden SVG feature, or loses its transparent tile.
 */

const root = new URL('../../../', import.meta.url)
const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, root)), 'utf8')

const source = read('apps/desktop/build/icon-source.svg')
const favicon = read('apps/web/public/favicon.svg')
const notes = read('apps/desktop/build/icon-source.md')

/** Every number in the path data, for a straight-edged polygon bounds check. */
function pathNumbers(svg: string): number[] {
  return (svg.match(/<path d="([^"]+)"/g) ?? []).flatMap(path =>
    (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  )
}

describe('brand mark', () => {
  it('ships the same reviewed SVG as the desktop icon source and browser favicon', () => {
    expect(favicon).toBe(source)
    // Transparent tile: no background rect or fill, just the nine mitered polygons.
    expect(source).not.toMatch(/<rect|<image|<script|<foreignObject/i)
    expect(source.match(/<path /g) ?? []).toHaveLength(9)
    for (const forbidden of [
      /<linearGradient|<radialGradient|<filter|<mask|<clipPath|<pattern/i,
      /\son[a-z]+\s*=/i,
      /NaN|Infinity/,
    ]) {
      expect(source).not.toMatch(forbidden)
    }
  })

  it('keeps the ink centred and the sheets aligned', () => {
    const numbers = pathNumbers(source)
    const xs = numbers.filter((_, index) => index % 2 === 0)
    const ys = numbers.filter((_, index) => index % 2 === 1)
    expect(Math.min(...xs)).toBe(84)
    expect(Math.max(...xs)).toBe(940)
    expect(Math.min(...ys)).toBe(84)
    expect(Math.max(...ys)).toBe(940)
    // The mark fills 83.6% of the 1024 canvas and sits at its exact centre.
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBe(512)
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBe(512)
  })

  it('keeps the scene of record in sync with the shipped SVG', () => {
    const match = /```json\n([\s\S]*?)\n```/.exec(notes)
    expect(match, 'icon-source.md has no scene JSON block').not.toBeNull()
    const parsed = JSON.parse(match?.[1] ?? '{}') as {
      scene?: { elements?: unknown[]; size?: number; palette?: unknown; background?: unknown }
    }
    expect(parsed.scene?.size).toBe(1024)
    expect(parsed.scene?.palette).toBeNull()
    expect(parsed.scene?.background).toBeNull()
    expect(parsed.scene?.elements).toHaveLength(9)
  })

  it('ships the rasterised desktop icon pair', () => {
    const png = readFileSync(fileURLToPath(new URL('apps/desktop/build/icon.png', root)))
    const ico = readFileSync(fileURLToPath(new URL('apps/desktop/build/icon.ico', root)))
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    expect(png.readUInt32BE(16)).toBe(1024)
    expect(png.readUInt32BE(20)).toBe(1024)
    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBeGreaterThan(0)
  })
})
