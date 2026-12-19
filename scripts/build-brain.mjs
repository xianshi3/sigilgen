/**
 * Compiles the brain's font data from real, OFL-licensed fonts.
 *
 * Sigilgen never parses a font file at runtime: the outlines are extracted here, at build time, into
 * `src/brain/fonts.json`. That is what keeps the runtime dependency free and the output deterministic —
 * the JSON is committed, and `--check` fails the build if it drifts from this script.
 *
 * The families below are real typefaces rather than parameter variants of one skeleton. Each entry is one
 * family at one weight; `variation` instances a variable font, which is how four weights of Inter come out
 * of a single 856 KB file.
 *
 * Every file under `assets/fonts/` is OFL-licensed, and each family's `OFL.txt` sits beside it. The
 * licences are not optional: they are what makes shipping the derived outlines lawful.
 *
 * Usage: `pnpm run build:brain` (writes), `pnpm run check:brain` (verifies).
 */

import { writeFileSync, readFileSync } from 'node:fs'
import { extractFamily } from './glyph-source.mjs'

const OUTPUT = 'src/brain/fonts.json'
const CJK_CHARACTERS_OUTPUT = 'src/brain/cjk-characters.json'

/** Curated CJK character set, kept beside its font so the subset is reproducible. */
const CJK_CHARACTERS = readFileSync('assets/fonts/noto-sans-sc/characters.txt', 'utf8').trim()

/** One family at one weight. */
const FAMILIES = [
  {
    id: 'inter-light',
    family: 'Inter',
    category: 'geometric-sans',
    weight: 300,
    file: 'inter/Inter-variable.ttf',
    variation: { wght: 300 },
    tags: ['geometric', 'clean', 'modern', 'sans', 'neutral', 'interface'],
  },
  {
    id: 'inter-regular',
    family: 'Inter',
    category: 'geometric-sans',
    weight: 400,
    file: 'inter/Inter-variable.ttf',
    variation: { wght: 400 },
    tags: ['geometric', 'clean', 'modern', 'sans', 'neutral', 'software'],
  },
  {
    id: 'inter-semibold',
    family: 'Inter',
    category: 'geometric-sans',
    weight: 600,
    file: 'inter/Inter-variable.ttf',
    variation: { wght: 600 },
    tags: ['geometric', 'modern', 'sans', 'confident', 'saas', 'tech'],
  },
  {
    id: 'inter-bold',
    family: 'Inter',
    category: 'geometric-sans',
    weight: 700,
    file: 'inter/Inter-variable.ttf',
    variation: { wght: 700 },
    tags: ['geometric', 'bold', 'sans', 'strong', 'sport', 'tech'],
  },
  {
    id: 'space-grotesk-medium',
    family: 'Space Grotesk',
    category: 'display',
    weight: 500,
    file: 'space-grotesk/SpaceGrotesk-variable.ttf',
    variation: { wght: 500 },
    tags: ['display', 'geometric', 'quirky', 'tech', 'editorial', 'studio'],
  },
  {
    id: 'space-grotesk-bold',
    family: 'Space Grotesk',
    category: 'display',
    weight: 700,
    file: 'space-grotesk/SpaceGrotesk-variable.ttf',
    variation: { wght: 700 },
    tags: ['display', 'bold', 'tech', 'poster', 'gaming', 'energy'],
  },
  {
    id: 'archivo-regular',
    family: 'Archivo',
    category: 'humanist-sans',
    weight: 400,
    file: 'archivo/Archivo-variable.ttf',
    variation: { wght: 400 },
    tags: ['grotesque', 'neutral', 'editorial', 'sans', 'institutional', 'stable'],
  },
  {
    id: 'archivo-bold',
    family: 'Archivo',
    category: 'humanist-sans',
    weight: 700,
    file: 'archivo/Archivo-variable.ttf',
    variation: { wght: 700 },
    tags: ['grotesque', 'bold', 'editorial', 'sans', 'loud', 'retail'],
  },
  {
    id: 'archivo-black',
    family: 'Archivo Black',
    category: 'display',
    weight: 900,
    file: 'archivo/Archivo-variable.ttf',
    variation: { wght: 900 },
    tags: ['grotesque', 'black', 'industrial', 'sans', 'heavy', 'poster'],
  },
  {
    id: 'archivo-expanded-black',
    family: 'Archivo Expanded',
    category: 'display',
    weight: 900,
    file: 'archivo/Archivo-variable.ttf',
    variation: { wght: 900, wdth: 125 },
    tags: ['grotesque', 'black', 'extended', 'industrial', 'sans', 'wordmark'],
  },
  {
    id: 'work-sans-light',
    family: 'Work Sans',
    category: 'humanist-sans',
    weight: 300,
    file: 'work-sans/WorkSans-variable.ttf',
    variation: { wght: 300 },
    tags: ['humanist', 'light', 'calm', 'sans', 'editorial', 'quiet'],
  },
  {
    id: 'work-sans-medium',
    family: 'Work Sans',
    category: 'humanist-sans',
    weight: 500,
    file: 'work-sans/WorkSans-variable.ttf',
    variation: { wght: 500 },
    tags: ['humanist', 'warm', 'sans', 'friendly', 'retail', 'care'],
  },
  {
    id: 'plex-serif-regular',
    family: 'IBM Plex Serif',
    category: 'serif',
    weight: 400,
    file: 'ibm-plex-serif/IBMPlexSerif-Regular.ttf',
    tags: ['serif', 'editorial', 'book', 'literary', 'warm', 'print'],
  },
  {
    id: 'plex-serif-semibold',
    family: 'IBM Plex Serif',
    category: 'serif',
    weight: 600,
    file: 'ibm-plex-serif/IBMPlexSerif-SemiBold.ttf',
    tags: ['serif', 'bold', 'editorial', 'heritage', 'confident', 'print'],
  },
  {
    id: 'plex-mono-regular',
    family: 'IBM Plex Mono',
    category: 'display',
    weight: 400,
    file: 'ibm-plex-mono/IBMPlexMono-Regular.ttf',
    tags: ['mono', 'technical', 'code', 'terminal', 'engineer', 'blueprint'],
  },
]

