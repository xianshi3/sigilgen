import { describe, expect, it } from 'vitest'
import {
  MAX_SCENE_FILE_BYTES,
  parseSceneFile,
  readSceneFile,
  SceneFileError,
  sceneFileName,
} from '../src/lib/sceneFile'

/** A minimal document that `normaliseScene` accepts. */
const SCENE = {
  version: 1,
  title: 'Demo',
  size: 512,
  palette: 'ink-monolith',
  elements: [
    { type: 'rect', x: 64, y: 64, width: 384, height: 384, fill: 'primary' },
    { type: 'circle', cx: 256, cy: 256, r: 96, fill: 'accent' },
  ],
}

/** Runs a parser and returns the error code, or `undefined` when it did not throw. */
function codeOf(run: () => unknown): string | undefined {
  try {
    run()
    return undefined
  } catch (error) {
    return error instanceof SceneFileError ? error.code : 'other'
  }
}

describe('parseSceneFile', () => {
  it('reads a bare scene document', () => {
    const scene = parseSceneFile(JSON.stringify(SCENE))
    expect(scene.size).toBe(512)
    expect(scene.elements).toHaveLength(2)
    expect(scene.elements[0]?.id).toBeTruthy()
  })

  it('unwraps a document that carries the scene under a key', () => {
    const scene = parseSceneFile(JSON.stringify({ kind: 'sigilgen.scene', scene: SCENE }))
    expect(scene.elements).toHaveLength(2)
  })

  it('names malformed JSON', () => {
    expect(codeOf(() => parseSceneFile('{ not json'))).toBe('json')
  })

  it('names JSON that is not a scene', () => {
    expect(codeOf(() => parseSceneFile('{"elements": "none"}'))).toBe('shape')
    expect(codeOf(() => parseSceneFile('[]'))).toBe('shape')
  })
})

describe('readSceneFile', () => {
  it('refuses an oversized file before reading it', async () => {
    const file = {
      size: MAX_SCENE_FILE_BYTES + 1,
      text: () => Promise.reject(new Error('should not be read')),
    } as unknown as File
    await expect(readSceneFile(file)).rejects.toMatchObject({ code: 'size' })
  })

  it('reads a file the reader picked', async () => {
    const file = new File([JSON.stringify(SCENE)], 'demo.scene.json', { type: 'application/json' })
    await expect(readSceneFile(file)).resolves.toMatchObject({ size: 512 })
  })
})

describe('sceneFileName', () => {
  it('folds diacritics and appends the scene extension', () => {
    expect(sceneFileName('Café Über')).toBe('cafe-uber.scene.json')
  })

  it('falls back to logo when the title has nothing usable', () => {
    expect(sceneFileName('***')).toBe('logo.scene.json')
  })
})
