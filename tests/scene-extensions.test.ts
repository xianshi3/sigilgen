import { describe, expect, it } from 'vitest'
import {
  SCENE_ELEMENT_TYPES,
  SCENE_JSON_SCHEMA,
  SCENE_GUIDE,
  SceneError,
  critiqueScene,
  lintScene,
  loadCjkFonts,
  measureScene,
  normaliseScene,
  renderScene,
  sceneElementBounds,
  sceneElementToSvg,
  sceneElementWorldBounds,
} from '../src/index'

/** One normalised element and its scene. */
function one(element: Record<string, unknown>, scene: Record<string, unknown> = {}) {
  const normal = normaliseScene({ ...scene, elements: [element] })
  const [only] = normal.elements
  if (only === undefined) {
    throw new Error('the scene lost its only element')
  }
  return { element: only, scene: normal }
}

/** Builds one nested group with a rectangle at the bottom of `depth` groups. */
function nestedElement(depth: number): Record<string, unknown> {
  if (depth === 0) {
    return { type: 'rect', x: 0, y: 0, width: 10, height: 10 }
  }
  return { type: 'group', children: [nestedElement(depth - 1)] }
}

describe('non-square canvases', () => {
  it('accepts width and height independently', () => {
    const scene = normaliseScene({ width: 640, height: 320, elements: [] })
    expect(scene.width).toBe(640)
    expect(scene.height).toBe(320)
    expect(scene.size).toBe(640)
    const svg = renderScene(scene)
    expect(svg).toContain('viewBox="0 0 640 320"')
    expect(svg).toContain('width="640"')
    expect(svg).toContain('height="320"')
  })

  it('derives the height from an aspect ratio', () => {
    const scene = normaliseScene({ width: 400, aspect: 2, elements: [] })
    expect(scene.width).toBe(400)
    expect(scene.height).toBe(200)
  })

  it('measures the canvas centre from width and height', () => {
    const measured = measureScene({
      width: 600,
      height: 300,
      elements: [{ type: 'rect', x: 100, y: 50, width: 100, height: 100, fill: '#000000' }],
    })
    expect(measured.centre).toEqual({ x: 300, y: 150 })
    expect(measured.width).toBe(600)
    expect(measured.height).toBe(300)
    expect(measured.offset).toEqual({ x: -150, y: -50 })
  })

  it('clamps oversized dimensions and rejects an unusable aspect', () => {
    expect(normaliseScene({ width: 0, elements: [] }).width).toBe(16)
    expect(normaliseScene({ height: 5000, elements: [] }).height).toBe(4096)
    expect(normaliseScene({ width: 400, height: 300, elements: [] }).height).toBe(300)
    expect(() => normaliseScene({ aspect: 0, elements: [] })).toThrow(/aspect must be/)
  })
})

