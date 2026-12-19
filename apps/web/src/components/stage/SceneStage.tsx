import { useMemo, useRef, useState } from 'react'
import { useI18n } from '../../i18n/I18nProvider'
import { SCENE_TOOL_KEYS } from '../../lib/sceneLabels'
import { createSceneElement, type SceneTool } from '../../lib/sceneEdit'
import { snapDrag, type ScreenBox } from '../../lib/snapping'
import { useStudio } from '../../store/useStudio'
import { Button } from '../primitives/Button'
import { BACKDROP_PAPER, BACKDROP_STYLE } from './Stage'
import { SceneSvg } from './SceneSvg'

export interface SceneStageProps {
  /** Replaces the drawing with the generated concept on screen. Omitted when there is none. */
  onImport?: () => void
}

/** Reads a DOM rectangle into the screen-space shape the snapper uses. */
function toScreenBox(rect: DOMRect): ScreenBox {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
}

/** A control's travel before it counts as a drag rather than a click, in screen pixels. */
const DRAG_THRESHOLD_PX = 4

/** How close, in screen pixels, an edge or centre must come to a guide before it snaps. */
const SNAP_THRESHOLD_PX = 6

/**
 * The drawing canvas.
 *
 * It shares the sheet, paper, zoom and snapping grammar with the generated stage, but the unit of
 * selection is a scene element rather than a parsed path. A click with a shape tool adds an element at
 * the pointer; a drag with the pointer tool moves the selected element and shows the same dashed guides
 * the generated editor uses.
 */
