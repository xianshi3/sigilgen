import type { LogoResult } from '@sigilgen/types'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../src/i18n/I18nProvider'
import { useDesktopCommands } from '../src/hooks/useDesktopCommands'
import type { DesktopBridge, MenuAction } from '../src/lib/desktop'
import { blankScene } from '../src/lib/sceneEdit'
import { useStudio } from '../src/store/useStudio'

/**
 * The native menu's route into the studio.
 *
 * The menu lives in the main process, but the decisions it carries are the renderer's: Save must export
 * the concept on screen with its edits, and Undo in a text field must stay a text undo. These tests pin
 * that split without launching Electron.
 */

/**
 * A complete bridge stub with the menu subscription captured.
 *
 * @returns The bridge and a way to dispatch a menu action.
 */
function menuBridge(): { bridge: DesktopBridge; dispatch: (action: MenuAction) => void } {
  let listener: ((action: MenuAction) => void) | undefined
  const bridge: DesktopBridge = {
    platform: 'win32',
    saveSvg: vi.fn(async () => ({ saved: true, filePath: 'C:/acme.svg' })),
    saveDocument: vi.fn(async () => ({ saved: true, filePath: 'C:/acme.scene.json' })),
    openDocument: vi.fn(async () => ({ opened: false })),
    copyText: vi.fn(async () => true),
    onFullScreenChange: vi.fn(() => () => {}),
    onMenuAction: vi.fn(callback => {
      listener = callback
      return () => {}
    }),
    setTitlebarTheme: vi.fn(),
  }
  return {
    bridge,
    dispatch: action => {
      listener?.(action)
    },
  }
}

/** The smallest concept the save path needs: a seed and some bytes. */
const CONCEPT = {
  seed: 'test-seed',
  svg: '<svg><rect width="10" height="10"/></svg>',
} as LogoResult

/** A concept with a palette, for commands that fall back to the generated mark's palette. */
const PALETTED_CONCEPT = {
  ...CONCEPT,
  palette: { id: 'signal-amber' },
} as LogoResult

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  delete window.sigilgenDesktop
  vi.restoreAllMocks()
})