describe('construction primitives', () => {
  it('normalises and renders a cut-corner rectangle', () => {
    const { element, scene } = one({
      type: 'rect',
      x: 10,
      y: 20,
      width: 100,
      height: 80,
      cut: 12,
      fill: '#000000',
    })
    expect(element.type).toBe('rect')
    expect(sceneElementBounds(element)).toEqual({ x: 10, y: 20, width: 100, height: 80 })
    expect(renderScene(scene)).toContain('L')
  })

  it('accepts per-corner cut distances', () => {
    const { element } = one({
      type: 'rect',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      cut: [4, 8, 12, 16],
    })
    expect(element).toMatchObject({ cut: [4, 8, 12, 16] })
  })

  it('renders a line as a stroked path rather than a line element', () => {
    const { element, scene } = one({ type: 'line', x1: 10, y1: 20, x2: 90, y2: 40 })
    expect(sceneElementToSvgTag(scene)).toBe('path')
    expect(sceneElementBounds(element)).toEqual({ x: 10, y: 20, width: 80, height: 20 })
  })

  it('renders an open polyline and a closed one differently', () => {
    const open = renderScene({
      elements: [
        {
          type: 'polyline',
          points: [
            [10, 10],
            [100, 10],
            [100, 80],
          ],
        },
      ],
    })
    const closed = renderScene({
      elements: [
        {
          type: 'polyline',
          points: [
            [10, 10],
            [100, 10],
            [100, 80],
          ],
          closed: true,
        },
      ],
    })
    expect(open).not.toContain('Z')
    expect(closed.match(/Z/g)?.length).toBe(1)
  })

  it('normalises arcs and sectors with default angles', () => {
    const arc = one({ type: 'arc', cx: 100, cy: 100, rx: 60 })
    expect(arc.element).toMatchObject({ type: 'arc', ry: 60, from: 0, to: 180 })
    const sector = one({ type: 'sector', cx: 100, cy: 100, rx: 60 })
    expect(sector.element).toMatchObject({ type: 'sector', ry: 60, from: 0, to: 90 })
    expect(renderScene({ elements: [arc.element, sector.element] })).toContain('<path')
  })

  it('derives dot and grid spacing from columns and rows', () => {
    const dots = one({
      type: 'dots',
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      columns: 4,
      rows: 4,
      fill: '#000000',
    })
    expect(dots.element.type === 'dots' ? dots.element.radius : null).toBeUndefined()
    expect(renderScene(dots.scene).match(/M/g)?.length).toBe(16)
    const sized = one({
      type: 'dots',
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      columns: 2,
      rows: 2,
      radius: 4,
      fill: '#000000',
    })
    expect(sized.element).toMatchObject({ radius: 4 })

    const grid = one({
      type: 'grid',
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      columns: 3,
      rows: 3,
      stroke: '#000000',
      strokeWidth: 2,
    })
    const gridSvg = renderScene(grid.scene)
    expect(gridSvg).toContain('<path')
    expect(gridSvg.match(/M/g)?.length).toBe(4)
  })

  it('clamps counts and angles, and rejects malformed construction primitives', () => {
    expect(() => one({ type: 'polyline', points: [[0, 0]] })).toThrow(/2 to 256 points/)
    expect(() => one({ type: 'arc', cx: 0, cy: 0, rx: 10, from: 45, to: 45 })).toThrow(
      /from and to must differ/
    )
    expect(() => one({ type: 'arc', cx: 0, cy: 0, rx: 10, to: 'wide' })).toThrow(/to must be a/)
    expect(() =>
      one({ type: 'grid', x: 0, y: 0, width: 0, height: 10, columns: 2, rows: 2 })
    ).toThrow(/width must be greater than zero/)
    const dots = one({
      type: 'dots',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      columns: 0,
      rows: 100,
    })
    expect(dots.element).toMatchObject({ columns: 1, rows: 64 })
    const grid = one({
      type: 'grid',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      columns: 2,
      rows: 70,
    })
    expect(grid.element).toMatchObject({ columns: 2, rows: 64 })
  })
})

describe('polygon holes, booleans and groups', () => {
  it('winds polygon holes opposite to their outer ring', () => {
    const svg = renderScene({
      elements: [
        {
          type: 'polygon',
          points: [
            [10, 10],
            [110, 10],
            [110, 110],
            [10, 110],
          ],
          holes: [
            [
              [40, 40],
              [80, 40],
              [80, 80],
              [40, 80],
            ],
          ],
          fill: '#000000',
        },
      ],
    })
    expect(svg.match(/M/g)?.length).toBe(2)
  })

  it('subtracts one shape from another into one flat path', () => {
    const svg = renderScene({
      elements: [
        {
          type: 'boolean',
          operation: 'subtract',
          shapes: [
            { type: 'rect', x: 20, y: 20, width: 160, height: 160 },
            { type: 'circle', cx: 100, cy: 100, r: 40 },
          ],
          fill: '#000000',
        },
      ],
    })
    expect(svg).toContain('<path')
    expect(svg.match(/M/g)?.length).toBe(2)
  })

  it('unions and intersects operands', () => {
    const union = renderScene({
      elements: [
        {
          type: 'boolean',
          operation: 'union',
          shapes: [
            { type: 'rect', x: 10, y: 10, width: 80, height: 80 },
            { type: 'circle', cx: 120, cy: 50, r: 40 },
          ],
          fill: '#000000',
        },
      ],
    })
    const intersect = renderScene({
      elements: [
        {
          type: 'boolean',
          operation: 'intersect',
          shapes: [
            { type: 'rect', x: 10, y: 10, width: 80, height: 80 },
            { type: 'circle', cx: 90, cy: 50, r: 40 },
          ],
          fill: '#000000',
        },
      ],
    })
    expect(union).toContain('<path')
    expect(intersect).toContain('<path')
  })

  it('groups children, applies transforms and skips hidden children', () => {
    const svg = renderScene({
      elements: [
        {
          type: 'group',
          name: 'Badge',
          translate: [10, 20],
          opacity: 0.5,
          children: [
            { type: 'rect', x: 0, y: 0, width: 50, height: 50, fill: '#000000' },
            { type: 'circle', cx: 25, cy: 25, r: 10, hidden: true },
          ],
        },
      ],
    })
    expect(svg).toContain('<g')
    expect(svg).toContain('opacity="0.5"')
    expect(svg).toContain('translate(10 20)')
    expect(svg).toContain('<rect')
    expect(svg).not.toContain('<circle')
  })

  it('measures group bounds from its visible children', () => {
    const { element } = one({
      type: 'group',
      children: [
        { type: 'rect', x: 10, y: 10, width: 20, height: 20 },
        { type: 'rect', x: 60, y: 60, width: 20, height: 20 },
      ],
    })
    const bounds = sceneElementBounds(element)
    expect(bounds).toEqual({ x: 10, y: 10, width: 70, height: 70 })
  })

  it('limits total elements including group children and nesting depth', () => {
    expect(() => normaliseScene({ elements: [nestedElement(4)] })).not.toThrow()
    expect(() => normaliseScene({ elements: [nestedElement(5)] })).toThrow(/depth|nest/i)

    const children = Array.from({ length: 20 }, () => ({
      type: 'circle',
      cx: 10,
      cy: 10,
      r: 1,
    }))
    expect(() =>
      normaliseScene({
        elements: Array.from({ length: 13 }, () => ({ type: 'group', children })),
      })
    ).toThrow(/limit/i)
  })
})