export function SceneStage({ onImport }: SceneStageProps) {
  const { t } = useI18n()
  const scene = useStudio(state => state.scene)
  const selection = useStudio(state => state.sceneSelection)
  const selectionIds = useStudio(state => state.sceneSelectionIds)
  const tool = useStudio(state => state.sceneTool)
  const backdrop = useStudio(state => state.backdrop)
  const zoom = useStudio(state => state.zoom)
  const snap = useStudio(state => state.snap)
  const name = useStudio(state => state.name)
  const beginEdit = useStudio(state => state.beginEdit)
  const updateSceneElement = useStudio(state => state.updateSceneElement)
  const moveSceneElements = useStudio(state => state.moveSceneElements)
  const addSceneElement = useStudio(state => state.addSceneElement)
  const selectSceneElement = useStudio(state => state.selectSceneElement)

  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{
    id: string
    ids: string[]
    startX: number
    startY: number
    translate: [number, number]
    translates: Record<string, [number, number]>
    base: ScreenBox
    canvas: ScreenBox
    others: ScreenBox[]
    engaged: boolean
  } | null>(null)
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({
    x: null,
    y: null,
  })

  const sheetStyle = useMemo(
    () =>
      backdrop === 'board'
        ? {
            backgroundImage: `linear-gradient(45deg, var(--paper-checker-a) 25%, transparent 25%),
              linear-gradient(-45deg, var(--paper-checker-a) 25%, transparent 25%),
              linear-gradient(45deg, transparent 75%, var(--paper-checker-a) 75%),
              linear-gradient(-45deg, transparent 75%, var(--paper-checker-a) 75%)`,
            backgroundSize: '20px 20px',
            backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0',
          }
        : undefined,
    [backdrop]
  )

  /** The pointer position in scene units. */
  const toScenePoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current
    if (svg === null || scene === null) {
      return { x: 0, y: 0 }
    }
    const rect = svg.getBoundingClientRect()
    return {
      x: ((clientX - rect.left) / rect.width) * scene.width,
      y: ((clientY - rect.top) / rect.height) * scene.height,
    }
  }

  const onPointerDown = (event: React.PointerEvent): void => {
    if (scene === null) {
      return
    }
    if (tool !== 'select') {
      const point = toScenePoint(event.clientX, event.clientY)
      const element = createSceneElement(tool, point.x, point.y, scene, name)
      if (element !== null) {
        event.preventDefault()
        addSceneElement(element)
      }
      return
    }

    const target = (event.target as Element).closest('[data-scene-id]')
    const id = target?.getAttribute('data-scene-id') ?? null
    if (target === null || id === null) {
      selectSceneElement(null)
      return
    }
    const svg = svgRef.current
    if (svg === null) {
      return
    }
    const element = scene.elements.find(entry => entry.id === id)
    if (element === undefined) {
      return
    }
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      drag.current = null
      selectSceneElement(id, true)
      return
    }
    const existingIds = useStudio.getState().sceneSelectionIds
    const keepGroup = existingIds.includes(id) && existingIds.length > 1
    const ids = keepGroup ? [...existingIds] : [id]
    if (!keepGroup) {
      selectSceneElement(id, false)
    }
    const translates: Record<string, [number, number]> = {}
    for (const selectedId of ids) {
      const selectedElement = scene.elements.find(entry => entry.id === selectedId)
      translates[selectedId] = selectedElement?.translate ?? [0, 0]
    }
    const others = [...svg.querySelectorAll<SVGGElement>('[data-scene-id]')]
      .filter(group => !ids.includes(group.getAttribute('data-scene-id') ?? ''))
      .map(group => group.getBoundingClientRect())
      .filter(rect => rect.width > 0 && rect.height > 0)
      .map(rect => toScreenBox(rect))
    drag.current = {
      id,
      ids,
      startX: event.clientX,
      startY: event.clientY,
      translate: element.translate ?? [0, 0],
      translates,
      base: toScreenBox(target.getBoundingClientRect()),
      canvas: toScreenBox(svg.getBoundingClientRect()),
      others,
      engaged: false,
    }
    setGuides({ x: null, y: null })
    svg.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent): void => {
    const active = drag.current
    if (active === null || scene === null) {
      return
    }
    const deltaX = event.clientX - active.startX
    const deltaY = event.clientY - active.startY
    if (!active.engaged && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD_PX) {
      return
    }
    const width = active.canvas.right - active.canvas.left
    const height = active.canvas.bottom - active.canvas.top
    const snapped =
      snap && width > 0 && height > 0
        ? snapDrag({
            moving: active.base,
            targets: active.others,
            canvas: active.canvas,
            deltaX,
            deltaY,
            threshold: SNAP_THRESHOLD_PX,
          })
        : { deltaX, deltaY, guideX: null, guideY: null }
    const scaleX = width > 0 ? scene.width / width : 1
    const scaleY = height > 0 ? scene.height / height : 1
    const nextTranslate: [number, number] = [
      Math.round((active.translate[0] + snapped.deltaX * scaleX) * 100) / 100,
      Math.round((active.translate[1] + snapped.deltaY * scaleY) * 100) / 100,
    ]
    setGuides({
      x:
        snapped.guideX === null || width <= 0
          ? null
          : ((snapped.guideX - active.canvas.left) / width) * scene.width,
      y:
        snapped.guideY === null || height <= 0
          ? null
          : ((snapped.guideY - active.canvas.top) / height) * scene.height,
    })
    if (nextTranslate[0] === active.translate[0] && nextTranslate[1] === active.translate[1]) {
      return
    }
    if (!active.engaged) {
      active.engaged = true
      beginEdit()
    }
    if (active.ids.length === 1) {
      updateSceneElement(active.id, { translate: nextTranslate })
    } else {
      const updates: Record<string, [number, number]> = {}
      for (const id of active.ids) {
        const base = active.translates[id] ?? [0, 0]
        updates[id] = [
          Math.round((base[0] + snapped.deltaX * scaleX) * 100) / 100,
          Math.round((base[1] + snapped.deltaY * scaleY) * 100) / 100,
        ]
      }
      moveSceneElements(updates)
    }
  }

  const endDrag = (): void => {
    drag.current = null
    setGuides({ x: null, y: null })
  }

  const sceneAspect = scene === null ? 1 : scene.width / Math.max(scene.height, 1)
  const sheetAspect = scene === null ? '1 / 1' : `${scene.width} / ${Math.max(scene.height, 1)}`
  const sheetWidth = sceneAspect >= 1 ? 'min(100cqw, 100cqh)' : undefined
  const sheetHeight = sceneAspect < 1 ? '100cqh' : undefined
  return (
    <div className="[container-type:size] relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-5 sm:p-10">
      <div
        className={`relative flex max-h-full max-w-full items-center justify-center
          overflow-hidden rounded-panel ${BACKDROP_STYLE[backdrop]} shadow-[var(--shadow-lift)]
          animate-[stage-drift_18s_ease-in-out_infinite]`}
        data-paper={BACKDROP_PAPER[backdrop]}
        style={{
          ...sheetStyle,
          aspectRatio: sheetAspect,
          width: sheetWidth,
          height: sheetHeight,
        }}
      >
        {scene === null ? null : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${scene.width} ${scene.height}`}
            // `touch-none` keeps a drag a drag on a touch screen instead of scrolling the page, and the
            // cursor is the only hint that an armed tool places rather than selects. Without both the
            // canvas felt inert right up until something appeared on it.
            className={`${zoom === 'fit' ? 'h-full w-full' : 'max-h-none max-w-none'}
              touch-none select-none ${tool === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
            style={zoom === 'fit' ? undefined : { width: `${zoom * 100}%` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            role="img"
            aria-label={t('scene.canvasLabel')}
          >
            <SceneSvg
              scene={scene}
              selection={selection}
              selections={selectionIds}
              guides={guides}
              tool={tool}
            />
          </svg>
        )}
        {scene === null || scene.elements.length === 0 ? (
          // The centring wrapper spans the sheet; the width cap belongs to the text block inside it.
          // Applied to the absolutely positioned box itself, `max-width` shrank the box while `inset-0`
          // kept its left edge at zero, so the copy sat against the left of the paper.
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div className="flex max-w-[min(22rem,80%)] flex-col items-center gap-2 text-center">
              <p className="type-title text-[var(--sheet-ink)]">{t('scene.emptyTitle')}</p>
              <p className="type-body text-[var(--sheet-ink-faint)]">{t('scene.emptyBody')}</p>
              {/* The empty sheet is the focal point, so the one action worth taking from it belongs
                  there rather than only in the panel beside it. `pointer-events-auto` lifts the button
                  out of the overlay that otherwise lets clicks fall through to the canvas. */}
              {onImport === undefined ? null : (
                <Button
                  size="sm"
                  variant="secondary"
                  className="pointer-events-auto mt-2"
                  onClick={onImport}
                >
                  {t('scene.import')}
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-5 sm:p-8">
        <span className="type-caps hidden text-ink-faint min-[480px]:inline">
          {t('scene.meta')}
        </span>
        <span className="type-caps hidden text-ink-faint tabular-nums min-[480px]:inline">
          {scene === null ? '' : `${scene.elements.length} · ${scene.width}×${scene.height}`}
        </span>
      </div>
      <div className="pointer-events-none absolute bottom-0 left-0 flex items-baseline gap-2 p-5 sm:p-10">
        <span className={`type-caps ${tool === 'select' ? 'text-ink-faint' : 'text-ink'}`}>
          {t(SCENE_TOOL_KEYS[tool])}
        </span>
      </div>
    </div>
  )
}

/** Re-exported so callers can type a tool without reaching into the library. */
export type { SceneTool }
