import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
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
})
