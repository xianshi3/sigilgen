import { describe, expect, it } from 'vitest'
import { BRAIN, PALETTES, RECIPES, findPalette, findRecipe } from '../src/brain/index'
import { engineWeights, route } from '../src/engine-router'
import { generateLogo, generateLogos, normaliseConfig } from '../src/generate'
import { moodResolver } from '../src/mood-resolver'
import { isSafePathData, pathBounds } from '../src/path'
import { drawRecipeVariant, findRecipeCue, pickRecipeVariant } from '../src/recipes'
import { RECIPE_MODES } from '../src/engines/recipe'
import { SeedResolver } from '../src/seed-resolver'

/** Elements the flat-SVG contract forbids. */
const FORBIDDEN: readonly RegExp[] = [
  /<linearGradient/i,
  /<radialGradient/i,
  /<filter/i,
  /<mask/i,
  /<clipPath/i,
  /<pattern/i,
  /<image/i,
  /<foreignObject/i,
  /<script/i,
  /<use\b/i,
  /<text/i,
  /\son[a-z]+\s*=/i,
  /xlink:href/i,
]

/** Union of every drawn path's bounds, for the recipe-variant fit test. */
function unionOf(elements: ReturnType<typeof drawRecipeVariant>) {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const element of elements) {
    const bounds = pathBounds(String(element.attrs['d'] ?? ''))
    if (bounds === null) {
      continue
    }
    minX = Math.min(minX, bounds.minX)
    minY = Math.min(minY, bounds.minY)
    maxX = Math.max(maxX, bounds.maxX)
    maxY = Math.max(maxY, bounds.maxY)
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null
}

/** Fails when a document breaks the flat-SVG contract. */
function expectFlat(svg: string): void {
  for (const pattern of FORBIDDEN) {
    expect(svg, `output must not contain ${pattern}`).not.toMatch(pattern)
  }
}

/** Collects the fills of all `<path>` elements in a generated document. */
function pathFills(svg: string): string[] {
  return [...svg.matchAll(/<path[^>]*\bfill="([^"]+)"/g)].map(match => match[1] as string)
}

describe('recipe brain', () => {
  it('ships fox, cat and whale recipes and validates their palette references', () => {
    expect(RECIPES.map(recipe => recipe.id)).toEqual(
      expect.arrayContaining(['fox', 'cat', 'whale'])
    )
    expect(BRAIN.recipes).toBe(RECIPES)
    const paletteIds = new Set(PALETTES.map(palette => palette.id))
    for (const recipe of RECIPES) {
      expect(recipe.aliases.length, recipe.id).toBeGreaterThan(0)
      expect(recipe.variants.length, recipe.id).toBeGreaterThan(0)
      for (const id of recipe.paletteIds) {
        expect(paletteIds.has(id), `${recipe.id} -> ${id}`).toBe(true)
      }
      for (const variant of recipe.variants) {
        expect(variant.shapes.length, `${recipe.id}/${variant.id}`).toBeGreaterThan(0)
        for (const shape of variant.shapes) {
          if (shape.type === 'polygon') {
            expect(shape.points.length, `${recipe.id}/${variant.id}`).toBeGreaterThanOrEqual(3)
          }
        }
      }
    }
    expect(findRecipe('fox')?.title).toBe('Fox')
    expect(findRecipe('missing')).toBeUndefined()
  })
})

