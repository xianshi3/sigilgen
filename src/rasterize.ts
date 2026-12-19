/**
 * Optional rasterisation: PNG, WebP, favicon sizes, ICO containers and contact sheets.
 *
 * `sharp` is an optional dependency: when it is not installed, every SVG feature still works and this
 * module simply reports that raster output is unavailable. It is imported dynamically rather than at
 * the top level so the library never pulls in a native module unless the caller actually asks for a
 * raster.
 */

import type { BrandKit } from './brand-kit'
import type { LogoResult } from './types'

/**
 * The shape of `sharp`'s default export.
 *
 * Declared structurally rather than with an `import('sharp')` type annotation because `sharp` is an
 * optional dependency: a static type-only import of an absent package would break typechecking for
 * everyone who skipped the raster path.
 */
type SharpModule = (
  input: Buffer | string | Record<string, unknown>,
  options?: Record<string, unknown>
) => SharpPipeline

/** One composite layer accepted by `sharp`. */
interface SharpCompositeInput {
  input: Buffer
  left: number
  top: number
}

/** The subset of `sharp`'s chainable pipeline that this module uses. */
interface SharpPipeline {
  flatten(options: { background: string }): SharpPipeline
  resize(width?: number, height?: number, options?: Record<string, unknown>): SharpPipeline
  composite(inputs: readonly SharpCompositeInput[]): SharpPipeline
  png(options: Record<string, unknown>): SharpPipeline
  webp(options: Record<string, unknown>): SharpPipeline
  toBuffer(options: {
    resolveWithObject: true
  }): Promise<{ data: Buffer; info: { width: number; height: number } }>
}

/** Raster output format. */
export type RasterFormat = 'png' | 'webp'

/** Options for {@link rasterise}. */
export interface RasteriseOptions {
  /** Target square size in pixels. Defaults to the SVG's own size (512 in practice). */
  size?: number
  /** Target width in pixels; overrides `size` horizontally. */
  width?: number
  /** Target height in pixels; overrides `size` vertically. */
  height?: number
  /** Background colour for the raster. Defaults to transparent. */
  background?: string
  /** Output format. Defaults to `png`. */
  format?: RasterFormat
  /** Lossy WebP quality, 1–100. Defaults to `90`. Ignored for PNG. */
  quality?: number
}

/** A rasterised image. */
export interface RasterResult {
  /** Encoded image bytes. */
  data: Uint8Array
  /** Output width in pixels (legacy field; equals `width`). */
  size: number
  /** Output width in pixels. */
  width: number
  /** Output height in pixels. */
  height: number
  /** Output format. */
  format: RasterFormat
}

/** A generated icon set: one PNG per requested edge length. */
export interface RasterSizeResult extends RasterResult {
  /** Square edge length in pixels. */
  edge: number
}

/** An ICO container with PNG-encoded entries. */
export interface IcoResult {
  /** Complete `.ico` bytes. */
  data: Uint8Array
  /** Edge lengths embedded, in ascending order. */
  sizes: number[]
}

/** One item in a contact sheet. */
export interface ContactSheetItem {
  /** SVG document to draw in the cell. */
  svg: string
  /** Optional caption; currently used only for accessible data, not rasterised text. */
  label?: string
  /** Cell background colour; defaults to the sheet background. */
  background?: string
}

/** Options for {@link contactSheet}. */
export interface ContactSheetOptions {
  /** Number of columns. Defaults to `min(items.length, 4)`. */
  columns?: number
  /** Square cell edge in pixels. Defaults to `256`. */
  cellSize?: number
  /** Gap between cells in pixels. Defaults to `24`. */
  gap?: number
  /** Outer padding in pixels. Defaults to `24`. */
  padding?: number
  /** Sheet background colour. Defaults to `#ffffff`. */
  background?: string
  /** Output format. Defaults to `png`. */
  format?: RasterFormat
  /** Lossy WebP quality, 1–100. */
  quality?: number
}

