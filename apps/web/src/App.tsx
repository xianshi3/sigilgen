import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { loadCjkFonts } from '@sigilgen/brain/index'
import { hasCjk } from '@sigilgen/text'
import { Titlebar } from './components/chrome/Titlebar'
import { WindowChrome } from './components/chrome/WindowChrome'
import { DesignPanel } from './components/panels/DesignPanel'
import { DirectionsPanel } from './components/panels/DirectionsPanel'
import { RecipePanel } from './components/panels/RecipePanel'
import { InputPanel } from './components/panels/InputPanel'
import { InspectorPanel } from './components/panels/InspectorPanel'
import { OptionPanel } from './components/panels/OptionPanel'
import { ResourcePanel } from './components/panels/ResourcePanel'
import { SceneInspector } from './components/panels/SceneInspector'
import { ScenePanel } from './components/panels/ScenePanel'
import { ConceptStrip } from './components/stage/ConceptStrip'
import { SceneStage } from './components/stage/SceneStage'
import { Stage } from './components/stage/Stage'
import { StageBar } from './components/stage/StageBar'
import { useI18n } from './i18n/I18nProvider'
import { useDesktopCommands } from './hooks/useDesktopCommands'
import { useIsNarrow, useReducedMotion } from './hooks/useMediaQuery'
import { useHotkeys } from './hooks/useHotkeys'
import { useSaveShortcut } from './hooks/useSaveShortcut'
import { useThemeEffect } from './hooks/useThemeEffect'
import {
  completeDirections,
  conceptKey,
  generateDirections,
  type DirectionContext,
} from './lib/directions'
import { generate } from './lib/generate'
import { PANEL_WIDTH_LEFT, PANEL_WIDTH_RIGHT } from './lib/layout'
import { DURATION_PANEL, EASE_APPLE, panelTransition } from './lib/motion'
import { paperIsDark, useStudio } from './store/useStudio'

/** Panel widths, shared by the animation and the inner scroller so the two cannot disagree. */
const LEFT_WIDTH = PANEL_WIDTH_LEFT
const RIGHT_WIDTH = PANEL_WIDTH_RIGHT

