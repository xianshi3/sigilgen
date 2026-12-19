import { describe, expect, it } from 'vitest'
import {
  BRAIN,
  FONTS,
  ICONS,
  MOODS,
  PALETTES,
  findFont,
  findIcon,
  findPalette,
  fallbackMood,
  normaliseColour,
  COLOR_NAMES,
} from '../src/brain/index'
import { isSafePathData, parsePath, pathBounds } from '../src/path'
import { discPath, ringPath } from '../src/geometry'
import { ENGINE_NAMES } from '../src/types'

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/

describe('brain contents', () => {
  it('ships a substantial knowledge base', () => {
    expect(PALETTES.length).toBeGreaterThanOrEqual(24)
    expect(FONTS.length).toBeGreaterThanOrEqual(12)
    expect(ICONS.length).toBeGreaterThanOrEqual(48)
    expect(MOODS.length).toBeGreaterThanOrEqual(20)
  })

  it('declares a weight for every engine in every mood', () => {
    for (const mood of MOODS) {
      for (const engine of ENGINE_NAMES) {
        expect(mood.engineWeights[engine], `${mood.id} has no weight for ${engine}`).toBeTypeOf(
          'number'
        )
      }
      for (const engine of Object.keys(mood.engineWeights)) {
        expect(ENGINE_NAMES).toContain(engine)
      }
    }
  })

  it('has a neutral fallback mood with an empty keyword list', () => {
    const neutral = fallbackMood()
    expect(neutral.id).toBe('neutral')
    expect(neutral.keywords).toHaveLength(0)
  })

  it('gives every mood at least one palette, font and icon', () => {
    for (const mood of MOODS) {
      expect(mood.paletteIds.length, mood.id).toBeGreaterThan(0)
      expect(mood.fontIds.length, mood.id).toBeGreaterThan(0)
      expect(mood.iconKeys.length, mood.id).toBeGreaterThan(0)
    }
  })

  it('gives every mood at least one non-zero engine weight', () => {
    for (const mood of MOODS) {
      const total = Object.values(mood.engineWeights).reduce((sum, weight) => sum + weight, 0)
      expect(total, mood.id).toBeGreaterThan(0)
    }
  })
})

describe('brain integrity', () => {
  it('has no duplicate ids', () => {
    const groups: [string, readonly string[]][] = [
      ['palette', PALETTES.map(entry => entry.id)],
      ['font', FONTS.map(entry => entry.id)],
      ['icon', ICONS.map(entry => entry.key)],
      ['mood', MOODS.map(entry => entry.id)],
    ]
    for (const [label, ids] of groups) {
      expect(new Set(ids).size, label).toBe(ids.length)
    }
  })

  it('uses kebab-case ids everywhere', () => {
    const pattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
    for (const palette of PALETTES) expect(palette.id).toMatch(pattern)
    for (const font of FONTS) expect(font.id).toMatch(pattern)
    for (const icon of ICONS) expect(icon.key).toMatch(pattern)
    for (const mood of MOODS) expect(mood.id).toMatch(pattern)
  })

  it('resolves every mood reference', () => {
    const palettes = new Set(PALETTES.map(entry => entry.id))
    const fonts = new Set(FONTS.map(entry => entry.id))
    const icons = new Set(ICONS.map(entry => entry.key))
    for (const mood of MOODS) {
      for (const id of mood.paletteIds) expect(palettes.has(id), `${mood.id} -> ${id}`).toBe(true)
      for (const id of mood.fontIds) expect(fonts.has(id), `${mood.id} -> ${id}`).toBe(true)
      for (const key of mood.iconKeys) expect(icons.has(key), `${mood.id} -> ${key}`).toBe(true)
    }
  })

  it('reaches every palette and font from at least one mood', () => {
    const usedPalettes = new Set(MOODS.flatMap(mood => mood.paletteIds))
    const usedFonts = new Set(MOODS.flatMap(mood => mood.fontIds))
    for (const palette of PALETTES) expect(usedPalettes.has(palette.id), palette.id).toBe(true)
    for (const font of FONTS) expect(usedFonts.has(font.id), font.id).toBe(true)
  })
})