/** A rendered contact sheet. */
export interface ContactSheetResult {
  /** Encoded image bytes. */
  data: Uint8Array
  /** Sheet width in pixels. */
  width: number
  /** Sheet height in pixels. */
  height: number
  /** Number of columns laid out. */
  columns: number
  /** Number of rows laid out. */
  rows: number
  /** Output format. */
  format: RasterFormat
}

/** Thrown when raster output was requested but `sharp` is not installed. */
export class RasterSupportError extends Error {
  /**
   * @param message - Human-readable explanation.
   */
  constructor(message: string) {
    super(message)
    this.name = 'RasterSupportError'
  }
}

/** Common marker sizes exposed for icon kits. */
export const FAVICON_SIZES: readonly number[] = [16, 32, 48]
/** Apple touch icon edge length. */
export const APPLE_TOUCH_SIZE = 180
/** Maskable icon edge length. */
export const MASKABLE_SIZE = 512

/**
 * Loads `sharp`, or throws a helpful error.
 *
 * @returns The sharp module.
 * @throws {RasterSupportError} When `sharp` is not installed.
 */
async function loadSharp(): Promise<SharpModule> {
  try {
    return (await import('sharp')).default as unknown as SharpModule
  } catch {
    throw new RasterSupportError(
      'Raster output requires the optional dependency "sharp". Install it with `npm install sharp` or `pnpm add sharp`; SVG output works without it.'
    )
  }
}

/**
 * Reports whether rasterisation is available in this installation.
 *
 * @returns `true` when `sharp` can be loaded.
 */
export async function hasRasterSupport(): Promise<boolean> {
  try {
    await import('sharp')
    return true
  } catch {
    return false
  }
}

/** SVG source of a logo concept or a bare SVG string. */
function sourceSvg(result: LogoResult | string): string {
  return typeof result === 'string' ? result : result.svg
}

/** Validates a positive raster edge length. */
function checkEdge(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 1) {
    throw new RangeError(`${label} must be a positive finite number`)
  }
  return Math.round(value)
}

/** Runs the shared sharp pipeline for one SVG and returns encoded bytes. */
async function encodeSvg(svg: string, options: RasteriseOptions): Promise<RasterResult> {
  const sharp = await loadSharp()
  const format: RasterFormat = options.format ?? 'png'
  const width = checkEdge(options.width ?? options.size ?? 512, 'raster width')
  const height = checkEdge(options.height ?? options.size ?? 512, 'raster height')
  const pipeline = sharp(Buffer.from(svg, 'utf8'), { density: 144 })
  const flattened =
    options.background === undefined
      ? pipeline
      : pipeline.flatten({ background: options.background })
  const resized = flattened.resize(width, height, {
    fit: 'contain',
    background: options.background ?? { r: 0, g: 0, b: 0, alpha: 0 },
  })
  const encoded =
    format === 'webp'
      ? resized.webp({ quality: Math.round(options.quality ?? 90), lossless: false })
      : resized.png({ compressionLevel: 9, palette: false })
  const { data, info } = await encoded.toBuffer({ resolveWithObject: true })
  return {
    data: new Uint8Array(data),
    size: info.width,
    width: info.width,
    height: info.height,
    format,
  }
}

/**
 * Rasterises a generated logo or scene SVG to PNG or WebP.
 *
 * @param result - A logo concept, or a bare SVG string.
 * @param options - Output size, background colour and format.
 * @returns The encoded bytes and their dimensions.
 * @throws {RasterSupportError} When `sharp` is not installed.
 */
export async function rasterise(
  result: LogoResult | string,
  options: RasteriseOptions = {}
): Promise<RasterResult> {
  return encodeSvg(sourceSvg(result), options)
}

/**
 * Rasterises a logo at several square sizes, ascending and deduplicated.
 *
 * @param result - A logo concept or SVG string.
 * @param sizes - Edge lengths in pixels.
 * @param options - Background colour and format.
 * @returns One result per size, in ascending order.
 * @throws {RasterSupportError} When `sharp` is not installed.
 */
