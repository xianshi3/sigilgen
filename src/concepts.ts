/**
 * Semantic concept matching over the local brain.
 *
 * The brain carries two kinds of concrete concept: hand-authored geometry recipes such as `fox` and
 * icon-backed concepts such as `coffee-cup`. Both are indexed here with bilingual aliases, so a
 * request written as `咖啡`, `coffee`, `拿铁` or `latte` resolves to the same literal mark before any
 * mood weighting happens. Matching is deterministic and offline: exact matches outrank CJK
 * containment and Latin prefixes, and ties break on the concept id.
 */

import { CONCEPTS, findIcon, findRecipe } from './brain/index'
import type { IconEntry, SymbolConcept, SymbolRecipe } from './types'

/** A concept matched from the request words, with its concrete drawable resource resolved. */
export interface ConceptCue {
  /** The matched semantic concept. */
  concept: SymbolConcept
  /** The recipe geometry when the concept is recipe-backed, otherwise `null`. */
  recipe: SymbolRecipe | null
  /** The pictogram when the concept is icon-backed, otherwise `null`. */
  icon: IconEntry | null
  /** First request word that matched. */
  word: string
  /** Sum of each word's best match score. */
  score: number
}

/** Score for an exact id or alias match. */
const EXACT_SCORE = 2

/** Score for a CJK alias contained in a longer CJK word. */
const CJK_CONTAINED_SCORE = 1.5

/** Score for a Latin prefix match, such as `rockets` against `rocket`. */
const PREFIX_SCORE = 1

/** Matches Han characters, which tokenise as whole runs rather than space-separated words. */
const CJK_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/

/**
 * Scores one request word against one concept id or alias.
 *
 * @param word - Lowercase request word.
 * @param term - Lowercase concept id or alias.
 * @returns The match score, or `0` when they do not match.
 */
export function scoreConceptTerm(word: string, term: string): number {
  if (word === term) {
    return EXACT_SCORE
  }
  if (CJK_PATTERN.test(word) && CJK_PATTERN.test(term)) {
    if (term.length >= 2 && word.includes(term)) {
      return CJK_CONTAINED_SCORE
    }
    if (word.length >= 2 && term.includes(word)) {
      return CJK_CONTAINED_SCORE
    }
    return 0
  }
  if (word.length >= 3 && term.length >= 3 && (word.startsWith(term) || term.startsWith(word))) {
    return PREFIX_SCORE
  }
  return 0
}

/**
 * Wraps a recipe as a searchable semantic concept.
 *
 * @param recipe - The recipe to index.
 * @returns A concept entry backed by the recipe geometry.
 */
export function conceptFromRecipe(recipe: SymbolRecipe): SymbolConcept {
  return {
    id: recipe.id,
    title: recipe.title,
    aliases: [...recipe.aliases],
    tags: [...recipe.tags],
    paletteIds: [...recipe.paletteIds],
    iconKey: null,
    recipeId: recipe.id,
  }
}

/** Resolves the concrete recipe or icon behind a concept entry. */
function resolveConcept(
  concept: SymbolConcept,
  word: string,
  score: number,
  extraRecipes?: ReadonlyMap<string, SymbolRecipe>
): ConceptCue {
  const extra =
    typeof concept.recipeId === 'string' ? extraRecipes?.get(concept.recipeId) : undefined
  const recipe =
    extra ?? (typeof concept.recipeId === 'string' ? (findRecipe(concept.recipeId) ?? null) : null)
  const icon = typeof concept.iconKey === 'string' ? (findIcon(concept.iconKey) ?? null) : null
  return { concept, recipe, icon, word, score }
}

/** Builds the ordered candidate list for a match, adding non-conflicting extra recipes. */
function candidateConcepts(extraRecipes: readonly SymbolRecipe[]): SymbolConcept[] {
  if (extraRecipes.length === 0) {
    return [...CONCEPTS]
  }
  const builtinIds = new Set(CONCEPTS.map(concept => concept.id))
  const extra = extraRecipes
    .filter(recipe => !builtinIds.has(recipe.id))
    .map(recipe => conceptFromRecipe(recipe))
  return [...CONCEPTS, ...extra]
}

/** Scores one concept against a list of normalised words. */
function scoreConcept(
  concept: SymbolConcept,
  words: readonly string[]
): { score: number; word: string } {
  const terms = [concept.id, ...concept.aliases]
  let score = 0
  let matchedWord = ''
  for (const word of words) {
    let bestForWord = 0
    for (const term of terms) {
      bestForWord = Math.max(bestForWord, scoreConceptTerm(word, term))
    }
    score += bestForWord
    if (bestForWord > 0 && matchedWord === '') {
      matchedWord = word
    }
  }
  return { score, word: matchedWord }
}

/** Normalises input words for matching. */
function normaliseWords(words: readonly string[]): string[] {
  return words.map(word => word.trim().toLowerCase()).filter(word => word.length > 0)
}

/**
 * Finds the semantic concept most directly named by a set of request words.
 *
 * @param words - Lowercase words from the name, keywords and brief.
 * @param extraRecipes - Optional additional recipes, e.g. cached synthesized ones.
 * @returns The best matching concept and word, or `null` when no concept applies.
 */
export function findConceptCue(
  words: readonly string[],
  extraRecipes: readonly SymbolRecipe[] = []
): ConceptCue | null {
  const normalised = normaliseWords(words)
  if (normalised.length === 0) {
    return null
  }
  const extraMap = new Map(extraRecipes.map(recipe => [recipe.id, recipe]))
  let best: ConceptCue | null = null
  for (const concept of candidateConcepts(extraRecipes)) {
    const { score, word } = scoreConcept(concept, normalised)
    if (score === 0) {
      continue
    }
    if (
      best === null ||
      score > best.score ||
      (score === best.score && concept.id < best.concept.id)
    ) {
      best = resolveConcept(concept, word, score, extraMap)
    }
  }
  return best
}

/**
 * Returns every matching concept, best first, for search and suggestion surfaces.
 *
 * @param words - Lowercase words from the query.
 * @param limit - Maximum number of suggestions to return, clamped to 1..20. Defaults to 5.
 * @param extraRecipes - Optional additional recipes, e.g. cached synthesized ones.
 * @returns Matching concepts ordered by score descending, then id ascending.
 */
export function searchConcepts(
  words: readonly string[],
  limit = 5,
  extraRecipes: readonly SymbolRecipe[] = []
): ConceptCue[] {
  const normalised = normaliseWords(words)
  if (normalised.length === 0) {
    return []
  }
  const extraMap = new Map(extraRecipes.map(recipe => [recipe.id, recipe]))
  const scored: ConceptCue[] = []
  for (const concept of candidateConcepts(extraRecipes)) {
    const { score, word } = scoreConcept(concept, normalised)
    if (score > 0) {
      scored.push(resolveConcept(concept, word, score, extraMap))
    }
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score
    }
    if (a.concept.id < b.concept.id) {
      return -1
    }
    if (a.concept.id > b.concept.id) {
      return 1
    }
    return 0
  })
  const bounded = Math.max(1, Math.min(20, Math.trunc(Number.isFinite(limit) ? limit : 5)))
  return scored.slice(0, bounded)
}