describe('findRecipeCue', () => {
  it('matches English and Chinese aliases', () => {
    expect(findRecipeCue(['fox'])?.recipe.id).toBe('fox')
    expect(findRecipeCue(['FOX'])?.recipe.id).toBe('fox')
    expect(findRecipeCue(['狐狸'])?.recipe.id).toBe('fox')
    expect(findRecipeCue(['狐狸科技'])?.recipe.id).toBe('fox')
    expect(findRecipeCue(['猫咪'])?.recipe.id).toBe('cat')
    expect(findRecipeCue(['鲸鱼'])?.recipe.id).toBe('whale')
  })

  it('accepts Latin prefixes such as plurals', () => {
    expect(findRecipeCue(['foxes'])?.recipe.id).toBe('fox')
    expect(findRecipeCue(['whales'])?.recipe.id).toBe('whale')
  })

  it('returns nothing for coined names and empty input', () => {
    expect(findRecipeCue(['zephyr'])).toBeNull()
    expect(findRecipeCue([])).toBeNull()
  })

  it('breaks ties deterministically by recipe id', () => {
    const first = findRecipeCue(['cat', 'whale'])
    const second = findRecipeCue(['whale', 'cat'])
    expect(first?.recipe.id).toBe('cat')
    expect(second?.recipe.id).toBe(first?.recipe.id)
  })
})

describe('pickRecipeVariant', () => {
  const fox = findRecipe('fox')!

  it('rotates through variants by concept index', () => {
    expect(pickRecipeVariant(fox, 0).id).toBe('fox-head')
    expect(pickRecipeVariant(fox, 1).id).toBe('fox-sitting')
    expect(pickRecipeVariant(fox, 2).id).toBe('fox-badge')
    expect(pickRecipeVariant(fox, 3).id).toBe('fox-head')
    expect(pickRecipeVariant(fox, -1).id).toBe('fox-badge')
  })

  it('pins a named variant id and ignores an unknown one', () => {
    expect(pickRecipeVariant(fox, 0, 'fox-badge').id).toBe('fox-badge')
    expect(pickRecipeVariant(fox, 1, 'not-a-variant').id).toBe('fox-sitting')
  })
})

describe('drawRecipeVariant', () => {
  const fox = findRecipe('fox')!
  const palette = findPalette('citrus-pop')!

  it('maps every shape to a safe path on the artboard', () => {
    const variant = pickRecipeVariant(fox, 0)
    const elements = drawRecipeVariant(variant, palette, { left: 10, top: 20, box: 100 })
    expect(elements).toHaveLength(variant.shapes.length)
    const allowed = new Set([
      palette.primary,
      palette.secondary,
      palette.accent,
      palette.highlight ?? palette.accent,
      'none',
    ])
    for (const element of elements) {
      expect(element.tag).toBe('path')
      const { d } = element.attrs
      expect(typeof d).toBe('string')
      expect(isSafePathData(d as string)).toBe(true)
      const bounds = pathBounds(d as string)
      expect(bounds).not.toBeNull()
      expect(bounds!.minX).toBeGreaterThanOrEqual(10)
      expect(bounds!.maxX).toBeLessThanOrEqual(110)
      expect(bounds!.minY).toBeGreaterThanOrEqual(20)
      expect(bounds!.maxY).toBeLessThanOrEqual(120)
      expect(allowed.has(element.attrs['fill'] as string)).toBe(true)
    }
  })

  it('centres every recipe variant in the box it is given', () => {
    for (const recipe of RECIPES) {
      for (const variant of recipe.variants) {
        const recipePalette = findPalette(recipe.paletteIds[0] ?? '')!
        const elements = drawRecipeVariant(variant, recipePalette, {
          left: 50,
          top: 60,
          box: 200,
        })
        const bounds = unionOf(elements)
        expect(bounds, `${recipe.id}/${variant.id}`).not.toBeNull()
        if (bounds === null) {
          continue
        }
        expect((bounds.minX + bounds.maxX) / 2, `${recipe.id}/${variant.id} x`).toBeCloseTo(150, 0)
        expect((bounds.minY + bounds.maxY) / 2, `${recipe.id}/${variant.id} y`).toBeCloseTo(160, 0)
        expect(
          Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY),
          `${recipe.id}/${variant.id} extent`
        ).toBeCloseTo(200, 0)
      }
    }
  })

  it('is byte-stable and scales with the artboard', () => {
    const variant = pickRecipeVariant(fox, 0)
    const small = drawRecipeVariant(variant, palette, { left: 0, top: 0, box: 50 })
    const again = drawRecipeVariant(variant, palette, { left: 0, top: 0, box: 50 })
    const large = drawRecipeVariant(variant, palette, { left: 0, top: 0, box: 100 })
    expect(JSON.stringify(again)).toBe(JSON.stringify(small))
    const smallBox = pathBounds(small[0]!.attrs['d'] as string)!
    const largeBox = pathBounds(large[0]!.attrs['d'] as string)!
    expect(largeBox.maxX - largeBox.minX).toBeCloseTo((smallBox.maxX - smallBox.minX) * 2, 1)
  })
})

