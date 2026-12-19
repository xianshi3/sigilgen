import { download } from './export'

/** Default sizes embedded in a browser-exported favicon ICO. */
export const ICON_SIZES: readonly number[] = [16, 32, 48, 64]

/** One PNG entry in an ICO container. */
export interface IcoEntry {
  /** Square edge length in pixels. */
  size: number
  /** PNG bytes. */
  data: Uint8Array
}

/**
 * Builds an ICO container from PNG-encoded entries.
 *
 * Mirrors the library's `encodeIco` so the studio can export a favicon in the browser without the
 * Node-only optional `sharp` dependency. Entries are sorted by ascending size and written as PNG
 * payloads, which every current browser and Windows shell accepts.
 *
 * @param entries - PNG entries.
 * @returns ICO bytes and the sizes embedded.
 */
export function encodeIco(entries: readonly IcoEntry[]): { data: Uint8Array; sizes: number[] } {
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

/** Loads an SVG string into an image element with a temporary object URL. */
async function loadSvgImage(
  svg: string
): Promise<{ image: HTMLImageElement; release: () => void }> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const release = (): void => {
    URL.revokeObjectURL(url)
  }
  const image = new Image()
  image.decoding = 'async'
  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        image.removeEventListener('load', onLoad)
        image.removeEventListener('error', onError)
      }
      const onLoad = (): void => {
        cleanup()
        resolve()
      }
      const onError = (): void => {
        cleanup()
        reject(new Error('the browser could not load the SVG for export'))
      }
      image.addEventListener('load', onLoad)
      image.addEventListener('error', onError)
      image.src = url
    })
  } catch (error) {
    release()
    throw error
  }
  return { image, release }
}

/** Draws an already-loaded SVG image contain-fitted into a canvas rectangle. */
function drawContained(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number
): void {
  const scale = Math.min(width / Math.max(sourceWidth, 1), height / Math.max(sourceHeight, 1))
  const drawWidth = sourceWidth * scale
  const drawHeight = sourceHeight * scale
  context.drawImage(
    image,
    x + (width - drawWidth) / 2,
    y + (height - drawHeight) / 2,
    drawWidth,
    drawHeight
  )
}

/** Encodes a canvas as a Blob, rejecting when the browser returns none. */
async function canvasBlob(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/webp',
  quality: number
): Promise<Blob> {
  const encoded = await new Promise<Blob | null>(resolve => {
    canvas.toBlob(resolve, mime, quality)
  })
  if (encoded === null) {
    throw new Error('the browser could not encode the image')
  }
  return encoded
}

/** Draws an SVG into a canvas and encodes it with the requested MIME type. */
async function rasteriseSvg(
  svg: string,
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number,
  background: string | undefined,
  mime: 'image/png' | 'image/webp',
  quality: number
): Promise<Uint8Array> {
  const { image, release } = await loadSvgImage(svg)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) {
      throw new Error('a 2D canvas context is unavailable')
    }
    if (background !== undefined) {
      context.fillStyle = background
      context.fillRect(0, 0, width, height)
    }
    drawContained(context, image, 0, 0, width, height, sourceWidth, sourceHeight)
    const encoded = await canvasBlob(canvas, mime, quality)
    return new Uint8Array(await encoded.arrayBuffer())
  } finally {
    release()
  }
}

/** Wraps bytes in a Blob with a concrete ArrayBuffer, which DOM typings require. */
function bytesBlob(bytes: Uint8Array, type: string): Blob {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Blob([copy.buffer as ArrayBuffer], { type })
}

/** Options for browser-side SVG export. */
export interface BrowserExportOptions {
  /** Scene width in user units, used to preserve the aspect ratio. */
  sourceWidth: number
  /** Scene height in user units. */
  sourceHeight: number
  /** Opaque background colour; omitted for transparency. */
  background?: string
}

/**
 * Downloads a PNG rendered in the browser from a scene SVG.
 *
 * @param svg - The SVG document.
 * @param filename - Suggested file name.
 * @param width - Output width in pixels.
 * @param height - Output height in pixels.
 * @param options - Source dimensions and optional background.
 */
export async function exportScenePng(
  svg: string,
  filename: string,
  width: number,
  height: number,
  options: BrowserExportOptions
): Promise<void> {
  const bytes = await rasteriseSvg(
    svg,
    width,
    height,
    options.sourceWidth,
    options.sourceHeight,
    options.background,
    'image/png',
    1
  )
  download(filename, bytesBlob(bytes, 'image/png'))
}

