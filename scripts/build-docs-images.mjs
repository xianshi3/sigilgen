/**
 * Builds the README artwork.
 *
 * The images are generated from the generator rather than screenshotted, for two reasons. They stay
 * sharp at any zoom because they are vector, and they cannot drift from the code: rerun this after a
 * rendering change and the diff is the change. A screenshot would have needed re-taking by hand and
 * would have been a second, silently-stale copy of the truth.
 *
 * Output is committed, because a README that builds its own images on the reader's machine is a
 * README with no images.
 *
 * It imports the built bundle rather than `src/`, for the same reason `build-brain.mjs` reads JSON
 * instead of importing it: the sources are TypeScript with JSON imports, which plain node cannot load.
 * The npm script builds first.
 *
 * Usage: `pnpm run docs:images`
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ENGINE_NAMES, FONTS, generateLogos, measureScene, textPath } from '../dist/index.js'

const OUT = new URL('../docs/images/', import.meta.url)

/** Canvas the generator is asked for. The sheet scales it down; the marks do not care. */
const MARK = 512

/** Quiet warm paper, shared by every sheet, so the marks are the only saturated thing on the page. */
const PAPER = '#f2eee7'
const PAPER_RAISED = '#fbf8f3'
const INK = '#1d1a16'
const INK_SOFT = '#5f584f'
const INK_FAINT = '#857d72'
const HAIRLINE = '#1d1a16'

/** Type stacks for the artwork's own labels. The marks themselves are always outlines. */
const SANS = 'ui-sans-serif, system-ui, sans-serif'
const MONO = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace"

/**
 * A rectangle with its four corners cut at 45 degrees.
 *
 * The chamfer is the house shape: every plate in the studio, the desktop frame and the app mark is a
 * rectangle with the corners taken off. A rounded rectangle here would read as a different product.
 *
 * @param {number} x - Left edge.
 * @param {number} y - Top edge.
 * @param {number} w - Width.
 * @param {number} h - Height.
 * @param {number} c - Corner cut, measured along both edges.
 * @returns {string} SVG path data.
 */
function chamfer(x, y, w, h, c) {
  return `M ${x + c} ${y} L ${x + w - c} ${y} L ${x + w} ${y + c} L ${x + w} ${y + h - c} L ${x + w - c} ${y + h} L ${x + c} ${y + h} L ${x} ${y + h - c} L ${x} ${y + c} Z`
}

/**
 * The app mark, read from the desktop package so the README cannot drift from the shipped icon.
 *
 * The source SVG draws black bodies on a transparent field with a white keyline. On the dark plate the
 * mark inverts: the keyline takes the plate's colour and the bodies take the paper's, which is the same
 * relationship as a black mark on a white page, seen from the other side.
 */
const iconSource = readFileSync(
  new URL('../apps/desktop/build/icon-source.svg', import.meta.url),
  'utf8'
)
const iconPaths = [...iconSource.matchAll(/<path d="([^"]+)" fill="(#[0-9a-fA-F]{6})"\/>/g)].map(
  ([, d, fill]) => ({ d, white: fill === '#ffffff' })
)
if (iconPaths.length !== 9) {
  throw new Error(`expected 9 paths in the app mark, found ${iconPaths.length}`)
}

// Read the ink bounds from the scene of record in `icon-source.md`, so resizing the mark never
// leaves the banner placing it by stale numbers.
const iconNotes = readFileSync(
  new URL('../apps/desktop/build/icon-source.md', import.meta.url),
  'utf8'
)
const iconSceneMatch = /```json\n([\s\S]*?)\n```/.exec(iconNotes)
if (iconSceneMatch === null) {
  throw new Error('icon-source.md has no scene JSON block')
}
const iconInk = measureScene(JSON.parse(iconSceneMatch[1]).scene).ink
if (iconInk === null) {
  throw new Error('the app mark scene draws no ink')
}

/**
 * Places the app mark by its measured ink, not by its 1024-unit box.
 *
 * @param {number} x - Left edge of the ink.
 * @param {number} y - Top edge of the ink.
 * @param {number} size - Edge length of the ink.
 * @param {string} edge - Colour of the keyline.
 * @param {string} body - Colour of the sheets.
 * @returns {string} SVG markup.
 */