describe('palettes', () => {
  it('uses normalised hex for every colour', () => {
    for (const palette of PALETTES) {
      expect(palette.primary, palette.id).toMatch(HEX)
      expect(palette.secondary, palette.id).toMatch(HEX)
      expect(palette.accent, palette.id).toMatch(HEX)
      if (palette.background !== null) expect(palette.background, palette.id).toMatch(HEX)
      if (palette.highlight !== undefined) expect(palette.highlight, palette.id).toMatch(HEX)
    }
  })

  it('carries descriptive tags', () => {
    for (const palette of PALETTES) {
      expect(palette.tags.length, palette.id).toBeGreaterThanOrEqual(3)
      for (const tag of palette.tags) expect(tag).toMatch(/^[a-z0-9-]+$/)
    }
  })
})

describe('fonts', () => {
  it('defines all 26 uppercase glyphs', () => {
    for (const font of FONTS) {
      for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
        expect(font.glyphs[letter], `${font.id}/${letter}`).toBeTypeOf('string')
        expect((font.glyphs[letter] ?? '').length, `${font.id}/${letter}`).toBeGreaterThan(0)
      }
    }
  })

  it('defines the digits and technical punctuation scene text accepts', () => {
    for (const font of FONTS) {
      for (const character of '0123456789.,:-/+&%#()') {
        expect(font.glyphs[character], `${font.id}/${character}`).toBeTypeOf('string')
        expect((font.glyphs[character] ?? '').length, `${font.id}/${character}`).toBeGreaterThan(0)
      }
    }
  })

  it('emits only safe absolute path commands', () => {
    for (const font of FONTS) {
      for (const [letter, d] of Object.entries(font.glyphs)) {
        expect(isSafePathData(d), `${font.id}/${letter}`).toBe(true)
        expect(
          /[mlczhvqt]/.test(d),
          `${font.id}/${letter} uses a relative or shorthand command`
        ).toBe(false)
        expect(d.trimStart().startsWith('M'), `${font.id}/${letter}`).toBe(true)
      }
    }
  })

  it('has positive advances and sane metrics for every glyph', () => {
    for (const font of FONTS) {
      expect(font.metrics.capHeight, font.id).toBeGreaterThan(0)
      expect(font.metrics.xHeight, font.id).toBeGreaterThan(0)
      expect(font.metrics.xHeight, font.id).toBeLessThan(font.metrics.capHeight)
      for (const [letter, advance] of Object.entries(font.metrics.advance)) {
        expect(advance, `${font.id}/${letter}`).toBeGreaterThan(0)
        expect(advance, `${font.id}/${letter}`).toBeLessThan(font.metrics.capHeight * 3)
      }
    }
  })

  it("keeps every glyph's ink inside its own advance", () => {
    // The invariant that matters, and the one that survived the move to real outlines: ink outside its
    // advance collides with the next letter, and a centred single letter then sits off centre.
    //
    // The old test also demanded *equal* bearings. That was true of the constructed families by
    // construction and is false of every real typeface: `B` in Inter carries 96 units on the left and 63
    // on the right, which is the designer's optical correction. Centring therefore moved to the ink (see
    // `monogram`), and bearing symmetry stopped being a property worth asserting.
    for (const font of FONTS) {
      for (const [letter, glyph] of Object.entries(font.glyphs)) {
        const bounds = pathBounds(glyph)
        expect(bounds, `${font.id}/${letter}`).not.toBeNull()
        const advance = font.metrics.advance[letter] ?? 0
        const left = (bounds as { minX: number }).minX
        const right = advance - (bounds as { maxX: number }).maxX
        // Tiny optical overhangs are part of real designs: Archivo Expanded Black lets `X` reach six
        // units past its advance, and lowercase italic-leaning terminals can travel much further.
        // Capitals get 1% of the em, lowercase 10%, punctuation 5% — matching the extractor's guard.
        let tolerance = 50
        if (/^[A-Z]$/.test(letter)) {
          tolerance = 10
        } else if (/^[a-z]$/.test(letter)) {
          tolerance = 100
        }
        expect(left, `${font.id}/${letter} left overhang`).toBeGreaterThanOrEqual(-tolerance)
        expect(right, `${font.id}/${letter} right overhang`).toBeGreaterThanOrEqual(-tolerance)
      }
    }
  })

  it('declares a known category and a plausible weight', () => {
    const categories = new Set(['geometric-sans', 'humanist-sans', 'serif', 'display'])
    for (const font of FONTS) {
      expect(categories.has(font.category), font.id).toBe(true)
      expect(font.weight, font.id).toBeGreaterThanOrEqual(100)
      expect(font.weight, font.id).toBeLessThanOrEqual(900)
    }
  })

  it('covers all four categories', () => {
    const categories = new Set(FONTS.map(font => font.category))
    expect(categories.size).toBe(4)
  })

  it('keeps every family visually distinct in weight', () => {
    // Two families sharing weight, width, tracking and terminal style would render identically.
    const signatures = new Set(
      FONTS.map(font => [font.weight, font.letterSpacing, font.category].join('|'))
    )
    expect(signatures.size).toBeGreaterThanOrEqual(FONTS.length - 3)
  })
})

