import type { LogoResult } from '@sigilgen/types'
import { downloadSvg, fileStem } from './export'
import { saveSceneDocument, sceneTitle } from './sceneFile'
import { applyEdits } from './svgParts'
import { useStudio } from '../store/useStudio'

/**
 * Saves whatever the studio is working on.
 *
 * The three routes to a save — the File section's button, the `Cmd/Ctrl+S` chord and the desktop shell's
 * File menu — all mean the same thing by "save", so they all come through here. Which file that is
 * follows the workspace: in the draw workspace the document is the work, so it is written as a
 * `.scene.json`; in the generator the work is the mark, so the concept's SVG is written, edits included.
 *
 * @param concept - The concept on screen, if there is one.
 * @param name - The brand name, used for the file name.
 * @param untitled - The reader's word for a document with no name.
 * @returns `true` when a file was written, `false` when there was nothing to save or the reader
 *   cancelled the dialog.
 */
export async function saveCurrentDocument(
  concept: LogoResult | undefined,
  name: string,
  untitled: string
): Promise<boolean> {
  const state = useStudio.getState()
  if (state.mode === 'draw') {
    const scene = state.scene
    if (scene === null) {
      return false
    }
    const title = sceneTitle(scene, untitled)
    const saved = await saveSceneDocument(scene, title)
    if (saved) {
      state.rememberRecent(scene, title)
    }
    return saved
  }

  if (concept === undefined) {
    return false
  }
  const edits = state.edits[concept.seed] ?? []
  return downloadSvg(concept, fileStem(name), applyEdits(concept.svg, edits))
}