function appMark(x, y, size, edge, body) {
  const scale = size / iconInk.width
  const paths = iconPaths
    .map(path => `<path d="${path.d}" fill="${path.white ? edge : body}"/>`)
    .join('\n')
  return `<g transform="translate(${x - iconInk.x * scale} ${y - iconInk.y * scale}) scale(${scale})">${paths}</g>`
}

/**
 * Fails on unbalanced tags.
 *
 * The first version of this script nested a whole document inside another and wrote malformed XML that
 * GitHub would render as an error box in the README. Nothing in the pipeline noticed, because the
 * images are not part of the package build and no test reads them. Checking here is the only place it
 * can be caught.
 *
 * @param {string} svg - The document about to be written.
 * @returns {void}
 * @throws {Error} When a tag is closed that was never opened, or left open at the end.
 */
function assertBalanced(svg) {
  const stack = []
  const pattern = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*?)(\/?)>/g
  let match = pattern.exec(svg)
  while (match !== null) {
    const [, closing = '', name = '', , selfClosing = ''] = match
    if (closing === '/') {
      if (stack.pop() !== name) {
        throw new Error(`unbalanced </${name}> in the sheet`)
      }
    } else if (selfClosing !== '/') {
      stack.push(name)
    }
    match = pattern.exec(svg)
  }
  if (stack.length > 0) {
    throw new Error(`unclosed <${stack.join('>, <')}>`)
  }
}

/**
 * Writes one sheet, refusing to write it if the markup is not well formed.
 *
 * @param {string} name - File name inside the output directory.
 * @param {string} svg - The document.
 * @returns {void}
 */
function write(name, svg) {
  assertBalanced(svg)
  writeFileSync(new URL(name, OUT), svg)
  console.log(`wrote docs/images/${name} (${svg.length} bytes)`)
}

/**
 * Nests one generated mark into a chamfered cell.
 *
 * The mark's own `<svg>` wrapper is unwrapped rather than reused: its `width` and `height` would
 * fight the cell's, and keeping its closing tag nests one document inside another, which is malformed
 * XML and renders as an error page rather than as a mark. What is left is a set of paths already in the
 * generator's 0 0 512 512 space, so a plain translate-and-scale places them.
 *
 * @param {string} svg - A document from the generator.
 * @param {number} x - Cell left edge in sheet units.
 * @param {number} y - Cell top edge in sheet units.
 * @param {number} size - Cell edge length.
 * @param {string} caption - Small label under the mark.
 * @param {string} index - Rendered before the caption, so the reading order is explicit.
 * @returns {string} The cell as SVG markup.
 */
function cell(svg, x, y, size, caption, index) {
  const open = svg.indexOf('>')
  const close = svg.lastIndexOf('</svg>')
  if (open === -1 || close === -1 || close < open) {
    throw new Error(`cannot unwrap this document:\n${svg.slice(0, 120)}`)
  }
  const body = svg.slice(open + 1, close)
  const pad = 20
  const scale = (size - pad * 2) / MARK
  const captionY = y + size - 15
  const ruleY = y + size - 31
  return [
    `<g>`,
    `<path d="${chamfer(x, y, size, size, 16)}" fill="${PAPER_RAISED}"/>`,
    `<path d="${chamfer(x + 0.5, y + 0.5, size - 1, size - 1, 15.5)}" fill="none" stroke="${HAIRLINE}" stroke-opacity="0.13"/>`,
    `<g transform="translate(${x + pad} ${y + pad}) scale(${scale})">${body}</g>`,
    `<path d="M ${x + 16} ${ruleY} L ${x + size - 16} ${ruleY}" stroke="${HAIRLINE}" stroke-opacity="0.1"/>`,
    `<text x="${x + 16}" y="${captionY}" font-family="${MONO}" font-size="10" letter-spacing="0.8" fill="${INK_FAINT}">${index}</text>`,
    `<text x="${x + size - 16}" y="${captionY}" text-anchor="end" font-family="${MONO}" font-size="10" letter-spacing="0.8" fill="${INK_SOFT}">${caption}</text>`,
    `</g>`,
  ].join('')
}

