import { useEffect, useRef, useState } from 'react'
import type { SceneElement } from '@sigilgen/scene'
import { useI18n } from '../../i18n/I18nProvider'
import { desktopBridge } from '../../lib/desktop'
import {
  openSceneDocument,
  readSceneFile,
  saveSceneDocument,
  SceneFileError,
  sceneTitle,
} from '../../lib/sceneFile'
import { SCENE_TOOLS } from '../../lib/sceneEdit'
import { SCENE_TOOL_KEYS, SCENE_TYPE_KEYS } from '../../lib/sceneLabels'
import { useStudio } from '../../store/useStudio'
import { Button } from '../primitives/Button'
import { ChoiceGrid } from '../primitives/ChoiceGrid'
import { Disclosure } from '../primitives/Disclosure'
import { Section } from '../primitives/Section'
import { Toggle } from '../primitives/Toggle'

export interface ScenePanelProps {
  /** Replaces the scene with the generated concept currently on screen. */
  onImport: () => void
  /** Starts a blank canvas, keeping the current palette. */
  onNew: () => void
}

/** One row in the front-to-back layer list, including group children. */
interface LayerEntry {
  element: SceneElement
  depth: number
  siblingIndex: number
  siblingCount: number
}

/** Flattens a scene tree front-to-back for the layer list. */
function flattenLayers(elements: readonly SceneElement[], depth = 0): LayerEntry[] {
  const rows: LayerEntry[] = []
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index] as SceneElement
    rows.push({
      element,
      depth,
      siblingIndex: index,
      siblingCount: elements.length,
    })
    if (element.type === 'group') {
      rows.push(...flattenLayers(element.children, depth + 1))
    }
  }
  return rows
}

/**
 * The document, the drawing tools and the layer list.
 *
 * Files come first because that is the order a design tool is read in: what am I working on, what can
 * I do to it, what is in it. Saving writes the same `.scene.json` the MCP server accepts, so a
 * document can move between the studio, a file on disk and a conversation without a conversion step.
 *
 * Tools are one-shot: after a shape is placed the stage returns to the pointer, because the next thing a
 * reader wants is almost always to place it, not to stamp five more. Layers are listed front to back,
 * the way the paint order reads on screen, even though the document stores them back to front.
 */
