#!/usr/bin/env node
/**
 * The `sigilgen` command line interface.
 *
 * Zero dependencies, including argument parsing: the flag table below is the whole parser. Output goes
 * to stdout by default so the tool composes with pipes; `--output` writes files instead.
 *
 * ```bash
 * sigilgen --name "Acme" --keywords "tech, minimal"
 * sigilgen --name "Ledgerly" --keywords fintech -n 4 --output ./out/
 * sigilgen --name "Ember" --keywords coffee --palette "#2B1B12,cream,rust"
 * sigilgen --name "Relay" --keywords "mesh networking" --json
 * sigilgen --name "Acme" --keywords owl --png --png-size 1024
 * ```
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import process from 'node:process'
import { buildBrandKit, type BrandKit } from './brand-kit'
import { isCjkFontId, loadCjkFonts } from './brain/index'
import { generateLogos, normaliseConfig } from './generate'
import { normaliseRecipeLibrary } from './synthesis'
import {
  FAVICON_SIZES,
  hasRasterSupport,
  rasterise,
  rasteriseBrandKit,
  rasteriseIco,
  rasterisePreviewSheet,
  rasteriseSizeSheet,
  rasteriseSizes,
  rasteriseWebp,
  type BrandKitRasterFile,
} from './rasterize'
import {
  SceneError,
  critiqueScene,
  lintScene,
  measureScene,
  normaliseScene,
  renderScene,
} from './scene'
import { hasCjk } from './text'
import { ENGINE_NAMES, type GenerateOptions, type LogoResult, type SymbolRecipe } from './types'

/**
 * Injected by tsup from `package.json` at build time. Declared rather than imported so that reading
 * source directly has nothing to resolve; see `VERSION` below.
 */
// oxlint-disable-next-line no-underscore-dangle -- the name comes from tsup's `define` and is not ours to choose
declare const __SIGILGEN_VERSION__: string

/**
 * Package version, substituted from `package.json` by tsup's `define`.
 *
 * The manifest is the only copy of this number. It used to be written here as well, with a comment
 * claiming it was read from the manifest — it was not, and no `define` existed to do so. `sigilgen
 * --version` therefore reported `1.0.0` forever, through every release after the first, and the
 * comment told the next maintainer the problem was already solved.
 *
 * Running from source — the test suite, a contributor invoking the TypeScript directly — has no build
 * step and so no substitution. The fallback reports `0.0.0`: unbuilt source is not a release, and
 * saying so beats copying the manifest by hand, which is the drift this exists to prevent.
 */
const VERSION = typeof __SIGILGEN_VERSION__ === 'string' ? __SIGILGEN_VERSION__ : '0.0.0'

/** Extension used for SVG output. */
const SVG_EXTENSION = '.svg'

/**
 * Path of the optional cached recipe library.
 *
 * `SIGILGEN_RECIPE_CACHE` overrides the default `~/.sigilgen/recipes.json`; the MCP server's
 * synthesis tool writes the same file.
 *
 * @returns An absolute cache file path.
 */
function recipeCachePath(): string {
  const configured = process.env['SIGILGEN_RECIPE_CACHE']
  if (configured !== undefined && configured.trim() !== '') {
    return resolve(configured.trim())
  }
  return join(homedir(), '.sigilgen', 'recipes.json')
}

/**
 * Reads the optional recipe cache, returning an empty list when no cache exists.
 *
 * @returns Validated cached recipes.
 * @throws {Error} When a cache file exists but is not a valid recipe library.
 */
function loadRecipeCache(): SymbolRecipe[] {
  const path = recipeCachePath()
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return normaliseRecipeLibrary(parsed)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`recipe cache ${path} is invalid: ${message}`, { cause: error })
  }
}

/** Extension used for PNG output. */
const PNG_EXTENSION = '.png'

/** Extension used for WebP output. */
const WEBP_EXTENSION = '.webp'

/** Extension used for ICO output. */
const ICO_EXTENSION = '.ico'

/** Parsed command line. */
interface Options {
  name: string | null
  keywords: string
  brief: string
  engine: string | null
  palette: string | null
  font: string | null
  icon: string | null
  seed: number
  size: number
  variations: number
  background: boolean
  output: string | null
  json: boolean
  png: boolean
  pngSize: number
  webp: boolean
  ico: boolean
  sizes: number[] | null
  brandKit: boolean
  raster: boolean
  trim: boolean
  padding: number
  bleed: number
  previewBackground: string | null
  sheet: boolean
  scenes: string[]
  measure: boolean
  lint: boolean
  critique: boolean
  quiet: boolean
  listEngines: boolean
  help: boolean
  version: boolean
}

