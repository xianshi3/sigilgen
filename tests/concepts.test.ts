import { describe, expect, it } from 'vitest'
import {
  BRAIN,
  CONCEPTS,
  ICONS,
  ICON_CONCEPTS,
  PALETTES,
  RECIPES,
  findConcept,
  findIcon,
} from '../src/brain/index'
import { findConceptCue, searchConcepts } from '../src/concepts'
import { RECIPE_MODES } from '../src/engines/recipe'
import { generateLogo, generateLogos } from '../src/generate'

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

/** Fails when a document breaks the flat-SVG contract. */
function expectFlat(svg: string): void {
  for (const pattern of FORBIDDEN) {
    expect(svg, `output must not contain ${pattern}`).not.toMatch(pattern)
  }
}

/** Counts the path elements in a generated SVG. */
function pathCount(svg: string): number {
  return [...svg.matchAll(/<path\b/g)].length
}

/** Matches Han characters. */
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/

describe('semantic concepts', () => {
  it('indexes every brain pictogram alongside the geometry recipes', () => {
    const paletteIds = new Set(PALETTES.map(palette => palette.id))
    const iconKeys = new Set(ICONS.map(icon => icon.key))
    expect(ICON_CONCEPTS).toHaveLength(ICONS.length)
    expect(new Set(ICON_CONCEPTS.map(concept => concept.iconKey)).size).toBe(ICONS.length)
    expect(BRAIN.concepts).toBe(CONCEPTS)
    expect(CONCEPTS).toHaveLength(RECIPES.length + ICON_CONCEPTS.length)
    expect(new Set(CONCEPTS.map(concept => concept.id)).size).toBe(CONCEPTS.length)

    for (const concept of CONCEPTS) {
      expect(concept.aliases.length, concept.id).toBeGreaterThan(0)
      expect(concept.paletteIds.length, concept.id).toBeGreaterThan(0)
      for (const paletteId of concept.paletteIds) {
        expect(paletteIds.has(paletteId), `${concept.id} -> ${paletteId}`).toBe(true)
      }
      if (typeof concept.iconKey === 'string') {
        expect(iconKeys.has(concept.iconKey), `${concept.id} -> ${concept.iconKey}`).toBe(true)
        // Every icon concept is bilingual: at least one Han alias sits beside the Latin aliases.
        expect(
          concept.aliases.some(alias => HAN.test(alias)),
          `${concept.id} has no Chinese alias`
        ).toBe(true)
      } else {
        expect(concept.recipeId, `${concept.id} has no recipe or icon`).toBeTruthy()
      }
    }
    expect(findConcept('coffee')?.iconKey).toBe('coffee-cup')
    expect(findConcept('fox')?.recipeId).toBe('fox')
    expect(findConcept('missing')).toBeUndefined()
  })

  it('matches English synonyms, Chinese aliases and compound Chinese words', () => {
    expect(findConceptCue(['coffee'])?.icon?.key).toBe('coffee-cup')
    expect(findConceptCue(['latte'])?.concept.id).toBe('coffee')
    expect(findConceptCue(['咖啡'])?.concept.id).toBe('coffee')
    expect(findConceptCue(['咖啡馆'])?.concept.id).toBe('coffee')
    expect(findConceptCue(['星巴克咖啡'])?.concept.id).toBe('coffee')
    expect(findConceptCue(['拿铁'])?.concept.id).toBe('coffee')
    expect(findConceptCue(['火箭'])?.icon?.key).toBe('rocket')
    expect(findConceptCue(['spaceship'])?.concept.id).toBe('rocket')
    expect(findConceptCue(['齿轮'])?.icon?.key).toBe('gear-cog')
    expect(findConceptCue(['狐狸'])?.recipe?.id).toBe('fox')
    expect(findConceptCue(['whale'])?.recipe?.id).toBe('whale')
  })

  it('resolves icon-backed concepts to the brain pictogram and recipe concepts to geometry', () => {
    const coffee = findConceptCue(['咖啡'])
    expect(coffee?.icon).toEqual(findIcon('coffee-cup'))
    expect(coffee?.recipe).toBeNull()

    const fox = findConceptCue(['狐狸'])
    expect(fox?.icon).toBeNull()
    expect(fox?.recipe?.id).toBe('fox')
  })

  it('leaves mood-only words and coined names unmatched', () => {
    for (const words of [['design'], ['minimal'], ['fintech'], ['科技'], ['zephyr'], ['acme']]) {
      expect(findConceptCue(words), words.join(' ')).toBeNull()
    }
    expect(findConceptCue([])).toBeNull()
  })

  it('breaks ties deterministically and searches best-first by score then id', () => {
    const first = findConceptCue(['coffee', 'rocket'])
    const second = findConceptCue(['rocket', 'coffee'])
    expect(first?.concept.id).toBe('coffee')
    expect(second?.concept.id).toBe(first?.concept.id)

    const results = searchConcepts(['coffee', 'rocket', '咖啡'], 5)
    expect(results[0]?.concept.id).toBe('coffee')
    expect(results.map(result => result.concept.id)).toContain('rocket')
    expect(searchConcepts(['咖啡', '拿铁'], 1)).toHaveLength(1)
    expect(searchConcepts(['design'])).toEqual([])
  })
})

