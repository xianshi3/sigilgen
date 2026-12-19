import { beforeEach, describe, expect, it } from 'vitest'
import { act } from '@testing-library/react'
import { normaliseScene, renderScene, sceneElementBounds, type SceneElement } from '@sigilgen/scene'
import {
  arrangeScene,
  duplicateSceneElementIn,
  groupSceneElements,
  mapSceneElements,
  removeSceneElementIn,
  resizeScene,
  translateSceneElements,
  ungroupSceneElement,
} from '../src/lib/sceneEdit'
import { useStudio } from '../src/store/useStudio'
import { generate, type StudioConfig } from '../src/lib/generate'

/**
 * The drawing store.
 *
 * The scene is a document and the undo history covers it, so these cases are about the contract between
 * a canvas gesture, the immutable document and what survives a reload. Rendering itself is tested in
 * the library; here the question is whether the store hands the renderer the document it thinks it did.
 */

const CONFIG: StudioConfig = {
  name: 'Northwind Coffee',
  keywords: '',
  brief: '',
  engine: 'auto',
  palette: '',
  font: '',
  icon: '',
  size: 512,
  variations: 1,
  background: false,
  seed: 0,
  preferences: {},
}

function reset(): void {
  localStorage.clear()
  act(() => {
    useStudio.setState({
      ...CONFIG,
      activeConcept: 0,
      backdrop: 'light',
      theme: 'auto',
      zoom: 'fit',
      leftPanelOpen: true,
      rightPanelOpen: true,
      snap: true,
      mode: 'generate',
      scene: null,
      sceneSelection: null,
      sceneTool: 'select',
      edits: {},
      past: [],
      future: [],
      selectedPart: null,
      editMode: false,
    })
  })
}

function rect(id = 'rect-1'): SceneElement {
  return {
    id,
    type: 'rect',
    x: 100,
    y: 100,
    width: 120,
    height: 80,
    fill: 'primary',
  }
}

beforeEach(reset)

