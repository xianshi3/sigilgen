/**
 * Lays out text runs from the JSON brain's pre-generated glyph outlines.
 *
 * No font file is ever loaded and no text-measurement API is used: advances come from the font's own
 * metrics, kerning pairs from the font's baked kerning table, and glyph paths are baked into
 * coordinates by {@link transformPath} rather than wrapped in a `transform` attribute, which keeps the
 * emitted SVG flat and each glyph independently movable.
 */

import cjkCharactersData from './brain/cjk-characters.json'
import { pathBounds, transformPath } from './path'
import type { FontEntry } from './types'

/**
 * Combining marks left behind by an NFD decomposition, `U+0300`–`U+036F`.
 *
 * Split out so the range is written once. Stripping these is what turns `é` back into `e` after
 * decomposition; leaving them would produce a letter the brain has no outline for.
 */
const COMBINING_MARKS = /[\u0300-\u036f]/g

/**
 * Letters that carry a diacritic no matter how they are decomposed.
 *
 * Unicode has no canonical decomposition for these, so `NFD` leaves them whole and folding alone would
 * drop them — which is how `Æther` became `THER` and `Øster` became `STER`, a different name rather than
 * a different spelling. They are few, they are stable, and there is nothing to derive them from.
 */
const UNDECOMPOSABLE = new Map<string, string>([
  ['Æ', 'AE'],
  ['æ', 'ae'],
  ['Œ', 'OE'],
  ['œ', 'oe'],
  ['Ø', 'O'],
  ['ø', 'o'],
  ['Ł', 'L'],
  ['ł', 'l'],
  ['Đ', 'D'],
  ['đ', 'd'],
  ['Ð', 'D'],
  ['ð', 'd'],
  ['Þ', 'TH'],
  ['þ', 'th'],
  ['ẞ', 'SS'],
  ['ß', 'ss'],
])

/**
 * Han characters the brain ships outlines for: the curated CJK subset is drawn from this range and
 * the extension-A range. Anything outside it has no glyph and is removed during normalisation.
 */
const CJK_RANGE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/

/**
 * Han characters the curated subset actually carries outlines for.
 *
 * Kept in a small generated file beside the CJK outlines so text normalisation can drop an unsupported
 * character without loading the multi-megabyte font data. Without this, a single Han character outside
 * the subset would survive normalisation and then silently leave a gap in the run.
 */
const CJK_CHARACTERS: ReadonlySet<string> = new Set(cjkCharactersData.characters)

/** Characters a scene text run may contain after normalisation. */
const TEXT_RUN = /[^A-Za-z0-9 .,:\-+/&%#()\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g

/**
 * Reduces arbitrary text to the letters a mark can actually draw.
 *
 * Every stage that turns user text into geometry funnels through this one rule: uppercase `A`–`Z` and
 * nothing else. Keeping it in a single place is what stops the call sites — config validation,
 * monogram initials, wordmark words — from drifting apart and silently disagreeing about which
 * letters a logo is allowed to draw.
 *
 * ## Accented letters are folded, not deleted
 *
 * The brain carries 26 outlines, so a letter it cannot draw has to become one it can. Filtering straight
 * to `A`–`Z` dropped the *letter* along with the accent: `Café` became `CAF`, `Über` became `BER` and
 * `Növa` became `NVA` — a mark reading a different word, from a name the reader typed correctly.
 *
 * Decomposing first and dropping only the marks keeps the letter. `ß` is handled by `toUpperCase`, which
 * expands it to `SS` on its own. The handful of letters Unicode will not decompose are mapped explicitly.
 *
 * Neither step is locale-sensitive, which is what determinism requires: `toUpperCase` and `NFD` are
 * defined by Unicode rather than by the user's regional settings, unlike their `toLocale…` counterparts.
 *
 * @param value - Arbitrary text.
 * @returns Only `A`–`Z`, uppercased, with accents folded away.
 */
export function normaliseLetters(value: string): string {
  return value
    .toUpperCase()
    .replace(/[ÆŒØŁĐÐÞßẞ]/g, character => UNDECOMPOSABLE.get(character) ?? character)
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/[^A-Z]/g, '')
}

