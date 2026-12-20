import type * as exportModule from '../src/lib/export'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { I18nProvider } from '../src/i18n/I18nProvider'
import { InspectorPanel } from '../src/components/panels/InspectorPanel'
import { generate } from '../src/lib/generate'
import { download, downloadJson } from '../src/lib/export'
import { useStudio } from '../src/store/useStudio'

vi.mock('../src/lib/export', async importOriginal => {
  const actual = await importOriginal<typeof exportModule>()
  return { ...actual, download: vi.fn(), downloadJson: vi.fn() }
})

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  useStudio.setState({
    name: 'Acme',
    keywords: 'tech, minimal',
    brief: '',
    engine: 'auto',
    palette: '',
    font: '',
    icon: '',
    size: 512,
    variations: 1,
    background: false,
    seed: 1,
    preferences: {},
    edits: {},
    selectedPart: null,
    past: [],
    future: [],
  })
})

describe('InspectorPanel brand kit', () => {
  it('builds the kit from current settings and downloads every asset', async () => {
    const concept = generate(useStudio.getState()).concepts[0]
    if (concept === undefined) {
      throw new Error('fixture produced no concept')
    }
    render(
      <I18nProvider initialLocale="en">
        <InspectorPanel concept={concept} />
      </I18nProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Build brand kit' }))
    expect(await screen.findByText(/assets ·/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Download kit' }))
    expect(vi.mocked(download)).toHaveBeenCalled()
    expect(vi.mocked(downloadJson)).toHaveBeenCalledWith(
      'brand-kit.json',
      expect.objectContaining({ name: 'Acme' })
    )
    fireEvent.click(screen.getByRole('button', { name: /Assets/ }))
    expect(screen.getByRole('button', { name: 'icon-apple' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'icon-apple' }))
    expect(vi.mocked(download)).toHaveBeenCalledWith('icon-apple.svg', expect.any(Blob))
  })

  it('shows the recognised semantic concept for a matched request', () => {
    useStudio.setState({ name: '咖啡', keywords: '', variations: 1 })
    const concept = generate(useStudio.getState()).concepts[0]
    if (concept === undefined) {
      throw new Error('fixture produced no concept')
    }
    render(
      <I18nProvider initialLocale="en">
        <InspectorPanel concept={concept} />
      </I18nProvider>
    )
    expect(screen.getByText('Recognised')).toBeInTheDocument()
    expect(screen.getByText('Coffee')).toBeInTheDocument()
  })

  it('reports the grounding basis and the direction QA with its issues', () => {
    const concept = generate(useStudio.getState()).concepts[0]
    if (concept === undefined) {
      throw new Error('fixture produced no concept')
    }
    render(
      <I18nProvider initialLocale="en">
        <InspectorPanel
          concept={{ ...concept, basis: 'direction' }}
          conceptKey="direction-1:seed"
          context={{
            key: 'direction-1:seed',
            directionId: 'direction-1',
            title: 'Sharp',
            meaning: 'A precise angular studio',
            basis: 'direction',
            procedural: true,
            qaOk: false,
            qa: {
              ok: false,
              balanced: false,
              errors: 1,
              warnings: 0,
              issues: ['balance: Ink centre is off the canvas centre'],
              coverage: 0.125,
            },
          }}
        />
      </I18nProvider>
    )
    expect(screen.getByText('Basis')).toBeInTheDocument()
    expect(screen.getAllByText('Direction').length).toBeGreaterThan(0)
    expect(screen.getByText('Quality check')).toBeInTheDocument()
    expect(screen.getByText('Needs review')).toBeInTheDocument()
    expect(screen.getByText('12.5%')).toBeInTheDocument()
    expect(screen.getByText('A precise angular studio')).toBeInTheDocument()
    expect(
      screen.getByText(
        'No built-in concept or mood matched, so a procedural engine synthesised this mark.'
      )
    ).toBeInTheDocument()
    expect(screen.getByText('balance: Ink centre is off the canvas centre')).toBeInTheDocument()
  })

  it('keys part edits by the supplied concept key rather than the raw seed', () => {
    const concept = generate(useStudio.getState()).concepts[0]
    if (concept === undefined) {
      throw new Error('fixture produced no concept')
    }
    useStudio.setState({ editMode: true, selectedPart: 0, edits: {} })
    render(
      <I18nProvider initialLocale="en">
        <InspectorPanel concept={concept} conceptKey="direction-1:shared-seed" />
      </I18nProvider>
    )
    const rotate = screen.getByRole('slider', { name: /Rotate/ })
    fireEvent.change(rotate, { target: { value: '15' } })
    expect(useStudio.getState().edits['direction-1:shared-seed']?.[0]?.rotate).toBe(15)
    expect(useStudio.getState().edits[concept.seed]).toBeUndefined()
  })
})
