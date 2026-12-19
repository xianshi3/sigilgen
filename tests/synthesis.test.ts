import { describe, expect, it } from 'vitest'
import { findConceptCue, searchConcepts } from '../src/concepts'
import { generateLogo, generateLogos, normaliseConfig } from '../src/generate'
import {
  SynthesisError,
  normaliseRecipeCandidate,
  normaliseRecipeLibrary,
  parseRecipeCandidateResponse,
  recipeVariantScene,
  renderRecipePreviewSvg,
  reviewRecipeCandidate,
} from '../src/synthesis'
import type { SymbolRecipe } from '../src/types'

/** A small, centred, recognisable candidate recipe used across these tests. */
const OWL: SymbolRecipe = {
  id: 'owl',
  title: 'Owl',
  aliases: ['owl', 'owls', '猫头鹰', '猫头鹰头'],
  tags: ['animal', 'bird'],
  paletteIds: ['ink-monolith', 'graphite-signal'],
  variants: [
    {
      id: 'owl-head',
      title: 'Owl head',
      shapes: [
        { type: 'ellipse', cx: 50, cy: 54, rx: 28, ry: 30, fill: 'primary' },
        {
          type: 'polygon',
          points: [
            [22, 38],
            [18, 16],
            [38, 30],
          ],
          fill: 'primary',
        },
        {
          type: 'polygon',
          points: [
            [78, 38],
            [82, 16],
            [62, 30],
          ],
          fill: 'primary',
        },
        { type: 'circle', cx: 40, cy: 50, r: 8, fill: 'accent' },
        { type: 'circle', cx: 60, cy: 50, r: 8, fill: 'accent' },
        { type: 'circle', cx: 40, cy: 50, r: 3, fill: 'secondary' },
        { type: 'circle', cx: 60, cy: 50, r: 3, fill: 'secondary' },
        {
          type: 'polygon',
          points: [
            [50, 56],
            [45, 62],
            [55, 62],
          ],
          fill: 'highlight',
        },
      ],
    },
  ],
}

describe('normaliseRecipeCandidate', () => {
  it('accepts a valid recipe and returns a detached copy', () => {
    const recipe = normaliseRecipeCandidate(OWL)
    expect(recipe).toEqual(OWL)
    expect(recipe).not.toBe(OWL)
    expect(recipe.variants[0]).not.toBe(OWL.variants[0])
  })

  it('fills identity fields and shape defaults from caller defaults', () => {
    const recipe = normaliseRecipeCandidate(
      {
        variants: [
          {
            shapes: [{ type: 'circle', cx: 50, cy: 50, r: 20 }],
          },
        ],
      },
      {
        id: 'dot',
        title: 'Dot',
        aliases: ['dot', '圆点'],
        tags: ['shape'],
        paletteIds: ['ink-monolith'],
      }
    )
    expect(recipe.id).toBe('dot')
    expect(recipe.title).toBe('Dot')
    expect(recipe.aliases).toEqual(['dot', '圆点'])
    expect(recipe.paletteIds).toEqual(['ink-monolith'])
    expect(recipe.variants[0]?.id).toBe('variant-1')
    expect(recipe.variants[0]?.shapes[0]?.fill).toBe('primary')
  })

  it('rejects malformed shapes with a path', () => {
    const cases: { name: string; recipe: unknown; path: string }[] = [
      { name: 'not an object', recipe: 42, path: '' },
      {
        name: 'bad id',
        recipe: { ...OWL, id: 'Not Kebab' },
        path: 'id',
      },
      {
        name: 'unknown palette',
        recipe: { ...OWL, paletteIds: ['no-such-palette'] },
        path: 'paletteIds[0]',
      },
      {
        name: 'point outside the grid',
        recipe: {
          ...OWL,
          variants: [
            {
              id: 'bad',
              shapes: [
                {
                  type: 'polygon',
                  points: [
                    [0, 0],
                    [10, 10],
                    [120, 10],
                  ],
                },
              ],
            },
          ],
        },
        path: 'variants[0].shapes[0].points[2][0]',
      },
      {
        name: 'bad fill role',
        recipe: {
          ...OWL,
          variants: [
            { id: 'bad', shapes: [{ type: 'circle', cx: 50, cy: 50, r: 5, fill: 'red' }] },
          ],
        },
        path: 'variants[0].shapes[0].fill',
      },
      {
        name: 'duplicate variant id',
        recipe: {
          ...OWL,
          variants: [OWL.variants[0], OWL.variants[0]],
        },
        path: 'variants[1].id',
      },
    ]
    for (const entry of cases) {
      try {
        normaliseRecipeCandidate(entry.recipe)
        throw new Error(`${entry.name} should have thrown`)
      } catch (error) {
        expect(error, entry.name).toBeInstanceOf(SynthesisError)
        if (entry.path !== '') {
          expect((error as SynthesisError).path, entry.name).toBe(entry.path)
        }
      }
    }
  })
})

describe('parseRecipeCandidateResponse', () => {
  it('extracts JSON from markdown fences and surrounding prose', () => {
    const text = `Here is the design:\n\`\`\`json\n${JSON.stringify(OWL)}\n\`\`\`\nDone.`
    expect(parseRecipeCandidateResponse(text)).toEqual(OWL)
  })

  it('rejects responses without a JSON object', () => {
    expect(() => parseRecipeCandidateResponse('no json here')).toThrow(SynthesisError)
    expect(() => parseRecipeCandidateResponse('{broken')).toThrow(SynthesisError)
  })
})