/** Thrown for user-facing argument errors, which are printed without a stack trace. */
class UsageError extends Error {
  /**
   * @param message - What the user should change.
   */
  constructor(message: string) {
    super(message)
    this.name = 'UsageError'
  }
}

/**
 * Usage text.
 *
 * @returns The help screen.
 */
function help(): string {
  return `sigilgen ${VERSION} — deterministic flat geometric SVG logos

USAGE
  sigilgen --name <brand> [options]

REQUIRED
  -n, --name <brand>        Brand name. Letters A-Z and curated Han characters are used.
      --scene <file>        Render a scene document instead of generating a brand logo.
                            Repeat --scene to batch several documents.

INPUT
  -k, --keywords <list>     Comma or space separated keywords, e.g. "tech, minimal".
  -b, --brief <text>        Free-text brief; keywords are extracted from it too.
  -e, --engine <id>         Force an engine: ${ENGINE_NAMES.join(' | ')}.
  -c, --palette <spec>      Palette id, or a colour list, e.g. "#2B1B12,cream,rust".
      --font <id>           Force a typeface id.
      --icon <key>          Force a pictogram key.
  -s, --seed <number>       Numeric seed mixed into the hash. Default 0.
      --size <number>       Square canvas size. Default 512.

SCENES
      --measure             With --scene, print the painted ink and text metrics as JSON.
      --lint                With --scene, print geometry/tidiness issues as JSON.
      --critique            With --scene, print coverage, balance and design notes as JSON.
      --trim                With --scene, crop the exported viewBox to visible ink.
      --padding <number>    With --trim, add margin around ink; also added to --bleed.
      --bleed <number>      With --scene, add bleed around the exported canvas.

OUTPUT
  -o, --output <path>       Write files here instead of stdout. Directories are created.
  -N, --variations <1-6>    Number of concepts. Default 3.
      --background          Emit an opaque background rectangle.
      --json                Print a machine-readable summary instead of SVG.
      --png                 Also write a PNG next to each SVG. Requires sharp.
      --png-size <number>   PNG/WebP edge length in pixels. Default 1024.
      --webp                Also write a WebP next to each SVG. Requires sharp.
      --ico                 Also write a multi-size favicon .ico. Requires sharp.
      --sizes <list>        Also write PNG icons at comma separated sizes, e.g. 16,32,48,180,512.
      --preview-background <light|dark|both|transparent|colour>
                            Raster background; "both" writes a light/dark preview sheet.
      --sheet               Also write a multi-size comparison sheet using --sizes (or 16,32,48,64).
      --brand-kit           With --output, write the full brand kit instead of concept SVGs.
      --raster              With --brand-kit, also write favicon PNGs, ICO, apple/maskable PNG and WebP.
  -q, --quiet               Suppress the summary line on stderr.
      --list-engines        List engine ids, one per line, and exit. Takes precedence over generation flags.
  -h, --help                Show this help.
  -v, --version             Show the version.

EXAMPLES
  sigilgen --name "Acme" --keywords "tech, minimal"
  sigilgen --name "Ledgerly" --keywords fintech -N 4 --output ./out/
  sigilgen --name "Ember" --keywords coffee --palette "#2B1B12,cream,rust"
  sigilgen --name "Relay" --keywords "mesh networking" --json
  sigilgen --name "Acme" --keywords owl --png --png-size 1024
  sigilgen --name "Acme" --keywords tech --output ./out/ --ico --sizes 16,32,48,180 --sheet
  sigilgen --name "Northwind" --keywords industrial --output ./kit/ --brand-kit --raster
  sigilgen --scene mark.scene.json --lint --json
  sigilgen --scene one.scene.json --scene two.scene.json --trim --padding 8 --output ./scenes/ --png

The same input always produces byte-identical output. SVG output needs no dependencies at all.
`
}

/**
 * Reads the value that follows a flag.
 *
 * @param argv - Argument list.
 * @param index - Index of the flag.
 * @param flag - The flag, for error messages.
 * @returns The value and the next index.
 * @throws {UsageError} When the flag has no value.
 */
function takeValue(argv: readonly string[], index: number, flag: string): [string, number] {
  const value = argv[index + 1]
  const lower = flag.toLowerCase()
  const expectsNegativeNumber =
    typeof value === 'string' &&
    (lower === '--padding' || lower === '--bleed' || lower === '--seed' || lower === '--size') &&
    /^-\d|^-\./.test(value)
  if (value === undefined || (value.startsWith('-') && !expectsNegativeNumber)) {
    throw new UsageError(`${flag} needs a value`)
  }
  return [value, index + 1]
}