export async function rasteriseSizes(
  result: LogoResult | string,
  sizes: readonly number[],
  options: Omit<RasteriseOptions, 'size' | 'width' | 'height'> = {}
): Promise<RasterSizeResult[]> {
  const unique = [...new Set(sizes.map(value => checkEdge(value, 'icon size')))].toSorted(
    (a, b) => a - b
  )
  if (unique.length === 0) {
    throw new RangeError('at least one icon size is required')
  }
  const svg = sourceSvg(result)
  const results: RasterSizeResult[] = []
  for (const edge of unique) {
    const raster = await encodeSvg(svg, { ...options, size: edge, width: edge, height: edge })
    results.push({ ...raster, size: edge, edge })
  }
  return results
}

/**
 * Builds an ICO container from PNG-encoded entries.
 *
 * Each directory entry carries the PNG bytes directly, which every current browser and Windows Vista+
 * shell understands and which avoids embedding a second bitmap encoder in the library.
 *
 * @param entries - PNG entries with square sizes.
 * @returns The ICO bytes and the sizes embedded.
 */
export function encodeIco(entries: readonly { size: number; data: Uint8Array }[]): IcoResult {
  if (entries.length === 0) {
    throw new RangeError('an ICO needs at least one image')
  }
  const sorted = [...entries].toSorted((a, b) => a.size - b.size)
  const headerSize = 6 + 16 * sorted.length
  let payload = 0
  for (const entry of sorted) {
    payload += entry.data.length
  }
  const buffer = new Uint8Array(headerSize + payload)
  const view = new DataView(buffer.buffer)
  view.setUint16(0, 0, true)
  view.setUint16(2, 1, true)
  view.setUint16(4, sorted.length, true)
  let offset = headerSize
  sorted.forEach((entry, index) => {
    const base = 6 + index * 16
    const dimension = entry.size >= 256 ? 0 : Math.round(entry.size)
    buffer[base] = dimension
    buffer[base + 1] = dimension
    buffer[base + 2] = 0
    buffer[base + 3] = 0
    view.setUint16(base + 4, 1, true)
    view.setUint16(base + 6, 32, true)
    view.setUint32(base + 8, entry.data.length, true)
    view.setUint32(base + 12, offset, true)
    buffer.set(entry.data, offset)
    offset += entry.data.length
  })
  return { data: buffer, sizes: sorted.map(entry => Math.round(entry.size)) }
}

/**
 * Rasterises a logo or scene into a multi-resolution ICO favicon.
 *
 * @param result - A logo concept or SVG string.
 * @param options - Entry sizes (default 16, 32, 48, 64) and background colour.
 * @returns The ICO bytes and sizes.
 * @throws {RasterSupportError} When `sharp` is not installed.
 */
export async function rasteriseIco(
  result: LogoResult | string,
  options: { sizes?: readonly number[]; background?: string } = {}
): Promise<IcoResult> {
  const sizes = options.sizes ?? [16, 32, 48, 64]
  const rasters = await rasteriseSizes(result, sizes, {
    format: 'png',
    ...(options.background === undefined ? {} : { background: options.background }),
  })
  return encodeIco(rasters.map(raster => ({ size: raster.edge, data: raster.data })))
}

/** Options for {@link rasteriseSizeSheet}. */
export interface SizeSheetOptions {
  /** Sheet background colour. Defaults to `#D9DCE3`. */
  background?: string
  /** Optional background colour used to flatten each rendered tile. Defaults to transparent. */
  tileBackground?: string
  /** Number of columns. Defaults to `min(sizes.length, 4)`. */
  columns?: number
  /** Gap between cells in pixels. Defaults to `24`. */
  gap?: number
  /** Outer padding in pixels. Defaults to `24`. */
  padding?: number
  /** Output format. Defaults to `png`. */
  format?: RasterFormat
  /** Lossy WebP quality, 1–100. */
  quality?: number
}

