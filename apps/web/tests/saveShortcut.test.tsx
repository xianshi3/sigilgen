import type { LogoResult } from '@sigilgen/types'
import { normaliseScene, type LogoScene } from '@sigilgen/scene'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as exportModule from '../src/lib/export'
import { I18nProvider } from '../src/i18n/I18nProvider'
import { useSaveShortcut } from '../src/hooks/useSaveShortcut'
import type { DesktopBridge } from '../src/lib/desktop'
import { downloadJson, downloadSvg } from '../src/lib/export'
import { useStudio } from '../src/store/useStudio'

// The save path ends in a download or a native dialog; neither is jsdom's business. What this file
// asserts is which of them runs, under what name, and what the studio remembers afterwards.
vi.mock('../src/lib/export', async importOriginal => {
  const actual = await importOriginal<typeof exportModule>()
  return { ...actual, downloadJson: vi.fn(), downloadSvg: vi.fn(async () => true) }
})

const CONCEPT = {
  seed: 'test-seed',
  svg: '<svg><rect width="10" height="10"/></svg>',
} as LogoResult

/** A document with a title and one element. */
function poster(): LogoScene {
  return normaliseScene({
    version: 1,
    title: 'Poster',
    size: 512,
    palette: null,
    elements: [{ type: 'circle', cx: 256, cy: 256, r: 40 }],
  })
}

/** Mounts the shortcut hook over an I18n provider. */
function Harness(): null {
  useSaveShortcut(CONCEPT, 'Acme')
  return null
}

function mount(): void {
  render(
    <I18nProvider initialLocale="en">
      <Harness />
    </I18nProvider>
  )
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  act(() => {
    useStudio.setState({
      name: 'Acme',
      mode: 'draw',
      scene: poster(),
      recentFiles: [],
      edits: {},
      past: [],
      future: [],
    })
  })
})

afterEach(() => {
  delete window.sigilgenDesktop
})

describe('save shortcut', () => {
  it('writes the drawing document on Cmd/Ctrl+S and remembers it', async () => {
    mount()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    })
    expect(vi.mocked(downloadJson)).toHaveBeenCalledWith(
      'poster.scene.json',
      expect.objectContaining({ title: 'Poster' })
    )
    expect(useStudio.getState().recentFiles.map(entry => entry.title)).toEqual(['Poster'])
  })

  it('accepts the Meta chord too', async () => {
    mount()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true }))
    })
    expect(vi.mocked(downloadJson)).toHaveBeenCalledTimes(1)
  })

  it('saves the edited SVG in the generator workspace', async () => {
    act(() => {
      useStudio.setState({
        mode: 'generate',
        scene: null,
        edits: { 'test-seed': [{ dx: 4, dy: 0, scale: 1, rotate: 0 }] },
      })
    })
    mount()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    })
    expect(vi.mocked(downloadSvg)).toHaveBeenCalledTimes(1)
    const [concept, stem] = vi.mocked(downloadSvg).mock.calls[0] ?? []
    expect(concept).toBe(CONCEPT)
    expect(stem).toBe('acme')
  })

  it('still saves while a field has focus', async () => {
    mount()
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))
    })
    expect(vi.mocked(downloadJson)).toHaveBeenCalledTimes(1)
    input.remove()
  })

  it('ignores other chords the browser still owns', () => {
    mount()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, shiftKey: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }))
    expect(vi.mocked(downloadJson)).not.toHaveBeenCalled()
    expect(vi.mocked(downloadSvg)).not.toHaveBeenCalled()
  })

  it('does not remember a document whose dialog was cancelled', async () => {
    const bridge: DesktopBridge = {
      platform: 'win32',
      saveSvg: vi.fn(async () => ({ saved: true })),
      saveDocument: vi.fn(async () => ({ saved: false })),
      openDocument: vi.fn(async () => ({ opened: false })),
      copyText: vi.fn(async () => true),
      onFullScreenChange: vi.fn(() => () => {}),
      onMenuAction: vi.fn(() => () => {}),
      setTitlebarTheme: vi.fn(),
    }
    window.sigilgenDesktop = bridge
    mount()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    })
    expect(bridge.saveDocument).toHaveBeenCalledTimes(1)
    expect(vi.mocked(downloadJson)).not.toHaveBeenCalled()
    expect(useStudio.getState().recentFiles).toEqual([])
  })
})