/**
 * Lays out a grid of generated marks on a paper sheet.
 *
 * @param {object} spec
 * @param {string} spec.eyebrow - Small mono line above the headline.
 * @param {string} spec.title - Headline above the grid.
 * @param {string} spec.subtitle - Smaller line under the headline.
 * @param {Array<{svg: string, caption: string}>} spec.marks - The marks to draw, in reading order.
 * @param {number} spec.columns - Cells per row.
 * @param {number} [spec.size] - Cell edge length.
 * @returns {string} A standalone SVG document.
 */
function sheet({ eyebrow, title, subtitle, marks, columns, size = 190 }) {
  const gutter = 16
  const rows = Math.ceil(marks.length / columns)
  const width = columns * size + (columns + 1) * gutter
  const headerHeight = 104
  const height = headerHeight + rows * (size + gutter) + gutter
  const cells = marks
    .map((mark, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      const x = gutter + column * (size + gutter)
      const y = headerHeight + row * (size + gutter)
      return cell(mark.svg, x, y, size, mark.caption, String(index + 1).padStart(2, '0'))
    })
    .join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title}">
<defs>
<pattern id="sheet-dots" width="22" height="22" patternUnits="userSpaceOnUse">
<circle cx="1" cy="1" r="0.9" fill="${INK}" fill-opacity="0.07"/>
</pattern>
</defs>
<rect width="${width}" height="${height}" fill="${PAPER}"/>
<rect width="${width}" height="${height}" fill="url(#sheet-dots)"/>
<text x="${gutter + 4}" y="38" font-family="${MONO}" font-size="10" letter-spacing="1.6" fill="${INK_FAINT}">${eyebrow}</text>
<text x="${gutter + 2}" y="68" font-family="${SANS}" font-size="24" font-weight="600" letter-spacing="-0.3" fill="${INK}">${title}</text>
<text x="${gutter + 3}" y="88" font-family="${SANS}" font-size="12.5" fill="${INK_SOFT}">${subtitle}</text>
${cells}
</svg>
`
}

/**
 * Draws the README banner.
 *
 * The banner is a dark chamfered plate on a transparent field, so it sits on GitHub's light and dark
 * pages without a seam. A second, offset plate behind it repeats the layering of the app mark. The left
 * side is the brand lockup — mark, wordmark, promise, facts — and the right side is six engines drawing
 * the same name, which is the product's whole claim in one picture.
 *
 * @param {object} tone
 * @param {string} tone.back - The offset sheet behind the plate.
 * @param {string} tone.plate - The plate the lockup sits on.
 * @param {string} tone.raised - Cells inside the plate.
 * @param {string} tone.bone - Primary ink on the plate.
 * @param {string} tone.soft - Secondary ink on the plate.
 * @param {string} tone.faint - Tertiary ink on the plate.
 * @returns {string} A standalone SVG document.
 */
function hero(tone) {
  const width = 1280
  const height = 440
  const inset = 32
  const plateWidth = width - inset * 2
  const plateHeight = height - inset * 2

  const font = FONTS.find(entry => entry.id === 'space-grotesk-bold')
  if (font === undefined) {
    throw new Error('the brain has no space-grotesk-bold typeface to set the banner in')
  }
  const wordmark = 'SIGILGEN'
  const capHeight = 78
  const scale = capHeight / font.metrics.capHeight
  const tracking = 108
  const wordPath = textPath(font, wordmark, 80, 196, scale, tracking)

  const engines = ['monogram', 'lettermark', 'emblem', 'pictogram', 'apparatus', 'abstract']
  const concepts = engines.map(engine => {
    const [logo] = generateLogos({ name: 'Vela', engine, variations: 1, size: MARK })
    if (logo === undefined) {
      throw new Error(`no concept for engine ${engine}`)
    }
    return logo
  })

  const cellSize = 132
  const cellGap = 10
  const columns = 3
  const gridWidth = columns * cellSize + (columns - 1) * cellGap
  const gridX = plateWidth + inset - 76 - gridWidth
  const gridY = 96
  const cells = concepts
    .map((logo, index) => {
      const x = gridX + (index % columns) * (cellSize + cellGap)
      const y = gridY + Math.floor(index / columns) * (cellSize + cellGap)
      const open = logo.svg.indexOf('>')
      const close = logo.svg.lastIndexOf('</svg>')
      return `<g>