/** One straight piece of a flattened outline. */
interface Edge {
  x1: number
  y1: number
  x2: number
  y2: number
}

/** How finely each cubic is flattened. */
const CURVE_STEPS = 16

/**
 * Flattens path data into straight edges.
 *
 * Parsing once and reusing the result matters: these tests sample thousands of points per glyph, and
 * re-parsing for every sample is slow enough to time out once the coverage instrumentation is on.
 *
 * @param d - Path data.
 * @returns The outline as straight edges, with `Z` closing each sub-path.
 */
function flatten(d: string): Edge[] {
  const edges: Edge[] = []
  let cx = 0
  let cy = 0
  let startX = 0
  let startY = 0
  for (const segment of parsePath(d)) {
    if (segment.cmd === 'M') {
      cx = segment.values[0] as number
      cy = segment.values[1] as number
      startX = cx
      startY = cy
      continue
    }
    if (segment.cmd === 'Z') {
      // A sub-path may rely on `Z` rather than an explicit line home, and an unclosed contour would
      // silently change the winding.
      if (cx !== startX || cy !== startY) {
        edges.push({ x1: cx, y1: cy, x2: startX, y2: startY })
      }
      cx = startX
      cy = startY
      continue
    }
    if (segment.cmd === 'L') {
      const ex = segment.values[0] as number
      const ey = segment.values[1] as number
      edges.push({ x1: cx, y1: cy, x2: ex, y2: ey })
      cx = ex
      cy = ey
      continue
    }
    if (segment.cmd !== 'C') {
      continue
    }
    const [x1 = cx, y1 = cy, x2 = cx, y2 = cy, ex = cx, ey = cy] = segment.values
    let fromX = cx
    let fromY = cy
    for (let step = 1; step <= CURVE_STEPS; step++) {
      const t = step / CURVE_STEPS
      const u = 1 - t
      const toX = u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex
      const toY = u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey
      edges.push({ x1: fromX, y1: fromY, x2: toX, y2: toY })
      fromX = toX
      fromY = toY
    }
    cx = ex
    cy = ey
  }
  return edges
}

/**
 * Reports whether a point is painted, decided the way a renderer decides it: by winding number.
 *
 * SVG fills with `nonzero`, so a shape and a hole drawn in the same direction fill solid. Measuring a
 * glyph therefore has to answer "is this pixel painted", not "is this pixel inside some sub-path" —
 * otherwise a counter that has been filled in looks identical to one that is open.
 *
 * @param edges - The flattened outline.
 * @param px - Sample x.
 * @param py - Sample y.
 * @returns `true` when the point is painted.
 */
function windingNumber(edges: readonly Edge[], px: number, py: number): number {
  let winding = 0
  for (const edge of edges) {
    winding += crossing(edge.x1, edge.y1, edge.x2, edge.y2, px, py)
  }
  return winding
}

function isPainted(edges: readonly Edge[], px: number, py: number): boolean {
  return windingNumber(edges, px, py) !== 0
}

/**
 * Whether one sub-path's ink box sits inside another's.
 *
 * The difference between a counter and a cancellation is geometric rather than numeric: at a sample
 * point, a ring's counter and a stroke cancelled out of a band are both "several sub-paths paint here and
 * the whole does not". What separates them is that a counter's two contours are nested inside one another
 * and a tail crossing a band is inside nothing — neither of its two sub-paths contains the other. So an
 * overlap is a defect exactly when it is a partial one.
 *
 * @param outer - The wider sub-path's box.
 * @param inner - The narrower sub-path's box.
 * @returns `true` when `inner` lies within `outer` to within half a unit.
 */
function covers(
  outer: NonNullable<ReturnType<typeof pathBounds>>,
  inner: NonNullable<ReturnType<typeof pathBounds>>
): boolean {
  return (
    outer.minX <= inner.minX + 0.5 &&
    outer.minY <= inner.minY + 0.5 &&
    outer.maxX >= inner.maxX - 0.5 &&
    outer.maxY >= inner.maxY - 0.5
  )
}