/**
 * Parses a numeric flag.
 *
 * @param raw - The raw value.
 * @param flag - The flag, for error messages.
 * @returns The parsed number.
 * @throws {UsageError} When the value is not a finite number.
 */
function takeNumber(raw: string, flag: string): number {
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    throw new UsageError(`${flag} needs a number, received "${raw}"`)
  }
  return value
}

/**
 * Parses a comma separated list of icon edge lengths.
 *
 * @param raw - Raw flag value, e.g. `16,32,48`.
 * @param flag - The flag, for error messages.
 * @returns Positive integer sizes, deduplicated and ascending.
 */
function takeSizes(raw: string, flag: string): number[] {
  const parts = raw
    .split(',')
    .map(part => part.trim())
    .filter(part => part !== '')
  if (parts.length === 0) {
    throw new UsageError(`${flag} needs at least one size, e.g. 16,32,48`)
  }
  const sizes = parts.map(part => {
    const value = takeNumber(part, flag)
    if (!Number.isInteger(value) || value < 1 || value > 4096) {
      throw new UsageError(`${flag} sizes must be integers from 1 to 4096, received "${part}"`)
    }
    return value
  })
  return [...new Set(sizes)].toSorted((a, b) => a - b)
}

/**
 * Parses `argv`.
 *
 * @param argv - Arguments after the node binary and script path.
 * @returns The parsed options.
 * @throws {UsageError} On an unknown flag or a missing value.
 */
export function parseArgs(argv: readonly string[]): Options {
  const options: Options = {
    name: null,
    keywords: '',
    brief: '',
    engine: null,
    palette: null,
    font: null,
    icon: null,
    seed: 0,
    size: 512,
    variations: 3,
    background: false,
    output: null,
    json: false,
    png: false,
    pngSize: 1024,
    webp: false,
    ico: false,
    sizes: null,
    brandKit: false,
    raster: false,
    trim: false,
    padding: 0,
    bleed: 0,
    previewBackground: null,
    sheet: false,
    scenes: [],
    measure: false,
    lint: false,
    critique: false,
    quiet: false,
    listEngines: false,
    help: false,
    version: false,
  }

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] as string
    switch (arg) {
      case '-n':
      case '--name': {
        const [value, next] = takeValue(argv, index, arg)
        options.name = value
        index = next
        break
      }
      case '-k':
      case '--keywords': {
        const [value, next] = takeValue(argv, index, arg)
        options.keywords = value
        index = next
        break
      }
      case '-b':
      case '--brief': {
        const [value, next] = takeValue(argv, index, arg)
        options.brief = value
        index = next
        break
      }
      case '-e':
      case '--engine': {
        const [value, next] = takeValue(argv, index, arg)
        options.engine = value
        index = next
        break
      }
      case '-c':
      case '--palette': {
        const [value, next] = takeValue(argv, index, arg)
        options.palette = value
        index = next
        break
      }
      case '--font': {
        const [value, next] = takeValue(argv, index, arg)
        options.font = value
        index = next
        break
      }
      case '--icon': {
        const [value, next] = takeValue(argv, index, arg)
        options.icon = value
        index = next
        break
      }
      case '-s':
      case '--seed': {
        const [value, next] = takeValue(argv, index, arg)
        options.seed = takeNumber(value, arg)
        index = next
        break
      }
      case '--size': {
        const [value, next] = takeValue(argv, index, arg)
        options.size = takeNumber(value, arg)
        index = next
        break
      }
      case '-N':
      case '--variations': {
        const [value, next] = takeValue(argv, index, arg)
        options.variations = takeNumber(value, arg)
        index = next
        break
      }
      case '-o':
      case '--output': {
        const [value, next] = takeValue(argv, index, arg)
        options.output = value
        index = next
        break
      }
      case '--png-size': {
        const [value, next] = takeValue(argv, index, arg)
        options.pngSize = takeNumber(value, arg)
        index = next
        break
      }
      case '--sizes': {
        const [value, next] = takeValue(argv, index, arg)
        options.sizes = takeSizes(value, arg)
        index = next
        break
      }
      case '--background': {
        options.background = true
        break
      }
      case '--json': {
        options.json = true
        break
      }
      case '--png': {
        options.png = true
        break
      }
      case '--webp': {
        options.webp = true
        break
      }
      case '--ico': {
        options.ico = true
        break
      }
      case '--brand-kit': {
        options.brandKit = true
        break
      }
      case '--raster': {
        options.raster = true
        break
      }
      case '--trim': {
        options.trim = true
        break
      }
      case '--padding': {
        const [value, next] = takeValue(argv, index, arg)
        const padding = takeNumber(value, arg)
        if (padding < 0) {
          throw new UsageError(`${arg} must be zero or greater`)
        }
        options.padding = padding
        index = next
        break
      }
      case '--bleed': {
        const [value, next] = takeValue(argv, index, arg)
        const bleed = takeNumber(value, arg)
        if (bleed < 0) {
          throw new UsageError(`${arg} must be zero or greater`)
        }
        options.bleed = bleed
        index = next
        break
      }
      case '--preview-background': {
        const [value, next] = takeValue(argv, index, arg)
        options.previewBackground = value
        index = next
        break
      }
      case '--sheet': {
        options.sheet = true
        break
      }
      case '--scene': {
        const [value, next] = takeValue(argv, index, arg)
        options.scenes.push(value)
        index = next
        break
      }
      case '--measure': {
        options.measure = true
        break
      }
      case '--lint': {
        options.lint = true
        break
      }
      case '--critique': {
        options.critique = true
        break
      }
      case '-q':
      case '--quiet': {
        options.quiet = true
        break
      }
      case '--list-engines': {
        options.listEngines = true
        break
      }
      case '-h':
      case '--help': {
        options.help = true
        break
      }
      case '-v':
      case '--version': {
        options.version = true
        break
      }
      default: {
        throw new UsageError(`unknown option "${arg}" (try --help)`)
      }
    }
  }

  return options
}

