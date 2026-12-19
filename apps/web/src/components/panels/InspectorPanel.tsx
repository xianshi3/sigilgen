import { useState } from 'react'
import { buildBrandKit, type BrandKit } from '@sigilgen/brand-kit'
import { loadCjkFonts } from '@sigilgen/brain/index'
import { hasCjk } from '@sigilgen/text'
import type { LogoResult } from '@sigilgen/types'
import { useI18n } from '../../i18n/I18nProvider'
import { isDesktop } from '../../lib/desktop'
import { ENGINE_LABEL } from '../../lib/engines'
import { copyText, download, downloadJson, downloadSvg, fileStem } from '../../lib/export'
import {
  exportSceneIconSet,
  exportSceneIco,
  exportScenePng,
  exportSceneWebp,
} from '../../lib/sceneExport'
import { applyEdits, emptyEdit, parseSvgParts } from '../../lib/svgParts'
import { useStudio } from '../../store/useStudio'
import { Button } from '../primitives/Button'
import { Disclosure } from '../primitives/Disclosure'
import { RangeField } from '../primitives/RangeField'
import { Section } from '../primitives/Section'
import { Toggle } from '../primitives/Toggle'

export interface InspectorPanelProps {
  concept: LogoResult | undefined
}

/** A label and value pair, set like a line in a specification sheet. */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="flex items-baseline justify-between gap-3 border-b border-[var(--hairline)] py-1.5
        last:border-b-0"
    >
      <dt className="type-caps shrink-0 text-ink-faint">{label}</dt>
      <dd className="type-caption min-w-0 truncate text-right text-ink" title={value}>
        {value}
      </dd>
    </div>
  )
}

/**
 * What was chosen, and how to take it away.
 *
 * The panel used to end with the generator's design notes: nine lines of English prose about the mood
 * that matched, the pools each resolver drew from, and the runner-up. They were the library's own
 * diagnostics wearing a section heading, and in a panel that already states the engine, the typeface,
 * the pictogram and the palette, they restated the outcome and buried it — the one screen in the studio
 * that read like a log rather than a tool.
 *
 * What belongs here is the answer, not the argument. `conceptNotes` still carries the audit trail, for
 * the API, the CLI's JSON output and every test that asserts on a decision.
 */