describe('text ink anchors and case', () => {
  it('preserves lowercase when textCase is preserve and uppercases by default', () => {
    const preserved = normaliseScene({
      textCase: 'preserve',
      elements: [{ type: 'text', text: 'Acme Studio', x: 0, y: 0, size: 40 }],
    })
    const upper = normaliseScene({
      elements: [{ type: 'text', text: 'Acme Studio', x: 0, y: 0, size: 40 }],
    })
    expect(preserved.elements[0]).toMatchObject({ text: 'Acme Studio' })
    expect(upper.elements[0]).toMatchObject({ text: 'ACME STUDIO' })
  })

  it('anchors text by painted ink rather than the advance box', () => {
    const left = renderScene({
      textCase: 'preserve',
      elements: [
        {
          type: 'text',
          text: 'j',
          x: 100,
          y: 100,
          size: 60,
          anchor: 'left',
          baseline: 'cap-top',
          font: 'inter-bold',
          fill: '#000000',
        },
      ],
    })
    const right = renderScene({
      textCase: 'preserve',
      elements: [
        {
          type: 'text',
          text: 'j',
          x: 400,
          y: 100,
          size: 60,
          anchor: 'right',
          baseline: 'cap-top',
          font: 'inter-bold',
          fill: '#000000',
        },
      ],
    })
    const leftInk = measureScene({
      textCase: 'preserve',
      elements: [
        {
          type: 'text',
          text: 'j',
          x: 100,
          y: 100,
          size: 60,
          anchor: 'left',
          baseline: 'cap-top',
          font: 'inter-bold',
          fill: '#000000',
        },
      ],
    }).ink
    const rightInk = measureScene({
      textCase: 'preserve',
      elements: [
        {
          type: 'text',
          text: 'j',
          x: 400,
          y: 100,
          size: 60,
          anchor: 'right',
          baseline: 'cap-top',
          font: 'inter-bold',
          fill: '#000000',
        },
      ],
    }).ink
    expect(left).not.toBe(right)
    expect(leftInk?.x).toBeCloseTo(100, 1)
    expect((rightInk?.x ?? 0) + (rightInk?.width ?? 0)).toBeCloseTo(400, 1)
    const measured = measureScene({
      textCase: 'preserve',
      elements: [
        {
          type: 'text',
          text: 'j',
          x: 100,
          y: 100,
          size: 60,
          anchor: 'left',
          baseline: 'cap-top',
          font: 'inter-bold',
          fill: '#000000',
        },
      ],
    })
    expect(measured.texts[0]?.topY).toBeCloseTo(100, 1)
    expect(leftInk?.y).toBeCloseTo(
      (measured.texts[0]?.topY ?? 0) + (measured.texts[0]?.metrics.ink.offsetY ?? 0),
      1
    )
  })

  it('reports detailed text metrics', () => {
    const measured = measureScene({
      elements: [
        {
          type: 'text',
          text: 'AV',
          x: 100,
          y: 200,
          size: 48,
          anchor: 'center',
          baseline: 'baseline',
          font: 'inter-bold',
        },
      ],
    })
    expect(measured.texts).toHaveLength(1)
    const [text] = measured.texts
    expect(text).toMatchObject({ mode: 'anchor', text: 'AV', font: 'inter-bold' })
    expect(text?.metrics.capHeight).toBeCloseTo(48, 1)
    expect(text?.baselineY).toBeCloseTo(200, 1)
    expect(text?.metrics.advance).toBeGreaterThan(0)
    expect(text?.metrics.ink.width).toBeGreaterThan(0)
    expect(text?.metrics.suggestedOffset).toBeDefined()
  })

  it('rejects malformed anchor options', () => {
    expect(() => one({ type: 'text', text: 'A', x: 0, y: 0, size: 40, anchor: 'middle' })).toThrow(
      /anchor must be/
    )
    expect(() => one({ type: 'text', text: 'A', x: 0, y: 0, size: 40, baseline: 'top' })).toThrow(
      /baseline must be/
    )
    expect(() => one({ type: 'text', text: 'A', x: 0, y: 0, size: 0 })).toThrow(/size must be/)
  })
})

