import { describe, expect, it } from 'vitest'
import { generateLogo } from '../src/generate'
import {
  SceneError,
  duplicateSceneElement,
  normaliseScene,
  renderScene,
  resolveSceneColour,
  sceneElementBounds,
  sceneElementToSvg,
  sceneFromLogo,
  sceneToSvgElements,
} from '../src/scene'

/**
 * Every element type in the scene document, through normalisation, rendering and measurement.
 *
 * `scene.test.ts` pins the document's contract — defaults, palette roles, path safety, import from a
 * generated concept. This file covers the shapes that contract is made of: the six primitives the
 * generator never draws (ellipse, polygon, star, ring) and the per-type paths through bounds and
 * serialisation that a scene edited by hand actually takes.
 */

/** A scene holding one element, already normalised. */
function one(element: Record<string, unknown>, scene: Record<string, unknown> = {}) {
  return normaliseScene({ ...scene, elements: [element] })
}

/** The first element of a normalised single-element scene. */
function first(element: Record<string, unknown>, scene: Record<string, unknown> = {}) {
  const normal = one(element, scene)
  const [only] = normal.elements
  if (only === undefined) {
    throw new Error('the scene lost its only element')
  }
  return { element: only, scene: normal }
}

describe('element types', () => {
  it('keeps an ellipse and clamps a centre that leaves the canvas', () => {
    const { element } = first({ type: 'ellipse', cx: 9000, cy: -9000, rx: 40, ry: 20 })
    expect(element).toMatchObject({ type: 'ellipse', cx: 512 * 5, cy: -512 * 4, rx: 40, ry: 20 })
  })

  it('requires both radii on an ellipse', () => {
    expect(() => one({ type: 'ellipse', cx: 10, cy: 10, rx: 5 })).toThrow(
      /ry must be a finite number/
    )
  })

  it('accepts a polygon and clamps its points to the canvas band', () => {
    const { element } = first({
      type: 'polygon',
      points: [
        [10, 10],
        [5000, 10],
        [10, 60],
      ],
    })
    expect(element).toMatchObject({
      type: 'polygon',
      points: [
        [10, 10],
        [512 * 5, 10],
        [10, 60],
      ],
    })
  })

  it('rejects a polygon with too few points or a malformed one', () => {
    expect(() =>
      one({
        type: 'polygon',
        points: [
          [0, 0],
          [1, 1],
        ],
      })
    ).toThrow(/3 to 256 points/)
    expect(() => one({ type: 'polygon', points: [[0, 0], [1, 1], [2]] })).toThrow(
      /must be \[x, y\]/
    )
  })

  it('pulls a star inner radius inside its outer one and its points into range', () => {
    const { element } = first({
      type: 'star',
      cx: 200,
      cy: 200,
      outer: 60,
      inner: 90,
      points: 40,
    })
    expect(element).toMatchObject({ type: 'star', outer: 60, points: 24, rotation: -90 })
    expect(element.type === 'star' ? element.inner : null).toBeCloseTo(59.4, 2)
  })

  it('keeps a ring weight just under the smaller radius', () => {
    const { element } = first({ type: 'ring', cx: 100, cy: 100, rx: 50, ry: 30, weight: 40 })
    expect(element.type === 'ring' ? element.weight : null).toBeCloseTo(29.99, 2)
  })

  it('keeps valid path data as written', () => {
    const d = 'M 0 0 L 10 0 L 10 10 Z'
    const { element } = first({ type: 'path', d })
    expect(element).toMatchObject({ type: 'path', d })
  })

  it('rejects empty path data', () => {
    expect(() => one({ type: 'path', d: '   ' })).toThrow(/non-empty d/)
  })

  it('honours an explicit typeface and rejects one the brain does not have', () => {
    const { element } = first({
      type: 'text',
      text: 'Acme',
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      font: 'inter-bold',
    })
    expect(element).toMatchObject({ type: 'text', font: 'inter-bold' })
    expect(() =>
      one({ type: 'text', text: 'Acme', x: 0, y: 0, width: 10, height: 10, font: 'comic-sans' })
    ).toThrow(/unknown font "comic-sans"/)
  })

  it('rejects a pictogram key the brain does not have', () => {
    expect(() => one({ type: 'icon', key: 'unicorn', x: 0, y: 0, size: 24 })).toThrow(
      /unknown icon key "unicorn"/
    )
  })

  it('rejects an element that is not an object', () => {
    expect(() => normaliseScene({ elements: ['rect'] })).toThrow(/must be an object/)
  })
})

