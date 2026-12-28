import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ENGINE_NAMES, type DesignDimension, type LogoResult } from '@sigilgen/types'
import {
  duplicateSceneElement,
  normaliseScene,
  sceneFromLogo,
  type LogoScene,
  type SceneElement,
} from '@sigilgen/scene'
import type { StudioConfig } from '../lib/generate'
import { MAX_DIRECTIONS, type DirectionDraft } from '../lib/directions'
import type { SceneFileErrorCode } from '../lib/sceneFile'
import { emptyEdit, type PartEdit } from '../lib/svgParts'
import {
  applyScenePatch,
  arrangeScene,
  blankScene,
  duplicateSceneElementIn,
  findSceneElement,
  groupSceneElements,
  mapSceneElements,
  moveSceneElementIn,
  nextSceneElementId,
  removeSceneElementIn,
  resizeScene,
  translateSceneElements,
  ungroupSceneElement,
  type ArrangeCommand,
  type SceneElementPatch,
  type SceneTool,
} from '../lib/sceneEdit'
import { NARROW_QUERY } from '../lib/layout'
import { contrastRatio } from '../lib/contrast'
import {
  forgetRecentFile,
  loadRecentFiles,
  rememberRecentFile,
  type RecentFile,
} from '../lib/recentFiles'
import { ALL_PALETTES, ALL_FONTS, ALL_ICONS } from '../lib/resources'

/** The two workspaces: the deterministic generator, or a freeform scene. */
export type StudioMode = 'generate' | 'draw'

/** How the stage is backed, so a mark can be judged against light and dark grounds. */
export type Backdrop = 'light' | 'dark' | 'board'

/**
 * Whether a palette's page is the dark one.
 *
 * `background: null` means the palette was drawn for a light page — the convention the brain documents.
 * An explicit background is judged by which end of the scale it sits closer to, using the same contrast
 * maths the readability notice uses, so the two cannot disagree about which sheet a palette is for.
 *
 * @param background - The palette's own background, or `null`.
 * @returns Whether that paper is the dark one.
 */
export function paperIsDark(background: string | null): boolean {
  if (background === null) {
    return false
  }
  const onWhite = contrastRatio(background, '#ffffff') ?? 0
  const onBlack = contrastRatio(background, '#000000') ?? 0
  // A dark colour contrasts strongly against white, so the white comparison winning means the paper is
  // dark. The first version had this the other way round, which put every pale palette on the dark sheet.
  return onWhite > onBlack
}

/**
 * Edits to one concept's parts, keyed by the concept's seed fingerprint.
 *
 * The seed is the key rather than the concept's index because the index is positional and shifts when
 * the variation count changes, while the fingerprint identifies the same mark wherever it appears. An
 * absent key means the concept is untouched, so an unedited concept exports byte-identically to the
 * generator.
 */
export type ConceptEdits = Record<string, PartEdit[]>

/**
 * One step of the edit history: the complete document as it was before a gesture.
 *
 * The whole edits map and the whole scene are stored rather than a single delta, because a gesture can
 * touch either workspace and undo has to restore both. Storing references makes undo a swap and change
 * detection a reference comparison; every action replaces the object it changes.
 *
 * Deliberately not the selection: which part or element is highlighted is not an edit, and undoing one
 * should not move the reader's attention anywhere.
 */
interface HistoryEntry {
  edits: ConceptEdits
  scene: LogoScene | null
}

/**
 * What the option controls show as selected.
 *
 * The generator's contract is absence — an unpinned dimension is simply not in `preferences` — but a
 * control needs something to mark as chosen, so `'random'` is the value the reader selects to clear a
 * pin. The store turns it back into absence rather than storing it.
 */
export type PinnedValue = 'random' | string

/** Light, dark, or whatever the system says. */
export type ThemePreference = 'light' | 'dark' | 'auto'

/** Either scale to the available space, or a fixed multiple of the generated pixel size. */
export type Zoom = 'fit' | number

/** Range the zoom buttons step through. */
const ZOOM_MIN = 0.25
const ZOOM_MAX = 4

/**
 * The most history entries the studio keeps.
 *
 * Undo is one snapshot of the whole edits map per gesture, and a long session makes hundreds of them.
 * Kept at 50: deep enough that the reader never runs out of "how far back can I go", small enough that
 * the store never carries a meaningful amount of memory, and short enough that a scroll through `past`
 * stays bounded.
 */
const HISTORY_LIMIT = 50