describe('CJK text', () => {
  it('requires CJK outlines before rendering Han characters', () => {
    expect(() =>
      renderScene({
        elements: [{ type: 'text', text: '现实博客', x: 0, y: 0, size: 40, font: 'inter-bold' }],
      })
    ).toThrow(/loadCjkFonts/)
  })

  it('drops unsupported Han characters during normalisation', () => {
    const scene = normaliseScene({
      textCase: 'preserve',
      elements: [{ type: 'text', text: '现实𠀀博客', x: 0, y: 0, size: 40 }],
    })
    expect(scene.elements[0]).toMatchObject({ type: 'text', text: '现实博客' })
  })

  it('loads the curated CJK fonts once and renders Han text with them', async () => {
    const loaded = await loadCjkFonts()
    expect(loaded).toHaveLength(3)
    expect(loaded.map(font => font.id)).toContain('noto-sans-sc-bold')
    const svg = renderScene({
      textCase: 'preserve',
      font: 'noto-sans-sc-bold',
      width: 600,
      height: 200,
      elements: [{ type: 'text', text: '现实博客', x: 300, y: 80, size: 72, anchor: 'center' }],
    })
    expect(svg).toContain('<path')
    expect(svg).not.toContain('<text')
  })
})

describe('trimming and padding', () => {
  it('crops the viewBox to the painted ink plus padding', () => {
    const scene = {
      width: 400,
      height: 200,
      elements: [{ type: 'rect', x: 100, y: 50, width: 120, height: 60, fill: '#000000' }],
    }
    const trimmed = renderScene(scene, { trim: true, padding: 10 })
    expect(trimmed).toContain('viewBox="90 40 140 80"')
    expect(trimmed).toContain('width="140"')
    expect(trimmed).toContain('height="80"')
    expect(renderScene(scene)).toContain('viewBox="0 0 400 200"')
  })
})

describe('lintScene and critiqueScene', () => {
  it('reports off-canvas, tiny text, duplicates and empty scenes', () => {
    const report = lintScene({
      width: 400,
      height: 400,
      elements: [
        { type: 'rect', x: 350, y: 10, width: 100, height: 50, fill: '#111111' },
        { type: 'rect', x: 20, y: 20, width: 40, height: 40, fill: '#111111', name: 'A' },
        { type: 'rect', x: 20, y: 20, width: 40, height: 40, fill: '#111111', name: 'B' },
        { type: 'text', text: 'HI', x: 10, y: 300, size: 4, fill: '#111111' },
      ],
    })
    const codes = report.issues.map(issue => issue.code)
    expect(codes).toContain('outside-canvas')
    expect(codes).toContain('duplicate-element')
    expect(codes).toContain('small-text')
    expect(report.ok).toBe(true)
    expect(report.score).toBeLessThan(100)

    const empty = lintScene({ elements: [] })
    expect(empty.issues.map(issue => issue.code)).toContain('empty-scene')
  })

  it('flags low contrast against an opaque background', () => {
    const report = lintScene({
      background: '#ffffff',
      elements: [{ type: 'rect', x: 0, y: 0, width: 100, height: 100, fill: '#fefefe' }],
    })
    expect(report.issues.map(issue => issue.code)).toContain('low-contrast')
  })

  it('critiques coverage, balance and text inventory', () => {
    const critique = critiqueScene({
      width: 400,
      height: 200,
      elements: [
        { type: 'rect', x: 100, y: 50, width: 200, height: 100, fill: '#111111' },
        { type: 'text', text: 'A', x: 200, y: 100, size: 40, anchor: 'center', fill: '#ffffff' },
      ],
    })
    expect(critique.balanced).toBe(true)
    expect(critique.coverage).toBeGreaterThan(0.2)
    expect(critique.measure.texts).toHaveLength(1)
    expect(critique.notes.join(' ')).toContain('text run')
  })
})