describe('rendering every element type', () => {
  it('emits the primitive each type names', () => {
    const { element, scene } = first({ type: 'ellipse', cx: 50, cy: 60, rx: 20, ry: 10 })
    expect(sceneElementToSvg(element, scene).tag).toBe('ellipse')

    const circle = first({ type: 'circle', cx: 50, cy: 50, r: 10 })
    expect(sceneElementToSvg(circle.element, circle.scene).tag).toBe('circle')

    const rect = first({ type: 'rect', x: 0, y: 0, width: 10, height: 10 })
    expect(sceneElementToSvg(rect.element, rect.scene).tag).toBe('rect')
  })

  it('draws a polygon, a star and a ring as paths', () => {
    const svg = renderScene({
      elements: [
        {
          type: 'polygon',
          points: [
            [10, 10],
            [90, 10],
            [10, 90],
          ],
        },
        { type: 'star', cx: 200, cy: 200, outer: 40, inner: 18, points: 5 },
        { type: 'ring', cx: 350, cy: 200, rx: 40, ry: 40, weight: 8 },
      ],
    })
    expect(svg).toContain('<path')
    expect(svg).not.toContain('<polygon')
    expect(svg).not.toContain('<ellipse')
    expect(svg).not.toContain('<polyline')
  })

  it('cuts a ring with two sub-paths so its centre stays open', () => {
    const { element, scene } = first({ type: 'ring', cx: 100, cy: 100, rx: 50, ry: 50, weight: 10 })
    const node = sceneElementToSvg(element, scene)
    const d = typeof node.attrs['d'] === 'string' ? node.attrs['d'] : ''
    expect((d.match(/M/g) ?? []).length).toBe(2)
  })

  it('passes path data through untouched', () => {
    const d = 'M 0 0 L 10 0 L 10 10 Z'
    const { element, scene } = first({ type: 'path', d })
    expect(sceneElementToSvg(element, scene).attrs['d']).toBe(d)
  })

  it('sets text in the typeface the element asks for', () => {
    const regular = renderScene({
      font: 'inter-regular',
      elements: [{ type: 'text', text: 'ACME', x: 40, y: 40, width: 300, height: 80 }],
    })
    const bold = renderScene({
      font: 'inter-regular',
      elements: [
        { type: 'text', text: 'ACME', x: 40, y: 40, width: 300, height: 80, font: 'inter-bold' },
      ],
    })
    expect(regular).not.toBe(bold)
  })

  it('renders hidden elements nowhere but keeps them in the document', () => {
    const normal = one({
      type: 'star',
      cx: 100,
      cy: 100,
      outer: 20,
      inner: 9,
      points: 5,
      hidden: true,
    })
    expect(normal.elements).toHaveLength(1)
    expect(sceneToSvgElements(normal)).toHaveLength(0)
  })
})

describe('bounds of every element type', () => {
  it('measures an ellipse, a polygon, a star and a ring', () => {
    const circle = first({ type: 'circle', cx: 50, cy: 60, r: 10 })
    expect(sceneElementBounds(circle.element)).toEqual({ x: 40, y: 50, width: 20, height: 20 })

    const ellipse = first({ type: 'ellipse', cx: 100, cy: 120, rx: 40, ry: 20 })
    expect(sceneElementBounds(ellipse.element)).toEqual({ x: 60, y: 100, width: 80, height: 40 })

    const polygon = first({
      type: 'polygon',
      points: [
        [10, 10],
        [110, 10],
        [10, 60],
      ],
    })
    expect(sceneElementBounds(polygon.element)).toEqual({ x: 10, y: 10, width: 100, height: 50 })

    const star = first({ type: 'star', cx: 200, cy: 200, outer: 60, inner: 27, points: 5 })
    expect(sceneElementBounds(star.element)).toEqual({ x: 140, y: 140, width: 120, height: 120 })

    const ring = first({ type: 'ring', cx: 100, cy: 100, rx: 50, ry: 30, weight: 6 })
    expect(sceneElementBounds(ring.element)).toEqual({ x: 50, y: 70, width: 100, height: 60 })
  })

  it('measures a path by its ink and a text or icon by its box', () => {
    const path = first({ type: 'path', d: 'M 0 0 L 10 0 L 10 10 Z' })
    expect(sceneElementBounds(path.element)).toEqual({ x: 0, y: 0, width: 10, height: 10 })

    const text = first({ type: 'text', text: 'A', x: 30, y: 40, width: 100, height: 50 })
    expect(sceneElementBounds(text.element)).toEqual({ x: 30, y: 40, width: 100, height: 50 })

    const icon = first({ type: 'icon', key: 'rocket', x: 20, y: 30, size: 96 })
    expect(sceneElementBounds(icon.element)).toEqual({ x: 20, y: 30, width: 96, height: 96 })
  })
})

