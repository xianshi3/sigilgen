/**
 * Builds the GitHub social preview card (1280×640) from the generator's own fonts and mark.
 *
 * GitHub reads the uploaded social preview image from the repository settings; keeping the source
 * SVG generation here makes the card reproducible when the mark or the headline changes.
 *
 * Usage: `pnpm run docs:social`
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { FONTS, measureScene, measureText, textPath } from '../dist/index.js'

const OUT = new URL('../docs/images/', import.meta.url)
const WIDTH = 1280
const HEIGHT = 640
const BONE = '#ece7de'
const SOFT = '#b3aba0'
const FAINT = '#7e766b'
const PLATE = '#221e1a'
const BACK = '#d9d2c6'

/** Reads a brain font, failing loudly when the data set changes. */
function font(id) {
  const entry = FONTS.find(candidate => candidate.id === id)
  if (entry === undefined) {
    throw new Error(`the brain has no ${id} typeface`)
  }
  return entry
}

/** A chamfered rectangle path. */
function chamfer(x, y, w, h, c) {
  return `M ${x + c} ${y} L ${x + w - c} ${y} L ${x + w} ${y + c} L ${x + w} ${y + h - c} L ${x + w - c} ${y + h} L ${x + c} ${y + h} L ${x} ${y + h - c} L ${x} ${y + c} Z`
}

/**
 * Sets a run from a brain font, scaled to a cap height or a width budget.
 *
 * @param {object} spec
 * @param {string} spec.fontId - Brain font id.
 * @param {string} spec.text - Run text.
 * @param {number} spec.x - Left edge when `align` is `left`.
 * @param {number} spec.top - Cap top edge.
 * @param {number} spec.capHeight - Desired cap height, unless capped by `maxWidth`.
 * @param {number} [spec.maxWidth] - Width ceiling.
 * @param {number} [spec.align] - `left` (default), `center` or `right`.
 * @param {string} spec.fill - Fill colour.
 * @param {number} [spec.tracking] - Extra tracking as a fraction of cap height.
 * @returns {string} Path markup.
 */
function setText({
  fontId,
  text,
  x,
  top,
  capHeight,
  maxWidth,
  align = 'left',
  fill,
  tracking = 0,
}) {
  const entry = font(fontId)
  let scale = capHeight / entry.metrics.capHeight
  let track = entry.metrics.capHeight * tracking
  let { width } = measureText(entry, text, scale, track)
  if (maxWidth !== undefined && width > maxWidth) {
    const squeeze = maxWidth / width
    scale *= squeeze
    track *= squeeze
    width = maxWidth
  }
  let left = x
  if (align === 'right') {
    left = x - width
  } else if (align === 'center') {
    left = x - width / 2
  }
  return `<path d="${textPath(entry, text, left, top, scale, track)}" fill="${fill}"/>`
}

/** Reads the shipped app mark and its measured ink bounds. */
function readMark() {
  const source = readFileSync(
    new URL('../apps/desktop/build/icon-source.svg', import.meta.url),
    'utf8'
  )
  const paths = [...source.matchAll(/<path d="([^"]+)" fill="(#[0-9a-fA-F]{6})"\/>/g)].map(
    ([, d, fill]) => ({ d, white: fill === '#ffffff' })
  )
  if (paths.length !== 9) {
    throw new Error(`expected 9 paths in the app mark, found ${paths.length}`)
  }
  const notes = readFileSync(
    new URL('../apps/desktop/build/icon-source.md', import.meta.url),
    'utf8'
  )
  const match = /```json\n([\s\S]*?)\n```/.exec(notes)
  if (match === null) {
    throw new Error('icon-source.md has no scene JSON block')
  }
  const { ink } = measureScene(JSON.parse(match[1]).scene)
  if (ink === null) {
    throw new Error('the app mark scene draws no ink')
  }
  return { paths, ink }
}