describe('normaliseRecipeLibrary', () => {
  it('accepts the versioned cache document and a bare recipe array', () => {
    expect(normaliseRecipeLibrary({ version: 1, recipes: [OWL] })).toEqual([OWL])
    expect(normaliseRecipeLibrary([OWL])).toEqual([OWL])
  })

  it('rejects bad versions, duplicate ids and malformed recipes', () => {
    expect(() => normaliseRecipeLibrary({ version: 2, recipes: [OWL] })).toThrow(SynthesisError)
    expect(() => normaliseRecipeLibrary({ recipes: [OWL, OWL] })).toThrow(/duplicate recipe id/)
    expect(() => normaliseRecipeLibrary({ recipes: [{ id: 'x' }] })).toThrow(SynthesisError)
    expect(() => normaliseRecipeLibrary('nope')).toThrow(SynthesisError)
  })
})

describe('recipe preview and deterministic QA', () => {
  it('converts a recipe variant into a scene and renders a preview', () => {
    const scene = recipeVariantScene(OWL)
    expect(scene.palette).toBe('ink-monolith')
    expect(scene.size).toBe(512)
    expect(scene.elements).toHaveLength(OWL.variants[0]?.shapes.length ?? 0)
    const svg = renderRecipePreviewSvg(OWL)
    expect(svg).toContain('<svg')
    expect(svg).toContain('viewBox="0 0 512 512"')
    expect(() => recipeVariantScene(OWL, 'missing')).toThrow(SynthesisError)
    expect(() => recipeVariantScene(OWL, undefined, 'missing-palette')).toThrow(SynthesisError)
  })

  it('passes a centred, well-formed candidate', () => {
    const review = reviewRecipeCandidate(OWL)
    expect(review.ok).toBe(true)
    expect(review.score).toBeGreaterThan(50)
    expect(review.feedback).toEqual([])
    expect(review.variants).toHaveLength(1)
    expect(review.variants[0]?.coverage).toBeGreaterThan(0.1)
    expect(review.variants[0]?.balanced).toBe(true)
  })

  it('rejects off-centre, sparse or out-of-bounds candidates with actionable feedback', () => {
    const offCentre: SymbolRecipe = {
      ...OWL,
      variants: [
        {
          id: 'off',
          title: 'Off centre',
          shapes: [{ type: 'circle', cx: 20, cy: 20, r: 10, fill: 'primary' }],
        },
      ],
    }
    const offReview = reviewRecipeCandidate(offCentre)
    expect(offReview.ok).toBe(false)
    expect(offReview.feedback.join(' ')).toMatch(/shapes|off centre/)

    const outside: SymbolRecipe = {
      ...OWL,
      variants: [
        {
          id: 'outside',
          title: 'Outside',
          shapes: [
            { type: 'circle', cx: 50, cy: 50, r: 20, fill: 'primary' },
            { type: 'circle', cx: 50, cy: 50, r: 12, fill: 'accent' },
            { type: 'rect', x: 80, y: 20, width: 30, height: 30, fill: 'secondary' },
          ],
        },
      ],
    }
    const outsideReview = reviewRecipeCandidate(outside)
    expect(outsideReview.ok).toBe(false)
    expect(outsideReview.feedback.join(' ')).toContain('outside')
  })
})

describe('extra recipes in the generator', () => {
  it('matches a cached recipe from English or Chinese aliases and draws it literally', () => {
    const logo = generateLogo({ name: 'Owl', variations: 1, seed: 2, extraRecipes: [OWL] })
    expect(logo.engine).toBe('recipe')
    expect(logo.concept?.id).toBe('owl')
    expect(logo.concept?.recipeId).toBe('owl')
    expect(logo.icon).toBeNull()
    expect(logo.palette.id).toBe('ink-monolith')
    expect(logo.conceptNotes.join(' ')).toContain('Semantic recipe: "owl" matched on "owl"')
    expect(logo.svg).toContain('<svg')

    const byAlias = generateLogo({
      name: 'Acme Labs',
      keywords: '猫头鹰',
      variations: 1,
      extraRecipes: [OWL],
    })
    expect(byAlias.concept?.id).toBe('owl')
    expect(byAlias.engine).toBe('recipe')
    expect(byAlias.conceptNotes.join(' ')).toContain('matched on "猫头鹰"')

    const without = generateLogo({ name: 'Owl', variations: 1, seed: 2 })
    expect(without.concept).toBeNull()
    expect(without.svg).not.toBe(logo.svg)
  })

  it('is deterministic and searchable alongside built-in concepts', () => {
    const config = { name: 'Owl Studio', seed: 5, variations: 2, extraRecipes: [OWL] }
    expect(generateLogos(config).map(logo => logo.svg)).toEqual(
      generateLogos(config).map(logo => logo.svg)
    )
    expect(findConceptCue(['owl'], [OWL])?.concept.id).toBe('owl')
    expect(searchConcepts(['owl'], 5, [OWL]).map(cue => cue.concept.id)).toContain('owl')
  })

  it('validates extraRecipes and rejects malformed libraries', () => {
    expect(normaliseConfig({ name: 'Owl', extraRecipes: [OWL] }).extraRecipes).toEqual([OWL])
    expect(() => normaliseConfig({ name: 'Acme', extraRecipes: 'nope' as never })).toThrow(
      /extraRecipes/
    )
    expect(() => normaliseConfig({ name: 'Acme', extraRecipes: [OWL, OWL] })).toThrow(/duplicates/)
    expect(() =>
      normaliseConfig({ name: 'Acme', extraRecipes: [{ ...OWL, id: 'bad id' }] })
    ).toThrow(/invalid/)
  })
})