/** Whether two edits maps hold the same thing, part for part. */
function sameEdits(a: ConceptEdits, b: ConceptEdits): boolean {
  const aKeys = Object.keys(a)
  if (aKeys.length !== Object.keys(b).length) {
    return false
  }
  for (const key of aKeys) {
    const aParts = a[key]
    const bParts = b[key]
    if (aParts === undefined || bParts === undefined) {
      return false
    }
    if (aParts.length !== bParts.length) {
      return false
    }
    for (let index = 0; index < aParts.length; index++) {
      const aPart = aParts[index]
      const bPart = bParts[index]
      if (aPart === undefined || bPart === undefined || aPart === null || bPart === null) {
        if (aPart !== bPart) {
          return false
        }
        continue
      }
      if (
        aPart.dx !== bPart.dx ||
        aPart.dy !== bPart.dy ||
        aPart.rotate !== bPart.rotate ||
        aPart.scale !== bPart.scale ||
        aPart.fill !== bPart.fill ||
        aPart.hidden !== bPart.hidden
      ) {
        return false
      }
    }
  }
  return true
}

/**
 * Whether a value from storage is a complete part edit.
 *
 * Persisted state is untrusted: a hand-edited file, an older build or a sparse array that JSON turned
 * into `null` holes can all reach this point. A malformed entry becomes the identity edit rather than
 * producing a white screen on the next render.
 *
 * @param value - A candidate entry.
 * @returns `true` when every field has the right shape.
 */
function isPartEdit(value: unknown): value is PartEdit {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const edit = value as Partial<PartEdit>
  return (
    typeof edit.dx === 'number' &&
    Number.isFinite(edit.dx) &&
    typeof edit.dy === 'number' &&
    Number.isFinite(edit.dy) &&
    typeof edit.rotate === 'number' &&
    Number.isFinite(edit.rotate) &&
    typeof edit.scale === 'number' &&
    Number.isFinite(edit.scale) &&
    (edit.fill === null || typeof edit.fill === 'string') &&
    typeof edit.hidden === 'boolean'
  )
}

/**
 * Whether an edit changes nothing.
 *
 * @param edit - The edit to test.
 * @returns `true` for the identity edit.
 */
function isNoopEdit(edit: PartEdit): boolean {
  return (
    edit.dx === 0 &&
    edit.dy === 0 &&
    edit.rotate === 0 &&
    edit.scale === 1 &&
    edit.fill === null &&
    !edit.hidden
  )
}

/**
 * Repairs the persisted edits map.
 *
 * `updatePart` used to write into a sparse array when a part other than the first was edited. JSON
 * serialised the holes as `null`, and the next launch crashed reading `dx` from one. A null or malformed
 * entry is now the identity edit, and trailing no-op entries are removed so a concept that was never
 * really edited still exports byte-identically to the generator.
 *
 * @param value - The persisted edits value, of unknown shape.
 * @returns A dense edits map with valid entries.
 */
function sanitiseEdits(value: unknown): ConceptEdits {
  if (typeof value !== 'object' || value === null) {
    return {}
  }
  const out: ConceptEdits = {}
  for (const [seed, entries] of Object.entries(value)) {
    if (!Array.isArray(entries)) {
      continue
    }
    const cleaned = entries.map(entry => (isPartEdit(entry) ? entry : emptyEdit()))
    for (;;) {
      const last = cleaned.at(-1)
      if (last === undefined || !isNoopEdit(last)) {
        break
      }
      cleaned.pop()
    }
    if (cleaned.length > 0) {
      out[seed] = cleaned
    }
  }
  return out
}

/**
 * Repairs a persisted scene.
 *
 * A drawing is reader work and should survive a reload, but a hand-edited document, an older schema or
 * a colour role whose palette is gone must not stop the app opening. An invalid scene becomes absence;
 * the draw workspace then offers a blank canvas instead of a broken one.
 *
 * @param value - The persisted scene value, of unknown shape.
 * @returns A normalised scene, or `null`.
 */
function sanitiseScene(value: unknown): LogoScene | null {
  if (value === null || value === undefined) {
    return null
  }
  try {
    return normaliseScene(value)
  } catch {
    return null
  }
}

/**
 * Repairs persisted direction drafts.
 *
 * A hand-edited draft list, or one written by an older build, must not crash the first render or send
 * malformed rows to the library. Invalid ids are dropped, duplicate ids are dropped, and the list is
 * capped at the library's per-call limit.
 *
 * @param value - The persisted drafts value, of unknown shape.
 * @returns A clean, bounded list of drafts.
 */