export function InspectorPanel({ concept }: InspectorPanelProps) {
  const { t } = useI18n()
  const name = useStudio(state => state.name)
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportFailed, setExportFailed] = useState(false)
  const [kit, setKit] = useState<BrandKit | null>(null)
  const [kitBuilding, setKitBuilding] = useState(false)
  const [kitFailed, setKitFailed] = useState(false)
  const desktop = isDesktop()
  const backgroundRequested = useStudio(state => state.background)

  const editMode = useStudio(state => state.editMode)
  const setEditMode = useStudio(state => state.setEditMode)
  const snap = useStudio(state => state.snap)
  const setSnap = useStudio(state => state.setSnap)
  const selectedPart = useStudio(state => state.selectedPart)
  const selectPart = useStudio(state => state.selectPart)
  const beginEdit = useStudio(state => state.beginEdit)
  const updatePart = useStudio(state => state.updatePart)
  const undo = useStudio(state => state.undo)
  const redo = useStudio(state => state.redo)
  const resetEdits = useStudio(state => state.resetEdits)
  const canUndo = useStudio(state => state.past.length > 0)
  const canRedo = useStudio(state => state.future.length > 0)

  const parts = concept === undefined ? null : parseSvgParts(concept.svg)
  const edits = useStudio(state => (concept === undefined ? undefined : state.edits[concept.seed]))

  if (concept === undefined) {
    return (
      <Section title={t('concept.title')}>
        <p className="type-caption text-ink-faint">{t('concept.empty')}</p>
      </Section>
    )
  }

  const stem = fileStem(name)
  const selected = selectedPart === null ? null : (edits?.[selectedPart] ?? emptyEdit())
  const selectedPath = selectedPart === null ? null : (parts?.parts[selectedPart] ?? null)
  const exportSvg = applyEdits(concept.svg, edits ?? [])
  const viewBox = /viewBox="([^"]+)"/i.exec(exportSvg)?.[1]
  const viewBoxNumbers = (viewBox ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const sourceWidth =
    viewBoxNumbers[2] !== undefined && viewBoxNumbers[2] > 0 ? viewBoxNumbers[2] : 512
  const sourceHeight =
    viewBoxNumbers[3] !== undefined && viewBoxNumbers[3] > 0 ? viewBoxNumbers[3] : sourceWidth
  const exportBackground =
    backgroundRequested && concept.palette.background !== null
      ? concept.palette.background
      : undefined
  const runExport = (action: () => Promise<void>): void => {
    setExporting(true)
    setExportFailed(false)
    void action()
      .catch(() => {
        setExportFailed(true)
      })
      .finally(() => {
        setExporting(false)
      })
  }
  const buildKit = (): void => {
    const state = useStudio.getState()
    setKitBuilding(true)
    setKitFailed(false)
    void (async () => {
      if (hasCjk(state.name)) {
        await loadCjkFonts()
      }
      const palette = state.palette.trim()
      const font = state.font.trim()
      const icon = state.icon.trim()
      const preferences = state.preferences
      const next = buildBrandKit({
        name: state.name.trim() || name,
        keywords: state.keywords,
        brief: state.brief,
        seed: state.seed,
        size: state.size,
        background: state.background,
        ...(state.engine === 'auto' ? {} : { engine: state.engine }),
        ...(palette === '' ? {} : { palette }),
        ...(font === '' ? {} : { font }),
        ...(icon === '' ? {} : { icon }),
        ...(Object.keys(preferences).length === 0 ? {} : { preferences }),
      })
      setKit(next)
    })()
      .catch(() => {
        setKit(null)
        setKitFailed(true)
      })
      .finally(() => {
        setKitBuilding(false)
      })
  }
  const downloadKit = (): void => {
    if (kit === null) {
      return
    }
    for (const asset of kit.assets) {
      download(asset.filename, new Blob([asset.svg], { type: 'image/svg+xml' }))
    }
    download('tokens.css', new Blob([`${kit.cssVariables}\n`], { type: 'text/css' }))
    downloadJson('brand-kit.json', {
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
    })
  }

  return (
    <>
      <Section
        title={t('edit.title')}
        action={
          editMode ? (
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
          ) : undefined
        }
      >
        <Button
          size="sm"
          variant={editMode ? 'primary' : 'secondary'}
          className="w-full"
          onClick={() => setEditMode(!editMode)}
        >
          {editMode ? t('edit.done') : t('edit.start')}
        </Button>

        {editMode ? (
          <>
            {/* Guides are a preference, not a mode: a reader who wants free placement turns them off and
                expects that answer to survive a reload, which is why the store persists it. */}
            <Toggle checked={snap} onChange={setSnap} label={t('edit.snap')} />

            {/* The parts, so one can be picked without hitting it on the canvas — which is hard when a
                part is small or sits behind another. */}
            <div className="flex flex-col gap-1">
              {parts?.parts.map((part, index) => {
                const edit = edits?.[index]
                const active = selectedPart === index
                return (
                  <button
                    key={index}
                    type="button"
                    onClick={() => selectPart(index)}
                    aria-pressed={active}
                    className={`flex items-center gap-2 rounded-control px-2 py-1.5 text-left transition-colors
                      ${active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-sunken)]'}`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 rounded-swatch shadow-[0_0_0_0.5px_var(--hairline)]"
                      style={{ background: edit?.fill ?? part.fill ?? 'transparent' }}
                    />
                    <span className="type-caption min-w-0 flex-1 truncate text-ink-soft">
                      {t('edit.part', { index: index + 1 })}
                    </span>
                    {edit?.hidden === true ? (
                      <span className="type-caption text-ink-faint">{t('edit.hidden')}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            {selectedPart !== null && selected !== null && selectedPath !== null ? (
              <>
                {/* The slider wrapper takes the pointer-down so a whole drag is one undo step. Without it
                    every intermediate value would be recorded and undo would step back a pixel at a time. */}
                <div onPointerDown={beginEdit}>
                  <RangeField
                    label={t('edit.rotate')}
                    value={selected.rotate}
                    min={-180}
                    max={180}
                    step={1}
                    format={value => `${value}°`}
                    onChange={value => updatePart(concept.seed, selectedPart, { rotate: value })}
                  />
                </div>
                <div onPointerDown={beginEdit}>
                  <RangeField
                    label={t('edit.scale')}
                    value={selected.scale}
                    min={0.25}
                    max={4}
                    step={0.05}
                    format={value => `${Math.round(value * 100)}%`}
                    onChange={value => updatePart(concept.seed, selectedPart, { scale: value })}
                  />
                </div>

                <label className="flex items-center justify-between gap-2">
                  <span className="type-caption text-ink-soft">{t('edit.fill')}</span>
                  <span className="flex items-center gap-2">
                    <input
                      type="color"
                      value={selected.fill ?? selectedPath.fill ?? '#000000'}
                      // One snapshot per picker session, not one per `input` tick: a colour dragged across
                      // the wheel fired onChange dozens of times and each one pushed an undo step.
                      onPointerDown={beginEdit}
                      onFocus={beginEdit}
                      onChange={event => {
                        updatePart(concept.seed, selectedPart, { fill: event.currentTarget.value })
                      }}
                      className="h-[var(--control-h)] w-12 cursor-pointer rounded-control border-0
                        bg-transparent p-0"
                      aria-label={t('edit.fill')}
                    />
                    {selected.fill !== null ? (
                      <button
                        type="button"
                        className="type-caption text-ink-faint underline-offset-2 hover:underline"
                        onClick={() => {
                          beginEdit()
                          updatePart(concept.seed, selectedPart, { fill: null })
                        }}
                      >
                        {t('edit.resetFill')}
                      </button>
                    ) : null}
                  </span>
                </label>

                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    onClick={() => {
                      beginEdit()
                      const nextHidden = selected.hidden !== true
                      updatePart(concept.seed, selectedPart, { hidden: nextHidden })
                      if (nextHidden) {
                        // A hidden part can't be grabbed on the canvas, and the highlight would point at
                        // nothing. Showing keeps the selection, so the freed part comes back selected.
                        selectPart(null)
                      }
                    }}
                  >
                    {selected.hidden === true ? t('edit.show') : t('edit.hide')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    onClick={() => resetEdits(concept.seed)}
                  >
                    {t('edit.resetAll')}
                  </Button>
                </div>
              </>
            ) : (
              <p className="type-caption text-ink-faint">{t('edit.pick')}</p>
            )}
          </>
        ) : null}
      </Section>

      <Section title={t('concept.title')}>
        <dl className="flex flex-col gap-1.5">
          {concept.concept === null ? null : (
            <Row label={t('concept.recognized')} value={concept.concept.title} />
          )}
          <Row label={t('concept.engine')} value={t(ENGINE_LABEL[concept.engine])} />
          <Row
            label={t('concept.font')}
            value={`${concept.font.family} · ${concept.font.weight}`}
          />
          <Row
            label={t('concept.icon')}
            value={concept.icon === null ? t('concept.none') : concept.icon.key}
          />
          {/* The palette's name, not only its swatches. Each concept in a run draws its own palette
              from the mood pool, so the left panel's selection says nothing about this one. */}
          <Row label={t('concept.palette')} value={concept.palette.id} />
          <Row label={t('concept.seed')} value={concept.seed} />
        </dl>
        {/* The palette's own colours, so the choice can be judged rather than inferred from a name. */}
        <div className="mt-1 flex gap-1">
          {[
            concept.palette.primary,
            concept.palette.secondary,
            concept.palette.accent,
            ...(concept.palette.background === null ? [] : [concept.palette.background]),
          ].map((colour, index) => (
            <span
              key={`${colour}-${index}`}
              title={colour}
              className="h-5 flex-1 rounded-swatch shadow-[0_0_0_0.5px_var(--hairline)]"
              style={{ background: colour }}
            />
          ))}
        </div>
      </Section>

      <Section title={t('action.export')}>
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            onClick={() => {
              void copyText(concept.svg).then(ok => {
                setCopied(ok)
                setTimeout(() => {
                  setCopied(false)
                }, 1400)
              })
            }}
          >
            {copied ? t('action.copied') : t('action.copySvg')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            disabled={saving}
            onClick={() => {
              setSaving(true)
              void downloadSvg(concept, stem, applyEdits(concept.svg, edits ?? []))
                .then(ok => {
                  if (!ok) {
                    return
                  }
                  setSaved(true)
                  setTimeout(() => {
                    setSaved(false)
                  }, 1400)
                })
                .catch(() => false)
                .finally(() => {
                  setSaving(false)
                })
            }}
          >
            {saved ? t('action.saved') : desktop ? t('action.saveSvg') : t('action.downloadSvg')}
          </Button>
        </div>
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            disabled={exporting}
            onClick={() => {
              runExport(() =>
                exportScenePng(
                  exportSvg,
                  `${stem}.png`,
                  1024,
                  Math.max(1, Math.round((1024 * sourceHeight) / sourceWidth)),
                  {
                    sourceWidth,
                    sourceHeight,
                    ...(exportBackground === undefined ? {} : { background: exportBackground }),
                  }
                )
              )
            }}
          >
            {exporting ? t('scene.exporting') : t('scene.downloadPng')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            disabled={exporting}
            onClick={() => {
              runExport(() =>
                exportSceneWebp(
                  exportSvg,
                  `${stem}.webp`,
                  1024,
                  Math.max(1, Math.round((1024 * sourceHeight) / sourceWidth)),
                  {
                    sourceWidth,
                    sourceHeight,
                    ...(exportBackground === undefined ? {} : { background: exportBackground }),
                  }
                )
              )
            }}
          >
            {t('scene.downloadWebp')}
          </Button>
        </div>
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            disabled={exporting}
            onClick={() => {
              runExport(() =>
                exportSceneIco(exportSvg, `${stem}.ico`, {
                  sourceWidth,
                  sourceHeight,
                  ...(exportBackground === undefined ? {} : { background: exportBackground }),
                })
              )
            }}
          >
            {t('scene.downloadIco')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            disabled={exporting}
            onClick={() => {
              runExport(() =>
                exportSceneIconSet(exportSvg, stem, {
                  sourceWidth,
                  sourceHeight,
                  ...(exportBackground === undefined ? {} : { background: exportBackground }),
                })
              )
            }}
          >
            {t('scene.iconSet')}
          </Button>
        </div>
        {exportFailed ? (
          <p role="alert" className="type-caption text-ink">
            {t('scene.exportFailed')}
          </p>
        ) : null}
      </Section>

      <Section title={t('brandKit.title')}>
        <p className="type-caption text-ink-faint">{t('brandKit.hint')}</p>
        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          disabled={kitBuilding}
          onClick={buildKit}
        >
          {kitBuilding ? t('brandKit.building') : t('brandKit.build')}
        </Button>
        {kitFailed ? (
          <p role="alert" className="type-caption text-ink">
            {t('brandKit.failed')}
          </p>
        ) : null}
        {kit === null ? null : (
          <>
            <p className="type-caption text-ink-soft">
              {t('brandKit.summary', { assets: kit.assets.length, tokens: kit.tokens.length })}
            </p>
            <Button size="sm" variant="primary" className="w-full" onClick={downloadKit}>
              {t('brandKit.downloadAll')}
            </Button>
            <Disclosure title={t('brandKit.assets')} summary={kit.assets.length}>
              <div className="grid grid-cols-2 gap-1">
                {kit.assets.map(asset => (
                  <Button
                    key={asset.id}
                    size="sm"
                    variant="secondary"
                    title={asset.title}
                    onClick={() => {
                      download(asset.filename, new Blob([asset.svg], { type: 'image/svg+xml' }))
                    }}
                  >
                    {asset.id}
                  </Button>
                ))}
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="mt-1 w-full"
                onClick={() => {
                  download('tokens.css', new Blob([`${kit.cssVariables}\n`], { type: 'text/css' }))
                }}
              >
                tokens.css
              </Button>
            </Disclosure>
          </>
        )}
      </Section>
    </>
  )
}