/**
 * Turns a brand name into a safe, lowercase file stem.
 *
 * @param name - The brand name.
 * @returns A stem containing only `[a-z0-9-]`.
 */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug === '' ? 'logo' : slug
}

/**
 * Builds the machine-readable summary.
 *
 * @param results - The generated concepts.
 * @param config - The normalised configuration, echoed back so a summary is self-describing.
 * @returns A JSON-ready object.
 */
function summarise(
  results: readonly LogoResult[],
  config: { name: string; engine: string | null; size: number; seed: number }
): Record<string, unknown> {
  return {
    name: config.name,
    seed: config.seed,
    size: config.size,
    count: results.length,
    logos: results.map(result => ({
      engine: result.engine,
      concept:
        result.concept === null
          ? null
          : {
              id: result.concept.id,
              title: result.concept.title,
              iconKey: result.concept.iconKey ?? null,
              recipeId: result.concept.recipeId ?? null,
            },
      seed: result.seed,
      palette: {
        id: result.palette.id,
        primary: result.palette.primary,
        secondary: result.palette.secondary,
        accent: result.palette.accent,
        highlight: result.palette.highlight ?? null,
        background: result.palette.background,
      },
      font: { id: result.font.id, family: result.font.family, weight: result.font.weight },
      icon: result.icon === null ? null : { key: result.icon.key, category: result.icon.category },
      basis: result.basis,
      conceptNotes: result.conceptNotes,
      svg: result.svg,
    })),
  }
}

/** Extra raster formats asked for on the command line. */
interface ExportOptions {
  /** Write a PNG at `pngSize` for each concept. */
  png: boolean
  /** Edge length for PNG and WebP output. */
  pngSize: number
  /** Write a WebP at `pngSize` for each concept. */
  webp: boolean
  /** Write a multi-size ICO container for each concept. */
  ico: boolean
  /** Explicit PNG icon sizes, empty when not asked. */
  sizes: readonly number[]
  /** Optional flattening background for rasters. */
  background?: string
  /** Also write a light/dark preview sheet. */
  previewSheet?: boolean
  /** Also write a multi-size comparison sheet. */
  sizeSheet?: boolean
}

/**
 * Resolves a `--preview-background` value into a flattening colour and a sheet switch.
 *
 * @param value - Raw flag value, or `null`.
 * @returns Background colour (omitted for transparent) and whether to write a preview sheet.
 */
function resolvePreviewBackground(value: string | null): {
  background?: string
  previewSheet: boolean
} {
  const trimmed = value?.trim()
  if (trimmed === undefined || trimmed === '') {
    return { previewSheet: false }
  }
  const lowered = trimmed.toLowerCase()
  if (lowered === 'both') {
    return { previewSheet: true }
  }
  if (lowered === 'transparent' || lowered === 'none') {
    return { previewSheet: false }
  }
  if (lowered === 'light') {
    return { background: '#FFFFFF', previewSheet: false }
  }
  if (lowered === 'dark') {
    return { background: '#111318', previewSheet: false }
  }
  return { background: trimmed, previewSheet: false }
}

/**
 * Writes the raster exports for one artwork.
 *
 * @param result - A logo concept or SVG string.
 * @param target - Resolved destination directory.
 * @param stem - File stem including any concept suffix.
 * @param options - Which raster formats to write.
 * @returns The paths written.
 */
