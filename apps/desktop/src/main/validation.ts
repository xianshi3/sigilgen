/**
 * The small pure checks that guard the IPC boundary.
 *
 * They live apart from `ipc.ts` so they can be tested without Electron's runtime: importing Electron in
 * a plain Node process yields a path string, not an application.
 */

/** Windows device names that cannot be used as a file stem. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/** Largest scene document the save dialog will write, in bytes. */
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024

/**
 * Reduces a suggested file name to a safe leaf name, extension included.
 *
 * The save dialog normally protects the reader from a bad name, but the value still crosses IPC and a
 * path separator in it could change what the dialog opens with. Stripping directories, characters
 * Windows forbids and trailing dots is cheap insurance.
 *
 * @param value - The renderer's suggested name.
 * @returns A safe leaf name, or `null` when nothing usable remains.
 */
function leafName(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const leaf = value.trim().split(/[\\/]/).pop() ?? ''
  const cleaned = leaf
    .replace(/[<>:"|?*\p{Cc}]/gu, '-')
    .replace(/[. ]+$/g, '')
    .trim()
  if (cleaned === '' || cleaned === '.' || cleaned === '..') {
    return null
  }
  return cleaned
}

/**
 * Reduces a suggested file name to a safe `*.svg` leaf name.
 *
 * @param value - The renderer's suggested name.
 * @returns A safe `*.svg` name, or `null` when nothing usable remains.
 */
export function safeSvgName(value: unknown): string | null {
  const cleaned = leafName(value)
  if (cleaned === null) {
    return null
  }
  const stem = cleaned.replace(/\.svg$/i, '')
  if (WINDOWS_RESERVED.test(stem)) {
    return `${stem}-logo.svg`
  }
  return `${stem}.svg`
}

/**
 * Reduces a suggested file name to a safe `*.scene.json` leaf name.
 *
 * A stem Windows reserves cannot be written as a file, so it gains a suffix rather than losing the
 * extension: the document still opens as a scene, which is the point of the name.
 *
 * @param value - The renderer's suggested name.
 * @returns A safe `*.scene.json` name, or `null` when nothing usable remains.
 */
export function safeDocumentName(value: unknown): string | null {
  const cleaned = leafName(value)
  if (cleaned === null) {
    return null
  }
  const stem = cleaned.replace(/(\.scene)?\.json$/i, '')
  if (stem === '') {
    return null
  }
  if (WINDOWS_RESERVED.test(stem)) {
    return `${stem}-scene.scene.json`
  }
  return `${stem}.scene.json`
}

/**
 * Whether a string is a scene document the shell is willing to write.
 *
 * The renderer is the app's own code, but this boundary is written as if it were not: a JSON blob of
 * the wrong shape written under a `.scene.json` name would be a file the studio and the MCP server both
 * refuse to open, which is worse than a refused save.
 *
 * @param value - The renderer's document text.
 * @returns `true` for a scene-shaped JSON object within the size limit.
 */
export function isSceneDocument(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_DOCUMENT_BYTES) {
    return false
  }
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== 'object' || parsed === null) {
      return false
    }
    // A bare scene is what the studio writes; a wrapper carrying a `scene` key is accepted too, the
    // same shape `parseSceneFile` in the studio opens.
    const candidate =
      'scene' in parsed ? (parsed as { scene?: unknown }).scene : (parsed as unknown)
    if (typeof candidate !== 'object' || candidate === null) {
      return false
    }
    const scene = candidate as { version?: unknown; size?: unknown; elements?: unknown }
    return scene.version === 1 && typeof scene.size === 'number' && Array.isArray(scene.elements)
  } catch {
    return false
  }
}

/**
 * Whether a value is a URL the shell is allowed to open.
 *
 * @param value - Candidate URL.
 * @returns `true` for absolute http and https URLs.
 */
export function isExternalUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}
