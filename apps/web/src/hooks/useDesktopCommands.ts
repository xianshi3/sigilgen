import { useEffect } from 'react'
import type { LogoResult } from '@sigilgen/types'
import { useI18n } from '../i18n/I18nProvider'
import { desktopBridge } from '../lib/desktop'
import { saveCurrentDocument } from '../lib/documentActions'
import { openSceneDocument, sceneTitle } from '../lib/sceneFile'
import { isTypingTarget } from '../lib/typing'
import { useStudio } from '../store/useStudio'

/**
 * Connects the native menu to the studio.
 *
 * The menu's Save item writes whatever the workspace holds — the drawing document in the draw
 * workspace, the concept on screen with its edits otherwise — and it shares that decision with the save
 * chord, so a reader who learns one has learned the other. Its Undo/Redo items respect the same rule the
 * keyboard shortcut does: inside a field they mean "undo my typing", everywhere else they mean "undo my
 * edit". Keeping that decision here rather than in the main process means the menu and the shortcut
 * cannot disagree.
 *
 * @param concept - The concept currently on screen, if any.
 * @param name - The brand name, used for the suggested file name.
 */
export function useDesktopCommands(concept: LogoResult | undefined, name: string): void {
  const { t } = useI18n()

  useEffect(() => {
    const bridge = desktopBridge()
    if (bridge === null) {
      return
    }
    return bridge.onMenuAction(action => {
      const state = useStudio.getState()
      if (action === 'new') {
        state.createScene(state.scene?.palette ?? concept?.palette.id ?? 'ink-monolith')
        state.setMode('draw')
        return
      }
      if (action === 'save') {
        void saveCurrentDocument(concept, name, t('file.untitled'))
        return
      }
      if (action === 'open') {
        void openSceneDocument().then(result => {
          const current = useStudio.getState()
          if (result.status === 'opened') {
            current.openScene(result.scene)
            current.rememberRecent(result.scene, sceneTitle(result.scene, t('file.untitled')))
          } else if (result.status === 'error') {
            // A failed open belongs where the reader can read why: bring the drawing workspace up with
            // the reason in its File section instead of leaving the command silent.
            current.setMode('draw')
            current.setSceneFileError(result.code)
          }
        })
        return
      }

      if (isTypingTarget(document.activeElement)) {
        // Chromium still implements the editing commands for focused fields, and the menu item has
        // already swallowed the shortcut before the page sees it.
        document.execCommand(action === 'undo' ? 'undo' : 'redo')
        return
      }

      if (action === 'undo') {
        state.undo()
      } else {
        state.redo()
      }
    })
  }, [concept, name, t])
}
