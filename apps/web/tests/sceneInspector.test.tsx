import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { normaliseScene } from '@sigilgen/scene'
import { I18nProvider } from '../src/i18n/I18nProvider'
import { SceneInspector } from '../src/components/panels/SceneInspector'
import { useStudio } from '../src/store/useStudio'

/**
 * The draw workspace's right panel.
 *
 * The order of the sections is a usability decision, not styling: a shape is placed and then adjusted,
 * while the canvas size and palette are chosen once. On a 300px panel the old order pushed every element
 * control below the fold, so these cases pin the order as well as the fields.
 */

beforeEach(() => {
  localStorage.clear()
  act(() => {
    useStudio.setState({
      name: 'Acme',
      mode: 'draw',
      scene: normaliseScene({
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
        ],
      }),
      sceneSelection: 'rect-1',
      past: [],
      future: [],
    })
  })
})

function renderInspector() {
  return render(
    <I18nProvider initialLocale="en">
      <SceneInspector />
    </I18nProvider>
  )
}

describe('SceneInspector', () => {
  it('puts the selected element above the canvas settings and the export last', () => {
    renderInspector()
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map(heading => heading.textContent)
    expect(headings).toEqual(['Selection', 'Canvas', 'Check', 'Export'])
  })

  it('shows the selected element and keeps the canvas available below it', () => {
    renderInspector()
    expect(screen.getByLabelText('Layer name')).toHaveValue('Back plate')
    expect(screen.getByLabelText('Name')).toHaveValue('Acme')
    expect(screen.getByLabelText('X')).toHaveValue(100)
    expect(screen.getByText('Lint score')).toBeInTheDocument()
    expect(screen.getByText('Ink coverage')).toBeInTheDocument()
    expect(screen.getByText('Balance')).toBeInTheDocument()
  })

  it('shows the measured ink bounds and centre offset', () => {
    renderInspector()
    expect(screen.getByText('Ink bounds')).toBeInTheDocument()
    expect(screen.getByText('X 100, Y 100 · W 100 × H 80')).toBeInTheDocument()
    expect(screen.getByText('Centre offset')).toBeInTheDocument()
    expect(screen.getByText('X -106, Y -116')).toBeInTheDocument()
  })

  it('omits the ink bounds and offset when no elements paint', () => {
    act(() => {
      useStudio.setState({ scene: normaliseScene({ version: 1, size: 512, elements: [] }) })
    })
    renderInspector()
    expect(screen.getByText('Ink coverage')).toBeInTheDocument()
    expect(screen.queryByText('Ink bounds')).not.toBeInTheDocument()
    expect(screen.queryByText('Centre offset')).not.toBeInTheDocument()
  })

  it('edits crisp stroke controls, fill rule and dash patterns', () => {
    act(() => {
      const scene = useStudio.getState().scene
      if (scene === null) {
        throw new Error('missing scene')
      }
      useStudio.setState({
        scene: {
          ...scene,
          elements: scene.elements.map(element => ({
            ...element,
            stroke: 'accent',
            strokeWidth: 6,
            strokeLinejoin: 'miter',
            strokeLinecap: 'butt',
            strokeMiterlimit: 6,
          })),
        },
      })
    })
    renderInspector()
    expect(screen.getByLabelText('Stroke cap')).toHaveValue('butt')
    expect(screen.getByLabelText('Stroke join')).toHaveValue('miter')
    expect(screen.getByLabelText('Miter limit')).toHaveValue(6)
    fireEvent.change(screen.getByLabelText('Dash'), { target: { value: '8, 4' } })
    expect(useStudio.getState().scene?.elements[0]?.dash).toEqual([8, 4])
    fireEvent.change(screen.getByLabelText('Fill rule'), { target: { value: 'evenodd' } })
    expect(useStudio.getState().scene?.elements[0]?.fillRule).toBe('evenodd')
    fireEvent.change(screen.getByLabelText('Stroke join'), { target: { value: 'round' } })
    expect(useStudio.getState().scene?.elements[0]?.strokeLinejoin).toBe('round')
  })

  it('shows an ungroup action for a selected group', () => {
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
              translate: [10, 20],
              children: [
                { id: 'child-a', type: 'rect', x: 0, y: 0, width: 10, height: 10 },
                { id: 'child-b', type: 'circle', cx: 20, cy: 20, r: 5 },
              ],
            },
          ],
        }),
        sceneSelection: 'group-1',
      })
    })
    renderInspector()
    expect(screen.getByText('2 children')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ungroup' }))
    const elements = useStudio.getState().scene?.elements ?? []
    expect(elements.map(element => element.id)).toEqual(['child-a', 'child-b'])
  })

  it('offers non-square canvas dimensions and raster export buttons', () => {
    renderInspector()
    fireEvent.change(screen.getByLabelText('Canvas width'), { target: { value: '640' } })
    fireEvent.change(screen.getByLabelText('Canvas height'), { target: { value: '320' } })
    expect(useStudio.getState().scene).toMatchObject({ width: 640, height: 320 })
    expect(screen.getByRole('button', { name: 'PNG' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'WebP' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ICO' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Icon set' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Light / dark sheet' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Trim to ink' })).toBeInTheDocument()
    expect(screen.getByLabelText('Export padding')).toBeInTheDocument()
    expect(screen.getByLabelText('Export bleed')).toBeInTheDocument()
  })

  it('edits per-corner cuts, polygon points and holes', () => {
    act(() => {
      useStudio.setState({
        scene: normaliseScene({
          version: 1,
          size: 512,
          palette: 'ink-monolith',
          elements: [
            {
              id: 'poly-1',
              type: 'polygon',
              points: [
                [0, 0],
                [40, 0],
                [20, 40],
              ],
              holes: [
                [
                  [10, 10],
                  [20, 10],
                  [15, 20],
                ],
              ],
            },
          ],
        }),
        sceneSelection: 'poly-1',
        sceneSelectionIds: ['poly-1'],
      })
    })
    const { unmount } = renderInspector()
    expect(screen.getByLabelText('Points')).toHaveValue('0,0 40,0 20,40')
    fireEvent.change(screen.getByLabelText('Points'), {
      target: { value: '0,0 50,0 50,50' },
    })
    expect(useStudio.getState().scene?.elements[0]).toMatchObject({
      points: [
        [0, 0],
        [50, 0],
        [50, 50],
      ],
    })
    fireEvent.change(screen.getByLabelText('Holes'), {
      target: { value: '10,10 20,10 20,20' },
    })
    expect(useStudio.getState().scene?.elements[0]).toMatchObject({
      holes: [
        [
          [10, 10],
          [20, 10],
          [20, 20],
        ],
      ],
    })
    unmount()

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
              x: 0,
              y: 0,
              width: 100,
              height: 100,
              cut: [2, 0, 0, 0],
            },
          ],
        }),
        sceneSelection: 'rect-1',
        sceneSelectionIds: ['rect-1'],
      })
    })
    renderInspector()
    fireEvent.change(screen.getByLabelText('Cut TR'), { target: { value: '8' } })
    expect(useStudio.getState().scene?.elements[0]).toMatchObject({ cut: [2, 8, 0, 0] })
  })

  it('edits boolean operands and disables ungroup for transformed groups', () => {
    act(() => {
      useStudio.setState({
        scene: normaliseScene({
          version: 1,
          size: 512,
          palette: 'ink-monolith',
          elements: [
            {
              id: 'bool-1',
              type: 'boolean',
              operation: 'subtract',
              shapes: [
                { type: 'rect', x: 0, y: 0, width: 60, height: 60 },
                { type: 'circle', cx: 30, cy: 30, r: 15 },
              ],
            },
            {
              id: 'group-1',
              type: 'group',
              rotate: 15,
              children: [{ id: 'child-1', type: 'circle', cx: 10, cy: 10, r: 5 }],
            },
          ],
        }),
        sceneSelection: 'bool-1',
        sceneSelectionIds: ['bool-1'],
      })
    })
    const { unmount } = renderInspector()
    const types = screen.getAllByLabelText('Operand type')
    expect(types).toHaveLength(2)
    fireEvent.change(types[1] as HTMLElement, { target: { value: 'ellipse' } })
    expect(useStudio.getState().scene?.elements[0]).toMatchObject({
      shapes: [{ type: 'rect' }, { type: 'ellipse' }],
    })
    const widths = screen.getAllByLabelText('W')
    fireEvent.change(widths[0] as HTMLElement, { target: { value: '80' } })
    const booleanElement = useStudio.getState().scene?.elements[0]
    expect(booleanElement?.type === 'boolean' ? booleanElement.shapes[0] : null).toMatchObject({
      type: 'rect',
      width: 80,
    })
    unmount()

    act(() => {
      useStudio.setState({ sceneSelection: 'group-1', sceneSelectionIds: ['group-1'] })
    })
    renderInspector()
    expect(screen.getByRole('button', { name: 'Ungroup' })).toBeDisabled()
  })
})
