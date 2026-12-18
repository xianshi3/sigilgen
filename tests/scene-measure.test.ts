import { describe, expect, it } from 'vitest'
import {
  SceneError,
  measureScene,
  normaliseScene,
  sceneElementBounds,
  sceneElementInkBounds,
} from '../src/scene'

describe('scene ink measurement', () => {
  it('measures text by its painted ink rather than its layout box', () => {
    const scene = normaliseScene({
      size: 512,
      elements: [
        {
          type: 'text',
          name: 'Initial',
          text: 'A',
          font: 'inter-bold',
          x: 56,
          y: 206,
          width: 400,
          height: 100,
          fill: '#000000',
        },
      ],
    })
    const [element] = scene.elements
    if (element === undefined) throw new Error('element missing')
    const box = sceneElementBounds(element)
    const ink = sceneElementInkBounds(element, scene)
    expect(box).not.toBeNull()
    expect(ink).not.toBeNull()
    // The layout box is the whole 400-unit field; the letter paints a much narrower ink box.
    expect(ink?.width).toBeLessThan(box?.width ?? 0)
    expect(ink?.x).toBeGreaterThan(box?.x ?? 0)
    const measured = measureScene(scene)
    expect(measured.ink).toEqual(ink)
    // fitText centres the ink on the box centre, which is the canvas centre here.
    expect(measured.offset.x).toBeCloseTo(0, 0)
    expect(measured.offset.y).toBeCloseTo(0, 0)
  })

  it('counts strokes at half their width and applies element transforms', () => {
    const scene = normaliseScene({
      size: 512,
      elements: [
        {
          type: 'path',
          name: 'Rule',
          d: 'M 100 100 L 200 100',
          fill: 'none',
          stroke: '#000000',
          strokeWidth: 8,
        },
        {
          type: 'rect',
          name: 'Moved',
          x: 0,
          y: 0,
          width: 20,
          height: 10,
          fill: '#000000',
          translate: [300, 200],
        },
      ],
    })
    const [rule, moved] = scene.elements
    if (rule === undefined || moved === undefined) throw new Error('elements missing')
    const ruleInk = sceneElementInkBounds(rule, scene)
    expect(ruleInk).toEqual({ x: 96, y: 96, width: 108, height: 8 })
    expect(sceneElementInkBounds(moved, scene)).toEqual({ x: 300, y: 200, width: 20, height: 10 })

    const measured = measureScene(scene)
    expect(measured.ink).toEqual({ x: 96, y: 96, width: 224, height: 114 })
    expect(measured.offset).toEqual({
      x: 96 + 224 / 2 - 256,
      y: 96 + 114 / 2 - 256,
    })
  })

  it('lists hidden elements but leaves them out of the overall ink', () => {
    const measured = measureScene({
      size: 400,
      elements: [
        { type: 'rect', name: 'On', x: 20, y: 20, width: 40, height: 40, fill: '#000000' },
        {
          type: 'rect',
          name: 'Off',
          x: 200,
          y: 200,
          width: 120,
          height: 120,
          hidden: true,
          fill: '#000000',
        },
      ],
    })
    expect(measured.elements).toHaveLength(2)
    expect(measured.elements[1]).toMatchObject({ name: 'Off', hidden: true })
    expect(measured.ink).toEqual({ x: 20, y: 20, width: 40, height: 40 })
    expect(measured.offset).toEqual({ x: 40 - 200, y: 40 - 200 })
  })

  it('returns a null ink box for an empty or fully hidden scene', () => {
    const measured = measureScene({
      size: 256,
      elements: [{ type: 'rect', x: 10, y: 10, width: 20, height: 20, hidden: true }],
    })
    expect(measured.ink).toBeNull()
    expect(measured.offset).toEqual({ x: 0, y: 0 })
    expect(measured.centre).toEqual({ x: 128, y: 128 })
  })

  it('rejects an invalid scene with a scene error', () => {
    expect(() =>
      measureScene({ elements: [{ type: 'rect', x: 0, y: 0, width: 0, height: 1 }] })
    ).toThrow(SceneError)
  })
})