function sanitiseDirections(value: unknown): DirectionDraft[] {
  if (!Array.isArray(value)) {
    return []
  }
  const out: DirectionDraft[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) {
      continue
    }
    const raw = entry as Partial<DirectionDraft>
    if (
      typeof raw.id !== 'string' ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw.id) ||
      seen.has(raw.id)
    ) {
      continue
    }
    seen.add(raw.id)
    out.push({
      id: raw.id,
      title: typeof raw.title === 'string' ? raw.title : '',
      meaning: typeof raw.meaning === 'string' ? raw.meaning : '',
      ...(typeof raw.engine === 'string' && ENGINE_NAMES.includes(raw.engine)
        ? { engine: raw.engine }
        : {}),
      ...(ALL_PALETTES.some(item => item.id === raw.palette) ? { palette: raw.palette } : {}),
      ...(ALL_FONTS.some(item => item.id === raw.font) ? { font: raw.font } : {}),
      ...(ALL_ICONS.some(item => item.key === raw.icon) ? { icon: raw.icon } : {}),
      ...(typeof raw.variations === 'number' &&
      Number.isInteger(raw.variations) &&
      raw.variations >= 1 &&
      raw.variations <= 6
        ? { variations: raw.variations }
        : {}),
    })
    if (out.length === MAX_DIRECTIONS) {
      break
    }
  }
  return out
}

/**
 * Picks the next free direction id from the existing list.
 *
 * @param directions - Drafts already in the list.
 * @returns A kebab-case id that is not in use.
 */
function nextDirectionId(directions: readonly DirectionDraft[]): string {
  let highest = 0
  for (const direction of directions) {
    const match = /^direction-(\d+)$/.exec(direction.id)
    if (match !== null) {
      highest = Math.max(highest, Number(match[1]))
    }
  }
  return `direction-${highest + 1}`
}

export interface StudioState extends StudioConfig {
  activeConcept: number
  backdrop: Backdrop
  theme: ThemePreference
  zoom: Zoom
  leftPanelOpen: boolean
  rightPanelOpen: boolean

  /** The brand directions drafted for algorithmic exploration. */
  directions: DirectionDraft[]
  /** Whether the Generate workspace is exploring {@link directions} instead of a single request. */
  directionsMode: boolean

  /**
   * Whether the stage is in edit mode.
   *
   * Off by default, because the stage's job is to show the mark the generator made and anything that
   * makes it look editable undermines that. Turning it on is a deliberate act, and it is what makes the
   * paths selectable and draggable.
   */
  editMode: boolean
  /**
   * Whether a drag snaps to the sheet's centre and to the other parts' edges and centres.
   *
   * A preference rather than a transient mode: readers either want the mark aligned or they want to
   * place it freely, and the answer tends to stay the same from one session to the next.
   */
  snap: boolean
  edits: ConceptEdits
  selectedPart: number | null
  past: HistoryEntry[]
  future: HistoryEntry[]

  /** Which workspace is on screen. */
  mode: StudioMode
  /** The freeform drawing document, or `null` before one is created. */
  scene: LogoScene | null
  /** The selected scene element's id, or `null`. */
  sceneSelection: string | null
  /** The last scene file the reader tried to open failed for this reason, or `null`. */
  sceneFileError: SceneFileErrorCode | null
  /** All selected scene element ids, including group children; `sceneSelection` is the primary. */
  sceneSelectionIds: string[]
  /** The shape tool armed for the next canvas click. */
  sceneTool: SceneTool
  /**
   * The documents the reader opened or saved, newest first.
   *
   * It lives in the store because more than one surface saves: the panel's own button, the Cmd/Ctrl+S
   * chord and the shell's File menu. Each of them has to leave the same list on screen, and a list
   * held inside one component could not be updated by the other two.
   */
  recentFiles: RecentFile[]

  setField: <K extends keyof StudioConfig>(key: K, value: StudioConfig[K]) => void
  /** Appends a blank direction draft, up to {@link MAX_DIRECTIONS}. */
  addDirection: () => void
  /** Updates the text or design controls of one draft. */
  updateDirection: (id: string, patch: Partial<Omit<DirectionDraft, 'id'>>) => void
  /** Removes one direction draft. */
  removeDirection: (id: string) => void
  /** Turns direction exploration on or off for the Generate workspace. */
  setDirectionsMode: (on: boolean) => void
  setActiveConcept: (index: number) => void
  setBackdrop: (backdrop: Backdrop) => void
  setTheme: (theme: ThemePreference) => void
  setZoom: (zoom: Zoom) => void
  zoomBy: (delta: number) => void
  toggleLeftPanel: () => void
  toggleRightPanel: () => void
  /**
   * Sets a panel's open state outright.
   *
   * Toggling alone is not enough: a narrow viewport has to close *both* panels at once when the layout
   * changes, and a toggle cannot express "close" for a panel that might already be closed.
   */
  setLeftPanelOpen: (open: boolean) => void
  setRightPanelOpen: (open: boolean) => void
  /** Pins a dimension, or releases it back to the seed. */
  setPreference: (dimension: DesignDimension, value: PinnedValue) => void
  reroll: () => void