/**
 * Winding contribution of one edge to a sample point.
 *
 * The standard crossing test: an edge counts when it straddles the sample's scanline, and counts `+1`
 * or `-1` depending on which way it runs.
 *
 * @param x1 - Edge start x.
 * @param y1 - Edge start y.
 * @param x2 - Edge end x.
 * @param y2 - Edge end y.
 * @param px - Sample x.
 * @param py - Sample y.
 * @returns `-1`, `0` or `1`.
 */
function crossing(x1: number, y1: number, x2: number, y2: number, px: number, py: number): number {
  if (y1 > py === y2 > py) {
    return 0
  }
  const t = (py - y1) / (y2 - y1)
  if (px >= x1 + t * (x2 - x1)) {
    return 0
  }
  // The edge runs downwards on screen when `y` grows, which is the opposite of SVG's y-down axes, so
  // an upward edge counts `-1` and a downward edge `+1`.
  return y2 > y1 ? 1 : -1
}

/**
 * Samples a glyph's 720 unit em box and reports the share of samples that are painted.
 *
 * @param d - Glyph path data.
 * @returns `[painted, open]` sample counts.
 */
function inkShare(d: string): [number, number] {
  const edges = flatten(d)
  let painted = 0
  let open = 0
  for (let row = 1; row < 40; row++) {
    for (let column = 1; column < 40; column++) {
      if (isPainted(edges, (column / 40) * 720, (row / 40) * 720)) {
        painted++
      } else {
        open++
      }
    }
  }
  return [painted, open]
}

describe('the winding sampler these glyph tests rely on', () => {
  it('reports the inside of a solid disc as painted', () => {
    const disc = flatten(discPath(50, 50, 40))
    expect(isPainted(disc, 50, 50)).toBe(true)
    expect(isPainted(disc, 5, 50)).toBe(false)
  })

  it('reports the middle of a ring as open', () => {
    // `ringPath` winds its inner contour the other way, which is exactly what leaves a hole under the
    // nonzero rule. Without this working, every "open counter" result below would be meaningless.
    const ring = flatten(ringPath(50, 50, 40, 40, 10))
    expect(isPainted(ring, 50, 50)).toBe(false)
    expect(isPainted(ring, 50, 15)).toBe(true)
  })

  it('closes a sub-path that relies on Z rather than an explicit line home', () => {
    // An unclosed contour changes the winding, which would turn every counter inside it solid.
    const open = flatten('M 0 0 L 100 0 L 100 100 L 0 100 Z')
    expect(isPainted(open, 50, 50)).toBe(true)
    expect(isPainted(open, 150, 50)).toBe(false)
  })
})

describe('glyph geometry', () => {
  it('joins the two halves of an S at the waist', () => {
    // What this guards is unchanged; how it is measured had to change with the outlines. The constructed S
    // was two bowls, and the defect was that they met at a single point instead of overlapping — two hooks
    // pinned together, reading as a mirrored S with a step down its right side.
    //
    // A real outline is one closed contour, so counting bowls says nothing. The outcome still can be
    // sampled: at the waist row the stroke crosses the letter, so a run of columns there must be painted.
    // Two pieces meeting at a point would paint a single column.
    for (const font of FONTS) {
      const outline = font.glyphs['S']
      if (outline === undefined) {
        continue
      }
      const edges = flatten(outline)
      const cap = font.metrics.capHeight
      const samples = 200
      let painted = 0
      for (let index = 0; index <= samples; index += 1) {
        if (isPainted(edges, (index / samples) * cap, cap * 0.5)) {
          painted += 1
        }
      }
      expect(
        painted / (samples + 1),
        `${font.id}/S: the waist is not painted across the letter`
      ).toBeGreaterThan(0.04)
    }
  })
  // Letters whose design includes enclosed negative space. A filled counter reads as a blob rather than
  // a letter, which is a defect rather than a stylistic choice.
  const COUNTERED = ['A', 'B', 'D', 'O', 'P', 'Q', 'R'] as const

  it('leaves an open counter in every letter drawn with one', () => {
    for (const font of FONTS) {
      for (const letter of COUNTERED) {
        const [painted, open] = inkShare(font.glyphs[letter] as string)
        // `B` has two counters, so demanding only some open area would be too weak: one counter can be
        // filled while the other survives.
        expect(
          open / (open + painted),
          `${font.id}/${letter} has almost no counter`
        ).toBeGreaterThan(0.02)
      }
    }
  })

  it('fills the strokes of a letter rather than leaving it hollow', () => {
    // The mirror of the test above: a glyph could otherwise pass by being mostly empty. `I` has no
    // counter at all.
    for (const font of FONTS) {
      for (const letter of ['I', 'L', 'E'] as const) {
        const [painted, open] = inkShare(font.glyphs[letter] as string)
        expect(painted / (painted + open), `${font.id}/${letter} is mostly hollow`).toBeGreaterThan(
          0.05
        )
      }
    }
  })

  it('leaves the bottom corners of a T unpainted', () => {
    // `T` is a bar over a centred stem, so the lower corners are outside the ink. This catches a stray
    // sub-path inflating the glyph sideways.
    for (const font of FONTS) {
      const edges = flatten(font.glyphs['T'] as string)
      expect(isPainted(edges, 2, 718), `${font.id}/T paints its bottom-left corner`).toBe(false)
      expect(isPainted(edges, 718, 718), `${font.id}/T paints its bottom-right corner`).toBe(false)
    }
  })
})

