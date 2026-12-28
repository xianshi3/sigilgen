import { beforeEach, describe, expect, it } from 'vitest'
import { act } from '@testing-library/react'
import { DIRECTION_FALLBACK_ENGINES } from '@sigilgen/directions'
import {
  completeDirections,
  conceptKey,
  generateDirections,
  MAX_DIRECTIONS,
  type DirectionDraft,
} from '../src/lib/directions'
import type { StudioConfig } from '../src/lib/generate'
import { useStudio } from '../src/store/useStudio'

/**
 * Algorithmic brand-direction exploration in the studio.
 *
 * The library owns the generator; these cases pin the studio's wrapper: incomplete drafts never reach
 * the generator, shared controls apply to every direction, each concept carries its basis and QA, and
 * concepts from different directions stay addressable even when their generator seeds collide.
 */

const CONFIG: StudioConfig = {
  name: 'Northwind',
  keywords: '',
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
}

const DRAFT: DirectionDraft = {
  id: 'direction-1',
  title: 'Precise',
  meaning: 'Xyzzy plugh quux',
}

describe('completeDirections', () => {
  it('keeps only rows with a title and a meaning, trimmed', () => {
    expect(
      completeDirections([
        { id: 'direction-1', title: '   ', meaning: 'A real meaning' },
        { id: 'direction-2', title: 'Title only', meaning: '  ' },
        { id: 'direction-3', title: '  Sharp ', meaning: ' A precise studio ' },
      ])
    ).toEqual([{ id: 'direction-3', title: 'Sharp', meaning: 'A precise studio' }])
  })

  it('repairs invalid and duplicate ids so the library never refuses the list', () => {
    const complete = completeDirections([
      { id: 'Not A Slug', title: 'One', meaning: 'First' },
      { id: 'same', title: 'Two', meaning: 'Second' },
      { id: 'same', title: 'Three', meaning: 'Third' },
    ])
    expect(complete.map(entry => entry.id)).toEqual(['direction-1', 'same', 'direction-2'])
  })

  it('caps the list at the library limit', () => {
    const drafts = Array.from({ length: MAX_DIRECTIONS + 3 }, (_, index) => ({
      id: `direction-${index + 1}`,
      title: `Direction ${index + 1}`,
      meaning: 'A distinct meaning hypothesis',
    }))
    expect(completeDirections(drafts)).toHaveLength(MAX_DIRECTIONS)
  })
})

