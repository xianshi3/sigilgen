import { useEffect } from 'react'
import type { LogoResult } from '@sigilgen/types'
import { useI18n } from '../i18n/I18nProvider'
import { saveCurrentDocument } from '../lib/documentActions'

/**
 * The save chord.
 *
 * `Cmd/Ctrl+S` is the one shortcut a reader tries before looking for a button, and in a browser it means
 * "save this page" — never what a design tool means. The desktop shell answers the chord in its File
 * menu, so this listener is what the browser build needs for the two to behave alike; inside the shell
 * the menu has already consumed the key.
 *
 * It fires inside a text field too. Every other shortcut defers to the field, because undo and typing
 * belong to it, but a save is not text editing: a reader who renames a document and reaches for the
 * chord expects the document to be written.
 *
 * @param concept - The concept on screen, used when the generator workspace is open.
 * @param name - The brand name, used for the file name.
 */
export function useSaveShortcut(concept: LogoResult | undefined, name: string): void {
  const { t } = useI18n()

  useEffect(() => {
    /**
     * @param event - The key press.
     */
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return
      }
      if (event.key.toLowerCase() !== 's') {
        return
      }
      event.preventDefault()
      void saveCurrentDocument(concept, name, t('file.untitled'))
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [concept, name, t])
}
