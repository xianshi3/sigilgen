import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { normaliseScene, type LogoScene } from '@sigilgen/scene'
import { I18nProvider } from '../src/i18n/I18nProvider'
import { ScenePanel } from '../src/components/panels/ScenePanel'
import { useStudio } from '../src/store/useStudio'

/**
 * The draw workspace's left panel.
 *
 * The store cases already cover what an edit does to the document; these are about the controls being
 * reachable at all. The panel is the only place a reader can see undo, redo and snapping while drawing,
 * so a control that is missing or disabled for the wrong reason is a defect no store test would catch.
 */

/** Two elements, so front-to-back order is observable. */
function scene(): LogoScene {
  return normaliseScene({
    version: 1,
    size: 512,
    palette: 'ink-monolith',
    elements: [
      {
        id: 'rect-1',
        type: 'rect',
        name: 'Back plate',
        x: 100,
        y: 100,
        width: 100,
        height: 80,
        fill: 'primary',
      },
      { id: 'circle-1', type: 'circle', name: 'Dot', cx: 256, cy: 256, r: 40, fill: 'accent' },
    ],
  })
}

beforeEach(() => {
  localStorage.clear()
  act(() => {
    useStudio.setState({
      mode: 'draw',
      scene: scene(),
      sceneSelection: null,
      sceneTool: 'select',
      snap: true,
      past: [],
      future: [],
    })
  })
})

function renderPanel() {
  return render(
    <I18nProvider initialLocale="en">
      <ScenePanel onImport={() => {}} onNew={() => {}} />
    </I18nProvider>
  )
}

describe('ScenePanel', () => {
  it('offers undo and redo, disabled until there is history', () => {
    renderPanel()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled()

    act(() => {
      useStudio.getState().removeSceneElement('circle-1')
    })
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(useStudio.getState().scene?.elements.map(element => element.id)).toContain('circle-1')
    expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled()
  })

  it('keeps the snapping preference beside the tools', () => {
    // Snapping applies to dragging on the canvas, which is what the reader is about to do, and the store
    // persists it. It used to be reachable only from the generated workspace's edit section.
    renderPanel()
    const snap = screen.getByRole('checkbox', { name: 'Snap to guides' })
    expect(snap).toBeChecked()

    fireEvent.click(snap)
    expect(useStudio.getState().snap).toBe(false)
  })

  it('lists layers front to back and selects the one that is clicked', () => {
    renderPanel()
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]?.textContent).toContain('Dot')
    expect(rows[1]?.textContent).toContain('Back plate')

    fireEvent.click(screen.getByRole('button', { name: 'Back plate' }))
    expect(useStudio.getState().sceneSelection).toBe('rect-1')
  })

  it('gives every layer control a full-height target', () => {
    // 28px rows next to 32px fields were the kind of difference nobody can name and everybody can feel.
    renderPanel()
    const hideButtons = screen.getAllByRole('button', { name: 'Hide' })
    expect(hideButtons).toHaveLength(2)
    expect(hideButtons.every(button => button.className.includes('h-8'))).toBe(true)
  })
})
