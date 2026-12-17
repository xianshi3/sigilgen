import { normaliseScene, type LogoScene } from '@sigilgen/scene'

/** How many recent documents the studio keeps. */
export const RECENT_LIMIT = 5

/** Where the recent list lives, separate from the autosaved draft. */
export const RECENT_STORAGE_KEY = 'sigilgen.recent.v1'

/** One document the reader opened or saved, kept so it can be reopened without the file. */
export interface RecentFile {
  /** Document title, or `Untitled` when it has none. */
  title: string
  /** When it was last opened or saved, as an ISO timestamp. */
  savedAt: string
  /** The document itself. A recent entry is a snapshot, not a live link to a file. */
  scene: LogoScene
}

/**
 * The browser's storage, when it can be reached.
 *
 * Private modes and storage-blocked contexts throw on access rather than returning `null`, so every
 * read and write goes through this guard: a recent list that cannot be stored must not stop the
 * studio opening.
 *
 * @returns Local storage, or `null`.
 */
function defaultStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Validates one stored entry.
 *
 * The list is reader-writable storage: an older build, a hand edit or a removed palette can all be in
 * there. A malformed entry is dropped rather than allowed to break the panel on open.
 *
 * @param value - A candidate entry.
 * @returns The entry, or `null` when it is not a scene.
 */
function readEntry(value: unknown): RecentFile | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const entry = value as { title?: unknown; savedAt?: unknown; scene?: unknown }
  if (typeof entry.title !== 'string' || typeof entry.savedAt !== 'string') {
    return null
  }
  try {
    return { title: entry.title, savedAt: entry.savedAt, scene: normaliseScene(entry.scene) }
  } catch {
    return null
  }
}

/**
 * Loads the recent list.
 *
 * @param store - Storage to read, defaulting to local storage.
 * @returns The entries, newest first, with anything unreadable removed.
 */
export function loadRecentFiles(store: Storage | null = defaultStorage()): RecentFile[] {
  if (store === null) {
    return []
  }
  try {
    const raw = store.getItem(RECENT_STORAGE_KEY)
    if (raw === null) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed
      .map(entry => readEntry(entry))
      .filter((entry): entry is RecentFile => entry !== null)
      .slice(0, RECENT_LIMIT)
  } catch {
    return []
  }
}

/**
 * Writes the recent list.
 *
 * A quota error is swallowed: the draft is still autosaved, and the recent list is a convenience, not
 * the reader's work.
 *
 * @param store - Storage to write.
 * @param entries - The list to keep.
 */
function writeRecentFiles(store: Storage | null, entries: RecentFile[]): void {
  if (store === null) {
    return
  }
  try {
    store.setItem(RECENT_STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // Storage is full or blocked; the document itself is unaffected.
  }
}

/**
 * Moves a document to the front of the recent list.
 *
 * Entries are identified by title, because that is the name the reader gave the document and the one
 * they will look for. Saving the same document twice updates its entry instead of filling the list
 * with copies of itself.
 *
 * The title is passed rather than read from the scene: a document with no name is saved under the
 * brand name, and the recent list has to show the same name the file got.
 *
 * @param scene - The document to remember.
 * @param title - The name the document was saved under.
 * @param savedAt - When it was saved, defaulting to now.
 * @param store - Storage to write, defaulting to local storage.
 * @returns The new list.
 */
export function rememberRecentFile(
  scene: LogoScene,
  title: string = scene.title?.trim() || 'Untitled',
  savedAt: string = new Date().toISOString(),
  store: Storage | null = defaultStorage()
): RecentFile[] {
  const entry: RecentFile = { title, savedAt, scene }
  const next = [entry, ...loadRecentFiles(store).filter(item => item.title !== title)].slice(
    0,
    RECENT_LIMIT
  )
  writeRecentFiles(store, next)
  return next
}

/**
 * Removes one entry from the recent list.
 *
 * @param title - The document title to forget.
 * @param store - Storage to write, defaulting to local storage.
 * @returns The new list.
 */
export function forgetRecentFile(
  title: string,
  store: Storage | null = defaultStorage()
): RecentFile[] {
  const next = loadRecentFiles(store).filter(entry => entry.title !== title)
  writeRecentFiles(store, next)
  return next
}
