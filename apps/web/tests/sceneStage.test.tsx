import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { normaliseScene } from '@sigilgen/scene'
import { I18nProvider } from '../src/i18n/I18nProvider'
import { SceneStage } from '../src/components/stage/SceneStage'
import { useStudio } from '../src/store/useStudio'

/** A DOMRect from its edges, because jsdom reports every layout box as zero. */
function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }
}

/** The stubbed layout: a 500px sheet and, for each scene group, a 100px box at 200,200. */
function stageRect(this: Element): DOMRect {
  if (this.tagName.toLowerCase() === 'svg') {
    return rect(0, 0, 500, 500)
  }
  if (this.matches('[data-scene-id]')) {
    return rect(200, 200, 100, 100)
  }
  return rect(0, 0, 0, 0)
}

/** Gives the sheet and each scene group a real layout. */
function stubGeometry(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(stageRect)
  SVGSVGElement.prototype.setPointerCapture = () => {}
}

/** A scene whose only element is already centred on the sheet. */
function centredScene() {
  return normaliseScene({
    version: 1,
    size: 512,
    palette: 'ink-monolith',
    elements: [
      {
        id: 'rect-1',
        type: 'rect',
        x: 200,
        y: 200,
        width: 100,
        height: 100,
        fill: 'primary',
      },
    ],
  })
}