/**
 * CJK weights, each shipped as its own data file because their outlines are large and a Chinese
 * run normally needs one weight. Splitting them lets the loader fetch only the weight requested.
 */
const CJK_FAMILIES = [
  { weightName: 'Regular', weight: 400 },
  { weightName: 'Medium', weight: 500 },
  { weightName: 'Bold', weight: 700 },
].map(({ weightName, weight }) => ({
  id: `noto-sans-sc-${weightName.toLowerCase()}`,
  family: 'Noto Sans SC',
  category: 'humanist-sans',
  weight,
  file: `noto-sans-sc/NotoSansSC-${weightName}.ttf`,
  glyphs: `${'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:-/+&%#()'}${CJK_CHARACTERS}`,
  kerning: false,
  tags: ['noto', 'sans', 'chinese', 'cjk', 'han', 'modern'],
  output: `src/brain/cjk-${weightName.toLowerCase()}.json`,
}))

const fonts = FAMILIES.map(extractFamily)
const cjkFonts = CJK_FAMILIES.map(extractFamily)
const json = `${JSON.stringify({ fonts }, null, 2)}\n`
const cjkJsonByFile = CJK_FAMILIES.map((spec, index) => ({
  path: spec.output,
  content: `${JSON.stringify({ fonts: [cjkFonts[index]] })}\n`,
}))
const cjkCharactersJson = `${JSON.stringify({ characters: [...CJK_CHARACTERS] })}\n`

if (process.argv.includes('--check')) {
  let current = ''
  let charactersCurrent = ''
  try {
    current = readFileSync(OUTPUT, 'utf8')
    charactersCurrent = readFileSync(CJK_CHARACTERS_OUTPUT, 'utf8')
  } catch {
    console.error(
      `error: ${OUTPUT} or ${CJK_CHARACTERS_OUTPUT} does not exist; run \`pnpm run build:brain\``
    )
    process.exit(1)
  }
  let stale = current !== json || charactersCurrent !== cjkCharactersJson
  for (const { path, content } of cjkJsonByFile) {
    try {
      if (readFileSync(path, 'utf8') !== content) {
        stale = true
      }
    } catch {
      stale = true
    }
  }
  if (stale) {
    console.error(
      'error: src/brain/fonts.json, cjk-*.json or cjk-characters.json is out of date with scripts/build-brain.mjs'
    )
    console.error('       run `pnpm run build:brain` and commit the result')
    process.exit(1)
  }
  console.log(
    `fonts.json is in sync (${fonts.length} Latin families, ${fonts[0].glyphs ? Object.keys(fonts[0].glyphs).length : 0} glyphs each; ${cjkFonts.length} CJK weights in separate chunks)`
  )
} else {
  writeFileSync(OUTPUT, json, 'utf8')
  for (const { path, content } of cjkJsonByFile) {
    writeFileSync(path, content, 'utf8')
  }
  writeFileSync(CJK_CHARACTERS_OUTPUT, cjkCharactersJson, 'utf8')
  console.log(
    `wrote ${OUTPUT}, ${cjkJsonByFile.map(entry => entry.path).join(', ')} and ${CJK_CHARACTERS_OUTPUT}`
  )
  const cjkBytes = cjkJsonByFile.reduce((sum, entry) => sum + entry.content.length, 0)
  console.log(
    `  ${fonts.length} Latin families, ${fonts[0].glyphs ? fonts.reduce((sum, font) => sum + Object.keys(font.glyphs).length, 0) : 0} glyphs, ${json.length} bytes; ${cjkFonts.length} CJK weights, ${cjkBytes} bytes`
  )
}
