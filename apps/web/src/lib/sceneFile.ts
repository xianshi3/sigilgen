import { normaliseScene, type LogoScene } from '@sigilgen/scene'
import { desktopBridge } from './desktop'
import { downloadJson, fileStem } from './export'

/** The largest scene file the studio will read, in bytes. */
export const MAX_SCENE_FILE_BYTES = 1_000_000

/** Why a file could not be opened as a scene. */
export type SceneFileErrorCode = 'json' | 'shape' | 'size'

/**
 * A file that is not a readable scene.
 *
 * The code, rather than the message, is what the panel translates: the message is for a developer
 * reading a stack trace, and the reader gets a sentence in their own language.
 */
export class SceneFileError extends Error {
  readonly code: SceneFileErrorCode

  constructor(code: SceneFileErrorCode) {
    super(`scene file rejected: ${code}`)
    this.name = 'SceneFileError'
    this.code = code
  }
}

/**
 * Reads a scene document from text.
 *
 * A bare scene is what the studio and the MCP server write, but a wrapper with a `scene` key is
 * accepted too: it is the shape a document library would grow into, and refusing it would turn a
 * harmless extra field into a file the reader cannot open.
 *
 * @param text - File contents.
 * @returns A normalised scene.
 * @throws {SceneFileError} When the text is not JSON, or not a scene.
 */
export function parseSceneFile(text: string): LogoScene {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new SceneFileError('json')
  }
  const candidate =
    typeof parsed === 'object' && parsed !== null && 'scene' in parsed
      ? (parsed as { scene: unknown }).scene
      : parsed
  try {
    return normaliseScene(candidate)
  } catch {
    throw new SceneFileError('shape')
  }
}

/** The outcome of asking the desktop shell for a scene document. */
export type SceneOpenResult =
  | { status: 'opened'; scene: LogoScene }
  | { status: 'cancelled' }
  | { status: 'error'; code: SceneFileErrorCode }

/**
 * Reads a file the reader picked.
 *
 * The size check happens before `text()`: a multi-megabyte file is parsed on the main thread, and a
 * document the reader did not mean to open should be refused rather than frozen on.
 *
 * @param file - The picked file.
 * @returns A normalised scene.
 * @throws {SceneFileError} When the file is too large, or not a scene.
 */
export async function readSceneFile(file: File): Promise<LogoScene> {
  if (file.size > MAX_SCENE_FILE_BYTES) {
    throw new SceneFileError('size')
  }
  return parseSceneFile(await file.text())
}

/**
 * Opens and parses a scene through the desktop shell's native Open dialog.
 *
 * In a browser there is no native dialog, so the caller should keep using the file picker; this returns
 * `cancelled` when no bridge is present. A cancelled dialog is not an error, while a refused or
 * malformed document carries the same code the browser picker reports.
 *
 * @returns The opened scene, a cancellation, or the failure code.
 */
export async function openSceneDocument(): Promise<SceneOpenResult> {
  const bridge = desktopBridge()
  if (bridge === null) {
    return { status: 'cancelled' }
  }
  try {
    const result = await bridge.openDocument()
    if (!result.opened) {
      if (result.code !== undefined) {
        return { status: 'error', code: result.code }
      }
      return result.error === undefined
        ? { status: 'cancelled' }
        : { status: 'error', code: 'shape' }
    }
    return { status: 'opened', scene: parseSceneFile(result.contents ?? '') }
  } catch (error) {
    return {
      status: 'error',
      code: error instanceof SceneFileError ? error.code : 'shape',
    }
  }
}

/**
 * The file name a scene is saved under.
 *
 * @param title - The document title, or the brand name when it has none.
 * @returns A `.scene.json` file name with a platform-safe stem.
 */
export function sceneFileName(title: string): string {
  return `${fileStem(title)}.scene.json`
}

/**
 * The name a document is shown, listed and saved under.
 *
 * The file inspector and the File section both read the document through this, so the name on screen is
 * the name the file gets. The fallback is passed in rather than translated here, so the caller keeps
 * the language and this stays a pure function.
 *
 * @param scene - The document, if there is one.
 * @param untitled - The reader's word for a document with no name.
 * @returns A non-empty display title.
 */
export function sceneTitle(scene: LogoScene | null, untitled: string): string {
  return scene?.title?.trim() || untitled
}

/**
 * Writes a document as a `.scene.json` file.
 *
 * The desktop shell gets a native Save dialog through the bridge, because a download folder is not a
 * place a reader chooses. A browser has no such dialog, so the download is the file: where it lands is
 * the browser's own setting, and the recent list is the route back to it.
 *
 * @param scene - The document to write.
 * @param title - The name it is saved under.
 * @returns `true` when a file was written, `false` when the reader cancelled the dialog.
 */
export async function saveSceneDocument(scene: LogoScene, title: string): Promise<boolean> {
  const name = sceneFileName(title)
  const contents = `${JSON.stringify(scene, null, 2)}\n`
  const bridge = desktopBridge()
  if (bridge === null) {
    downloadJson(name, scene)
    return true
  }
  try {
    const result = await bridge.saveDocument(name, contents)
    return result.saved
  } catch {
    return false
  }
}