/**
 * Downloads a WebP rendered in the browser from a scene SVG.
 *
 * @param svg - The SVG document.
 * @param filename - Suggested file name.
 * @param width - Output width in pixels.
 * @param height - Output height in pixels.
 * @param options - Source dimensions and optional background.
 */
export async function exportSceneWebp(
  svg: string,
  filename: string,
  width: number,
  height: number,
  options: BrowserExportOptions
): Promise<void> {
  const bytes = await rasteriseSvg(
    svg,
    width,
    height,
    options.sourceWidth,
    options.sourceHeight,
    options.background,
    'image/webp',
    0.92
  )
  download(filename, bytesBlob(bytes, 'image/webp'))
}

/**
 * Downloads a multi-size favicon ICO rendered in the browser from a scene SVG.
 *
 * @param svg - The SVG document.
 * @param filename - Suggested file name.
 * @param options - Source dimensions, optional background and icon sizes.
 */
export async function exportSceneIco(
  svg: string,
  filename: string,
  options: BrowserExportOptions & { sizes?: readonly number[] }
): Promise<void> {
  const sizes = options.sizes ?? ICON_SIZES
  const entries: IcoEntry[] = []
  for (const size of sizes) {
    const data = await rasteriseSvg(
      svg,
      size,
      size,
      options.sourceWidth,
      options.sourceHeight,
      options.background,
      'image/png',
      1
    )
    entries.push({ size, data })
  }
  const ico = encodeIco(entries)
  download(filename, bytesBlob(ico.data, 'image/x-icon'))
}

/**
 * Downloads a browser-rendered icon set for a scene: favicon PNGs, an apple touch icon, a 192px
 * icon, a 512px maskable icon, `favicon.ico` and a WebP icon.
 *
 * @param svg - The SVG document.
 * @param stem - File name stem, usually the scene title.
 * @param options - Source dimensions and optional background.
 */
export async function exportSceneIconSet(
  svg: string,
  stem: string,
  options: BrowserExportOptions
): Promise<void> {
  const png = async (size: number, filename: string): Promise<void> => {
    const bytes = await rasteriseSvg(
      svg,
      size,
      size,
      options.sourceWidth,
      options.sourceHeight,
      options.background,
      'image/png',
      1
    )
    download(filename, bytesBlob(bytes, 'image/png'))
  }
  for (const size of [16, 32, 48, 64]) {
    await png(size, `${stem}-favicon-${size}.png`)
  }
  await png(180, `${stem}-apple-touch-icon.png`)
  await png(192, `${stem}-icon-192.png`)
  await png(512, `${stem}-maskable-icon-512.png`)
  const webp = await rasteriseSvg(
    svg,
    512,
    512,
    options.sourceWidth,
    options.sourceHeight,
    options.background,
    'image/webp',
    0.92
  )
  download(`${stem}-icon.webp`, bytesBlob(webp, 'image/webp'))
  const entries: IcoEntry[] = []
  for (const size of ICON_SIZES) {
    const data = await rasteriseSvg(
      svg,
      size,
      size,
      options.sourceWidth,
      options.sourceHeight,
      options.background,
      'image/png',
      1
    )
    entries.push({ size, data })
  }
  download(`${stem}.ico`, bytesBlob(encodeIco(entries).data, 'image/x-icon'))
}

/**
 * Downloads a light/dark preview sheet for a scene, laid out side by side on one PNG.
 *
 * @param svg - The SVG document.
 * @param filename - Suggested file name.
 * @param options - Source dimensions and optional output cell size.
 */
export async function exportScenePreviewSheet(
  svg: string,
  filename: string,
  options: BrowserExportOptions & { cellSize?: number } = {
    sourceWidth: 512,
    sourceHeight: 512,
  }
): Promise<void> {
  const cell = options.cellSize ?? 320
  const gap = 16
  const padding = 16
  const width = padding * 2 + cell * 2 + gap
  const height = padding * 2 + cell
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context === null) {
    throw new Error('a 2D canvas context is unavailable')
  }
  context.fillStyle = '#D9DCE3'
  context.fillRect(0, 0, width, height)
  const { image, release } = await loadSvgImage(svg)
  try {
    for (const [index, background] of ['#FFFFFF', '#111318'].entries()) {
      const left = padding + index * (cell + gap)
      context.fillStyle = background
      context.fillRect(left, padding, cell, cell)
      drawContained(
        context,
        image,
        left,
        padding,
        cell,
        cell,
        options.sourceWidth,
        options.sourceHeight
      )
    }
  } finally {
    release()
  }
  const encoded = await canvasBlob(canvas, 'image/png', 1)
  download(filename, bytesBlob(new Uint8Array(await encoded.arrayBuffer()), 'image/png'))
}