describe('scene schema single source', () => {
  it('lists every element type in the JSON schema and guide', () => {
    const defs = (SCENE_JSON_SCHEMA['$defs'] ?? {}) as Record<string, unknown>
    for (const type of SCENE_ELEMENT_TYPES) {
      expect(defs[type], `schema def for ${type}`).toBeDefined()
      expect(SCENE_GUIDE.elementTypes[type as keyof typeof SCENE_GUIDE.elementTypes]).toBeTruthy()
    }
  })
})

describe('bleed export', () => {
  it('expands the viewBox and background fill around the canvas', () => {
    const svg = renderScene(
      {
        width: 400,
        height: 200,
        background: '#ffffff',
        elements: [{ type: 'rect', x: -10, y: -10, width: 420, height: 220, fill: '#000000' }],
      },
      { bleed: 10 }
    )
    expect(svg).toContain('viewBox="-10 -10 420 220"')
    expect(svg).toContain('width="420"')
    expect(svg).toContain('height="220"')
    expect(svg).toContain('x="-10" y="-10" width="420" height="220" fill="#ffffff"')
  })

  it('adds bleed to trim padding', () => {
    const scene = {
      width: 400,
      height: 200,
      elements: [{ type: 'rect', x: 100, y: 50, width: 120, height: 60, fill: '#000000' }],
    }
    expect(renderScene(scene, { trim: true, padding: 5, bleed: 5 })).toContain(
      'viewBox="90 40 140 80"'
    )
  })
})

/** Captures the SceneError path of an invalid scene. */
function errorPath(input: unknown): string | undefined {
  try {
    normaliseScene(input)
  } catch (error) {
    if (error instanceof SceneError) {
      return error.path
    }
    throw error
  }
  throw new Error('expected normaliseScene to throw')
}

describe('field paths and world bounds', () => {
  it('attaches paths to top-level, nested group and boolean operand errors', () => {
    expect(errorPath({ width: 'wide', elements: [] })).toBe('width')
    expect(errorPath({ aspect: -1, elements: [] })).toBe('aspect')
    expect(errorPath({ palette: 'nope', elements: [] })).toBe('palette')
    expect(
      errorPath({
        elements: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: 'url(#gradient)' }],
      })
    ).toBe('elements[0].fill')
    expect(
      errorPath({
        elements: [
          {
            type: 'group',
            children: [{ type: 'rect', x: 0, y: 0, width: 0, height: 10 }],
          },
        ],
      })
    ).toBe('elements[0].children[0].width')
    expect(
      errorPath({
        elements: [
          {
            type: 'boolean',
            operation: 'union',
            shapes: [
              { type: 'rect', x: 0, y: 0, width: 10, height: 10 },
              { type: 'rect', x: 0, y: 0, width: 0, height: 10 },
            ],
          },
        ],
      })
    ).toBe('elements[0].shapes[1].width')
  })

  it('computes world bounds through nested group transforms', () => {
    const scene = normaliseScene({
      elements: [
        {
          id: 'group-1',
          type: 'group',
          translate: [10, 20],
          rotate: 90,
          children: [
            { id: 'child-1', type: 'rect', x: 0, y: 0, width: 20, height: 10, translate: [5, 0] },
          ],
        },
      ],
    })
    expect(sceneElementWorldBounds(scene, 'child-1')).toEqual({
      x: 20,
      y: 15,
      width: 10,
      height: 20,
    })
    expect(sceneElementWorldBounds(scene, 'missing')).toBeNull()
  })
})

/** Tag of the single element's SVG node. */
function sceneElementToSvgTag(scene: ReturnType<typeof normaliseScene>): string {
  const [element] = scene.elements
  if (element === undefined) {
    throw new Error('missing element')
  }
  const node = sceneElementToSvg(element, scene)
  return node.tag
}