<path d="${chamfer(x, y, cellSize, cellSize, 10)}" fill="${tone.bone}"/>
<g transform="translate(${x + 4} ${y + 4}) scale(${(cellSize - 8) / MARK})">${logo.svg.slice(open + 1, close)}</g>
</g>`
    })
    .join('\n')

  const facts = ['0 RUNTIME DEPS', '15 ENGINES', '35 MOODS', 'NO NETWORK']
  let chipX = 80
  const chips = facts.map(label => {
    const chipWidth = label.length * 6.2 + 26
    const svg = `<path d="${chamfer(chipX, 336, chipWidth, 30, 5)}" fill="none" stroke="${tone.bone}" stroke-opacity="0.16"/>
<text x="${chipX + chipWidth / 2}" y="355.5" text-anchor="middle" font-family="${MONO}" font-size="10.5" letter-spacing="0.9" fill="${tone.soft}">${label}</text>`
    chipX += chipWidth + 9
    return svg
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Sigilgen — deterministic flat geometric SVG logos">
<defs>
<pattern id="hero-dots" width="22" height="22" patternUnits="userSpaceOnUse">
<circle cx="1" cy="1" r="0.8" fill="#ffffff" fill-opacity="0.055"/>
</pattern>
</defs>
<path d="${chamfer(inset + 10, inset - 10, plateWidth, plateHeight, 30)}" fill="${tone.back}"/>
<path d="${chamfer(inset, inset, plateWidth, plateHeight, 30)}" fill="${tone.plate}"/>
<path d="${chamfer(inset, inset, plateWidth, plateHeight, 30)}" fill="url(#hero-dots)"/>
<path d="${chamfer(inset + 0.5, inset + 0.5, plateWidth - 1, plateHeight - 1, 29.5)}" fill="none" stroke="${tone.bone}" stroke-opacity="0.12"/>
${appMark(80, 74, 92, tone.plate, tone.bone)}
<path d="${wordPath}" fill="${tone.bone}"/>
<text x="82" y="300" font-family="${MONO}" font-size="14" letter-spacing="1.15" fill="${tone.soft}">SAME NAME. SAME KEYWORDS. BYTE-IDENTICAL SVG.</text>
${chips.join('\n')}
<path d="M 680 88 L 680 360" stroke="${tone.bone}" stroke-opacity="0.1"/>
<text x="${gridX}" y="76" font-family="${MONO}" font-size="10.5" letter-spacing="1" fill="${tone.faint}">ONE NAME · SIX ENGINES</text>
${cells}
</svg>
`
}

mkdirSync(OUT, { recursive: true })

// 0. The banner. Two tones, selected by GitHub's `prefers-color-scheme` in the README.
write(
  'hero-light.svg',
  hero({
    back: '#d9d2c6',
    plate: '#221e1a',
    bone: '#ece7de',
    soft: '#b3aba0',
    faint: '#7e766b',
  })
)
write(
  'hero-dark.svg',
  hero({
    back: '#0e0c09',
    plate: '#26221e',
    bone: '#ece7de',
    soft: '#a89f93',
    faint: '#6d665b',
  })
)

// 1. The product shot: one call, six concepts. Nothing is curated by hand here — this is literally
//    what `generateLogos({ name: 'Lumen', keywords: 'light, studio', variations: 6 })` returns, which
//    is the point the README is making.
const six = generateLogos({
  name: 'Lumen',
  keywords: 'light, studio',
  variations: 6,
  size: MARK,
})
write(
  'concepts.svg',
  sheet({
    eyebrow: 'SIGILGEN / OUTPUT',
    title: 'Six concepts from one call',
    subtitle:
      'generateLogos({ name: "Lumen", keywords: "light, studio", variations: 6 }) — unedited output',
    columns: 6,
    size: 190,
    marks: six.map(logo => ({ svg: logo.svg, caption: logo.engine })),
  })
)

// 2. The range: the same short name through each engine, so every reading is visible side by side.
const engines = ENGINE_NAMES.map(engine => {
  const [logo] = generateLogos({ name: 'Vela', engine, variations: 1, size: MARK })
  return logo === undefined ? null : { svg: logo.svg, caption: engine }
}).filter(logo => logo !== null)
write(
  'engines.svg',
  sheet({
    eyebrow: 'SIGILGEN / RANGE',
    title: 'Fifteen engines, one name',
    subtitle: 'A different structural reading of the same input — not a recolouring',
    columns: 5,
    size: 196,
    marks: engines,
  })
)
