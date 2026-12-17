import { beforeEach, describe, expect, it } from 'vitest'
import { normaliseScene, type LogoScene } from '@sigilgen/scene'
import {
  forgetRecentFile,
  loadRecentFiles,
  RECENT_LIMIT,
  RECENT_STORAGE_KEY,
  rememberRecentFile,
} from '../src/lib/recentFiles'

/** A document with a title and the requested number of elements. */
function scene(title: string, count = 1): LogoScene {
  return normaliseScene({
    version: 1,
    title,
    size: 512,
    palette: null,
    elements: Array.from({ length: count }, (_, index) => ({
      type: 'circle' as const,
      cx: 64 + index * 32,
      cy: 256,
      r: 24,
    })),
  })
}

beforeEach(() => {
  localStorage.clear()
})

describe('recentFiles', () => {
  it('starts empty', () => {
    expect(loadRecentFiles()).toEqual([])
  })

  it('puts the newest document first and caps the list', () => {
    for (let index = 0; index < RECENT_LIMIT + 2; index++) {
      rememberRecentFile(
        scene(`Document ${index}`),
        `Document ${index}`,
        `2026-12-${String(index + 10)}T10:00:00.000Z`
      )
    }
    const files = loadRecentFiles()
    expect(files).toHaveLength(RECENT_LIMIT)
    expect(files[0]?.title).toBe(`Document ${RECENT_LIMIT + 1}`)
  })

  it('replaces an entry with the same title instead of duplicating it', () => {
    rememberRecentFile(scene('Poster', 1))
    rememberRecentFile(scene('Poster', 3))
    const files = loadRecentFiles()
    expect(files).toHaveLength(1)
    expect(files[0]?.scene.elements).toHaveLength(3)
  })

  it('survives storage that holds rubbish', () => {
    localStorage.setItem(RECENT_STORAGE_KEY, '{ not json')
    expect(loadRecentFiles()).toEqual([])

    localStorage.setItem(
      RECENT_STORAGE_KEY,
      JSON.stringify([{ title: 'Junk', savedAt: '2026-12-10', scene: { elements: 'none' } }])
    )
    expect(loadRecentFiles()).toEqual([])
  })

  it('keeps the readable entries when one is broken', () => {
    localStorage.setItem(
      RECENT_STORAGE_KEY,
      JSON.stringify([
        { title: 'Broken', savedAt: '2026-12-10', scene: { elements: 'none' } },
        { title: 'Good', savedAt: '2026-12-11', scene: scene('Good') },
      ])
    )
    const files = loadRecentFiles()
    expect(files.map(file => file.title)).toEqual(['Good'])
  })

  it('forgets one document and leaves the rest', () => {
    rememberRecentFile(scene('Keep'))
    rememberRecentFile(scene('Drop'))
    const remaining = forgetRecentFile('Drop')
    expect(remaining.map(file => file.title)).toEqual(['Keep'])
    expect(loadRecentFiles().map(file => file.title)).toEqual(['Keep'])
  })

  it('does not need storage at all', () => {
    // Private windows and blocked storage must not stop the studio opening.
    expect(loadRecentFiles(null)).toEqual([])
    expect(() => rememberRecentFile(scene('Nowhere'), 'Nowhere', undefined, null)).not.toThrow()
    expect(forgetRecentFile('Nowhere', null)).toEqual([])
  })
})