describe('useDesktopCommands', () => {
  it('saves the active concept through the native dialog', async () => {
    const { bridge, dispatch } = menuBridge()
    window.sigilgenDesktop = bridge
    mountHarness()

    await act(async () => {
      dispatch('save')
    })

    expect(bridge.saveSvg).toHaveBeenCalledTimes(1)
    const [name, contents] = vi.mocked(bridge.saveSvg).mock.calls[0] ?? []
    expect(name).toBe('acme.svg')
    expect(contents).toContain('<svg')
  })

  it('routes undo to the studio when the page has focus', () => {
    const { bridge, dispatch } = menuBridge()
    window.sigilgenDesktop = bridge
    const undo = vi.spyOn(useStudio.getState(), 'undo').mockImplementation(() => {})
    mountHarness()

    act(() => {
      dispatch('undo')
    })

    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('leaves undo to a focused field, so typing is not rewritten as a design edit', () => {
    const { bridge, dispatch } = menuBridge()
    window.sigilgenDesktop = bridge
    const execCommand = vi.fn(() => true)
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand })
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    mountHarness()

    act(() => {
      dispatch('undo')
    })

    expect(execCommand).toHaveBeenCalledWith('undo')
    input.remove()
  })

  it('opens a scene through the native dialog and remembers it', async () => {
    const { bridge, dispatch } = menuBridge()
    vi.mocked(bridge.openDocument).mockResolvedValue({
      opened: true,
      contents: JSON.stringify({ version: 1, title: 'Opened', size: 512, elements: [] }),
    })
    window.sigilgenDesktop = bridge
    act(() => {
      useStudio.setState({
        mode: 'generate',
        scene: null,
        recentFiles: [],
        sceneFileError: null,
      })
    })
    mountHarness()

    await act(async () => {
      dispatch('open')
    })

    const state = useStudio.getState()
    expect(state.mode).toBe('draw')
    expect(state.scene?.title).toBe('Opened')
    expect(state.recentFiles.map(file => file.title)).toEqual(['Opened'])
    expect(state.sceneFileError).toBeNull()
  })

  it('brings up the draw workspace with the reason when a native open fails', async () => {
    const { bridge, dispatch } = menuBridge()
    vi.mocked(bridge.openDocument).mockResolvedValue({
      opened: false,
      code: 'shape',
      error: 'Invalid scene document.',
    })
    window.sigilgenDesktop = bridge
    act(() => {
      useStudio.setState({ mode: 'generate', scene: null, sceneFileError: null })
    })
    mountHarness()

    await act(async () => {
      dispatch('open')
    })

    expect(useStudio.getState().mode).toBe('draw')
    expect(useStudio.getState().scene).toBeNull()
    expect(useStudio.getState().sceneFileError).toBe('shape')
  })

  it('leaves the workspace alone when the native open dialog is cancelled', async () => {
    const { bridge, dispatch } = menuBridge()
    window.sigilgenDesktop = bridge
    act(() => {
      useStudio.setState({ mode: 'generate', scene: null, sceneFileError: null, recentFiles: [] })
    })
    mountHarness()

    await act(async () => {
      dispatch('open')
    })

    expect(useStudio.getState().mode).toBe('generate')
    expect(useStudio.getState().scene).toBeNull()
    expect(useStudio.getState().recentFiles).toEqual([])
  })

  it('starts a blank draw document with the current palette and keeps design settings', () => {
    const { bridge, dispatch } = menuBridge()
    window.sigilgenDesktop = bridge
    const previous = blankScene('cobalt-forge')
    act(() => {
      useStudio.setState({
        name: 'Northwind',
        keywords: 'coffee, bakery',
        brief: 'A neighbourhood roastery',
        palette: 'cobalt-forge',
        font: 'inter-bold',
        mode: 'generate',
        scene: previous,
        sceneSelection: 'old-element',
        sceneSelectionIds: ['old-element'],
        sceneTool: 'rect',
        sceneFileError: 'shape',
        past: [],
        future: [],
      })
    })
    mountHarness()

    act(() => {
      dispatch('new')
    })

    let state = useStudio.getState()
    expect(state.mode).toBe('draw')
    expect(state.scene).not.toBe(previous)
    expect(state.scene?.palette).toBe('cobalt-forge')
    expect(state.scene?.elements).toEqual([])
    expect(state.sceneSelection).toBeNull()
    expect(state.sceneSelectionIds).toEqual([])
    expect(state.sceneTool).toBe('select')
    expect(state.sceneFileError).toBeNull()
    expect(state.name).toBe('Northwind')
    expect(state.keywords).toBe('coffee, bakery')
    expect(state.brief).toBe('A neighbourhood roastery')
    expect(state.palette).toBe('cobalt-forge')
    expect(state.font).toBe('inter-bold')

    act(() => {
      dispatch('undo')
    })

    state = useStudio.getState()
    expect(state.scene).toBe(previous)
  })

  it('uses the active concept palette when the first scene starts from the generator', () => {
    const { bridge, dispatch } = menuBridge()
    window.sigilgenDesktop = bridge
    act(() => {
      useStudio.setState({
        mode: 'generate',
        scene: null,
        sceneFileError: null,
        past: [],
        future: [],
      })
    })
    mountHarness(PALETTED_CONCEPT)

    act(() => {
      dispatch('new')
    })

    const state = useStudio.getState()
    expect(state.mode).toBe('draw')
    expect(state.scene?.palette).toBe('signal-amber')
    expect(state.scene?.elements).toEqual([])
  })

  it('falls back to the default palette when there is no scene or concept', () => {
    const { bridge, dispatch } = menuBridge()
    window.sigilgenDesktop = bridge
    act(() => {
      useStudio.setState({
        mode: 'generate',
        scene: null,
        sceneFileError: null,
        past: [],
        future: [],
      })
    })
    mountHarness(null)

    act(() => {
      dispatch('new')
    })

    const state = useStudio.getState()
    expect(state.mode).toBe('draw')
    expect(state.scene?.palette).toBe('ink-monolith')
    expect(state.scene?.elements).toEqual([])
  })
})

/** A component whose only job is to install the hook. */
function Harness({ concept }: { concept?: LogoResult }): null {
  useDesktopCommands(concept, 'Acme')
  return null
}

/**
 * Mounts the hook where it runs in the app: inside the localization provider.
 *
 * @param concept - Concept to expose as active; `null` simulates an empty generator canvas.
 */
function mountHarness(concept: LogoResult | null = CONCEPT): void {
  render(
    <I18nProvider initialLocale="en">
      <Harness concept={concept ?? undefined} />
    </I18nProvider>
  )
}