  setEditMode: (on: boolean) => void
  setSnap: (on: boolean) => void
  selectPart: (index: number | null) => void
  /**
   * Snapshots the current edits so the next change can be undone.
   *
   * Called once at the start of a gesture — a pointer-down on the stage, a pointer-down on a slider, a
   * button press — and never per pointer-move. A drag sends dozens of patches, and recording each one
   * would make undo step back a pixel at a time.
   */
  beginEdit: () => void
  /**
   * Applies a patch to one part of one concept.
   *
   * The patch is merged into the existing edit rather than replacing it, so a drag can send many small
   * patches without each one discarding the last. Does not touch history; see {@link beginEdit}.
   */
  updatePart: (conceptSeed: string, index: number, patch: Partial<PartEdit>) => void
  undo: () => void
  redo: () => void
  /** Discards every edit to one concept, returning it to the generator's output. */
  resetEdits: (conceptSeed: string) => void

  setMode: (mode: StudioMode) => void
  /** Starts a blank scene, or replaces the current one. */
  createScene: (paletteId: string) => void
  /** Replaces the current scene with a generated concept, converted to editable paths. */
  importScene: (logo: LogoResult, title: string) => void
  /**
   * Opens a document read from a file.
   *
   * A file is an edit like any other: the open document is snapshotted first, so undo returns to it.
   * The reader who opened the wrong file has a way back that does not involve finding the old one.
   */
  openScene: (scene: LogoScene) => void
  /** Selects the palette roles resolve against. */
  setScenePalette: (paletteId: string) => void
  /** Sets the scene background, or clears it. */
  setSceneBackground: (value: string | null) => void
  /** Sets the square canvas size in user units, or the longest edge of a rectangular canvas. */
  setSceneSize: (size: number) => void
  /** Sets an explicit rectangular canvas width and height without rescaling. */
  setSceneDimensions: (width: number, height: number) => void
  /** Sets the default typeface for new text. */
  setSceneFont: (fontId: string) => void
  /** Sets the document title, used for file names. */
  setSceneTitle: (title: string) => void
  setSceneTool: (tool: SceneTool) => void
  /** Records why a scene file could not be opened, or clears it with `null`. */
  setSceneFileError: (error: SceneFileErrorCode | null) => void
  selectSceneElement: (id: string | null, additive?: boolean) => void
  addSceneElement: (element: SceneElement) => void
  /** Patches one element without touching history; wrap a gesture in {@link beginEdit}. */
  updateSceneElement: (id: string, patch: SceneElementPatch) => void
  /** Applies absolute translations to several elements without touching history. */
  moveSceneElements: (translations: Readonly<Record<string, [number, number]>>) => void
  removeSceneElement: (id: string) => void
  duplicateSceneElementById: (id: string) => void
  /** Moves an element one step through the paint order; `1` is towards the front. */
  moveSceneElement: (id: string, direction: -1 | 1) => void
  /** Aligns or distributes the selected elements (or all visible ones when none are selected). */
  arrangeSceneElements: (command: ArrangeCommand) => void
  /** Wraps the selected top-level elements in a group as one undoable edit. */
  groupSelectedSceneElements: () => void
  /** Replaces a plain group with its children as one undoable edit. */
  ungroupSceneElementById: (id: string) => void
  /** Puts a saved or opened document at the front of the recent list and stores it. */
  rememberRecent: (scene: LogoScene, title: string) => void
  /** Drops one document from the recent list and from storage. */
  forgetRecent: (title: string) => void
}

/**
 * Whether the panels should be open before the reader has touched anything.
 *
 * Open on a wide viewport, closed on a narrow one, and the reason is the first paint. The panels are
 * fixed-width columns beside the stage when there is room, and fixed-width *drawers over* it when there
 * is not — so a store that defaulted to open painted two drawers across the mark on a phone and then let
 * the layout effect animate them away, and every load began with a flash of the thing it had just
 * closed. Nothing downstream can prevent that: the effect that corrects it runs after the browser has
 * already painted.
 *
 * Reading the viewport here, at store creation, is the only point where the answer is available before
 * anything is rendered. It is also the honest place for it — "should the panels be open" is a question
 * about the environment the app was started in, and the viewport is part of that.
 *
 * @returns `false` when the viewport is too narrow for the panels to sit beside the stage.
 */
