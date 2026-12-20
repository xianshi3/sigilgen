import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as exportModule from '../src/lib/export'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { normaliseScene, type LogoScene } from '@sigilgen/scene'
import { I18nProvider } from '../src/i18n/I18nProvider'
import type { DesktopBridge } from '../src/lib/desktop'
import { downloadJson } from '../src/lib/export'
import { loadRecentFiles } from '../src/lib/recentFiles'
import { ScenePanel } from '../src/components/panels/ScenePanel'
import { useStudio } from '../src/store/useStudio'

// Saving writes through the download helper; the test asserts the file name and the document it was
// handed, not the browser's download machinery.
vi.mock('../src/lib/export', async importOriginal => {
  const actual = await importOriginal<typeof exportModule>()
  return { ...actual, downloadJson: vi.fn() }
})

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
    title: 'Acme',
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
  vi.clearAllMocks()
  act(() => {
    useStudio.setState({
      name: 'Acme',
      mode: 'draw',
      scene: scene(),
      sceneSelection: null,
      sceneTool: 'select',
      snap: true,
      past: [],
      future: [],
      recentFiles: [],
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

  it('lists group children nested and groups a selected subset', () => {
    act(() => {
      useStudio.setState({
        scene: normaliseScene({
          version: 1,
          size: 512,
          palette: 'ink-monolith',
          elements: [
            {
              id: 'group-1',
              type: 'group',
              name: 'Badge',
              children: [{ id: 'child-1', type: 'circle', name: 'Dot', cx: 10, cy: 10, r: 5 }],
            },
            { id: 'rect-1', type: 'rect', name: 'Plate', x: 20, y: 20, width: 40, height: 40 },
          ],
        }),
        sceneSelection: null,
        sceneSelectionIds: [],
      })
    })
    renderPanel()
    const rows = screen.getAllByRole('listitem')
    expect(rows.map(row => row.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Badge'), expect.stringContaining('Dot')])
    )
    fireEvent.click(screen.getByRole('button', { name: 'Plate' }))
    fireEvent.click(screen.getByRole('button', { name: 'Badge' }), { shiftKey: true })
    expect(useStudio.getState().sceneSelectionIds).toEqual(['rect-1', 'group-1'])
    fireEvent.click(screen.getByRole('button', { name: 'Group selected' }))
    expect(useStudio.getState().scene?.elements).toHaveLength(1)
    expect(useStudio.getState().scene?.elements[0]?.type).toBe('group')
  })

  it('saves the document as a scene file and remembers it', async () => {
    renderPanel()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    expect(vi.mocked(downloadJson)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(downloadJson)).toHaveBeenCalledWith(
      'acme.scene.json',
      expect.objectContaining({ size: 512 })
    )
    // The button confirms the save for a moment rather than leaving the reader guessing.
    await screen.findByRole('button', { name: 'Saved' })
    expect(loadRecentFiles().map(file => file.title)).toEqual(['Acme'])
    expect(useStudio.getState().recentFiles.map(file => file.title)).toEqual(['Acme'])
  })

  it('opens a scene file the reader picks', async () => {
    const { container } = renderPanel()
    const input = container.querySelector('input[type="file"]')
    if (input === null) {
      throw new Error('the panel needs a file input')
    }
    const loaded = normaliseScene({
      version: 1,
      title: 'Loaded',
      size: 512,
      palette: null,
      elements: [],
    })
    const file = new File([JSON.stringify(loaded)], 'loaded.scene.json', {
      type: 'application/json',
    })
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } })
    })
    expect(useStudio.getState().scene?.title).toBe('Loaded')
    expect(useStudio.getState().mode).toBe('draw')
    expect(useStudio.getState().recentFiles.map(entry => entry.title)).toEqual(['Loaded'])
  })

  it('says why a file could not be opened and keeps the drawing', async () => {
    const { container } = renderPanel()
    const input = container.querySelector('input[type="file"]')
    if (input === null) {
      throw new Error('the panel needs a file input')
    }
    const file = new File(['{ not json'], 'broken.json', { type: 'application/json' })
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } })
    })
    expect(screen.getByRole('alert').textContent).toBe('That file is not valid JSON.')
    expect(useStudio.getState().scene?.elements).toHaveLength(2)
  })

  it('reopens a recent document and can forget one', async () => {
    const other = normaliseScene({
      version: 1,
      title: 'Poster',
      size: 512,
      palette: null,
      elements: [],
    })
    act(() => {
      useStudio.getState().rememberRecent(other, 'Poster')
    })
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /Recent files/ }))
    fireEvent.click(screen.getByRole('button', { name: /Poster/ }))
    expect(useStudio.getState().scene?.title).toBe('Poster')
    expect(useStudio.getState().scene?.elements).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Remove from recent files' }))
    expect(useStudio.getState().recentFiles).toEqual([])
    expect(loadRecentFiles()).toEqual([])
  })

  it('opens through the desktop native dialog when the shell is present', async () => {
    const bridge: DesktopBridge = {
      platform: 'win32',
      saveSvg: vi.fn(async () => ({ saved: false })),
      saveDocument: vi.fn(async () => ({ saved: false })),
      openDocument: vi.fn(async () => ({
        opened: true,
        contents: JSON.stringify({ version: 1, title: 'Native', size: 512, elements: [] }),
      })),
      copyText: vi.fn(async () => true),
      onFullScreenChange: vi.fn(() => () => {}),
      onMenuAction: vi.fn(() => () => {}),
      setTitlebarTheme: vi.fn(),
    }
    window.sigilgenDesktop = bridge
    try {
      renderPanel()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Open…' }))
      })
      expect(bridge.openDocument).toHaveBeenCalledTimes(1)
      expect(useStudio.getState().scene?.title).toBe('Native')
      expect(useStudio.getState().mode).toBe('draw')
      expect(useStudio.getState().recentFiles.map(entry => entry.title)).toEqual(['Native'])
    } finally {
      delete window.sigilgenDesktop
    }
  })
})

afterEach(() => {
  delete window.sigilgenDesktop
})