async function writeRasterExports(
  result: LogoResult | string,
  target: string,
  stem: string,
  options: ExportOptions
): Promise<string[]> {
  const written: string[] = []
  const { background } = options
  const rasterOptions = <T extends Record<string, unknown>>(
    base: T
  ): T & { background?: string } => (background === undefined ? base : { ...base, background })
  const write = (path: string, data: Uint8Array | string): void => {
    try {
      writeFileSync(path, data)
    } catch (error) {
      throw new UsageError(`cannot write "${path}": ${describe(error)}`)
    }
    written.push(path)
  }
  if (options.png) {
    const raster = await rasterise(result, rasterOptions({ size: options.pngSize }))
    write(join(target, `${stem}${PNG_EXTENSION}`), raster.data)
  }
  if (options.webp) {
    const raster = await rasteriseWebp(result, rasterOptions({ size: options.pngSize }))
    write(join(target, `${stem}${WEBP_EXTENSION}`), raster.data)
  }
  if (options.ico) {
    const icoSizes = options.sizes.length > 0 ? options.sizes : [...FAVICON_SIZES, 64]
    const ico = await rasteriseIco(result, rasterOptions({ sizes: icoSizes }))
    write(join(target, `${stem}${ICO_EXTENSION}`), ico.data)
  }
  if (options.sizes.length > 0) {
    const rasters = await rasteriseSizes(result, options.sizes, rasterOptions({}))
    for (const raster of rasters) {
      write(join(target, `${stem}-${raster.edge}${PNG_EXTENSION}`), raster.data)
    }
  }
  if (options.previewSheet === true) {
    const sheet = await rasterisePreviewSheet(result, {
      size: Math.min(512, Math.max(64, options.pngSize)),
    })
    write(join(target, `${stem}-preview.png`), sheet.data)
  }
  if (options.sizeSheet === true) {
    const sheet = await rasteriseSizeSheet(
      result,
      options.sizes.length > 0 ? options.sizes : [16, 32, 48, 64]
    )
    write(join(target, `${stem}-sizes.png`), sheet.data)
  }
  return written
}

/**
 * Writes results to disk.
 *
 * The output directory is resolved before anything is written and only the extensions the CLI
 * advertises are ever appended to the generated file name.
 *
 * @param results - The generated concepts.
 * @param output - The `--output` path.
 * @param stem - The slugified brand name.
 * @param options - Which raster formats to write alongside each SVG.
 * @returns The paths written, SVG first.
 * @throws {UsageError} When a path cannot be written.
 */
async function writeFiles(
  results: readonly LogoResult[],
  output: string,
  stem: string,
  options: ExportOptions
): Promise<string[]> {
  const target = resolve(output)
  try {
    mkdirSync(target, { recursive: true })
  } catch (error) {
    throw new UsageError(`cannot create output directory "${target}": ${describe(error)}`)
  }

  const written: string[] = []
  for (const [index, result] of results.entries()) {
    const suffix = results.length === 1 ? '' : `-${index + 1}`
    const fileStem = `${stem}${suffix}`
    const svgPath = join(target, `${fileStem}${SVG_EXTENSION}`)
    try {
      writeFileSync(svgPath, result.svg, 'utf8')
    } catch (error) {
      throw new UsageError(`cannot write "${svgPath}": ${describe(error)}`)
    }
    written.push(svgPath, ...(await writeRasterExports(result, target, fileStem, options)))
  }
  return written
}

/**
 * Writes a brand kit's SVG assets, raster files, tokens and manifest into a directory.
 *
 * @param kit - The built brand kit.
 * @param rasterFiles - Encoded raster files to write beside the SVG assets.
 * @param output - Destination directory.
 * @returns The paths written.
 * @throws {UsageError} When a file cannot be written.
 */
