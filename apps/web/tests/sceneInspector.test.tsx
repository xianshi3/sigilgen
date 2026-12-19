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
    expect(headings).toEqual(['Selection', 'Canvas', 'Export'])
  })

  it('shows the selected element and keeps the canvas available below it', () => {
    renderInspector()
    expect(screen.getByLabelText('Layer name')).toHaveValue('Back plate')
    expect(screen.getByLabelText('Name')).toHaveValue('Acme')
    expect(screen.getByLabelText('X')).toHaveValue(100)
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
  })
})