/**
 * Reports whether a string contains a Han character the curated CJK subset can draw.
 *
 * @param value - Arbitrary text.
 * @returns `true` when at least one CJK character is present.
 */
export function hasCjk(value: string): boolean {
  for (const character of value) {
    if (CJK_CHARACTERS.has(character)) {
      return true
    }
  }
  return false
}

/**
 * Reports whether a character is a Han character the curated subset can draw.
 *
 * @param character - One character.
 * @returns `true` for a supported Han character.
 */
export function isSupportedCjk(character: string): boolean {
  return CJK_CHARACTERS.has(character)
}

/**
 * Normalises a text run while preserving case and Han characters.
 *
 * Latin accents are folded into their base letter, typographic ligatures are expanded, and characters
 * the brain cannot draw are removed. Unlike {@link normaliseLetters}, the original case is kept so a
 * scene can set lowercase wordmarks and mixed-case names in the lowercase glyphs the brain now ships.
 *
 * @param value - Arbitrary text.
 * @param options - Set `cjk: false` to strip Han characters.
 * @returns The drawable run, with accents folded and unsupported characters removed.
 */
export function normaliseText(value: string, options: { cjk?: boolean } = {}): string {
  const folded = value
    .replace(/[ÆŒØŁĐÐÞßẞæœøłđðþ]/g, character => UNDECOMPOSABLE.get(character) ?? character)
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
  const drawable = folded.replace(
    options.cjk === false ? /[^A-Za-z0-9 .,:\-+/&%#()]/g : TEXT_RUN,
    ''
  )
  let out = ''
  for (const character of drawable) {
    if (CJK_RANGE.test(character) && !CJK_CHARACTERS.has(character)) {
      continue
    }
    out += character
  }
  return out
}

/**
 * Normalises a brand name into the drawable letters a generator mark can use.
 *
 * Latin letters are uppercased (the engines set capitals) while Han characters are kept in order, so a
 * Chinese name is not rejected as having no letters. The caller is responsible for loading the CJK
 * outlines with `loadCjkFonts()` before asking an engine to draw a Han run.
 *
 * @param value - Arbitrary brand name.
 * @returns Uppercase Latin letters and Han characters, in source order.
 */
export function normaliseBrandLetters(value: string): string {
  const folded = normaliseText(value)
  return [...folded]
    .map(character => (/[a-z]/.test(character) ? character.toUpperCase() : character))
    .join('')
    .replace(/[^A-Z\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, '')
}

/** Advance assumed for a glyph the font does not define. */
const FALLBACK_ADVANCE = 620

/** Word space, as a fraction of cap height, used only if a font carries no space advance. */
const FALLBACK_SPACE_RATIO = 0.2

/** Optical tracking applied between glyphs, in font units. */
const DEFAULT_TRACKING = 0

/**
 * Advance width of one letter, in font units.
 *
 * Measurement and drawing must resolve this identically. When they disagreed — measurement counting a
 * character the drawer skipped — the run was laid out wider than it was drawn, which put the ink off
 * centre and, for a wordmark with a space in it, ran the two words together. Routing both through one
 * function is what makes that class of bug unreachable rather than merely fixed.
 *
 * The brain's `advance` table carries every drawable glyph plus a space. A space is sized against that
 * family's own letter gap when the font carries no explicit space advance; the fallback ratio below is
 * a floor for a font that somehow lacks the entry, not the value in use.
 *
 * @param font - The typeface.
 * @param letter - One character of the run.
 * @returns The advance in font units.
 */
export function letterAdvance(font: FontEntry, letter: string): number {
  const advance = font.metrics.advance[letter]
  if (advance !== undefined) {
    return advance
  }
  return letter === ' ' ? font.metrics.capHeight * FALLBACK_SPACE_RATIO : FALLBACK_ADVANCE
}

/**
 * Kerning adjustment for an ordered pair of characters, in font units.
 *
 * A font's kerning table is optional: the curated CJK subsets carry no pair table and a missing table
 * is the same as no adjustment. Positive values open a pair, negative values tighten it, matching the
 * sign convention of the baked advances.
 *
 * @param font - The typeface.
 * @param left - The glyph on the left.
 * @param right - The glyph on the right.
 * @returns The adjustment in font units.
 */
export function pairKerning(font: FontEntry, left: string, right: string): number {
  return font.kerning?.[`${left}${right}`] ?? 0
}

/**
 * Total advance width of a run in font units.
 *
 * Tracking is added once per character, including the trailing one, which matches the historical
 * measurement contract. Kerning is added once per adjacent pair when enabled.
 *
 * @param font - The typeface.
 * @param letters - Characters to measure.
 * @param tracking - Extra tracking in font units.
 * @param kerning - Whether to apply pair kerning. Defaults to `true`.
 * @returns The width in font units.
 */
export function runAdvance(
  font: FontEntry,
  letters: string,
  tracking = DEFAULT_TRACKING,
  kerning = true
): number {
  let width = 0
  let previous: string | null = null
  for (const letter of letters) {
    if (kerning && previous !== null) {
      width += pairKerning(font, previous, letter)
    }
    width += letterAdvance(font, letter) + tracking
    previous = letter
  }
  return width
}

/** Measured size of a laid-out text run. */
export interface TextMetrics {
  /** Total advance width in user units, including tracking and kerning. */
  width: number
  /** Cap height in user units. */
  height: number
}

/**
 * Measures a text run.
 *
 * @param font - The typeface.
 * @param letters - Characters to lay out.
 * @param scale - Font units to user units.
 * @param tracking - Extra tracking in font units, on top of the font's baked advances.
 * @param kerning - Whether to apply pair kerning. Defaults to `true`.
 * @returns The run's width and cap height in user units.
 */
export function measureText(
  font: FontEntry,
  letters: string,
  scale: number,
  tracking = DEFAULT_TRACKING,
  kerning = true
): TextMetrics {
  // Each advance already includes both side bearings, which is exactly the box the run occupies.
  return {
    width: Math.max(runAdvance(font, letters, tracking, kerning), 0) * scale,
    height: font.metrics.capHeight * scale,
  }
}

/** A run's ink, relative to its own origin and cap top, in user units. */
export interface TextInk {
  /** Distance from the run origin rightwards to the ink's left edge. */
  offsetX: number
  /** Distance from the cap top downwards to the ink's top edge. */
  offsetY: number
  /** Ink width. */
  width: number
  /** Ink height. */
  height: number
}

/** Cursor placement of one glyph in a run, in font units. */
interface GlyphCursor {
  /** Character the cursor describes. */
  letter: string
  /** Left edge of its advance box. */
  x: number
}

/**
 * Walks a run and reports where each character's advance box starts, in font units.
 *
 * Shared by measurement and drawing so kerning and tracking can never drift between them.
 *
 * @param font - The typeface.
 * @param letters - Characters to walk.
 * @param tracking - Extra tracking in font units.
 * @param kerning - Whether to apply pair kerning.
 * @returns One cursor per character.
 */
function walkRun(
  font: FontEntry,
  letters: string,
  tracking: number,
  kerning: boolean
): GlyphCursor[] {
  const cursors: GlyphCursor[] = []
  let x = 0
  let previous: string | null = null
  for (const letter of letters) {
    if (kerning && previous !== null) {
      x += pairKerning(font, previous, letter)
    }
    cursors.push({ letter, x })
    x += letterAdvance(font, letter) + tracking
    previous = letter
  }
  return cursors
}

/**
 * The ink a run will actually draw, measured rather than assumed.
 *
 * `measureText` answers a different question: how wide the advance boxes are. The two differ by the
 * outer side bearings, and in height by however much shorter the tallest letter is drawn than the cap
 * line says it should be — which in this library is most of them, because the compiler insets every
 * stroke by half a stroke and relies on round terminals to carry it back out to the cap line.
 *
 * An engine that lays out *around* a run needs this, not `measureText`. Centring a lockup on the
 * advance width leaves the mark a bearing's width off centre; stacking a name under a pictogram by the
 * cap height opens a gap larger than the one that was asked for.
 *
 * @param font - The typeface.
 * @param letters - Characters to measure.
 * @param scale - Font units to user units.
 * @param tracking - Extra tracking in font units.
 * @param kerning - Whether to apply pair kerning. Defaults to `true`.
 * @returns The painted ink relative to the run origin and cap top.
 */
export function textInk(
  font: FontEntry,
  letters: string,
  scale: number,
  tracking = DEFAULT_TRACKING,
  kerning = true
): TextInk {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const { letter, x } of walkRun(font, letters, tracking, kerning)) {
    const glyph = glyphInk(font, letter)
    if (glyph !== null) {
      minX = Math.min(minX, glyph.minX + x)
      minY = Math.min(minY, glyph.minY)
      maxX = Math.max(maxX, glyph.maxX + x)
      maxY = Math.max(maxY, glyph.maxY)
    }
  }
  if (!Number.isFinite(minX)) {
    return { offsetX: 0, offsetY: 0, width: 0, height: 0 }
  }
  return {
    offsetX: minX * scale,
    offsetY: minY * scale,
    width: (maxX - minX) * scale,
    height: (maxY - minY) * scale,
  }
}

/** Measured glyph ink, cached per family and letter: measuring one is a parse. */
const GLYPH_INK_CACHE = new Map<
  string,
  { minX: number; minY: number; maxX: number; maxY: number } | null
>()

function glyphInk(
  font: FontEntry,
  letter: string
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const key = `${font.id}\u0000${letter}`
  const cached = GLYPH_INK_CACHE.get(key)
  if (cached !== undefined) {
    return cached
  }
  const glyph = font.glyphs[letter]
  const box = typeof glyph === 'string' && glyph !== '' ? pathBounds(glyph) : null
  GLYPH_INK_CACHE.set(key, box)
  return box
}

/** Options for the detailed ink measurements. */
export interface MeasureTextOptions {
  /** Font units to user units. Defaults to `1`. */
  scale?: number
  /** Extra tracking in font units. Defaults to `0`. */
  tracking?: number
  /** Whether to apply pair kerning. Defaults to `true`. */
  kerning?: boolean
}

/**
 * Detailed ink measurement of a run, relative to its origin and cap top.
 *
 * Every number is in user units. `bounds` is `null` when no character has an outline; `advance` is the
 * widest box the run occupies, while `ink` is what a reader sees. The side bearings are the gaps
 * between those two, positive when ink sits inside the advance box. `suggestedOffset` is the
 * translation that centres the ink over the run origin, useful when placing a label by its ink.
 */
export interface TextInkMetrics {
  /** The measured run. */
  text: string
  /** Font id that supplied the outlines. */
  font: string
  /** Font units to user units. */
  scale: number
  /** Advance width including tracking and kerning, in user units. */
  advance: number
  /** Alias of `advance`, matching {@link measureText}. */
  width: number
  /** Cap height in user units. */
  capHeight: number
  /** Lowercase x-height in user units. */
  xHeight: number
  /** Font ascender in user units. */
  ascender: number
  /** Font descender in user units, positive below the baseline. */
  descender: number
  /** Distance from the cap top down to the baseline, in user units. */
  baseline: number
  /** Cap-box height in user units. */
  height: number
  /** Painted ink relative to origin and cap top. */
  ink: TextInk
  /** Painted ink's absolute box relative to origin and cap top, or `null` for an empty run. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null
  /** Gap from the advance origin to the ink's left edge. */
  leftBearing: number
  /** Gap from the ink's right edge to the end of the advance box. */
  rightBearing: number
  /** Gap from the cap top down to the ink's top edge (negative when ink rises above the cap line). */
  topBearing: number
  /** Gap from the ink's bottom edge to the baseline (negative when ink descends past it). */
  bottomBearing: number
  /** Translation that centres the ink on the run origin. */
  suggestedOffset: { x: number; y: number }
}

/**
 * Measures a text run in full detail: advance, cap metrics, painted ink, side bearings and a
 * centring offset.
 *
 * @param font - The typeface.
 * @param text - Characters to measure.
 * @param options - Scale, tracking and kerning.
 * @returns The detailed measurement in user units.
 */
export function measureTextInk(
  font: FontEntry,
  text: string,
  options: MeasureTextOptions = {}
): TextInkMetrics {
  const scale = options.scale ?? 1
  const tracking = options.tracking ?? 0
  const kerning = options.kerning ?? true
  const metrics = measureText(font, text, scale, tracking, kerning)
  const ink = textInk(font, text, scale, tracking, kerning)
  const hasInk = ink.width > 0 || ink.height > 0
  const bounds = hasInk
    ? {
        minX: ink.offsetX,
        minY: ink.offsetY,
        maxX: ink.offsetX + ink.width,
        maxY: ink.offsetY + ink.height,
      }
    : null
  const baseline = font.metrics.capHeight * scale
  return {
    text,
    font: font.id,
    scale,
    advance: metrics.width,
    width: metrics.width,
    capHeight: font.metrics.capHeight * scale,
    xHeight: font.metrics.xHeight * scale,
    ascender: font.metrics.ascender * scale,
    descender: font.metrics.descender * scale,
    baseline,
    height: metrics.height,
    ink,
    bounds,
    leftBearing: ink.offsetX,
    rightBearing: metrics.width - (ink.offsetX + ink.width),
    topBearing: ink.offsetY,
    bottomBearing: baseline - (ink.offsetY + ink.height),
    suggestedOffset: {
      x: -(ink.offsetX + ink.width / 2),
      y: -(ink.offsetY + ink.height / 2),
    },
  }
}

/** Placement options for {@link placeTextInk}. */
export interface TextPlacement {
  /** Anchor x in user units. */
  x: number
  /** Anchor y in user units: cap top or baseline, selected by `baseline`. */
  y: number
  /** Which part of the painted ink sits at `x`. Defaults to `left`. */
  anchor?: 'left' | 'center' | 'right'
  /** Whether `y` marks the cap top or the text baseline. Defaults to `cap-top`. */
  baseline?: 'cap-top' | 'baseline'
  /** Font units to user units. */
  scale: number
  /** Extra tracking in font units. */
  tracking?: number
  /** Whether to apply pair kerning. */
  kerning?: boolean
}

/** Result of placing a run by its ink anchors. */
export interface PlacedText {
  /** Compiled path data. */
  path: string
  /** Left edge of the advance box in user units. */
  x: number
  /** Cap top y in user units. */
  topY: number
  /** Baseline y in user units. */
  baselineY: number
  /** Detailed measurement of the run. */
  metrics: TextInkMetrics
}

/**
 * Compiles a text run placed by its painted ink anchors.
 *
 * `anchor: 'left'` puts the ink's left edge at `x`; `'center'` puts the ink's centre at `x`;
 * `'right'` puts the ink's right edge at `x`. `baseline: 'baseline'` treats `y` as the baseline, while
 * the default `'cap-top'` treats it as the cap line. Both are measured from the actual glyph outlines,
 * so side bearings and descenders are accounted for rather than guessed from the advance box.
 *
 * @param font - The typeface.
 * @param text - Characters to draw.
 * @param placement - Anchor position and sizing.
 * @returns The path and the coordinates it was placed at.
 */
export function placeTextInk(font: FontEntry, text: string, placement: TextPlacement): PlacedText {
  const { scale } = placement
  const tracking = placement.tracking ?? 0
  const kerning = placement.kerning ?? true
  const metrics = measureTextInk(font, text, { scale, tracking, kerning })
  const { ink } = metrics
  const anchor = placement.anchor ?? 'left'
  let left = placement.x - ink.offsetX
  if (anchor === 'center') {
    left = placement.x - ink.offsetX - ink.width / 2
  } else if (anchor === 'right') {
    left = placement.x - ink.offsetX - ink.width
  }
  const capHeight = font.metrics.capHeight * scale
  const topY = placement.baseline === 'baseline' ? placement.y - capHeight : placement.y
  const baselineY = topY + capHeight
  return {
    path: textPath(font, text, left, topY, scale, tracking, kerning),
    x: left,
    topY,
    baselineY,
    metrics,
  }
}

/**
 * Lays out a text run into a single path.
 *
 * Glyph outlines are authored with the cap top at `y = 0` and the baseline at `y = capHeight`, and the
 * transform is a plain scale plus translation — there is no flip. So `topY` is the *top of the caps*,
 * not the baseline: a run drawn with `topY = 100` and cap height `80` has its baseline at `180`.
 *
 * Glyphs the font does not define are skipped rather than substituted, which keeps the output honest:
 * a missing glyph is visible instead of silently turning into a wrong letter. Their advance is still
 * applied, so an undrawable character leaves the gap it was measured as — which is what makes a space
 * in `Northwind Coffee` a space, and what keeps this function in agreement with `measureText`.
 *
 * @param font - The typeface.
 * @param letters - Characters to draw.
 * @param x - Left edge of the run, in user units.
 * @param topY - Top of the caps, in user units.
 * @param scale - Font units to user units.
 * @param tracking - Extra tracking in font units, on top of the font's baked advances.
 * @param kerning - Whether to apply pair kerning. Defaults to `true`.
 * @returns Path data, or an empty string when nothing could be drawn.
 */
export function textPath(
  font: FontEntry,
  letters: string,
  x: number,
  topY: number,
  scale: number,
  tracking = DEFAULT_TRACKING,
  kerning = true
): string {
  const parts: string[] = []
  for (const cursor of walkRun(font, letters, tracking, kerning)) {
    const glyph = font.glyphs[cursor.letter]
    if (typeof glyph === 'string' && glyph !== '') {
      parts.push(transformPath(glyph, scale, x + cursor.x * scale, topY))
    }
  }
  return parts.join('')
}

/** Merged primary + CJK fallback entries, cached per pair. */
const MERGED_FONTS = new Map<string, FontEntry>()

/**
 * Combines a primary typeface with a CJK fallback into one synthetic entry.
 *
 * Latin and punctuation come from the primary face; Han characters come from the fallback. Metrics
 * stay those of the primary so baseline and cap-height behaviour of an English or mixed run does not
 * shift when it happens to contain a Chinese word. The merged entry is cached per pair.
 *
 * @param primary - The main typeface.
 * @param fallback - The CJK typeface supplying Han outlines.
 * @returns A font entry whose glyphs cover both.
 */
export function mergeFonts(primary: FontEntry, fallback: FontEntry): FontEntry {
  const key = `${primary.id}\u0000${fallback.id}`
  const cached = MERGED_FONTS.get(key)
  if (cached !== undefined) {
    return cached
  }
  const glyphs: Record<string, string> = { ...primary.glyphs }
  const advance: Record<string, number> = { ...primary.metrics.advance }
  for (const [character, path] of Object.entries(fallback.glyphs)) {
    if (hasCjk(character) || glyphs[character] === undefined) {
      glyphs[character] = path
    }
  }
  for (const [character, width] of Object.entries(fallback.metrics.advance)) {
    if (hasCjk(character) || advance[character] === undefined) {
      advance[character] = width
    }
  }
  const merged: FontEntry = {
    id: `${primary.id}+${fallback.id}`,
    family: `${primary.family} + ${fallback.family}`,
    category: primary.category,
    weight: primary.weight,
    letterSpacing: primary.letterSpacing,
    glyphs,
    metrics: {
      ...primary.metrics,
      advance,
    },
    kerning: { ...primary.kerning },
    tags: [...new Set([...primary.tags, ...fallback.tags])],
  }
  MERGED_FONTS.set(key, merged)
  return merged
}