async function writeBrandKitFiles(
  kit: BrandKit,
  rasterFiles: readonly BrandKitRasterFile[],
  output: string
): Promise<string[]> {
  const target = resolve(output)
  try {
    mkdirSync(target, { recursive: true })
  } catch (error) {
    throw new UsageError(`cannot create output directory "${target}": ${describe(error)}`)
  }
  const written: string[] = []
  const write = (path: string, data: string | Uint8Array): void => {
    try {
      writeFileSync(path, data)
    } catch (error) {
      throw new UsageError(`cannot write "${path}": ${describe(error)}`)
    }
    written.push(path)
  }
  for (const asset of kit.assets) {
    write(join(target, asset.filename), asset.svg)
  }
  write(join(target, 'tokens.css'), `${kit.cssVariables}\n`)
  const manifest = {
    name: kit.name,
    seed: kit.seed,
    palette: kit.palette,
    font: kit.font,
    concept: kit.concept,
    tokens: kit.tokens,
    cssVariables: kit.cssVariables,
    safeArea: kit.safeArea,
    notes: kit.notes,
    iconSizes: kit.iconSizes,
    rasterFiles: rasterFiles.map(file => file.filename),
    assets: kit.assets.map(asset => ({
      id: asset.id,
      title: asset.title,
      description: asset.description,
      filename: asset.filename,
      kind: asset.kind,
      width: asset.width,
      height: asset.height,
      background: asset.background,
    })),
  }
  write(join(target, 'brand-kit.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  for (const file of rasterFiles) {
    write(join(target, file.filename), file.data)
  }
  return written
}

/**
 * Describes an unknown thrown value in one line.
 *
 * @param error - The thrown value.
 * @returns A readable message, including a scene field path when known.
 */
function describe(error: unknown): string {
  if (error instanceof SceneError) {
    return error.path === undefined ? error.message : `${error.path}: ${error.message}`
  }
  return error instanceof Error ? error.message : String(error)
}

/**
 * Renders, measures, lints or critiques scene files named on the command line.
 *
 * @param options - Parsed options, with at least one `--scene` path.
 * @param exports - Raster export selection.
 * @returns The process exit code.
 */
async function runSceneMode(options: Options, exports: ExportOptions): Promise<number> {
  const analyses = options.measure || options.lint || options.critique
  try {
    const entries: {
      file: string
      scene: ReturnType<typeof normaliseScene>
      svg: string
    }[] = []
    for (const file of options.scenes) {
      const path = resolve(file)
      const text = readFileSync(path, 'utf8')
      const parsed: unknown = JSON.parse(text)
      if (hasCjk(text) || text.includes('noto-sans-sc-')) {
        await loadCjkFonts()
      }
      const scene = normaliseScene(parsed)
      if (analyses) {
        entries.push({ file: path, scene, svg: '' })
      } else {
        entries.push({
          file: path,
          scene,
          svg: renderScene(scene, {
            trim: options.trim,
            padding: options.padding,
            bleed: options.bleed,
          }),
        })
      }
    }
    if (analyses) {
      const reports = entries.map(entry => {
        const report: Record<string, unknown> = { file: entry.file }
        if (options.measure) {
          report['measure'] = measureScene(entry.scene)
        }
        if (options.lint) {
          report['lint'] = lintScene(entry.scene)
        }
        if (options.critique) {
          report['critique'] = critiqueScene(entry.scene)
        }
        return report
      })
      const kinds = [
        options.measure ? 'measure' : null,
        options.lint ? 'lint' : null,
        options.critique ? 'critique' : null,
      ].filter((kind): kind is string => kind !== null)
      if (reports.length === 1 && kinds.length === 1) {
        const [only] = reports
        const [kind] = kinds
        process.stdout.write(`${JSON.stringify(only?.[kind as string], null, 2)}\n`)
      } else if (reports.length === 1) {
        const [onlyReport] = reports
        const only = onlyReport as Record<string, unknown>
        const payload: Record<string, unknown> = {}
        for (const kind of kinds) {
          payload[kind] = only[kind]
        }
        process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
      } else {
        process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`)
      }
      return 0
    }
    const summaries = entries.map(entry => ({
      file: entry.file,
      title: entry.scene.title ?? null,
      width: entry.scene.width,
      height: entry.scene.height,
      elementCount: entry.scene.elements.length,
      palette: entry.scene.palette,
      font: entry.scene.font,
      textCase: entry.scene.textCase,
    }))
    if (options.output === null) {
      if (options.json) {
        process.stdout.write(
          `${JSON.stringify(summaries.length === 1 ? (summaries[0] ?? null) : summaries, null, 2)}\n`
        )
        return 0
      }
      for (const [index, entry] of entries.entries()) {
        if (entries.length > 1) {
          process.stdout.write(
            `<!-- scene ${index + 1} of ${entries.length}: ${basename(entry.file)} -->\n`
          )
        }
        process.stdout.write(entry.svg)
      }
      return 0
    }
    const target = resolve(options.output)
    mkdirSync(target, { recursive: true })
    const written: string[] = []
    const perScene: string[][] = []
    for (const [index, entry] of entries.entries()) {
      const sceneFiles: string[] = []
      const base = slugify(
        entry.scene.title?.trim() || basename(entry.file).replace(/\.[^.]+$/, '')
      )
      const stem = entries.length === 1 ? base : `${base}-${index + 1}`
      const svgPath = join(target, `${stem}${SVG_EXTENSION}`)
      writeFileSync(svgPath, entry.svg, 'utf8')
      written.push(svgPath)
      sceneFiles.push(svgPath)
      const scenePath = join(target, `${stem}.scene.json`)
      writeFileSync(scenePath, `${JSON.stringify(entry.scene, null, 2)}\n`, 'utf8')
      written.push(scenePath)
      sceneFiles.push(scenePath)
      if (
        exports.png ||
        exports.webp ||
        exports.ico ||
        exports.sizes.length > 0 ||
        exports.previewSheet === true ||
        exports.sizeSheet === true
      ) {
        const rasterFiles = await writeRasterExports(entry.svg, target, stem, exports)
        written.push(...rasterFiles)
        sceneFiles.push(...rasterFiles)
      }
      perScene.push(sceneFiles)
    }
    if (options.json) {
      const payload = summaries.map((summary, index) => ({
        file: summary.file,
        title: summary.title,
        width: summary.width,
        height: summary.height,
        elementCount: summary.elementCount,
        palette: summary.palette,
        font: summary.font,
        textCase: summary.textCase,
        files: perScene[index] ?? [],
      }))
      process.stdout.write(
        `${JSON.stringify(payload.length === 1 ? (payload[0] ?? null) : payload, null, 2)}\n`
      )
    }
    if (!options.quiet) {
      process.stderr.write(`sigilgen: wrote ${written.length} scene file(s) to ${target}\n`)
    }
    return 0
  } catch (error) {
    process.stderr.write(`sigilgen: ${describe(error)}\n`)
    return 2
  }
}

/**
 * Entry point.
 *
 * @param argv - Arguments after the node binary and script path.
 * @returns The process exit code.
 */
export async function main(argv: readonly string[]): Promise<number> {
  let options: Options
  try {
    options = parseArgs(argv)
  } catch (error) {
    process.stderr.write(`sigilgen: ${describe(error)}\n`)
    return 2
  }

  if (options.help) {
    process.stdout.write(help())
    return 0
  }
  if (options.version) {
    process.stdout.write(`${VERSION}\n`)
    return 0
  }
  if (options.listEngines) {
    // A clean listing wins over generation flags, so scripts can always
    // discover engine ids without producing a logo or needing a name.
    process.stdout.write(`${ENGINE_NAMES.join('\n')}\n`)
    return 0
  }
  if (options.name === null && options.scenes.length === 0) {
    process.stderr.write('sigilgen: --name is required (try --help)\n')
    return 2
  }

  const preview = resolvePreviewBackground(options.previewBackground)
  const exportOptions: ExportOptions = {
    png: options.png,
    pngSize: options.pngSize,
    webp: options.webp,
    ico: options.ico,
    sizes: options.sizes ?? [],
    ...(preview.background === undefined ? {} : { background: preview.background }),
    previewSheet: preview.previewSheet,
    sizeSheet: options.sheet,
  }
  const needsRaster =
    exportOptions.png ||
    exportOptions.webp ||
    exportOptions.ico ||
    exportOptions.sizes.length > 0 ||
    exportOptions.previewSheet === true ||
    exportOptions.sizeSheet === true ||
    options.raster
  if (needsRaster && !(await hasRasterSupport())) {
    process.stderr.write(
      'sigilgen: raster output (--png, --webp, --ico, --sizes, --sheet, --preview-background, --raster) needs the optional dependency "sharp". Install it, or drop the raster flags to write SVG only.\n'
    )
    return 3
  }
  if (options.scenes.length > 0) {
    return runSceneMode(options, exportOptions)
  }
  const optionsName = options.name
  if (optionsName === null) {
    process.stderr.write('sigilgen: --name is required (try --help)\n')
    return 2
  }
  if (options.brandKit && options.output === null && !options.json) {
    process.stderr.write('sigilgen: --brand-kit needs --output <dir> to write the kit files\n')
    return 2
  }

  const config: GenerateOptions = {
    name: optionsName,
    keywords: options.keywords,
    brief: options.brief,
    size: options.size,
    seed: options.seed,
    variations: options.variations,
    background: options.background,
  }

  if (options.engine !== null) {
    if (!ENGINE_NAMES.includes(options.engine as (typeof ENGINE_NAMES)[number])) {
      process.stderr.write(
        `sigilgen: unknown engine "${options.engine}"; expected one of ${ENGINE_NAMES.join(', ')}\n`
      )
      return 2
    }
    config.engine = options.engine as (typeof ENGINE_NAMES)[number]
  }
  if (options.palette !== null) {
    config.palette = options.palette
  }
  if (options.font !== null) {
    config.font = options.font
  }
  if (options.icon !== null) {
    config.icon = options.icon
  }
  let cachedRecipes: SymbolRecipe[]
  try {
    cachedRecipes = loadRecipeCache()
  } catch (error) {
    process.stderr.write(`sigilgen: ${describe(error)}\n`)
    return 2
  }
  if (cachedRecipes.length > 0) {
    config.extraRecipes = cachedRecipes
  }

  const stem = slugify(optionsName)

  if (options.brandKit) {
    try {
      // Validate up front so a bad flag fails before any file is created.
      normaliseConfig({ ...config, variations: 1 })
      if (hasCjk(optionsName) || (options.font !== null && isCjkFontId(options.font.trim()))) {
        await loadCjkFonts()
      }
      const kit = buildBrandKit({
        name: optionsName,
        keywords: options.keywords,
        brief: options.brief,
        size: options.size,
        seed: options.seed,
        background: options.background,
        ...(options.engine === null
          ? {}
          : { engine: options.engine as (typeof ENGINE_NAMES)[number] }),
        ...(options.palette === null ? {} : { palette: options.palette }),
        ...(options.font === null ? {} : { font: options.font }),
        ...(options.icon === null ? {} : { icon: options.icon }),
        ...(cachedRecipes.length === 0 ? {} : { extraRecipes: cachedRecipes }),
      })
      const wantsRaster =
        options.raster || options.png || options.webp || options.ico || options.sizes !== null
      const rasterFiles = wantsRaster
        ? await rasteriseBrandKit(kit, {
            ...(options.sizes === null ? {} : { sizes: options.sizes }),
            ico: options.ico || options.raster,
            webp: options.webp || options.raster,
          })
        : []
      const written =
        options.output === null ? [] : await writeBrandKitFiles(kit, rasterFiles, options.output)
      if (options.json) {
        const summary = {
          name: kit.name,
          seed: kit.seed,
          palette: kit.palette,
          font: kit.font,
          concept: kit.concept,
          tokens: kit.tokens,
          cssVariables: kit.cssVariables,
          safeArea: kit.safeArea,
          notes: kit.notes,
          iconSizes: kit.iconSizes,
          assets: kit.assets.map(asset => ({
            id: asset.id,
            title: asset.title,
            description: asset.description,
            filename: asset.filename,
            kind: asset.kind,
            width: asset.width,
            height: asset.height,
            background: asset.background,
          })),
          rasterFiles: rasterFiles.map(file => file.filename),
          files: written,
        }
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
      } else if (!options.quiet && options.output !== null) {
        process.stderr.write(
          `sigilgen: wrote ${written.length} brand-kit file(s) to ${resolve(options.output)}\n`
        )
      }
    } catch (error) {
      process.stderr.write(`sigilgen: ${describe(error)}\n`)
      return 1
    }
    return 0
  }

  let results: LogoResult[]
  try {
    // Validate up front so a bad flag fails before any file is created.
    normaliseConfig(config)
    if (hasCjk(optionsName) || (options.font !== null && isCjkFontId(options.font.trim()))) {
      await loadCjkFonts()
    }
    results = generateLogos(config)
  } catch (error) {
    process.stderr.write(`sigilgen: ${describe(error)}\n`)
    return 2
  }

  if (options.output !== null) {
    try {
      const written = await writeFiles(results, options.output, stem, exportOptions)
      if (!options.quiet) {
        process.stderr.write(
          `sigilgen: wrote ${written.length} file(s) to ${resolve(options.output)}\n`
        )
      }
    } catch (error) {
      process.stderr.write(`sigilgen: ${describe(error)}\n`)
      return 1
    }
    return 0
  }

  if (options.json) {
    const summary = summarise(results, {
      name: optionsName,
      engine: options.engine,
      size: options.size,
      seed: options.seed,
    })
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    return 0
  }

  if (results.length === 1) {
    process.stdout.write(results[0]?.svg ?? '')
  } else {
    // Several concepts on one stream: separate them with an XML comment so the output stays valid-ish
    // for eyeballing, and point at --output for files that a parser can read.
    for (const [index, result] of results.entries()) {
      process.stdout.write(
        `<!-- concept ${index + 1} of ${results.length}: ${result.engine} / ${result.palette.id} -->\n`
      )
      process.stdout.write(result.svg)
    }
  }
  if (!options.quiet) {
    process.stderr.write(
      `sigilgen: ${results.length} concept(s) for "${optionsName}"; use --json or --output for a summary.\n`
    )
  }
  return 0
}

/* c8 ignore start -- process wiring, exercised end to end rather than in unit tests */
if (process.argv[1] !== undefined && basename(process.argv[1]).includes('cli')) {
  main(process.argv.slice(2))
    .then(code => {
      process.exitCode = code
    })
    .catch((error: unknown) => {
      process.stderr.write(`sigilgen: ${describe(error)}\n`)
      process.exitCode = 1
    })
}
/* c8 ignore stop */

export { VERSION, help }