export function panelsOpenByDefault(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    // No viewport to ask — server rendering, or a test environment without the API. Open, because that
    // is the layout the design was drawn for.
    return true
  }
  return !window.matchMedia(NARROW_QUERY).matches
}

/** Panel state at startup, before anything is drawn. */
const INITIAL_PANELS_OPEN = panelsOpenByDefault()

/**
 * Starting point.
 *
 * The brief is pre-filled with keywords rather than the name so that a first-time visitor sees a real
 * logo within a second of loading, instead of an empty stage they have to guess at.
 */
const INITIAL: StudioConfig = {
  name: 'Acme',
  keywords: 'tech, minimal',
  brief: '',
  engine: 'auto',
  // Empty rather than a named id: the whole point of the mood rules is that they pick well, and a
  // reader who has expressed nothing should see that rather than the studio's taste.
  palette: '',
  font: '',
  icon: '',
  size: 512,
  variations: 3,
  background: false,
  seed: 0,
  // Nothing pinned to begin with, so the first thing a reader sees is the seeded variation the
  // generator is actually good at rather than a half-made decision.
  preferences: {},
}

/** Fields worth surviving a reload: the design itself, plus the two viewing preferences. */
type PersistedStudio = Pick<
  StudioState,
  | 'name'
  | 'keywords'
  | 'brief'
  | 'engine'
  | 'palette'
  | 'font'
  | 'icon'
  | 'size'
  | 'variations'
  | 'background'
  | 'seed'
  | 'theme'
  | 'backdrop'
  | 'preferences'
  | 'edits'
  | 'snap'
  | 'mode'
  | 'scene'
  | 'directions'
  | 'directionsMode'
>

/**
 * What gets written to storage.
 *
 * Everything here is either the reader's work or their stated preference. Transient interface state —
 * which panel is open, which concept is selected, the zoom — is deliberately left out so the app always
 * opens the way it is meant to be used rather than the way it happened to be left.
 */
function persisted(state: StudioState): PersistedStudio {
  return {
    name: state.name,
    keywords: state.keywords,
    brief: state.brief,
    engine: state.engine,
    palette: state.palette,
    font: state.font,
    icon: state.icon,
    size: state.size,
    variations: state.variations,
    background: state.background,
    seed: state.seed,
    theme: state.theme,
    backdrop: state.backdrop,
    preferences: state.preferences,
    // The reader's edits are their work, so they survive a reload like the design does. The undo
    // history is deliberately left out: it is transient, and restoring it would put the app back mid-gesture.
    edits: state.edits,
    // Snapping is a working preference, not transient interface state: a reader who turned it off did so
    // because it fought their placement, and turning it back on every launch would make them repeat it.
    snap: state.snap,
    // A drawing is the reader's work, and the workspace they left it in is part of returning to it.
    mode: state.mode,
    scene: state.scene,
    // Meaning hypotheses are the reader's own wording, so they survive a reload like the brand name.
    directions: state.directions,
    directionsMode: state.directionsMode,
  }
}