/**
 * Renders one artwork at several sizes into a single comparison sheet.
 *
 * Each tile is placed at its real pixel size in an equal cell, so a small favicon sits small beside a
 * full icon instead of being stretched to match it. Useful for checking how a mark reads at 16, 32,
 * 48 and 512 pixels in one image.
 *
 * @param result - A logo concept or SVG string.
 * @param sizes - Desired edge lengths in pixels, ascending and deduplicated.
 * @param options - Sheet geometry, backgrounds and output format.
 * @returns The sheet image, its layout and the sizes embedded.
 * @throws {RasterSupportError} When `sharp` is not installed.
 * @throws {RangeError} When no sizes or an invalid grid is supplied.
 */
export async function rasteriseSizeSheet(
  result: LogoResult | string,
  sizes: readonly number[],
  options: SizeSheetOptions = {}
): Promise<ContactSheetResult & { sizes: number[] }> {
  const unique = [...new Set(sizes.map(value => checkEdge(value, 'icon size')))].toSorted(
    (a, b) => a - b
  )
  if (unique.length === 0) {
    throw new RangeError('a size sheet needs at least one size')
  }
  const sharp = await loadSharp()
  const svg = sourceSvg(result)
  const columns = Math.max(1, Math.round(options.columns ?? Math.min(unique.length, 4)))
  const cell = Math.max(...unique)
  const gap = Math.max(0, Math.round(options.gap ?? 24))
  const padding = Math.max(0, Math.round(options.padding ?? 24))
  const background = options.background ?? '#D9DCE3'
  const format: RasterFormat = options.format ?? 'png'
  const rows = Math.ceil(unique.length / columns)
  const width = padding * 2 + columns * cell + (columns - 1) * gap
  const height = padding * 2 + rows * cell + (rows - 1) * gap

  const layers: SharpCompositeInput[] = []
  for (const [index, edge] of unique.entries()) {
    const rendered = await encodeSvg(svg, {
      size: edge,
      width: edge,
      height: edge,
      format: 'png',
      ...(options.tileBackground === undefined ? {} : { background: options.tileBackground }),
    })
    const column = index % columns
    const row = Math.floor(index / columns)
    layers.push({
      input: Buffer.from(rendered.data),
      left: padding + column * (cell + gap) + Math.round((cell - edge) / 2),
      top: padding + row * (cell + gap) + Math.round((cell - edge) / 2),
    })
  }
  const pipeline = sharp({
    create: { width, height, channels: 4, background },
  }).composite(layers)
  const encoded =
    format === 'webp'
      ? pipeline.webp({ quality: Math.round(options.quality ?? 90), lossless: false })
      : pipeline.png({ compressionLevel: 9, palette: false })
  const { data } = await encoded.toBuffer({ resolveWithObject: true })
  return {
    data: new Uint8Array(data),
    width,
    height,
    columns,
    rows,
    format,
    sizes: unique,
  }
}

/**
 * Rasterises a logo to WebP.
 *
 * @param result - A logo concept or SVG string.
 * @param options - Output size, background and quality.
 * @returns The WebP bytes and dimensions.
 * @throws {RasterSupportError} When `sharp` is not installed.
 */
export async function rasteriseWebp(
  result: LogoResult | string,
  options: Omit<RasteriseOptions, 'format'> = {}
): Promise<RasterResult> {
  return encodeSvg(sourceSvg(result), { ...options, format: 'webp' })
}

/**
 * Lays out several SVGs into one contact sheet image.
 *
 * Cells are rendered independently at `cellSize` and composited onto a solid background, so a sheet
 * of light/dark previews or a spread of concepts can be reviewed in one image.
 *
 * @param items - SVGs to lay out, in reading order.
 * @param options - Grid geometry, background and output format.
 * @returns The sheet image and its pixel dimensions.
 * @throws {RasterSupportError} When `sharp` is not installed.
 * @throws {RangeError} When no items or an invalid grid is supplied.
 */