describe('icons', () => {
  it('is authored on the same grid with a matching viewBox', () => {
    for (const icon of ICONS) {
      expect(icon.viewBox, icon.key).toBe('0 0 24 24')
      expect(icon.path, icon.key).toContain('M')
    }
  })

  it('carries tags and a category', () => {
    for (const icon of ICONS) {
      expect(icon.category, icon.key).toBeTruthy()
      expect(icon.tags.length, icon.key).toBeGreaterThanOrEqual(2)
      for (const tag of icon.tags) expect(tag, `${icon.key}/${tag}`).toMatch(/^[a-z0-9-]+$/)
    }
  })

  it('stays within the 24 unit grid', () => {
    for (const icon of ICONS) {
      for (const number of icon.path.match(/-?\d+(?:\.\d+)?/g) ?? []) {
        expect(Math.abs(Number(number)), `${icon.key}: ${number}`).toBeLessThanOrEqual(24.5)
      }
    }
  })
})

describe('lookups', () => {
  it('finds resources by id and returns undefined otherwise', () => {
    expect(findPalette('ink-monolith')?.id).toBe('ink-monolith')
    expect(findPalette('nope')).toBeUndefined()
    expect(findFont('inter-regular')?.id).toBe('inter-regular')
    expect(findFont('nope')).toBeUndefined()
    expect(findIcon('mountain-peak')?.key).toBe('mountain-peak')
    expect(findIcon('nope')).toBeUndefined()
  })

  it('exposes the assembled brain', () => {
    expect(BRAIN.palettes).toBe(PALETTES)
    expect(BRAIN.fonts).toBe(FONTS)
    expect(BRAIN.icons).toBe(ICONS)
    expect(BRAIN.moods).toBe(MOODS)
  })
})

describe('colour names', () => {
  it('resolves the names used in the documented CLI example', () => {
    expect(COLOR_NAMES['cream']).toBeTypeOf('string')
    expect(COLOR_NAMES['rust']).toBeTypeOf('string')
  })

  it('maps none and transparent to null', () => {
    expect(COLOR_NAMES['none']).toBeNull()
    expect(COLOR_NAMES['transparent']).toBeNull()
  })

  it('normalises shorthand hex', () => {
    expect(normaliseColour('#ABC')).toBe('#aabbcc')
    expect(normaliseColour('#AABBCC')).toBe('#aabbcc')
    expect(normaliseColour(' #abc ')).toBe('#aabbcc')
  })

  it('rejects anything that is not a plain colour', () => {
    expect(normaliseColour('rgb(1,2,3)')).toBeNull()
    expect(normaliseColour('url(#x)')).toBeNull()
    expect(normaliseColour('rebeccapurple')).toBeNull()
    expect(normaliseColour('#12345')).toBeNull()
  })
})