export const useStudio = create<StudioState>()(
  persist(
    (set, get) => ({
      ...INITIAL,

      activeConcept: 0,
      backdrop: 'light',
      theme: 'auto',
      zoom: 'fit',
      leftPanelOpen: INITIAL_PANELS_OPEN,
      rightPanelOpen: INITIAL_PANELS_OPEN,
      directions: [],
      directionsMode: false,

      editMode: false,
      snap: true,
      edits: {},
      selectedPart: null,
      past: [],
      future: [],

      mode: 'generate',
      scene: null,
      sceneSelection: null,
      sceneSelectionIds: [],
      sceneTool: 'select',
      sceneFileError: null,
      recentFiles: loadRecentFiles(),

      setField: (key, value) => {
        set({ [key]: value } as Partial<StudioState>)
        // A palette is drawn for a page of its own, and both fields persist. Pinning one while looking at
        // the other sheet left the mark invisible on a ground it was never designed for — and it came back
        // that way on every reload, with the readability notice as the only clue. Moving the backdrop to
        // the palette's own paper removes the combination instead of warning about it forever.
        if (key === 'palette' && typeof value === 'string') {
          const palette = ALL_PALETTES.find(entry => entry.id === value)
          if (palette !== undefined) {
            const dark = paperIsDark(palette.background)
            const { backdrop } = get()
            if (dark && backdrop !== 'dark') {
              set({ backdrop: 'dark' })
            } else if (!dark && backdrop === 'dark') {
              set({ backdrop: 'light' })
            }
          }
        }
      },

      addDirection: () =>
        set(state =>
          state.directions.length >= MAX_DIRECTIONS
            ? state
            : {
                directions: [
                  ...state.directions,
                  { id: nextDirectionId(state.directions), title: '', meaning: '' },
                ],
              }
        ),

      updateDirection: (id, patch) =>
        set(state => ({
          directions: state.directions.map(direction =>
            direction.id === id ? { ...direction, ...patch } : direction
          ),
        })),

      removeDirection: id =>
        set(state => ({
          directions: state.directions.filter(direction => direction.id !== id),
        })),

      setDirectionsMode: on => set({ directionsMode: on }),

      setActiveConcept: index => set({ activeConcept: index }),

      setBackdrop: backdrop => set({ backdrop }),

      setTheme: theme => set({ theme }),

      setZoom: zoom => set({ zoom }),

      // Stepping away from "fit" starts from actual size, which is the only value a reader can reason
      // about; scaling the invisible fit result would produce steps that mean nothing.
      zoomBy: delta =>
        set(state => {
          const current = state.zoom === 'fit' ? 1 : state.zoom
          const next = Math.min(
            ZOOM_MAX,
            Math.max(ZOOM_MIN, Math.round((current + delta) * 100) / 100)
          )
          return { zoom: next }
        }),

      toggleLeftPanel: () => set(state => ({ leftPanelOpen: !state.leftPanelOpen })),

      toggleRightPanel: () => set(state => ({ rightPanelOpen: !state.rightPanelOpen })),

      setLeftPanelOpen: leftPanelOpen => set({ leftPanelOpen }),

      setRightPanelOpen: rightPanelOpen => set({ rightPanelOpen }),

      // 'random' is dropped rather than stored, so the generator keeps seeing an absent preference and
      // a released dimension is indistinguishable from one that was never touched.
      setPreference: (dimension, value) =>
        set(state => {
          const next = { ...state.preferences }
          if (value === 'random') {
            delete next[dimension]
          } else {
            next[dimension] = value
          }
          return { preferences: next }
        }),

      // The seed is an input to the hash rather than a counter, so bumping it lands somewhere unrelated
      // each time: every press is a genuinely different set of concepts, never the same reshuffle.
      reroll: () =>
        set(state => ({
          seed: state.seed + 1,
          activeConcept: 0,
        })),

      // --- Part editing -------------------------------------------------------------------------
      //
      // Edits are keyed by the concept's seed fingerprint and stored as one entry per part, so an
      // unedited concept has no entry at all and exports byte-identically to the generator.

      setEditMode: on =>
        set(state => ({
          editMode: on,
          // Leaving edit mode drops the selection, because a highlight on a part that can no longer be
          // edited reads as a promise the interface is not keeping.
          selectedPart: on ? state.selectedPart : null,
        })),

      setSnap: on => set({ snap: on }),

      selectPart: index => set({ selectedPart: index }),

      beginEdit: () =>
        set(state => {
          // Nothing has changed since the last snapshot: pushing another would hand the reader an undo
          // step that reverts nothing, and an empty click is not a gesture.
          const top = state.past.at(-1)
          if (top !== undefined && sameEdits(top.edits, state.edits) && top.scene === state.scene) {
            return state
          }
          return {
            past: [...state.past, { edits: state.edits, scene: state.scene }].slice(-HISTORY_LIMIT),
            // Any new gesture invalidates the redo branch: the reader has gone somewhere the stored
            // future no longer describes.
            future: [],
          }
        }),

      updatePart: (conceptSeed, index, patch) =>
        set(state => {
          const conceptEdits = state.edits[conceptSeed] ?? []
          const updated = Array.from(
            { length: Math.max(conceptEdits.length, index + 1) },
            (_, part) => conceptEdits[part] ?? emptyEdit()
          )
          updated[index] = { ...(updated[index] as PartEdit), ...patch }
          return { edits: { ...state.edits, [conceptSeed]: updated } }
        }),

      undo: () =>
        set(state => {
          const previous = state.past.at(-1)
          if (previous === undefined) {
            return state
          }
          return {
            edits: previous.edits,
            scene: previous.scene,
            past: state.past.slice(0, -1),
            future: [...state.future, { edits: state.edits, scene: state.scene }].slice(
              -HISTORY_LIMIT
            ),
          }
        }),

      redo: () =>
        set(state => {
          const next = state.future.at(-1)
          if (next === undefined) {
            return state
          }
          return {
            edits: next.edits,
            scene: next.scene,
            future: state.future.slice(0, -1),
            past: [...state.past, { edits: state.edits, scene: state.scene }].slice(-HISTORY_LIMIT),
          }
        }),

      resetEdits: conceptSeed =>
        set(state => {
          const next = { ...state.edits }
          delete next[conceptSeed]
          return {
            edits: next,
            selectedPart: null,
            past: [...state.past, { edits: state.edits, scene: state.scene }].slice(-HISTORY_LIMIT),
            future: [],
          }
        }),

      // --- Drawing ------------------------------------------------------------------------------
      //
      // A scene is a document, not a set of preferences, so the actions below replace the scene object
      // rather than mutating it. That makes the history snapshot a reference copy and keeps the
      // renderer's input immutable.

      setMode: mode => set({ mode }),

      setSceneFileError: sceneFileError => set({ sceneFileError }),

      createScene: paletteId => {
        // The first blank canvas is not a gesture: entering the workspace creates it. Replacing an
        // existing drawing is a gesture, and can be undone.
        if (get().scene !== null) {
          get().beginEdit()
        }
        set({
          mode: 'draw',
          scene: blankScene(paletteId),
          sceneSelection: null,
          sceneSelectionIds: [],
          sceneTool: 'select',
          sceneFileError: null,
        })
      },

      importScene: (logo, title) => {
        if (get().scene !== null) {
          get().beginEdit()
        }
        set({
          mode: 'draw',
          scene: sceneFromLogo(logo, title),
          sceneSelection: null,
          sceneSelectionIds: [],
          sceneTool: 'select',
          sceneFileError: null,
        })
      },

      openScene: scene => {
        if (get().scene !== null) {
          get().beginEdit()
        }
        set({
          mode: 'draw',
          scene,
          sceneSelection: null,
          sceneSelectionIds: [],
          sceneTool: 'select',
          sceneFileError: null,
        })
      },

      setScenePalette: paletteId => {
        const scene = get().scene
        if (scene === null || scene.palette === paletteId) {
          return
        }
        get().beginEdit()
        set({ scene: { ...scene, palette: paletteId } })
      },

      // The background control is a native colour input, which fires on every step of a drag. The
      // caller snapshots once on focus (the `ScenePaintField` boundary); snapshotting here would turn
      // one pick into dozens of undo steps.
      setSceneBackground: value => {
        const scene = get().scene
        if (scene === null || scene.background === value) {
          return
        }
        set({ scene: { ...scene, background: value } })
      },

      setSceneSize: size => {
        const scene = get().scene
        if (scene === null || Math.max(scene.width, scene.height) === size) {
          return
        }
        get().beginEdit()
        set({ scene: resizeScene(scene, size) })
      },

      setSceneDimensions: (width, height) => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        const nextWidth = Math.round(Math.max(16, Math.min(4096, width)))
        const nextHeight = Math.round(Math.max(16, Math.min(4096, height)))
        if (nextWidth === scene.width && nextHeight === scene.height) {
          return
        }
        get().beginEdit()
        set({ scene: { ...scene, size: nextWidth, width: nextWidth, height: nextHeight } })
      },

      setSceneFont: fontId => {
        const scene = get().scene
        if (scene === null || scene.font === fontId) {
          return
        }
        get().beginEdit()
        set({ scene: { ...scene, font: fontId } })
      },

      // The title is edited on every keystroke. The caller snapshots on focus; snapshotting here would
      // turn one rename into a dozen undo steps.
      setSceneTitle: title => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        set({ scene: { ...scene, title } })
      },

      setSceneTool: sceneTool => set({ sceneTool }),

      selectSceneElement: (sceneSelection, additive = false) =>
        set(state => {
          if (sceneSelection === null) {
            return { sceneSelection: null, sceneSelectionIds: [] }
          }
          if (!additive) {
            return { sceneSelection, sceneSelectionIds: [sceneSelection] }
          }
          if (state.sceneSelectionIds.includes(sceneSelection)) {
            const ids = state.sceneSelectionIds.filter(id => id !== sceneSelection)
            return {
              sceneSelection: ids.at(-1) ?? null,
              sceneSelectionIds: ids,
            }
          }
          return {
            sceneSelection,
            sceneSelectionIds: [...state.sceneSelectionIds, sceneSelection],
          }
        }),

      addSceneElement: element => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        get().beginEdit()
        set({
          scene: { ...scene, elements: [...scene.elements, element] },
          sceneSelection: element.id,
          sceneSelectionIds: [element.id],
          sceneTool: 'select',
        })
      },

      updateSceneElement: (id, patch) =>
        set(state => {
          if (state.scene === null) {
            return state
          }
          return {
            scene: {
              ...state.scene,
              elements: mapSceneElements(state.scene.elements, id, element =>
                applyScenePatch(element, patch)
              ),
            },
          }
        }),

      moveSceneElements: translations =>
        set(state => {
          if (state.scene === null) {
            return state
          }
          const map = new Map<string, [number, number]>(Object.entries(translations))
          return {
            scene: {
              ...state.scene,
              elements: translateSceneElements(state.scene.elements, map),
            },
          }
        }),

      removeSceneElement: id => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        get().beginEdit()
        set(state => {
          const remaining = state.sceneSelectionIds.filter(selected => selected !== id)
          return {
            scene: { ...scene, elements: removeSceneElementIn(scene.elements, id) },
            sceneSelection: remaining.at(-1) ?? null,
            sceneSelectionIds: remaining,
          }
        })
      },

      duplicateSceneElementById: id => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        const source = findSceneElement(scene.elements, id)
        if (source === undefined) {
          return
        }
        get().beginEdit()
        const copy = duplicateSceneElement(source, nextSceneElementId(scene, source.type))
        const elements = duplicateSceneElementIn(scene.elements, id, copy)
        if (elements === null) {
          return
        }
        set({
          scene: { ...scene, elements },
          sceneSelection: copy.id,
          sceneSelectionIds: [copy.id],
          sceneTool: 'select',
        })
      },

      moveSceneElement: (id, direction) => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        const elements = moveSceneElementIn(scene.elements, id, direction)
        if (elements === null) {
          return
        }
        get().beginEdit()
        set({ scene: { ...scene, elements } })
      },

      arrangeSceneElements: command => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        const ids = get().sceneSelectionIds.length > 0 ? get().sceneSelectionIds : undefined
        const next = arrangeScene(scene, command, ids)
        if (next === scene) {
          return
        }
        get().beginEdit()
        set({ scene: next })
      },

      groupSelectedSceneElements: () => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        const next = groupSceneElements(scene, get().sceneSelectionIds)
        if (next === scene) {
          return
        }
        const group = next.elements.find(
          element => element.type === 'group' && !scene.elements.some(old => old.id === element.id)
        )
        get().beginEdit()
        set({
          scene: next,
          sceneSelection: group?.id ?? null,
          sceneSelectionIds: group === undefined ? [] : [group.id],
        })
      },

      ungroupSceneElementById: id => {
        const scene = get().scene
        if (scene === null) {
          return
        }
        const next = ungroupSceneElement(scene, id)
        if (next === scene) {
          return
        }
        get().beginEdit()
        set({
          scene: next,
          sceneSelection: next.elements.some(element => element.id === id) ? id : null,
          sceneSelectionIds: next.elements.some(element => element.id === id) ? [id] : [],
        })
      },

      rememberRecent: (scene, title) => {
        set({ recentFiles: rememberRecentFile(scene, title) })
      },

      forgetRecent: title => {
        set({ recentFiles: forgetRecentFile(title) })
      },
    }),
    {
      name: 'sigilgen.studio',
      partialize: persisted,
      // Repair the edits map before the first render. A sparse array from an older build is stored as
      // nulls by JSON, and a null entry used to crash the stage while it looked up `dx`.
      merge: (stored, current) => {
        const state = (
          typeof stored === 'object' && stored !== null ? stored : {}
        ) as Partial<StudioState>
        return {
          ...current,
          ...state,
          mode: state.mode === 'draw' ? 'draw' : 'generate',
          edits: sanitiseEdits(state.edits),
          scene: sanitiseScene(state.scene),
          directions: sanitiseDirections(state.directions),
          directionsMode: state.directionsMode === true,
          sceneFileError: null,
          // Selection and the armed tool are transient; a stale id from another session would point at
          // nothing and an armed shape tool would make the first click create an accidental element.
          sceneSelection: null,
          sceneSelectionIds: [],
          sceneTool: 'select',
        }
      },
      // A pair persisted before this rule existed can still be contradictory — a palette drawn for a pale
      // page and a dark backdrop — and it would come back on every reload. Correct it once on the way in,
      // so a returning reader's first frame is already readable rather than a warning.
      onRehydrateStorage: () => state => {
        if (state === undefined) {
          return
        }
        const entry = ALL_PALETTES.find(palette => palette.id === state.palette)
        if (entry === undefined) {
          return
        }
        const dark = paperIsDark(entry.background)
        if (dark && state.backdrop !== 'dark') {
          state.setBackdrop('dark')
        } else if (!dark && state.backdrop === 'dark') {
          state.setBackdrop('light')
        }
      },
    }
  )
)