beforeEach(() => {
  localStorage.clear()
  act(() => {
    useStudio.setState({
      name: 'Acme',
      snap: true,
      mode: 'draw',
      scene: centredScene(),
      sceneSelection: null,
      sceneTool: 'select',
      past: [],
      future: [],
      zoom: 'fit',
      backdrop: 'light',
    })
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(SVGSVGElement.prototype, 'setPointerCapture')
})

describe('SceneStage', () => {
  it('snaps to the sheet centre, shows guides and records no edit', () => {
    stubGeometry()
    const { container } = render(
      <I18nProvider initialLocale="en">
        <SceneStage />
      </I18nProvider>
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    const part = container.querySelector('[data-scene-id="rect-1"]') as SVGGElement

    fireEvent.pointerDown(part, { pointerId: 1, clientX: 250, clientY: 250 })
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 255, clientY: 255 })

    const lines = [...container.querySelectorAll('line')]
    expect(lines).toHaveLength(2)
    expect(useStudio.getState().scene?.elements[0]?.translate).toBeUndefined()
    expect(useStudio.getState().past).toHaveLength(0)

    fireEvent.pointerUp(svg, { pointerId: 1 })
    expect(container.querySelectorAll('line')).toHaveLength(0)
  })

  it('moves an element and applies the transform to the live document', () => {
    stubGeometry()
    const { container } = render(
      <I18nProvider initialLocale="en">
        <SceneStage />
      </I18nProvider>
    )
    const svg = container.querySelector('svg') as SVGSVGElement
    const part = container.querySelector('[data-scene-id="rect-1"]') as SVGGElement

    fireEvent.pointerDown(part, { pointerId: 1, clientX: 250, clientY: 250 })
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 270, clientY: 250 })

    const element = useStudio.getState().scene?.elements[0]
    expect(element?.translate?.[0]).toBeGreaterThan(0)
    const transform = container.querySelector('[data-scene-id] g')?.getAttribute('transform')
    expect(transform).toContain('translate(')
  })

  it('places a shape with the armed tool and returns to the pointer', () => {
    act(() => {
      useStudio.setState({
        scene: normaliseScene({ size: 512, palette: 'ink-monolith', elements: [] }),
        sceneTool: 'rect',
        sceneSelection: null,
      })
    })
    stubGeometry()
    const { container } = render(
      <I18nProvider initialLocale="en">
        <SceneStage />
      </I18nProvider>
    )
    const svg = container.querySelector('svg') as SVGSVGElement

    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 300, clientY: 300 })

    const state = useStudio.getState()
    expect(state.scene?.elements).toHaveLength(1)
    expect(state.scene?.elements[0]?.type).toBe('rect')
    expect(state.sceneSelection).toBe(state.scene?.elements[0]?.id)
    expect(state.sceneTool).toBe('select')
    expect(container.querySelector('[data-scene-id]')).not.toBeNull()
  })

  it('selects a second element with shift and moves both together', () => {
    stubGeometry()
    act(() => {
      useStudio.setState({
        scene: normaliseScene({
          version: 1,
          size: 512,
          palette: 'ink-monolith',
          elements: [
            {
              id: 'rect-1',
              type: 'rect',
              x: 200,
              y: 200,
              width: 100,
              height: 100,
              fill: 'primary',
            },
            { id: 'rect-2', type: 'rect', x: 300, y: 300, width: 100, height: 100, fill: 'accent' },
          ],
        }),
        sceneSelection: null,
        sceneSelectionIds: [],
      })
    })
    const { container } = render(
      <I18nProvider initialLocale="en">
        <SceneStage />
      </I18nProvider>
    )
    const first = container.querySelector('[data-scene-id="rect-1"]') as SVGGElement
    const second = container.querySelector('[data-scene-id="rect-2"]') as SVGGElement
    fireEvent.pointerDown(first, { pointerId: 1, clientX: 250, clientY: 250 })
    fireEvent.pointerDown(second, { pointerId: 1, clientX: 350, clientY: 350, shiftKey: true })
    expect(useStudio.getState().sceneSelectionIds).toEqual(['rect-1', 'rect-2'])
    fireEvent.pointerDown(first, { pointerId: 1, clientX: 250, clientY: 250 })
    fireEvent.pointerMove(container.querySelector('svg') as SVGSVGElement, {
      pointerId: 1,
      clientX: 270,
      clientY: 250,
    })
    const elements = useStudio.getState().scene?.elements ?? []
    expect(elements[0]?.translate?.[0]).toBeGreaterThan(0)
    expect(elements[1]?.translate?.[0]).toBeGreaterThan(0)
  })

  it('renders a rectangular scene with the matching viewBox', () => {
    act(() => {
      useStudio.setState({
        scene: normaliseScene({
          width: 640,
          height: 320,
          palette: 'ink-monolith',
          elements: [{ type: 'rect', x: 20, y: 20, width: 100, height: 60 }],
        }),
      })
    })
    const { container } = render(
      <I18nProvider initialLocale="en">
        <SceneStage />
      </I18nProvider>
    )
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 640 320')
  })

  it('offers the generated logo from the empty sheet', () => {
    // The empty sheet is the focal point, so the one action worth taking from it belongs there rather
    // than only in the panel beside it. Without this, a reader who has just switched to Draw sees a
    // sentence telling them to go and find a button somewhere else.
    act(() => {
      useStudio.setState({
        scene: normaliseScene({ version: 1, size: 512, palette: 'ink-monolith', elements: [] }),
        sceneSelection: null,
      })
    })
    const onImport = vi.fn()
    render(
      <I18nProvider initialLocale="en">
        <SceneStage onImport={onImport} />
      </I18nProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Import current logo' }))
    expect(onImport).toHaveBeenCalledTimes(1)
  })

  it('shows a crosshair, a move cursor and the placement hint that match the armed tool', () => {
    // The canvas used to look identical whatever the tool, and an armed tool is one-shot: saying what
    // the next click does is how the reader learns the reset without placing two shapes to find out.
    const { container } = render(
      <I18nProvider initialLocale="en">
        <SceneStage />
      </I18nProvider>
    )
    const svg = (): Element | null => container.querySelector('svg')
    expect(svg()?.getAttribute('class')).toContain('cursor-default')
    expect(svg()?.getAttribute('class')).toContain('touch-none')
    expect(
      container.querySelector('[data-scene-id]')?.getAttribute('class'),
      'the pointer should advertise that an element can be dragged'
    ).toContain('cursor-move')
    expect(screen.getByText('Select').className.split(/\s+/)).toContain('text-ink-faint')

    act(() => {
      useStudio.setState({ sceneTool: 'star' })
    })

    expect(svg()?.getAttribute('class')).toContain('cursor-crosshair')
    expect(container.querySelector('[data-scene-id]')?.getAttribute('class')).toBeNull()
    // The armed tool is called out in ink rather than faint grey, so the stage itself says which mode
    // the next click is in.
    expect(screen.getByText('Star').className.split(/\s+/)).toContain('text-ink')
  })
})