export default function App() {
  const { t } = useI18n()

  const studio = useStudio()
  const {
    name,
    keywords,
    brief,
    engine,
    palette,
    font,
    icon,
    size,
    variations,
    background,
    seed,
    preferences,
    extraRecipes,
  } = studio

  // The curated CJK outlines are a lazy chunk. A name or scene with Han characters asks for them
  // once and re-renders when they arrive, so the sync generator and scene compiler can stay sync.
  const mode = useStudio(state => state.mode)
  const scene = useStudio(state => state.scene)
  const directions = useStudio(state => state.directions)
  const directionsMode = useStudio(state => state.directionsMode)
  const [cjkReady, setCjkReady] = useState(false)
  useEffect(() => {
    const sceneText = scene === null ? '' : JSON.stringify(scene)
    if (!hasCjk(name) && !hasCjk(sceneText) && !sceneText.includes('noto-sans-sc-')) {
      return
    }
    let active = true
    void loadCjkFonts()
      .then(() => {
        if (active) {
          setCjkReady(true)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [name, scene])

  // A direction list with no complete hypothesis (a title and a meaning) is still a draft, so the
  // generator keeps answering the ordinary single-request fields until at least one row is usable.
  const exploring = useMemo(
    () => directionsMode && completeDirections(directions).length > 0,
    [directionsMode, directions]
  )

  // Generated from the individual fields rather than a config object: a fresh object would be a new
  // reference on every render and the memo would never hit.
  const { concepts, contexts, errorKey, errorDetail } = useMemo(() => {
    if (hasCjk(name) && !cjkReady) {
      return { concepts: [], contexts: [], errorKey: null, errorDetail: null }
    }
    const config = {
      name,
      keywords,
      brief,
      engine,
      palette,
      font,
      icon,
      size,
      variations,
      background,
      seed,
      preferences,
      extraRecipes,
    }
    if (exploring) {
      return generateDirections(config, directions)
    }
    return { ...generate(config), contexts: [] as DirectionContext[] }
  }, [
    name,
    keywords,
    brief,
    engine,
    palette,
    font,
    icon,
    size,
    variations,
    background,
    seed,
    preferences,
    extraRecipes,
    exploring,
    directions,
    cjkReady,
  ])

  const activeIndex = studio.activeConcept < concepts.length ? studio.activeConcept : 0
  const activeConcept = concepts[activeIndex]
  const activeContext = contexts[activeIndex]
  const activeKey =
    activeConcept === undefined ? undefined : conceptKey(activeConcept, activeContext?.directionId)
  useDesktopCommands(activeConcept, name)
  // The chord and the shell's File menu are the same save; only the surface differs.
  useSaveShortcut(activeConcept, name)

  const createScene = useStudio(state => state.createScene)
  const importScene = useStudio(state => state.importScene)

  // A drawing workspace with no document is a dead end on first visit. Create one from the palette of the
  // mark already on screen; the reader can replace it with the generated concept or start from empty.
  useEffect(() => {
    if (mode !== 'draw' || scene !== null) {
      return
    }
    createScene(activeConcept?.palette.id ?? 'ink-monolith')
  }, [mode, scene, activeConcept, createScene])

  /** Replaces the drawing with the generated concept currently on screen. */
  const importCurrent = (): void => {
    if (activeConcept !== undefined) {
      importScene(activeConcept, name.trim() || t('file.untitled'))
    }
  }

  /** Starts a blank drawing, keeping the palette the current one uses. */
  const newScene = (): void => {
    createScene(scene?.palette ?? activeConcept?.palette.id ?? 'ink-monolith')
  }

  // With `auto`, every concept draws its own palette, so the sheet follows the one on screen: the mark is
  // shown on the paper it was drawn for. A manual backdrop choice still wins until the next concept
  // arrives — otherwise the control could not be used to look at the mark anywhere.
  const activePalette = activeConcept?.palette
  useEffect(() => {
    if (mode === 'draw' || activePalette === undefined) {
      return
    }
    const state = useStudio.getState()
    if (state.palette !== '') {
      return
    }
    const dark = paperIsDark(activePalette.background)
    if (dark && state.backdrop !== 'dark') {
      state.setBackdrop('dark')
    } else if (!dark && state.backdrop === 'dark') {
      state.setBackdrop('light')
    }
  }, [activePalette, mode])
  const waiting = name.trim() === ''

  useThemeEffect()
  useHotkeys(concepts.length)

  // Below this width the two panels cannot sit beside the stage — they are fixed width and do not shrink,
  // so between them they consumed the entire viewport and left the canvas nothing. Past that width they
  // become drawers over the stage instead, and only one at a time: two overlays open at once would hide
  // the mark entirely, which is the one thing the app exists to show.
  const narrow = useIsNarrow()
  // CSS gets this from a blanket override in `tokens.css`. A framer-motion transition is an inline
  // style, so the drawers have to be told separately or they keep resizing the stage regardless.
  const reduced = useReducedMotion()
  const { setLeftPanelOpen, setRightPanelOpen, toggleLeftPanel, toggleRightPanel } = studio

  // Which panels were open before the viewport narrowed, so widening the window can put them back.
  //
  // Closing them is not optional — two overlays would hide the mark entirely — but *forgetting* them is
  // its own defect: a reader who briefly shrinks the window loses both panels permanently and has to
  // reload to get them back. Only the transition itself is handled, so deliberately opening a drawer
  // while narrow is not undone by a second run of this effect.
  const restore = useRef<{ left: boolean; right: boolean } | null>(null)
  // `null` rather than the current value, because the first run is not a transition. Seeding this with
  // `narrow` made the effect compare `true` to `true` and return, so a page *loaded* on a phone kept both
  // panels open over the mark — which is the case that matters most.
  const wasNarrow = useRef<boolean | null>(null)

  // The store's panels are open or closed according to the viewport the store was created in, so the
  // first render is already right and nothing has to be corrected after it.
  const leftOpen = studio.leftPanelOpen
  const rightOpen = studio.rightPanelOpen

  // Whether a drawer is covering the stage, which is the only situation a scrim is for. On a wide
  // viewport the panels sit beside the canvas and dimming it would be wrong.
  const drawerOpen = narrow && (leftOpen || rightOpen)

  /** Closes whichever drawer is open. Used by the scrim and by Escape. */
  const closeDrawers = (): void => {
    setLeftPanelOpen(false)
    setRightPanelOpen(false)
  }

  useEffect(() => {
    const before = wasNarrow.current
    wasNarrow.current = narrow

    if (narrow) {
      if (before !== true) {
        // Either the first run — the page was loaded on a phone — or a real transition from a wide
        // window. Both need a restore point; only a re-run while already narrow does not, or it would
        // overwrite the record with the state the layout itself just forced.
        //
        // On the first run the store's own value is not what to restore: it starts closed precisely
        // because the page loaded narrow, so recording it would mean a reader who widened the window
        // once never got their panels back. What they had before the narrowing is the wide default. A
        // real transition records what the reader last chose, which is the more useful answer.
        const { leftPanelOpen, rightPanelOpen } = useStudio.getState()
        restore.current =
          before === null
            ? { left: true, right: true }
            : { left: leftPanelOpen, right: rightPanelOpen }
      }
      setLeftPanelOpen(false)
      setRightPanelOpen(false)
      return
    }

    if (restore.current !== null) {
      setLeftPanelOpen(restore.current.left)
      setRightPanelOpen(restore.current.right)
      restore.current = null
    }
  }, [narrow, setLeftPanelOpen, setRightPanelOpen])

  /** Opens one drawer and closes the other, because there is only room for one. */
  const openLeft = (): void => {
    if (narrow) {
      setRightPanelOpen(false)
    }
    toggleLeftPanel()
  }
  const openRight = (): void => {
    if (narrow) {
      setLeftPanelOpen(false)
    }
    toggleRightPanel()
  }

  // Fewer concepts than the selected index means the selection is now out of range, e.g. after
  // dropping the count from six to one.
  useEffect(() => {
    if (studio.activeConcept >= concepts.length && concepts.length > 0) {
      studio.setActiveConcept(0)
    }
  }, [concepts.length, studio])

  return (
    <div className="stage-grid relative flex h-full flex-col bg-[var(--stage)]">
      <WindowChrome />

      <div className="relative flex min-h-0 flex-1 flex-col">
        <Titlebar canReroll={!waiting && errorKey === null} />

        <div className="relative flex min-h-0 flex-1">
          <AnimatePresence initial={false}>
            {leftOpen ? (
              <motion.aside
                key="left"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: LEFT_WIDTH, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={panelTransition(reduced)}
                className={`material z-30 shrink-0 overflow-hidden rounded-panel
                shadow-[var(--shadow-lift)]
                ${narrow ? 'absolute top-2 bottom-2 left-2' : 'my-2 ml-2'}`}
              >
                <div
                  key={`left-${mode}`}
                  className={`h-full overflow-y-auto scroll-gutter ${narrow ? 'pt-14' : ''}`}
                  style={{ width: LEFT_WIDTH }}
                >
                  {/* The panel owns its padding, so the four groups below it share one rhythm instead of
                    each inventing a gutter against its neighbour. */}
                  <div className="flex flex-col gap-10 px-gutter py-gutter">
                    {mode === 'draw' ? (
                      <ScenePanel onImport={importCurrent} onNew={newScene} />
                    ) : (
                      <>
                        <InputPanel />
                        <RecipePanel />
                        <DirectionsPanel />
                        <DesignPanel />
                        <div className="hairline-t -mx-gutter px-gutter pt-6">
                          <ResourcePanel />
                        </div>
                        <div className="hairline-t -mx-gutter px-gutter pt-6">
                          <OptionPanel />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </motion.aside>
            ) : null}
          </AnimatePresence>

          <main className="relative flex min-w-0 flex-1 flex-col pt-16">
            {mode === 'draw' ? (
              // Importing is offered from the empty sheet itself, but only when there is a concept to
              // import — a button that does nothing is worse than no button.
              <SceneStage onImport={activeConcept === undefined ? undefined : importCurrent} />
            ) : (
              <Stage
                concept={activeConcept}
                conceptKey={activeKey}
                errorKey={errorKey}
                errorDetail={errorDetail}
                index={studio.activeConcept}
                total={concepts.length}
              />
            )}
            <StageBar />
            {mode === 'draw' ? null : (
              <div className="hairline-t bg-[var(--stage)]">
                <ConceptStrip
                  concepts={concepts}
                  annotations={contexts.map(context => ({
                    key: context.key,
                    label: context.title,
                    basis: context.basis,
                    qaOk: context.qaOk,
                  }))}
                />
              </div>
            )}

            {/* The panel toggles belong to the stage, not to the window. Anchored to the window they sat on
              top of an open panel's left padding — floating above it in the stacking order, which is what
              kept them clickable, and covering the controls underneath, which is what made them a bug. */}
            <div className="pointer-events-none absolute inset-y-0 left-0 z-40 flex items-center pl-1.5">
              <PanelToggle
                open={studio.leftPanelOpen}
                onClick={openLeft}
                label={studio.leftPanelOpen ? t('panel.collapseLeft') : t('panel.expandLeft')}
                glyph={studio.leftPanelOpen ? '‹' : '›'}
              />
            </div>
            <div className="pointer-events-none absolute inset-y-0 right-0 z-40 flex items-center pr-1.5">
              <PanelToggle
                open={studio.rightPanelOpen}
                onClick={openRight}
                label={studio.rightPanelOpen ? t('panel.collapseRight') : t('panel.expandRight')}
                glyph={studio.rightPanelOpen ? '›' : '‹'}
              />
            </div>
          </main>

          <AnimatePresence initial={false}>
            {rightOpen ? (
              <motion.aside
                key="right"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: RIGHT_WIDTH, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={panelTransition(reduced)}
                className={`material z-30 shrink-0 overflow-hidden rounded-panel
                shadow-[var(--shadow-lift)]
                ${narrow ? 'absolute top-2 bottom-2 right-2' : 'my-2 mr-2'}`}
              >
                <div
                  key={`right-${mode}`}
                  className={`h-full overflow-y-auto scroll-gutter ${narrow ? 'pt-14' : ''}`}
                  style={{ width: RIGHT_WIDTH }}
                >
                  <div className="flex flex-col gap-10 px-gutter py-gutter">
                    {mode === 'draw' ? (
                      <SceneInspector />
                    ) : (
                      <InspectorPanel
                        concept={activeConcept}
                        context={activeContext}
                        conceptKey={activeKey}
                      />
                    )}
                  </div>
                </div>
              </motion.aside>
            ) : null}
          </AnimatePresence>

          {/* Scrim for the drawer overlays, and the only way out of one that does not involve finding
            the 24px-wide grip at the edge of the window.

            A drawer covers the mark outright, and the app exists to show the mark, so the overlay has to
            read as "something is on top" and has to be dismissible by tapping the part of the screen
            that is not covered. A real `<button>` rather than a div, so it is reachable from the keyboard
            and announced, not merely clickable.

            Below the drawer (z-30) so the panel stays readable, and below the toggles (z-40) so the
            chevron that opened it can still be pressed. */}
          <AnimatePresence>
            {drawerOpen ? (
              <motion.button
                key="scrim"
                type="button"
                tabIndex={-1}
                aria-label={t('panel.dismiss')}
                onClick={closeDrawers}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                // Opacity only, so it keeps its duration under reduced motion: a fade in place is not the
                // travel the setting is about. The panels use `panelTransition`, which does zero theirs.
                transition={{ duration: DURATION_PANEL, ease: EASE_APPLE }}
                className="absolute inset-0 z-20 cursor-default bg-[var(--scrim)]"
              />
            ) : null}
          </AnimatePresence>

          {/* Toggles for the panels live inside the stage now; see the note there. */}
        </div>
      </div>
    </div>
  )
}

interface PanelToggleProps {
  open: boolean
  onClick: () => void
  label: string
  glyph: string
}

function PanelToggle({ open, onClick, label, glyph }: PanelToggleProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-expanded={open}
      // Starts at 24px — the width a thumb can find — and widens under the pointer rather than at rest,
      // so the stage keeps its width until the reader reaches for it. Taller than the row it overlays,
      // which is both a bigger target and calmer to look at.
      className="material pointer-events-auto flex h-14 w-6 items-center justify-center rounded-control
        text-ink-faint shadow-[var(--shadow-card)] transition-all duration-fast
        hover:w-8 hover:text-ink hover:shadow-[var(--shadow-lift)]"
    >
      <span className="text-caption leading-none">{glyph}</span>
    </button>
  )
}