describe('recipe engine in the pipeline', () => {
  it('routes a fox request to the literal recipe and spreads its variants', () => {
    const logos = generateLogos({
      name: '狐狸 Fox',
      keywords: 'fox 狐狸',
      variations: 3,
      seed: 1,
    })
    expect(logos).toHaveLength(3)
    const notes = logos.map(logo => logo.conceptNotes.join(' '))
    for (const [index, logo] of logos.entries()) {
      expect(logo.engine).toBe('recipe')
      expect(logo.icon).toBeNull()
      expect(['citrus-pop', 'terracotta-kiln', 'signal-amber']).toContain(logo.palette.id)
      expect(notes[index]).toContain('Semantic recipe: "fox" matched')
      expect(notes[index]).toContain(`Semantic recipe "fox"`)
      expect(logo.conceptNotes).toContain(
        'Engine "recipe": semantic recipe "fox" matched the request and outranks the mood weights.'
      )
      expectFlat(logo.svg)
      expect(logo.svg).toContain('<svg')
    }
    expect(notes[0]).toContain('Fox head')
    expect(notes[1]).toContain('Sitting fox')
    expect(notes[2]).toContain('Fox badge')
  })

  it('accepts a Chinese-only name whose characters sit outside the font subset', () => {
    const logo = generateLogo({ name: '狐狸', seed: 1, variations: 1 })
    expect(logo.engine).toBe('recipe')
    expect(logo.icon).toBeNull()
    expect(logo.conceptNotes.join(' ')).toContain('Semantic recipe: "fox" matched on "狐狸"')
    expect(logo.svg).toContain('<svg')
    expect(logo.svg).not.toContain('<text')
    expectFlat(logo.svg)
    for (const [name, id] of [
      ['猫', 'cat'],
      ['鲸鱼', 'whale'],
    ] as const) {
      const other = generateLogo({ name, seed: 1, variations: 1 })
      expect(other.engine, name).toBe('recipe')
      expect(other.conceptNotes.join(' ')).toContain(
        `Semantic recipe: "${id}" matched on "${name}"`
      )
      expectFlat(other.svg)
    }
  })

  it('matches a recipe from keywords even when the brand name is unrelated', () => {
    const logo = generateLogo({ name: 'Acme Labs', keywords: 'fox', variations: 1 })
    expect(logo.engine).toBe('recipe')
    expect(logo.conceptNotes.join(' ')).toContain('Semantic recipe: "fox" matched on "fox"')
  })

  it('prefers a recipe named by the brand over a different keyword recipe', () => {
    const logo = generateLogo({ name: 'Fox', keywords: 'cat', variations: 1 })
    expect(logo.engine).toBe('recipe')
    expect(logo.conceptNotes.join(' ')).toContain('Semantic recipe: "fox" matched on "fox"')
  })

  it('is deterministic for identical input', () => {
    const config = { name: '狐狸 Fox', keywords: 'fox 狐狸', seed: 7, variations: 2 }
    expect(generateLogos(config).map(logo => logo.svg)).toEqual(
      generateLogos(config).map(logo => logo.svg)
    )
  })

  it('supports literal, hybrid and abstract presentation modes', () => {
    expect(RECIPE_MODES).toEqual(['literal', 'hybrid', 'abstract'])
    for (const mode of RECIPE_MODES) {
      const logo = generateLogo({
        name: 'Fox',
        keywords: 'fox',
        variations: 1,
        preferences: { mode },
      })
      expect(logo.engine).toBe('recipe')
      expect(logo.conceptNotes.join(' ')).toContain(`in ${mode} mode`)
    }
    const literal = generateLogo({
      name: 'Fox',
      keywords: 'fox',
      variations: 1,
      preferences: { mode: 'literal' },
    })
    const hybrid = generateLogo({
      name: 'Fox',
      keywords: 'fox',
      variations: 1,
      preferences: { mode: 'hybrid' },
    })
    const abstract = generateLogo({
      name: 'Fox',
      keywords: 'fox',
      variations: 1,
      preferences: { mode: 'abstract' },
    })
    expect(literal.svg).not.toBe(hybrid.svg)
    expect(literal.svg).not.toBe(abstract.svg)
    expect(abstract.conceptNotes.join(' ')).not.toContain('over "FOX"')
    expect(literal.conceptNotes.join(' ')).toContain('over "FOX"')
  })

  it('pins a named recipe variant through preferences.mode', () => {
    const logo = generateLogo({
      name: 'Fox',
      variations: 1,
      seed: 3,
      preferences: { mode: 'fox-sitting' },
    })
    expect(logo.engine).toBe('recipe')
    expect(logo.conceptNotes.join(' ')).toContain('(Sitting fox)')
  })

  it('lets a forced engine override the recipe and says so', () => {
    const logo = generateLogo({ name: 'Fox', keywords: 'fox', engine: 'wordmark', variations: 1 })
    expect(logo.engine).toBe('wordmark')
    expect(logo.conceptNotes.join(' ')).toContain('overrides the matched recipe "fox"')
  })

  it('falls back to a seeded geometric mark when recipe is forced without a match', () => {
    const logo = generateLogo({ name: 'Zephyr', engine: 'recipe', variations: 1 })
    expect(logo.engine).toBe('recipe')
    expect(logo.conceptNotes.join(' ')).toContain('No symbol recipe matched')
    expect(logo.svg).toContain('<svg')
    expectFlat(logo.svg)
  })

  it('keeps the recipe readable on a dark palette background', () => {
    const logo = generateLogo({
      name: 'Whale',
      keywords: 'whale',
      palette: 'deep-ocean',
      background: true,
      variations: 1,
      seed: 2,
    })
    expect(logo.engine).toBe('recipe')
    const fills = pathFills(logo.svg)
    expect(fills).toContain('#0ea5e9')
    expect(fills).not.toContain('#0c4a6e')
  })

  it('still honours an explicitly forced palette', () => {
    const logo = generateLogo({ name: 'Fox', keywords: 'fox', palette: 'ink-monolith' })
    expect(logo.palette.id).toBe('ink-monolith')
  })

  it('lifts the recipe weight only when a recipe matches', () => {
    const request = normaliseConfig({ name: 'Fox', keywords: 'fox' })
    const plainRequest = normaliseConfig({ name: 'Acme', keywords: 'tech' })
    const mood = moodResolver.resolve('fox')
    const cue = findRecipeCue(request.words)
    expect(cue).not.toBeNull()
    const withRecipe = engineWeights(request, mood, cue!.recipe)
    const withoutRecipe = engineWeights(plainRequest, mood)
    expect(withoutRecipe.recipe).toBe(0)
    expect(withRecipe.recipe).toBeGreaterThan(withRecipe.abstract)
    for (let seed = 0; seed < 20; seed++) {
      expect(route(request, mood, new SeedResolver('recipe-route', seed), cue!.recipe)).toBe(
        'recipe'
      )
      expect(route(plainRequest, mood, new SeedResolver('recipe-route', seed))).not.toBe('recipe')
    }
  })
})