/** App mark scaled into the card. */
function markAt(mark, x, y, size, edge, body) {
  const scale = size / mark.ink.width
  const paths = mark.paths
    .map(path => `<path d="${path.d}" fill="${path.white ? edge : body}"/>`)
    .join('\n')
  return `<g transform="translate(${x - mark.ink.x * scale} ${y - mark.ink.y * scale}) scale(${scale})">${paths}</g>`
}

const mark = readMark()
const markBody = markAt(mark, 76, 64, 112, PLATE, BONE)

const chips = [
  { label: '15 ENGINES', width: 152 },
  { label: '76 CONCEPTS', width: 160 },
  { label: '0 RUNTIME DEPS', width: 192 },
  { label: 'NO NETWORK', width: 146 },
]
let chipX = 76
const chipMarkup = chips
  .map(chip => {
    const markup = `${setText({
      fontId: 'space-grotesk-bold',
      text: chip.label,
      x: chipX + chip.width / 2,
      top: 563,
      capHeight: 13,
      align: 'center',
      fill: SOFT,
      tracking: 0.05,
    })}
<path d="${chamfer(chipX, 545, chip.width, 36, 4)}" fill="none" stroke="${BONE}" stroke-opacity="0.18"/>`
    chipX += chip.width + 10
    return markup
  })
  .join('\n')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="Sigilgen — deterministic flat-geometric SVG logos">
<defs>
<pattern id="card-dots" width="24" height="24" patternUnits="userSpaceOnUse">
<circle cx="1" cy="1" r="0.9" fill="#ffffff" fill-opacity="0.055"/>
</pattern>
</defs>
<rect width="${WIDTH}" height="${HEIGHT}" fill="#141210"/>
<path d="${chamfer(26, 18, WIDTH - 44, HEIGHT - 36, 34)}" fill="${BACK}"/>
<path d="${chamfer(14, 14, WIDTH - 28, HEIGHT - 28, 34)}" fill="${PLATE}"/>
<path d="${chamfer(14, 14, WIDTH - 28, HEIGHT - 28, 34)}" fill="url(#card-dots)"/>
<path d="${chamfer(14.5, 14.5, WIDTH - 29, HEIGHT - 29, 33.5)}" fill="none" stroke="${BONE}" stroke-opacity="0.14"/>
${markBody}
${setText({ fontId: 'space-grotesk-bold', text: 'BRAND MARKS AS CODE', x: 222, top: 96, capHeight: 17, fill: SOFT, tracking: 0.08 })}
${setText({ fontId: 'plex-mono-regular', text: 'DETERMINISTIC FLAT-GEOMETRIC SVG LOGOS', x: 222, top: 132, capHeight: 11, fill: FAINT, tracking: 0.04 })}
${setText({ fontId: 'plex-mono-regular', text: 'github.com/xianshi3/sigilgen', x: WIDTH - 76, top: 102, capHeight: 13, align: 'right', fill: SOFT })}
${setText({ fontId: 'space-grotesk-bold', text: 'SIGILGEN', x: 70, top: 214, capHeight: 148, maxWidth: 1136, fill: BONE, tracking: 0.08 })}
${setText({ fontId: 'inter-semibold', text: 'Give it a name and keywords. Get flat SVG logos, identical every time.', x: 76, top: 404, capHeight: 27, maxWidth: 1124, fill: SOFT, tracking: 0.005 })}
${chipMarkup}
${setText({ fontId: 'plex-mono-regular', text: 'OFFLINE / ZERO RUNTIME DEPS', x: WIDTH - 76, top: 563, capHeight: 12, align: 'right', fill: FAINT, tracking: 0.04 })}
</svg>
`

mkdirSync(OUT, { recursive: true })
const svgPath = fileURLToPath(new URL('social-preview.svg', OUT))
const pngPath = fileURLToPath(new URL('social-preview.png', OUT))
writeFileSync(svgPath, svg)
await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(pngPath)
console.log(`wrote docs/images/social-preview.svg and social-preview.png`)