describe('generateDirections', () => {
  it('returns nothing for an empty name or no complete direction', () => {
    expect(generateDirections({ ...CONFIG, name: '   ' }, [DRAFT])).toEqual({
      concepts: [],
      contexts: [],
      errorKey: null,
      errorDetail: null,
    })
    expect(
      generateDirections(CONFIG, [{ id: 'direction-1', title: 'Draft', meaning: '' }])
    ).toEqual({ concepts: [], contexts: [], errorKey: null, errorDetail: null })
  })

  it('synthesises an uncurated meaning procedurally and attaches QA', () => {
    const result = generateDirections(CONFIG, [DRAFT])
    expect(result.errorKey).toBeNull()
    expect(result.concepts).toHaveLength(1)
    expect(result.contexts).toHaveLength(1)
    const concept = result.concepts[0]
    const context = result.contexts[0]
    if (concept === undefined || context === undefined) {
      throw new Error('expected one concept and context')
    }
    expect(concept.basis).toBe('direction')
    expect(concept.concept).toBeNull()
    expect(DIRECTION_FALLBACK_ENGINES).toContain(concept.engine)
    expect(context).toMatchObject({
      directionId: 'direction-1',
      title: 'Precise',
      meaning: 'Xyzzy plugh quux',
      basis: 'direction',
      procedural: true,
    })
    expect(typeof context.qaOk).toBe('boolean')
    expect(typeof context.qa.balanced).toBe('boolean')
    expect(context.qa.coverage).toBeGreaterThanOrEqual(0)
    expect(context.key).toBe(`direction-1:${concept.seed}`)
  })

  it('is deterministic for the same config and drafts', () => {
    const drafts = [
      DRAFT,
      { id: 'direction-2', title: 'Warm', meaning: 'A warm neighbourhood coffee house' },
    ]
    const first = generateDirections({ ...CONFIG, variations: 2 }, drafts)
    const second = generateDirections({ ...CONFIG, variations: 2 }, drafts)
    expect(second).toEqual(first)
  })

  it('flattens every direction and keeps direction-scoped keys unique', () => {
    const drafts = [
      DRAFT,
      { id: 'direction-2', title: 'Warm', meaning: 'A warm neighbourhood coffee house' },
    ]
    const result = generateDirections({ ...CONFIG, variations: 2 }, drafts)
    expect(result.concepts).toHaveLength(4)
    expect(result.contexts.map(context => context.title)).toEqual([
      'Precise',
      'Precise',
      'Warm',
      'Warm',
    ])
    expect(new Set(result.contexts.map(context => context.key)).size).toBe(4)
    result.contexts.forEach((context, index) => {
      expect(context.basis).toBe(result.concepts[index]?.basis)
      expect(context.key).toBe(`${context.directionId}:${result.concepts[index]?.seed}`)
    })
  })

  it('applies shared design controls to every direction without the procedural fallback', () => {
    const result = generateDirections({ ...CONFIG, engine: 'abstract', palette: 'ink-monolith' }, [
      DRAFT,
    ])
    const concept = result.concepts[0]
    const context = result.contexts[0]
    expect(concept?.engine).toBe('abstract')
    expect(concept?.palette.id).toBe('ink-monolith')
    expect(concept?.basis).toBe('direction')
    expect(context?.basis).toBe('direction')
    expect(context?.procedural).toBe(false)
  })

  it('uses per-direction engine and palette overrides while other directions keep shared controls', () => {
    const config: StudioConfig = { ...CONFIG, engine: 'abstract', palette: 'ink-monolith' }
    const drafts: DirectionDraft[] = [
      { ...DRAFT, engine: 'wordmark', palette: 'graphite-signal', variations: 2 },
      { ...DRAFT, id: 'direction-2' },
    ]
    const result = generateDirections(config, drafts)
    expect(result.concepts.map(logo => [logo.engine, logo.palette.id])).toEqual([
      ['wordmark', 'graphite-signal'],
      ['wordmark', 'graphite-signal'],
      ['abstract', 'ink-monolith'],
    ])
    expect(result.concepts[2]?.svg).toBe(generateDirections(config, [drafts[1]!]).concepts[0]?.svg)
    expect(result.contexts[2]?.key).toBe(`direction-2:${result.concepts[2]?.seed}`)
    expect(generateDirections(config, drafts)).toEqual(result)
  })

  it('preserves a concept matched by the shared keywords', () => {
    const result = generateDirections({ ...CONFIG, keywords: 'coffee' }, [DRAFT])
    const concept = result.concepts[0]
    const context = result.contexts[0]
    expect(concept?.concept).not.toBeNull()
    expect(concept?.basis).toBe('concept')
    expect(context?.basis).toBe('concept')
    expect(context?.procedural).toBe(false)
  })

  it('keeps meaning prose out of literal concept matching', () => {
    // The direction meaning is passed as mood-only keywords: prose containing common words must not
    // select a concept by itself, or every hypothesis would drag in unrelated pictograms.
    const result = generateDirections(CONFIG, [
      { id: 'direction-1', title: 'Editorial', meaning: 'A direction for a quiet road map' },
    ])
    const concept = result.concepts[0]
    expect(concept?.concept).toBeNull()
  })

  it('translates validation failures into message keys', () => {
    const letters = generateDirections({ ...CONFIG, name: '!!!' }, [DRAFT])
    expect(letters.concepts).toEqual([])
    expect(letters.errorKey).toBe('error.noLetters')
    expect(letters.errorDetail).toMatch(/at least one letter/)

    const tooLong = generateDirections({ ...CONFIG, name: 'a'.repeat(70) }, [DRAFT])
    expect(tooLong.errorKey).toBe('error.tooLong')
  })

  it('keys direct concepts by their seed and direction concepts by direction and seed', () => {
    const concept = generateDirections(CONFIG, [DRAFT]).concepts[0]
    if (concept === undefined) {
      throw new Error('expected a concept')
    }
    expect(conceptKey(concept)).toBe(concept.seed)
    expect(conceptKey(concept, 'direction-1')).toBe(`direction-1:${concept.seed}`)
  })
})