export async function contactSheet(
  items: readonly (LogoResult | string | ContactSheetItem)[],
  options: ContactSheetOptions = {}
): Promise<ContactSheetResult> {
  if (items.length === 0) {
    throw new RangeError('a contact sheet needs at least one item')
  }
  const sharp = await loadSharp()
  const columns = Math.max(1, Math.round(options.columns ?? Math.min(items.length, 4)))
  const cellSize = checkEdge(options.cellSize ?? 256, 'cellSize')
  const gap = Math.max(0, Math.round(options.gap ?? 24))
  const padding = Math.max(0, Math.round(options.padding ?? 24))
  const background = options.background ?? '#ffffff'
  const format: RasterFormat = options.format ?? 'png'
  const rows = Math.ceil(items.length / columns)
  const width = padding * 2 + columns * cellSize + (columns - 1) * gap
  const height = padding * 2 + rows * cellSize + (rows - 1) * gap

  const layers: SharpCompositeInput[] = []
  for (const [index, raw] of items.entries()) {
    const item: ContactSheetItem = typeof raw === 'string' ? { svg: raw } : raw
    const cellBackground = item.background ?? background
    const rendered = await encodeSvg(item.svg, {
      size: cellSize,
      width: cellSize,
      height: cellSize,
      background: cellBackground,
      format: 'png',
    })
    const column = index % columns
    const row = Math.floor(index / columns)
    layers.push({
      input: Buffer.from(rendered.data),
      left: padding + column * (cellSize + gap),
      top: padding + row * (cellSize + gap),
    })
  }

  const pipeline = sharp({
    create: {
      width,
      height,
      channels: 4,
      background,
    },
  }).composite(layers)
  const encoded =
    format === 'webp'
      ? pipeline.webp({ quality: Math.round(options.quality ?? 90), lossless: false })
      : pipeline.png({ compressionLevel: 9, palette: false })
  const { data } = await encoded.toBuffer({ resolveWithObject: true })
  return {
    data: new Uint8Array(data),
    width,
    height,
    columns,
    rows,
    format,
  }
}

/**
 * One raster file produced from a brand kit.
 *
 * Callers write `data` beside the kit's SVG assets; the library performs no I/O itself.
 */
export interface BrandKitRasterFile {
  /** Suggested file name, including extension. */
  filename: string
  /** Encoded bytes. */
  data: Uint8Array
  /** Encoding format. */
  format: 'png' | 'webp' | 'ico'
  /** Kit asset id the file was rendered from. */
  asset: string
}

/** Options for {@link rasteriseBrandKit}. */
export interface BrandKitRasterOptions {
  /** PNG favicon sizes rendered from the kit's icon tile. Defaults to `[16, 32, 48, 64]`. */
  sizes?: readonly number[]
  /** Render `favicon.ico`. Defaults to `true`. */
  ico?: boolean
  /** Sizes embedded in `favicon.ico`. Defaults to {@link FAVICON_SIZES}. */
  icoSizes?: readonly number[]
  /** Render a WebP for every SVG kit asset. Defaults to `false`. */
  webp?: boolean
  /** Longest edge of each WebP asset in pixels. Defaults to `512`. */
  webpSize?: number
  /** Edge length of `apple-touch-icon.png`. Defaults to {@link APPLE_TOUCH_SIZE}. */
  appleSize?: number
  /** Edge length of the maskable PNG. Defaults to {@link MASKABLE_SIZE}. */
  maskableSize?: number
  /** Optional background colour used to flatten transparent icon renders. */
  background?: string
}

/**
 * Rasterises the icon set of a brand kit: favicon PNGs, `favicon.ico`, `apple-touch-icon.png`,
 * a maskable PNG and optional WebP previews of every asset.
 *
 * This is the optional raster companion to {@link buildBrandKit}; it loads `sharp` dynamically and
 * returns encoded files without touching disk, so the MCP server and CLI can write the same set.
 *
 * @param kit - The built brand kit.
 * @param options - Sizes, formats and optional flattening background.
 * @returns Encoded raster files in deterministic order.
 * @throws {RasterSupportError} When `sharp` is not installed.
 */