export function ScenePanel({ onImport, onNew }: ScenePanelProps) {
  const { t, locale } = useI18n()
  const scene = useStudio(state => state.scene)
  const openScene = useStudio(state => state.openScene)
  const tool = useStudio(state => state.sceneTool)
  const setTool = useStudio(state => state.setSceneTool)
  const selection = useStudio(state => state.sceneSelection)
  const selectionIds = useStudio(state => state.sceneSelectionIds)
  const selectElement = useStudio(state => state.selectSceneElement)
  const beginEdit = useStudio(state => state.beginEdit)
  const updateElement = useStudio(state => state.updateSceneElement)
  const removeElement = useStudio(state => state.removeSceneElement)
  const moveElement = useStudio(state => state.moveSceneElement)
  const arrange = useStudio(state => state.arrangeSceneElements)
  const groupSelected = useStudio(state => state.groupSelectedSceneElements)
  const undo = useStudio(state => state.undo)
  const redo = useStudio(state => state.redo)
  const canUndo = useStudio(state => state.past.length > 0)
  const canRedo = useStudio(state => state.future.length > 0)
  const snap = useStudio(state => state.snap)
  const setSnap = useStudio(state => state.setSnap)

  const fileInput = useRef<HTMLInputElement>(null)
  const recent = useStudio(state => state.recentFiles)
  const rememberRecent = useStudio(state => state.rememberRecent)
  const forgetRecent = useStudio(state => state.forgetRecent)
  const error = useStudio(state => state.sceneFileError)
  const setSceneFileError = useStudio(state => state.setSceneFileError)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const desktop = desktopBridge() !== null

  const elements = scene === null ? [] : [...scene.elements].toReversed()
  const layerRows = scene === null ? [] : flattenLayers(scene.elements)
  const topLevelVisible =
    scene === null ? 0 : scene.elements.filter(element => element.hidden !== true).length
  const arrangeScopeCount = selectionIds.length > 0 ? selectionIds.length : topLevelVisible
  const title = sceneTitle(scene, t('file.untitled'))
  const date = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  const errorText =
    error === null
      ? null
      : t(
          error === 'json'
            ? 'file.errorJson'
            : error === 'size'
              ? 'file.errorSize'
              : 'file.errorShape'
        )

  // The confirmation is a state change rather than a timer started by the click: a reader who closes
  // the panel mid-flash must not leave a timeout that sets state on an unmounted component.
  useEffect(() => {
    if (!saved) {
      return
    }
    const timer = window.setTimeout(() => {
      setSaved(false)
    }, 1400)
    return () => {
      window.clearTimeout(timer)
    }
  }, [saved])

  /**
   * Writes the document to a file, then keeps it in the recent list.
   *
   * A cancelled desktop dialog is not a save: the file was never written, so the document does not join
   * the recent list and the button does not claim it did.
   */
  const saveFile = (): void => {
    if (scene === null || saving) {
      return
    }
    setSaving(true)
    void saveSceneDocument(scene, title)
      .then(ok => {
        if (ok) {
          rememberRecent(scene, title)
          setSaved(true)
        }
      })
      .finally(() => {
        setSaving(false)
      })
  }

  /**
   * Opens a file the reader picked.
   *
   * The input is cleared before the read resolves, so picking the same file twice fires again — a
   * reader who fixed the document outside the studio expects the second pick to reload it.
   */
  const openFile = (file: File | undefined): void => {
    if (file === undefined) {
      return
    }
    void readSceneFile(file)
      .then(next => {
        openScene(next)
        rememberRecent(next, sceneTitle(next, t('file.untitled')))
      })
      .catch((cause: unknown) => {
        setSceneFileError(cause instanceof SceneFileError ? cause.code : 'shape')
      })
  }

  /**
   * Opens through the desktop shell's native dialog.
   *
   * The menu command and the panel's Open button share `openSceneDocument`, so opening a scene has
   * one validated route and one recent-list update in the desktop client.
   */
  const openFromDialog = (): void => {
    void openSceneDocument().then(result => {
      if (result.status === 'opened') {
        openScene(result.scene)
        rememberRecent(result.scene, sceneTitle(result.scene, t('file.untitled')))
      } else if (result.status === 'error') {
        setSceneFileError(result.code)
      }
    })
  }

  return (
    <>
      <Section title={t('file.title')}>
        <div className="flex flex-col gap-0.5">
          <span className="type-caption min-w-0 truncate text-ink" title={title}>
            {title}
          </span>
          <span className="type-caption text-ink-faint">{t('file.autosave')}</span>
        </div>
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            onClick={() => {
              if (desktop) {
                openFromDialog()
              } else {
                fileInput.current?.click()
              }
            }}
          >
            {t('file.open')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            disabled={scene === null || saving}
            onClick={saveFile}
          >
            {saved ? t('file.saved') : t('file.save')}
          </Button>
          <Button size="sm" variant="secondary" className="flex-1" onClick={onNew}>
            {t('file.new')}
          </Button>
        </div>
        {/* A hidden input rather than the File System Access API: the picker is the one route every
            browser supports, and it is what the desktop shell's page runs on too. */}
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            openFile(file)
          }}
        />
        {errorText === null ? null : (
          <p role="alert" className="type-caption text-ink">
            {errorText}
          </p>
        )}
        {recent.length === 0 ? null : (
          <Disclosure title={t('file.recent')} summary={recent.length}>
            <ul className="flex flex-col gap-0.5">
              {recent.map(entry => (
                <li key={entry.title} className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      openScene(entry.scene)
                      rememberRecent(entry.scene, entry.title)
                    }}
                    className="flex min-w-0 flex-1 flex-col items-start rounded-control px-2 py-1.5
                      text-left transition-colors hover:bg-[var(--surface-sunken)]"
                  >
                    <span className="w-full type-caption truncate text-ink-soft">
                      {entry.title}
                    </span>
                    <span className="type-caption text-ink-faint">
                      {date.format(new Date(entry.savedAt))}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={t('file.removeRecent')}
                    title={t('file.removeRecent')}
                    onClick={() => {
                      forgetRecent(entry.title)
                    }}
                    className="flex h-8 w-6 shrink-0 items-center justify-center rounded-chip
                      text-caption text-ink-faint hover:text-ink"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
      </Section>

      <Section
        title={t('scene.tools')}
        // Undo belongs beside the tools that make the edits. The generated workspace already offers it
        // this way; without a control here the draw workspace made the reader learn a chord to reach a
        // capability, and a shortcut nobody can see is not an affordance.
        action={
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="secondary"
              title={t('edit.undo')}
              aria-label={t('edit.undo')}
              disabled={!canUndo}
              onClick={undo}
            >
              ↩
            </Button>
            <Button
              size="sm"
              variant="secondary"
              title={t('edit.redo')}
              aria-label={t('edit.redo')}
              disabled={!canRedo}
              onClick={redo}
            >
              ↪
            </Button>
          </div>
        }
      >
        <ChoiceGrid
          aria-label={t('scene.tools')}
          value={tool}
          options={SCENE_TOOLS.map(value => ({ value, label: t(SCENE_TOOL_KEYS[value]) }))}
          onChange={setTool}
        />
        <Button size="sm" variant="secondary" className="w-full" onClick={onImport}>
          {t('scene.import')}
        </Button>
        {/* Snapping is a preference rather than a mode, so it sits with the tools and survives a reload.
            It applies to dragging on the canvas, which is exactly what the reader is about to do. */}
        <Toggle checked={snap} onChange={setSnap} label={t('edit.snap')} />
      </Section>

      <Section title={t('scene.arrange')}>
        <div className="grid grid-cols-3 gap-1">
          <Button
            size="sm"
            variant="secondary"
            disabled={arrangeScopeCount === 0}
            onClick={() => {
              arrange('left')
            }}
          >
            {t('scene.alignLeft')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={arrangeScopeCount === 0}
            onClick={() => {
              arrange('center-x')
            }}
          >
            {t('scene.alignCentreX')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={arrangeScopeCount === 0}
            onClick={() => {
              arrange('right')
            }}
          >
            {t('scene.alignRight')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={arrangeScopeCount === 0}
            onClick={() => {
              arrange('top')
            }}
          >
            {t('scene.alignTop')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={arrangeScopeCount === 0}
            onClick={() => {
              arrange('middle')
            }}
          >
            {t('scene.alignMiddle')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={arrangeScopeCount === 0}
            onClick={() => {
              arrange('bottom')
            }}
          >
            {t('scene.alignBottom')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="col-span-1"
            disabled={arrangeScopeCount < 2}
            onClick={() => {
              arrange('distribute-x')
            }}
          >
            {t('scene.distributeX')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="col-span-1"
            disabled={arrangeScopeCount < 2}
            onClick={() => {
              arrange('distribute-y')
            }}
          >
            {t('scene.distributeY')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="col-span-3"
            disabled={selectionIds.length < 2}
            onClick={groupSelected}
          >
            {t('scene.groupSelected')}
          </Button>
        </div>
      </Section>

      <Section
        title={`${t('scene.layers')}${elements.length === 0 ? '' : ` · ${elements.length}`}`}
      >
        {layerRows.length === 0 ? (
          <p className="type-caption text-ink-faint">{t('scene.noElements')}</p>
        ) : (
          <ol className="flex flex-col gap-0.5">
            {layerRows.map(entry => {
              const { element, depth, siblingIndex, siblingCount } = entry
              const selected = selectionIds.includes(element.id) || selection === element.id
              const label =
                element.name?.trim() || `${t(SCENE_TYPE_KEYS[element.type])} ${siblingIndex + 1}`
              return (
                <li
                  key={element.id}
                  className={`flex items-center gap-0.5 rounded-control px-1
                    ${selected ? 'bg-[var(--accent-soft)]' : ''}`}
                  style={{ paddingLeft: 4 + depth * 12 }}
                >
                  <button
                    type="button"
                    aria-label={element.hidden === true ? t('scene.show') : t('scene.hide')}
                    title={element.hidden === true ? t('scene.show') : t('scene.hide')}
                    onClick={() => {
                      beginEdit()
                      updateElement(element.id, { hidden: element.hidden !== true })
                    }}
                    className="flex h-8 w-7 shrink-0 items-center justify-center rounded-chip
                      text-caption text-ink-faint hover:text-ink"
                  >
                    {element.hidden === true ? '○' : '●'}
                  </button>
                  <button
                    type="button"
                    aria-current={selected}
                    onClick={event => {
                      selectElement(element.id, event.shiftKey || event.metaKey || event.ctrlKey)
                    }}
                    className={`min-w-0 flex-1 truncate py-1.5 text-left text-caption
                      ${selected ? 'text-ink' : 'text-ink-soft hover:text-ink'}`}
                  >
                    {label}
                  </button>
                  <button
                    type="button"
                    aria-label={t('scene.moveUp')}
                    title={t('scene.moveUp')}
                    disabled={siblingIndex === siblingCount - 1}
                    onClick={() => {
                      moveElement(element.id, 1)
                    }}
                    className="flex h-8 w-6 shrink-0 items-center justify-center rounded-chip
                      text-caption text-ink-faint hover:text-ink disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={t('scene.moveDown')}
                    title={t('scene.moveDown')}
                    disabled={siblingIndex === 0}
                    onClick={() => {
                      moveElement(element.id, -1)
                    }}
                    className="flex h-8 w-6 shrink-0 items-center justify-center rounded-chip
                      text-caption text-ink-faint hover:text-ink disabled:opacity-30"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    aria-label={t('scene.delete')}
                    title={t('scene.delete')}
                    onClick={() => {
                      removeElement(element.id)
                    }}
                    className="flex h-8 w-6 shrink-0 items-center justify-center rounded-chip
                      text-caption text-ink-faint hover:text-ink"
                  >
                    ×
                  </button>
                </li>
              )
            })}
          </ol>
        )}
      </Section>
    </>
  )
}