describe('letterform extent', () => {
  /**
   * Every capital must reach the cap line and sit on the baseline. Letters that do not share a baseline
   * do not read as set at all, and the error scales with the mark — it is worst at exactly the sizes a
   * logo is used at.
   *
   * Nothing here held at first. `buildGlyphs` insets every stroke endpoint by half a stroke so a round
   * terminal disc can carry the ink back out to the edge, then closes the gap with `capRound` — which
   * returned an empty string for any family with `round: false`, and `round` was read nowhere else, so
   * the flag was not choosing a terminal style, it was choosing whether a terminal existed. Ten of the
   * eighteen families came out with letters floating clear of both edges: `L` 55 units below the cap
   * line, `S` 63 above the baseline, `I` 55 clear at each end, and every letter of slab-serif between 62
   * and 72% of cap height.
   *
   * Three further faults sat behind that one and only showed up once it was fixed. The slab sat centred
   * on the stem's endpoint rather than against the edge, so the serif families stayed lowest of all. The
   * diagonal letters had terminals at some ends and not others, and a butt end on a diagonal does not
   * reach the same row a disc does. And `inset` was doing double duty as both the side bearing and the
   * terminal inset, so a serif overhang — which should only widen a letter — was also lowering its cap
   * line.
   *
   * `Q` is excluded: its tail is a descender and is *meant* to pass the baseline, exactly as a round
   * letter is meant to overshoot the cap line.
   */
  it('draws every capital to the full cap height, from the cap line to the baseline', () => {
    const capOnly = 'ABCDEFGHIJKLMNPRSTUVWXYZ'
    for (const font of FONTS) {
      const { capHeight } = font.metrics
      // A round letter overshoots the cap line and the baseline a little — that is what makes it read as
      // round rather than as slightly too small — and a display face overshoots more than a text one.
      // Three percent of cap height is still far tighter than the defect this guards.
      const tolerance = capHeight * 0.035
      for (const letter of capOnly) {
        const outline = font.glyphs[letter]
        expect(outline, `${font.id} has no ${letter}`).toBeTypeOf('string')
        if (outline === undefined) {
          continue
        }
        const bounds = pathBounds(outline)
        expect(bounds, `${font.id} ${letter} has no measurable ink`).not.toBeNull()
        if (bounds === null) {
          continue
        }
        expect(
          Math.abs(bounds.minY),
          `${font.id} ${letter} starts ${bounds.minY.toFixed(0)} units off the cap line`
        ).toBeLessThan(tolerance)
        expect(
          Math.abs(capHeight - bounds.maxY),
          `${font.id} ${letter} ends ${(bounds.maxY - capHeight).toFixed(0)} units off the baseline`
        ).toBeLessThan(tolerance)
      }
    }
  })

  it('paints a terminal disc and its stroke as one solid shape', () => {
    // A terminal disc of radius `half` sits centred on a stroke's endpoint, so exactly half of it lies
    // inside the stroke's own rectangle. SVG fills with `nonzero`, which keeps that overlap filled only
    // if the two sub-paths wind the same way. Wound the other way the winding cancels and every terminal
    // in the library punched a white notch through its own stem. A bounding-box test cannot see that, and
    // neither can the counter-sampling the other glyph guards use, because a terminal is neither a
    // counter nor out of bounds.
    //
    // The property is that filling the glyph as one path agrees with filling each sub-path and taking
    // the union. The two differ exactly where opposite windings overlap.
    //
    // Restricted to letters with no counter, because a real counter is a legitimate difference: `ring`
    // walks its inner ellipse against its outer, and that hole is the point of it. `A`, `B`, `D`, `P`, `R`
    // and `J` are here despite looking countered, because their counters are the empty space between
    // strokes rather than a hole any contour encloses — no sub-path paints them, so both fills agree
    // there. That is exactly what makes them the letters that regressed twice over: a band used to wind
    // against every stroke it overlapped, so each of `B`, `D`, `P` and `R` carried a seam down the side
    // where its bowl met its stem, and the apex wedge used to wind one way at the baseline and the other
    // at the cap line, cancelling itself out of the notch it exists to fill. Neither is visible in a
    // bounding box, because the stem beside the seam reaches both edges and the arms reach the cap line
    // whether or not the wedge lands.
    const noCounter = 'ABCDEFJILPRSTUVWXYZ'
    const band = 14
    const step = 11
    for (const font of FONTS) {
      const cap = font.metrics.capHeight
      for (const letter of noCounter) {
        const outline = font.glyphs[letter]
        if (outline === undefined) {
          continue
        }
        const bounds = pathBounds(outline)
        if (bounds === null) {
          continue
        }
        const together = flatten(outline)
        const parts = outline
          .split(/(?=M)/)
          .filter(piece => piece.trim() !== '')
          .map(piece => flatten(piece))

        // Only the band around the ink box, which is where every terminal in the library sits.
        for (let y = bounds.minY + 1.5; y < bounds.maxY; y += step) {
          const nearEdge = y - bounds.minY < band || bounds.maxY - y < band
          for (let x = bounds.minX + 1.5; x < bounds.maxX; x += step) {
            if (!nearEdge && x - bounds.minX >= band && bounds.maxX - x >= band) {
              continue
            }
            if (y > cap + band) {
              continue
            }
            const painted = isPainted(together, x, y)
            const union = parts.some(edges => isPainted(edges, x, y))
            expect(
              painted,
              `${font.id} ${letter} at ${x.toFixed(0)},${y.toFixed(0)}: filled as a union but not as one path`
            ).toBe(union)
          }
        }
      }
    }
  })

  it('does not let a ring erase a stroke laid across its band', () => {
    // A ring is a filled outer ellipse with an inner one punched back out of it, so the two wind against
    // each other on purpose — and that makes the outer contour a hazard to anything drawn across the band.
    // `Q`'s tail crosses it, and wound the other way the pair summed to zero: outer +1, tail -1, nothing
    // left. The band went white wherever the tail passed through it, in all eighteen families, because
    // every `Q` has a tail.
    //
    // A counter is the same arithmetic performed deliberately, so the test has to tell the two apart. The
    // difference is geometric rather than numeric — at a sample point, a ring's counter and a cancelled
    // tail are both "two sub-paths paint here and the whole does not". But a counter's contours are nested
    // inside one another's boxes, and a tail crossing a band is inside nothing: neither of its two sub-paths
    // contains the other. So an overlap is a defect exactly when it is a partial one.
    const ringed = 'COQSG'
    const step = 9
    for (const font of FONTS) {
      for (const letter of ringed) {
        const outline = font.glyphs[letter]
        if (outline === undefined) {
          continue
        }
        const bounds = pathBounds(outline)
        if (bounds === null) {
          continue
        }
        const parts = outline
          .split(/(?=M)/)
          .filter(piece => piece.trim() !== '')
          .map(piece => ({ edges: flatten(piece), box: pathBounds(piece) }))
          .filter(part => part.box !== null) as {
          edges: ReturnType<typeof flatten>
          box: NonNullable<ReturnType<typeof pathBounds>>
        }[]

        for (let y = bounds.minY + 1.5; y < bounds.maxY; y += step) {
          for (let x = bounds.minX + 1.5; x < bounds.maxX; x += step) {
            // A point cannot contribute to the winding from a part whose box it falls outside of, so scan
            // boxes first and reuse the windings of the parts that match. A point outside every box has
            // winding zero overall, which makes it a candidate with no painters — skipped either way.
            const painters: {
              box: (typeof parts)[number]['box']
              edges: (typeof parts)[number]['edges']
              winding: number
            }[] = []
            for (const part of parts) {
              if (
                x < part.box.minX ||
                x > part.box.maxX ||
                y < part.box.minY ||
                y > part.box.maxY
              ) {
                continue
              }
              const winding = windingNumber(part.edges, x, y)
              if (winding !== 0) {
                painters.push({ box: part.box, edges: part.edges, winding })
              }
            }
            if (painters.reduce((sum, part) => sum + part.winding, 0) !== 0) {
              continue
            }
            if (painters.length < 2) {
              continue
            }
            // Legitimate when some pair of the painters nests: that pair is a ring's two ellipses and the
            // open area between them is the counter the letter is drawn around.
            let nested = false
            for (const a of painters) {
              for (const b of painters) {
                if (a !== b && (covers(a.box, b.box) || covers(b.box, a.box))) {
                  nested = true
                }
              }
            }
            expect(
              nested,
              `${font.id} ${letter} at ${x.toFixed(0)},${y.toFixed(0)}: a stroke is erased where it crosses the band`
            ).toBe(true)
          }
        }
      }
    }
  }, 20_000)

  // The contour-winding guard that used to live here was written against the constructed outlines: it
  // asserted that every contour of a "stroke letter" wound the same way, which was true because those
  // letters had no holes — a counter was empty space between separate strokes. Real outlines are the
  // other way round by design, so the mechanism is now the font's and the *outcome* is what is guarded,
  // by the open-counter and filled-stroke tests above.
})