describe('resolveSceneColour', () => {
  it('resolves a role through the palette and passes a literal through', () => {
    const scene = one({ type: 'circle', cx: 10, cy: 10, r: 5 }, { palette: 'ink-monolith' })
    expect(resolveSceneColour('primary', scene)).toMatch(/^#[0-9a-f]{6}$/i)
    expect(resolveSceneColour('#123456', scene)).toBe('#123456')
    expect(resolveSceneColour('none', scene)).toBe('none')
  })

  it('refuses a role with no palette to resolve it', () => {
    const scene = one({ type: 'circle', cx: 10, cy: 10, r: 5 })
    expect(() => resolveSceneColour('accent', scene)).toThrow(/needs a palette/)
  })
})

describe('duplicateSceneElement', () => {
  it('gives a copy its own id and an offset, whatever the type', () => {
    const { element } = first({ type: 'ring', cx: 50, cy: 50, rx: 20, ry: 20, weight: 4 })
    const copy = duplicateSceneElement(element, 'ring-copy')
    expect(copy.id).toBe('ring-copy')
    expect(copy.translate).toEqual([12, 12])
    expect(element.translate).toBeUndefined()
  })

  it('stacks offsets on an element that was already moved', () => {
    const { element } = first({
      type: 'star',
      cx: 50,
      cy: 50,
      outer: 20,
      inner: 9,
      points: 5,
      translate: [3, 4],
    })
    expect(duplicateSceneElement(element, 'copy').translate).toEqual([15, 16])
  })
})

describe('scene errors', () => {
  it('names the element and the field that failed', () => {
    expect(() => normaliseScene({ elements: [{ type: 'rect', x: 0, y: 0, width: 10 }] })).toThrow(
      SceneError
    )
    expect(() => normaliseScene({ elements: [{ type: 'rect', x: 0, y: 0, width: 10 }] })).toThrow(
      /element 1 height must be a finite number/
    )
  })

  it('rejects a document that is not a scene, or one from a future version', () => {
    expect(() => normaliseScene('not a scene')).toThrow(/scene must be an object/)
    expect(() => normaliseScene(null)).toThrow(/scene must be an object/)
    expect(() => normaliseScene({ version: 2, elements: [] })).toThrow(
      /unsupported scene version 2/
    )
    expect(() => normaliseScene({ elements: {} })).toThrow(/elements must be an array/)
  })

  it('refuses a palette or typeface the brain does not have', () => {
    expect(() => normaliseScene({ palette: 'neon-void', elements: [] })).toThrow(
      /unknown palette "neon-void"/
    )
    expect(() => normaliseScene({ font: 'comic-sans', elements: [] })).toThrow(
      /unknown font "comic-sans"/
    )
  })

  it('refuses a malformed translate and an unknown fill rule', () => {
    expect(() => one({ type: 'rect', x: 0, y: 0, width: 10, height: 10, translate: [1] })).toThrow(
      /translate must be \[x, y\]/
    )
    expect(() =>
      one({ type: 'rect', x: 0, y: 0, width: 10, height: 10, fillRule: 'winding' })
    ).toThrow(/fillRule must be "nonzero" or "evenodd"/)
  })

  it('refuses a non-string name and a text element with nothing drawable', () => {
    expect(() => one({ type: 'rect', x: 0, y: 0, width: 10, height: 10, name: 7 })).toThrow(
      /element 1 name must be a string/
    )
    expect(() => one({ type: 'text', text: 42, x: 0, y: 0, width: 10, height: 10 })).toThrow(
      /text must be a string/
    )
    expect(() => one({ type: 'text', text: '!!!', x: 0, y: 0, width: 10, height: 10 })).toThrow(
      /text needs at least one letter or digit/
    )
  })

  it('refuses a path that is not safe or cannot be parsed', () => {
    expect(() => one({ type: 'path', d: 'M 0 0 L 1 1 X 2 2' })).toThrow(
      /not safe or cannot be parsed/
    )
  })
})

describe('paint attributes', () => {
  it('adds stroke, opacity and an even-odd rule only when asked', () => {
    const plain = first({ type: 'rect', x: 0, y: 0, width: 10, height: 10 })
    expect(sceneElementToSvg(plain.element, plain.scene).attrs).toEqual({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      fill: '#111111',
    })

    const painted = first({
      type: 'rect',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      stroke: '#000000',
      strokeWidth: 3,
      opacity: 0.5,
      fillRule: 'evenodd',
    })
    expect(sceneElementToSvg(painted.element, painted.scene).attrs).toMatchObject({
      stroke: '#000000',
      'stroke-width': 3,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: 0.5,
      'fill-rule': 'evenodd',
    })
  })

  it('resolves a background role to none when the palette has no background', () => {
    const scene = one({ type: 'circle', cx: 10, cy: 10, r: 5 }, { palette: 'graphite-signal' })
    expect(resolveSceneColour('background', scene)).toBe('none')
  })

  it('emits crisp caps, joins, miter limit and dash when asked', () => {
    const { element, scene } = first({
      type: 'path',
      d: 'M 10 10 L 90 10 L 90 90',
      fill: 'none',
      stroke: '#000000',
      strokeWidth: 6,
      strokeLinecap: 'butt',
      strokeLinejoin: 'miter',
      strokeMiterlimit: 8,
      dash: [12, 6],
    })
    expect(sceneElementToSvg(element, scene).attrs).toMatchObject({
      fill: 'none',
      stroke: '#000000',
      'stroke-width': 6,
      'stroke-linecap': 'butt',
      'stroke-linejoin': 'miter',
      'stroke-miterlimit': 8,
      'stroke-dasharray': '12 6',
    })
    const svg = renderScene(scene)
    expect(svg).toContain('stroke-linecap="butt"')
    expect(svg).toContain('stroke-linejoin="miter"')
    expect(svg).toContain('stroke-dasharray="12 6"')
  })

  it('refuses invalid stroke caps, joins and dash patterns', () => {
    expect(() =>
      one({ type: 'rect', x: 0, y: 0, width: 10, height: 10, strokeLinecap: 'flat' })
    ).toThrow(/strokeLinecap must be one of/)
    expect(() =>
      one({ type: 'rect', x: 0, y: 0, width: 10, height: 10, strokeLinejoin: 'sharp' })
    ).toThrow(/strokeLinejoin must be one of/)
    expect(() => one({ type: 'rect', x: 0, y: 0, width: 10, height: 10, dash: [] })).toThrow(
      /dash must be an array of 1 to 8 positive numbers/
    )
    expect(() => one({ type: 'rect', x: 0, y: 0, width: 10, height: 10, dash: [0] })).toThrow(
      /dash 1 must be greater than zero/
    )
  })
})

describe('sceneFromLogo edge cases', () => {
  it('imports a plain rectangle that is not the canvas background', () => {
    const logo = generateLogo({ name: 'Northwind', seed: 2 })
    const imported = sceneFromLogo({
      ...logo,
      svg: '<svg viewBox="0 0 100 100"><rect x="10" y="10" width="20" height="30" fill="#ff0000"/></svg>',
    })
    expect(imported.size).toBe(100)
    expect(imported.elements).toHaveLength(1)
    expect(imported.elements[0]).toMatchObject({
      type: 'rect',
      x: 10,
      y: 10,
      width: 20,
      height: 30,
    })
  })

  it('refuses a concept whose only path draws nothing', () => {
    const logo = generateLogo({ name: 'Northwind', seed: 2 })
    expect(() =>
      sceneFromLogo({
        ...logo,
        svg: '<svg viewBox="0 0 100 100"><rect x="0" y="0" width="100" height="100" fill="#ffffff"/><path d=""/></svg>',
      })
    ).toThrow(/no drawable paths/)
  })
})