describe('icon-backed concept generation', () => {
  it('draws a Chinese-only icon concept without requiring a drawable wordmark', () => {
    const logos = generateLogos({ name: '咖啡', variations: 3, seed: 1 })
    expect(logos).toHaveLength(3)
    expect(logos.map(logo => logo.concept?.id)).toEqual(['coffee', 'coffee', 'coffee'])
    expect(logos.map(logo => logo.conceptNotes.join(' ').match(/in (\w+) mode/)?.[1])).toEqual(
      RECIPE_MODES
    )
    const allowed = new Set(findConcept('coffee')?.paletteIds ?? [])
    for (const logo of logos) {
      expect(logo.engine).toBe('recipe')
      expect(logo.icon?.key).toBe('coffee-cup')
      expect(allowed.has(logo.palette.id)).toBe(true)
      expect(logo.conceptNotes.join(' ')).toContain('Semantic concept: "coffee" matched on "咖啡"')
      expect(logo.conceptNotes.join(' ')).toContain(
        'Engine "recipe": semantic concept "coffee" matched the request and supplies the literal mark.'
      )
      expect(logo.conceptNotes.join(' ')).toContain('via pictogram "coffee-cup"')
      expectFlat(logo.svg)
    }
    expect(new Set(logos.map(logo => logo.svg)).size).toBe(3)
  })

  it('matches a concept from keywords and prefers the brand name over a keyword', () => {
    const latte = generateLogo({ name: 'Acme Labs', keywords: '拿铁', variations: 1 })
    expect(latte.engine).toBe('recipe')
    expect(latte.concept?.id).toBe('coffee')
    expect(latte.icon?.key).toBe('coffee-cup')
    expect(latte.conceptNotes.join(' ')).toContain('Semantic concept: "coffee" matched on "拿铁"')
    expectFlat(latte.svg)

    const named = generateLogo({
      name: 'Coffee',
      keywords: 'rocket',
      variations: 1,
    })
    expect(named.concept?.id).toBe('coffee')
    expect(named.icon?.key).toBe('coffee-cup')
  })

  it('supports literal, hybrid and abstract lockups through preferences.mode', () => {
    const shapes = new Map<string, number>()
    for (const mode of RECIPE_MODES) {
      const logo = generateLogo({
        name: 'Coffee',
        keywords: 'coffee',
        variations: 1,
        preferences: { mode },
      })
      expect(logo.engine).toBe('recipe')
      expect(logo.conceptNotes.join(' ')).toContain(`via pictogram "coffee-cup" in ${mode} mode`)
      shapes.set(mode, pathCount(logo.svg))
    }
    // Literal is icon + wordmark, hybrid adds the ring, abstract keeps the icon alone.
    expect(shapes.get('literal')).toBe(2)
    expect(shapes.get('hybrid')).toBe(3)
    expect(shapes.get('abstract')).toBe(1)
  })

  it('keeps the wordmark for mixed Chinese and Latin names', () => {
    const logo = generateLogo({ name: '咖啡 Coffee', keywords: 'coffee', variations: 1, seed: 1 })
    expect(logo.concept?.id).toBe('coffee')
    expect(logo.conceptNotes.join(' ')).toContain('matched on "咖啡"')
    expect(logo.conceptNotes.join(' ')).toContain('over "COFFEE"')
  })

  it('lets a forced engine override the literal route while still resolving the concept icon', () => {
    const logo = generateLogo({
      name: 'Coffee',
      keywords: 'coffee',
      engine: 'wordmark',
      variations: 1,
    })
    expect(logo.engine).toBe('wordmark')
    expect(logo.concept?.id).toBe('coffee')
    expect(logo.icon?.key).toBe('coffee-cup')
    expect(logo.conceptNotes.join(' ')).toContain('overrides the matched concept "coffee"')
    expect(logo.conceptNotes.join(' ')).toContain('semantic concept "coffee"')
    expectFlat(logo.svg)
  })

  it('honours an explicitly forced pictogram over the concept icon', () => {
    const logo = generateLogo({
      name: 'Coffee',
      keywords: 'coffee',
      engine: 'wordmark',
      icon: 'rocket',
      variations: 1,
    })
    expect(logo.icon?.key).toBe('rocket')
    expect(logo.concept?.id).toBe('coffee')
    expect(logo.conceptNotes.join(' ')).toContain('(requested)')
  })

  it('is deterministic for identical input and varies with the seed', () => {
    const config = { name: '咖啡', keywords: 'coffee', seed: 7, variations: 2 }
    expect(generateLogos(config).map(logo => logo.svg)).toEqual(
      generateLogos(config).map(logo => logo.svg)
    )
    const a = generateLogo({ name: '咖啡', seed: 1 })
    const b = generateLogo({ name: '咖啡', seed: 2 })
    expect(a.svg).not.toBe(b.svg)
  })
})