describe('scene document', () => {
  it('creates a blank scene on the chosen palette and switches workspace', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
    })
    const state = useStudio.getState()
    expect(state.mode).toBe('draw')
    expect(state.scene?.palette).toBe('ink-monolith')
    expect(state.scene?.elements).toEqual([])
  })

  it('adds an element, selects it, and returns the tool to the pointer', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().setSceneTool('rect')
      useStudio.getState().addSceneElement(rect())
    })
    const state = useStudio.getState()
    expect(state.scene?.elements).toHaveLength(1)
    expect(state.sceneSelection).toBe('rect-1')
    expect(state.sceneTool).toBe('select')
  })

  it('updates an element without replacing its identity', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement(rect())
      useStudio.getState().updateSceneElement('rect-1', { translate: [20, -10] })
    })
    expect(useStudio.getState().scene?.elements[0]).toMatchObject({
      id: 'rect-1',
      translate: [20, -10],
    })
  })

  it('duplicates, reorders and deletes elements', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement(rect('rect-1'))
      useStudio.getState().addSceneElement(rect('rect-2'))
      useStudio.getState().moveSceneElement('rect-2', -1)
    })
    expect(useStudio.getState().scene?.elements.map(element => element.id)).toEqual([
      'rect-2',
      'rect-1',
    ])
    act(() => {
      useStudio.getState().duplicateSceneElementById('rect-1')
    })
    expect(useStudio.getState().scene?.elements).toHaveLength(3)
    expect(useStudio.getState().sceneSelection).toBe('rect-3')
    act(() => {
      useStudio.getState().removeSceneElement('rect-2')
    })
    expect(useStudio.getState().scene?.elements.map(element => element.id)).toEqual([
      'rect-1',
      'rect-3',
    ])
  })

  it('undoes and redoes scene edits together with the generated part edits', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement(rect())
    })
    expect(useStudio.getState().scene?.elements).toHaveLength(1)
    act(() => useStudio.getState().undo())
    expect(useStudio.getState().scene?.elements).toHaveLength(0)
    act(() => useStudio.getState().redo())
    expect(useStudio.getState().scene?.elements).toHaveLength(1)
  })

  it('records one snapshot for a scene gesture', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement(rect())
    })
    const before = useStudio.getState().past.length
    act(() => {
      useStudio.getState().beginEdit()
      useStudio.getState().updateSceneElement('rect-1', { translate: [10, 10] })
    })
    expect(useStudio.getState().past.length).toBe(before + 1)
  })

  it('imports a generated concept as editable paths', () => {
    const concept = generate(CONFIG).concepts[0]
    if (concept === undefined) {
      throw new Error('the test config produced no concept')
    }
    act(() => {
      useStudio.getState().importScene(concept, 'Northwind Coffee')
    })
    const state = useStudio.getState()
    expect(state.mode).toBe('draw')
    expect(state.scene?.title).toBe('Northwind Coffee')
    expect(state.scene?.palette).toBe(concept?.palette.id)
    expect(state.scene?.elements.length).toBeGreaterThan(0)
    expect(
      state.scene?.elements.every(element => element.type === 'path' || element.type === 'rect')
    ).toBe(true)
  })

  it('recolours roles when the scene palette changes', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement({
        id: 'dot',
        type: 'circle',
        cx: 100,
        cy: 100,
        r: 20,
        fill: 'accent',
      })
    })
    const before = renderScene(useStudio.getState().scene)
    act(() => {
      useStudio.getState().setScenePalette('paper-ledger')
    })
    const after = renderScene(useStudio.getState().scene)
    expect(after).not.toBe(before)
    expect(after).toContain('fill="')
  })

  it('scales the drawing when the canvas size changes', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement({
        id: 'dot',
        type: 'circle',
        cx: 100,
        cy: 100,
        r: 20,
      })
      useStudio.getState().setSceneSize(1024)
    })
    const scene = useStudio.getState().scene
    expect(scene?.size).toBe(1024)
    expect(scene?.elements[0]).toMatchObject({ cx: 200, cy: 200, r: 40 })
  })

  it('scales path data with the canvas', () => {
    const scene = normaliseScene({
      size: 512,
      elements: [{ type: 'path', d: 'M 0 0 L 10 10 Z', fill: '#000' }],
    })
    const resized = resizeScene(scene, 1024)
    expect(resized.size).toBe(1024)
    const element = resized.elements[0]
    expect(element?.type).toBe('path')
    if (element?.type === 'path') {
      expect(element.d).toContain('20')
    }
  })

  it('scales new primitive, boolean, text-anchor and group geometry with the canvas', () => {
    const scene = normaliseScene({
      size: 512,
      elements: [
        { type: 'line', x1: 10, y1: 20, x2: 110, y2: 120, strokeWidth: 4 },
        { type: 'dots', x: 10, y: 20, width: 100, height: 60, columns: 4, rows: 3, radius: 6 },
        {
          type: 'boolean',
          operation: 'subtract',
          shapes: [
            { type: 'rect', x: 10, y: 20, width: 100, height: 80 },
            { type: 'circle', cx: 60, cy: 60, r: 20 },
          ],
        },
        {
          type: 'group',
          translate: [5, 10],
          children: [{ type: 'circle', cx: 30, cy: 40, r: 10 }],
        },
        { type: 'text', text: 'ACME', x: 20, y: 30, size: 40 },
      ],
    })
    const resized = resizeScene(scene, 1024)
    expect(resized).toMatchObject({ size: 1024, width: 1024, height: 1024 })
    expect(resized.elements[0]).toMatchObject({ x1: 20, y1: 40, x2: 220, y2: 240, strokeWidth: 8 })
    expect(resized.elements[1]).toMatchObject({ x: 20, width: 200, height: 120, radius: 12 })
    expect(resized.elements[2]).toMatchObject({
      shapes: [
        { type: 'rect', x: 20, width: 200, height: 160 },
        { type: 'circle', cx: 120, r: 40 },
      ],
    })
    expect(resized.elements[3]).toMatchObject({
      translate: [10, 20],
      children: [{ cx: 60, cy: 80, r: 20 }],
    })
    expect(resized.elements[4]).toMatchObject({ x: 40, y: 60, size: 80 })
  })

  it('aligns and distributes visible elements', () => {
    const scene = normaliseScene({
      width: 400,
      height: 200,
      elements: [
        { id: 'a', type: 'rect', x: 10, y: 10, width: 20, height: 20 },
        { id: 'b', type: 'rect', x: 300, y: 40, width: 40, height: 40 },
        { id: 'c', type: 'rect', x: 100, y: 80, width: 20, height: 20 },
      ],
    })
    const right = arrangeScene(scene, 'right')
    for (const element of right.elements) {
      expect(element.translate?.[0]).toBeDefined()
    }
    const rights = right.elements.map(element => {
      const box = sceneElementBounds(element)
      return (box?.x ?? 0) + (box?.width ?? 0)
    })
    expect(rights.every(value => Math.abs(value - 400) < 0.01)).toBe(true)

    const distributed = arrangeScene(scene, 'distribute-x')
    const boxes = distributed.elements.map(element => sceneElementBounds(element)!)
    const sorted = [...boxes].toSorted((a, b) => a.x - b.x)
    const gap1 = sorted[1]!.x - (sorted[0]!.x + sorted[0]!.width)
    const gap2 = sorted[2]!.x - (sorted[1]!.x + sorted[1]!.width)
    expect(gap1).toBeCloseTo(gap2, 1)
  })

  it('ungroups a plain group and keeps translated children in place', () => {
    const scene = normaliseScene({
      elements: [
        {
          type: 'group',
          id: 'group-1',
          translate: [10, 20],
          children: [
            { type: 'rect', x: 0, y: 0, width: 10, height: 10 },
            { type: 'circle', cx: 20, cy: 20, r: 5 },
          ],
        },
      ],
    })
    const next = ungroupSceneElement(scene, 'group-1')
    expect(next.elements).toHaveLength(2)
    expect(next.elements[0]).toMatchObject({ translate: [10, 20] })
  })

  it('arranges only selected ids when provided and groups selected elements', () => {
    const scene = normaliseScene({
      width: 400,
      height: 200,
      elements: [
        { id: 'a', type: 'rect', x: 10, y: 10, width: 20, height: 20 },
        { id: 'b', type: 'rect', x: 100, y: 40, width: 40, height: 40 },
        { id: 'c', type: 'rect', x: 200, y: 80, width: 20, height: 20 },
      ],
    })
    const aligned = arrangeScene(scene, 'right', ['a'])
    expect(sceneElementBounds(aligned.elements[0]!)?.x).toBe(380)
    expect(aligned.elements[1]).toBe(scene.elements[1])
    const grouped = groupSceneElements(scene, ['a', 'c'])
    expect(grouped.elements).toHaveLength(2)
    const group = grouped.elements.find(element => element.type === 'group')
    expect(group?.type === 'group' ? group.children.map(child => child.id) : []).toEqual(['a', 'c'])
  })

  it('updates, moves, duplicates and removes nested group children', () => {
    const scene = normaliseScene({
      elements: [
        {
          id: 'group-1',
          type: 'group',
          children: [
            { id: 'child-a', type: 'rect', x: 0, y: 0, width: 10, height: 10 },
            { id: 'child-b', type: 'circle', cx: 20, cy: 20, r: 5 },
          ],
        },
      ],
    })
    const updated = mapSceneElements(
      scene.elements,
      'child-a',
      element =>
        ({
          ...element,
          x: 42,
        }) as SceneElement
    )
    const group = updated[0]
    expect(group?.type === 'group' ? group.children[0] : null).toMatchObject({ x: 42 })
    const copy: SceneElement = { id: 'child-a-2', type: 'circle', cx: 0, cy: 0, r: 2 }
    const duplicated = duplicateSceneElementIn(scene.elements, 'child-a', copy)
    expect(
      duplicated?.[0]?.type === 'group' ? duplicated[0].children.map(child => child.id) : []
    ).toEqual(['child-a', 'child-a-2', 'child-b'])
    const removed = removeSceneElementIn(scene.elements, 'child-b')
    expect(removed[0]?.type === 'group' ? removed[0].children : []).toHaveLength(1)
    const translated = translateSceneElements(
      scene.elements,
      new Map([['child-a', [7, 8] as [number, number]]])
    )
    expect(translated[0]?.type === 'group' ? translated[0].children[0] : null).toMatchObject({
      translate: [7, 8],
    })
  })

  it('groups and ungroups through the store with multi-selection', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement(rect('rect-1'))
      useStudio.getState().addSceneElement(rect('rect-2'))
      useStudio.getState().selectSceneElement('rect-1')
      useStudio.getState().selectSceneElement('rect-2', true)
      useStudio.getState().groupSelectedSceneElements()
    })
    let state = useStudio.getState()
    expect(state.sceneSelectionIds).toHaveLength(1)
    expect(state.scene?.elements).toHaveLength(1)
    expect(state.scene?.elements[0]?.type).toBe('group')
    const groupId = state.sceneSelectionIds[0] as string
    act(() => {
      state.ungroupSceneElementById(groupId)
    })
    state = useStudio.getState()
    expect(state.scene?.elements.map(element => element.id)).toEqual(['rect-1', 'rect-2'])
  })

  it('arranges the selected subset in the store', () => {
    act(() => {
      useStudio.setState({
        scene: normaliseScene({
          width: 400,
          height: 200,
          elements: [
            { id: 'a', type: 'rect', x: 10, y: 10, width: 20, height: 20 },
            { id: 'b', type: 'rect', x: 100, y: 40, width: 20, height: 20 },
          ],
        }),
        sceneSelection: 'a',
        sceneSelectionIds: ['a'],
      })
      useStudio.getState().arrangeSceneElements('right')
    })
    const elements = useStudio.getState().scene?.elements ?? []
    expect(sceneElementBounds(elements[0]!)?.x).toBe(380)
    expect(sceneElementBounds(elements[1]!)?.x).toBe(100)
  })

  it('persists the workspace and the scene', () => {
    act(() => {
      useStudio.getState().createScene('ink-monolith')
      useStudio.getState().addSceneElement(rect())
      useStudio.getState().setMode('draw')
    })
    const stored = JSON.parse(localStorage.getItem('sigilgen.studio') as string).state
    expect(stored.mode).toBe('draw')
    expect(stored.scene.palette).toBe('ink-monolith')
    expect(stored.scene.elements).toHaveLength(1)
  })

  it('drops a persisted scene that is not a valid document', async () => {
    localStorage.setItem(
      'sigilgen.studio',
      JSON.stringify({ state: { scene: { elements: [{ type: 'triangle' }] }, mode: 'draw' } })
    )
    await act(async () => {
      await useStudio.persist.rehydrate()
    })
    expect(useStudio.getState().scene).toBeNull()
    expect(useStudio.getState().mode).toBe('draw')
  })
})