describe('direction state', () => {
  beforeEach(() => {
    localStorage.clear()
    act(() => {
      useStudio.setState({
        ...CONFIG,
        directions: [],
        directionsMode: false,
        activeConcept: 0,
        edits: {},
        past: [],
        future: [],
        scene: null,
        mode: 'generate',
      })
    })
  })

  it('adds drafts with sequential ids and caps the list', () => {
    act(() => {
      useStudio.getState().addDirection()
      useStudio.getState().addDirection()
    })
    expect(useStudio.getState().directions.map(direction => direction.id)).toEqual([
      'direction-1',
      'direction-2',
    ])
    act(() => {
      useStudio.getState().removeDirection('direction-1')
      useStudio.getState().addDirection()
    })
    expect(useStudio.getState().directions.map(direction => direction.id)).toEqual([
      'direction-2',
      'direction-3',
    ])
    act(() => {
      for (let index = 0; index < MAX_DIRECTIONS + 2; index++) {
        useStudio.getState().addDirection()
      }
    })
    expect(useStudio.getState().directions).toHaveLength(MAX_DIRECTIONS)
  })

  it('updates one draft field and turns exploration on and off', () => {
    act(() => {
      useStudio.getState().addDirection()
      const id = useStudio.getState().directions[0]?.id ?? ''
      useStudio.getState().updateDirection(id, { title: 'Sharp' })
      useStudio.getState().updateDirection(id, { meaning: 'A precise studio' })
      useStudio.getState().setDirectionsMode(true)
    })
    expect(useStudio.getState().directions[0]).toEqual({
      id: 'direction-1',
      title: 'Sharp',
      meaning: 'A precise studio',
    })
    expect(useStudio.getState().directionsMode).toBe(true)
    act(() => {
      useStudio.getState().setDirectionsMode(false)
    })
    expect(useStudio.getState().directionsMode).toBe(false)
  })

  it('persists drafts and repairs hand-edited persisted state', async () => {
    act(() => {
      useStudio.getState().addDirection()
      const id = useStudio.getState().directions[0]?.id ?? ''
      useStudio.getState().updateDirection(id, { title: 'Sharp', meaning: 'A precise studio' })
      useStudio.getState().setDirectionsMode(true)
    })
    const stored = JSON.parse(localStorage.getItem('sigilgen.studio') as string).state
    expect(stored.directions).toEqual([
      { id: 'direction-1', title: 'Sharp', meaning: 'A precise studio' },
    ])
    expect(stored.directionsMode).toBe(true)

    localStorage.setItem(
      'sigilgen.studio',
      JSON.stringify({
        state: {
          directions: [
            { id: 'ok', title: 'A', meaning: 'B' },
            { id: 'Not A Slug', title: 'bad', meaning: 'row' },
            null,
            { id: 'ok', title: 'duplicate', meaning: 'row' },
            { id: 'two', title: 42, meaning: 'M' },
          ],
          directionsMode: true,
        },
        version: 0,
      })
    )
    await act(async () => {
      await useStudio.persist.rehydrate()
    })
    expect(useStudio.getState().directions).toEqual([
      { id: 'ok', title: 'A', meaning: 'B' },
      { id: 'two', title: '', meaning: 'M' },
    ])
    expect(useStudio.getState().directionsMode).toBe(true)
  })
})
