import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import App from '../src/App'
import { DirectionsPanel } from '../src/components/panels/DirectionsPanel'
import { I18nProvider } from '../src/i18n/I18nProvider'
import { MAX_DIRECTIONS } from '../src/lib/directions'
import { useStudio } from '../src/store/useStudio'

/**
 * Brand directions in the Studio.
 *
 * The library can already turn meaning hypotheses into labelled, algorithmically generated concepts.
 * These cases pin the interface: drafts stay editable until they have both a title and a meaning, the
 * explore switch is disabled until at least one hypothesis is complete, and exploring swaps the stage,
 * strip and inspector to the direction results with their basis and QA visible.
 */

const BASE = {
  name: 'Northwind',
  keywords: '',
  brief: '',
  engine: 'auto' as const,
  palette: '',
  font: '',
  icon: '',
  size: 512,
  variations: 1,
  background: false,
  seed: 1,
  preferences: {},
  activeConcept: 0,
  backdrop: 'light' as const,
  theme: 'auto' as const,
  zoom: 'fit' as const,
  leftPanelOpen: true,
  rightPanelOpen: true,
  snap: true,
  mode: 'generate' as const,
  scene: null,
  sceneSelection: null,
  sceneSelectionIds: [],
  sceneTool: 'select' as const,
  edits: {},
  past: [],
  future: [],
  editMode: false,
  directions: [],
  directionsMode: false,
}

function reset(): void {
  localStorage.clear()
  act(() => {
    useStudio.setState(BASE)
  })
}

beforeEach(reset)

function renderPanel() {
  return render(
    <I18nProvider initialLocale="en">
      <DirectionsPanel />
    </I18nProvider>
  )
}

function renderApp(): void {
  render(
    <I18nProvider initialLocale="en">
      <App />
    </I18nProvider>
  )
}

describe('DirectionsPanel', () => {
  it('adds a draft and writes its title and meaning into the store', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Add direction' }))
    expect(useStudio.getState().directions).toEqual([{ id: 'direction-1', title: '', meaning: '' }])

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Sharp' } })
    fireEvent.change(screen.getByLabelText('Meaning'), {
      target: { value: 'A precise angular studio' },
    })
    expect(useStudio.getState().directions[0]).toEqual({
      id: 'direction-1',
      title: 'Sharp',
      meaning: 'A precise angular studio',
    })
    expect(screen.getByText('1/12')).toBeInTheDocument()
  })

  it('waits for a complete hypothesis before enabling exploration', () => {
    renderPanel()
    const toggle = screen.getByRole('checkbox', { name: 'Explore directions' })
    expect(toggle).toBeDisabled()
    expect(
      screen.getByText('Add a title and meaning to a direction to explore it.')
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Add direction' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Sharp' } })
    // A title without a meaning is still a draft, not a request the generator can render.
    expect(toggle).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Meaning'), {
      target: { value: 'A precise angular studio' },
    })
    expect(toggle).toBeEnabled()
    fireEvent.click(toggle)
    expect(useStudio.getState().directionsMode).toBe(true)
    expect(toggle).toBeChecked()
    fireEvent.click(toggle)
    expect(useStudio.getState().directionsMode).toBe(false)
  })

  it('removes a draft and stops adding at the library limit', () => {
    const directions = Array.from({ length: MAX_DIRECTIONS }, (_, index) => ({
      id: `direction-${index + 1}`,
      title: `Title ${index + 1}`,
      meaning: 'A distinct hypothesis',
    }))
    act(() => {
      useStudio.setState({ directions })
    })
    renderPanel()
    expect(screen.getByRole('button', { name: 'Add direction' })).toBeDisabled()
    expect(screen.getByText('12/12')).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Remove direction' })[0] as HTMLElement)
    expect(useStudio.getState().directions).toHaveLength(MAX_DIRECTIONS - 1)
    expect(screen.getByRole('button', { name: 'Add direction' })).toBeEnabled()
  })
})

describe('directions in the workspace', () => {
  const DIRECTIONS = [
    { id: 'direction-1', title: 'Sharp', meaning: 'Xyzzy plugh quux' },
    { id: 'direction-2', title: 'Warm', meaning: 'Zibble quux frobnicate' },
  ]

  it('labels direction concepts with their direction, basis and QA in the inspector', () => {
    act(() => {
      useStudio.setState({ directions: DIRECTIONS, directionsMode: true })
    })
    renderApp()

    expect(screen.getByRole('button', { name: /1 of 2 — Sharp, Direction/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /2 of 2 — Warm, Direction/ })).toBeInTheDocument()
    // The inspector shows the grounding basis and the selected direction's meaning and QA report.
    expect(screen.getByText('Basis')).toBeInTheDocument()
    expect(screen.getAllByText('Direction').length).toBeGreaterThan(0)
    expect(screen.getByText('Xyzzy plugh quux')).toBeInTheDocument()
    expect(screen.getByText(/^(Passed|Needs review)$/)).toBeInTheDocument()
    expect(screen.getByText('Quality check')).toBeInTheDocument()
  })

  it('returns to the ordinary single request when exploration is turned off', () => {
    act(() => {
      useStudio.setState({ directions: DIRECTIONS, directionsMode: true })
    })
    renderApp()
    expect(screen.getAllByRole('button', { name: /of 2/ })).toHaveLength(2)

    act(() => {
      useStudio.getState().setDirectionsMode(false)
    })

    const tiles = screen.getAllByRole('button', { name: /of \d+/ })
    expect(tiles).toHaveLength(1)
    expect(screen.queryByRole('button', { name: /— Sharp/ })).toBeNull()
  })

  it('keeps incomplete drafts out of the workspace even while exploring is switched on', () => {
    act(() => {
      useStudio.setState({
        directions: [{ id: 'direction-1', title: 'Draft only', meaning: '' }],
        directionsMode: true,
      })
    })
    renderApp()
    // Falls back to the ordinary request (variations: 1), with no direction caption.
    expect(screen.getByRole('button', { name: '1 of 1' })).toBeInTheDocument()
    expect(screen.queryByText('Draft only')).toBeNull()
  })
})