export async function rasteriseBrandKit(
  kit: BrandKit,
  options: BrandKitRasterOptions = {}
): Promise<BrandKitRasterFile[]> {
  const findAsset = (id: string, fallback: string): BrandKit['assets'][number] | undefined =>
    kit.assets.find(asset => asset.id === id) ?? kit.assets.find(asset => asset.id === fallback)
  const tile = findAsset('icon-tile', 'icon-mark')
  if (tile === undefined) {
    throw new RangeError('the brand kit has no icon asset to rasterise')
  }
  const apple = findAsset('icon-apple', 'icon-tile') ?? tile
  const maskable = findAsset('icon-maskable', 'icon-tile') ?? tile
  const { background } = options
  const rasterOptions = <T extends Record<string, unknown>>(
    base: T
  ): T & { background?: string } => (background === undefined ? base : { ...base, background })
  const sizes = [...new Set(options.sizes ?? [16, 32, 48, 64])]
    .map(value => checkEdge(value, 'favicon size'))
    .toSorted((a, b) => a - b)
  const files: BrandKitRasterFile[] = []
  for (const edge of sizes) {
    const raster = await rasterise(tile.svg, rasterOptions({ size: edge }))
    files.push({
      filename: `favicon-${edge}.png`,
      data: raster.data,
      format: 'png',
      asset: tile.id,
    })
  }
  if (options.ico !== false) {
    const ico = await rasteriseIco(tile.svg, {
      sizes: options.icoSizes ?? FAVICON_SIZES,
      ...(background === undefined ? {} : { background }),
    })
    files.push({ filename: 'favicon.ico', data: ico.data, format: 'ico', asset: tile.id })
  }
  const appleSize = checkEdge(options.appleSize ?? APPLE_TOUCH_SIZE, 'apple icon size')
  const appleRaster = await rasterise(apple.svg, {
    size: appleSize,
    ...(background === undefined ? {} : { background }),
  })
  files.push({
    filename: 'apple-touch-icon.png',
    data: appleRaster.data,
    format: 'png',
    asset: apple.id,
  })
  const maskableSize = checkEdge(options.maskableSize ?? MASKABLE_SIZE, 'maskable icon size')
  const maskableRaster = await rasterise(maskable.svg, {
    size: maskableSize,
    ...(background === undefined ? {} : { background }),
  })
  files.push({
    filename: `maskable-icon-${maskableSize}.png`,
    data: maskableRaster.data,
    format: 'png',
    asset: maskable.id,
  })
  if (options.webp === true) {
    const longest = checkEdge(options.webpSize ?? 512, 'webp size')
    for (const asset of kit.assets) {
      const ratio = longest / Math.max(asset.width, asset.height, 1)
      const webp = await rasteriseWebp(asset.svg, {
        width: Math.max(1, Math.round(asset.width * ratio)),
        height: Math.max(1, Math.round(asset.height * ratio)),
        ...(background === undefined ? {} : { background }),
      })
      files.push({
        filename: `${asset.id}.webp`,
        data: webp.data,
        format: 'webp',
        asset: asset.id,
      })
    }
  }
  return files
}

/**
 * Renders the same artwork over several preview backgrounds and lays the tiles out as a sheet.
 *
 * @param result - A logo concept or SVG string.
 * @param options - Tile size, backgrounds to compare and output format.
 * @returns The preview sheet.
 * @throws {RasterSupportError} When `sharp` is not installed.
 */
export async function rasterisePreviewSheet(
  result: LogoResult | string,
  options: {
    size?: number
    backgrounds?: readonly (readonly [name: string, colour: string])[]
    format?: RasterFormat
    quality?: number
  } = {}
): Promise<ContactSheetResult & { backgrounds: { name: string; colour: string }[] }> {
  const svg = sourceSvg(result)
  const backgrounds =
    options.backgrounds ??
    ([
      ['light', '#FFFFFF'],
      ['dark', '#111318'],
    ] as const)
  const items: ContactSheetItem[] = backgrounds.map(([, colour]) => ({
    svg,
    background: colour,
  }))
  const sheet = await contactSheet(items, {
    columns: backgrounds.length,
    cellSize: options.size ?? 320,
    gap: 16,
    padding: 16,
    background: '#D9DCE3',
    format: options.format ?? 'png',
    quality: options.quality,
  })
  return {
    ...sheet,
    backgrounds: backgrounds.map(([name, colour]) => ({ name, colour })),
  }
}
