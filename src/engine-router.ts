/**
 * Chooses which of the fifteen engines draws a concept.
 *
 * Routing combines four inputs: a matched symbol recipe, the mood's declared engine weights, structural
 * facts about the name (how many letters, how many words, whether it is a Chinese name), and any engine
 * the caller forced.
 *
 * ## Engine selection rules
 *
 * | Engine | Selected when | Output |
 * | ------ | -------------- | ------ |
 * | `monogram` | name has ≤ 3 letters, or the mood favours it heavily | initials inside a geometric container |
 * | `wordmark` | name has 4–14 letters | icon plus brand name, horizontal or stacked |
 * | `lettermark` | minimal or abbreviation brands | letters only, no icon |
 * | `apparatus` | technical, instrument or signage briefs | initials in a chamfered core, framed by hairlines |
 * | `construct` | industrial-software, automation or manufacturing briefs | initials reversed out of a rigid chamfered plate with a built accent |
 * | `abstract` | abstract or generative concepts | seed-driven pure geometry, no text |
 * | `emblem` | badge, manufacturing or hospitality concepts | icon inside a frame with the name below |
 * | `pictogram` | product, app or icon-led briefs | the pictogram alone, sealed or reversed out |
 * | `badge` | industrial, vision or institutional briefs | a circular instrument badge with a graduated bezel and a centred symbol |
 * | `plate` | modern product, app or vision briefs | a flat tile with concentric depth and a centred pictogram |
 * | `halftone` | print, craft or editorial briefs | the initial set as a dot screen |
 * | `scanline` | developer, cyber or signal briefs | the initial cut into horizontal bars |
 * | `glyph` | logotype and custom-lettering briefs | geometric stroke wordmark with tile or rule |
 * | `symbol` | symbol-composition briefs | constructed geometric symbol over the name |
 * | `recipe` | the name or keywords match a curated symbol recipe | the recipe's flat geometry above the name |
 */

import { abstract } from './engines/abstract'
import { apparatus } from './engines/apparatus'
import { badge } from './engines/badge'
import { construct } from './engines/construct'
import { emblem } from './engines/emblem'
import { glyph } from './engines/glyph'
import { halftone } from './engines/halftone'
import { lettermark } from './engines/lettermark'
import { monogram } from './engines/monogram'
import { pictogram } from './engines/pictogram'
import { plate } from './engines/plate'
import { recipe as recipeEngine } from './engines/recipe'
import { scanline } from './engines/scanline'
import { symbol } from './engines/symbol'
import { wordmark } from './engines/wordmark'
import { findNameCue } from './name-cues'
import { hasCjk } from './text'
import type { SeedResolver } from './seed-resolver'
import {
  ENGINE_NAMES,
  type Engine,
  type EngineName,
  type MoodMatch,
  type ResolvedRequest,
  type SymbolConcept,
} from './types'

/**
 * The engine implementations, keyed by id.
 *
 * The router imports the engines; engines never import the router. That direction is what keeps the
 * dependency graph acyclic and lets each engine be tested in isolation.
 */
export const ENGINES: Readonly<Record<EngineName, Engine>> = Object.freeze({
  monogram,
  wordmark,
  lettermark,
  apparatus,
  construct,
  abstract,
  emblem,
  pictogram,
  badge,
  plate,
  halftone,
  scanline,
  glyph,
  symbol,
  recipe: recipeEngine,
})

/** Name length at or below which a monogram is the right default. */
const MONOGRAM_MAX = 3

/** Name length beyond which a wordmark becomes hard to read at small sizes. */
const WORDMARK_MAX = 12

/**
 * Engine weights after structural adjustments, exposed for tests and for concept notes.
 *
 * @param request - The validated request.
 * @param mood - The resolved mood.
 * @param concept - The matched semantic concept, when the request names one.
 * @returns A weight per engine, keyed by engine id.
 */
export function engineWeights(
  request: ResolvedRequest,
  mood: MoodMatch,
  concept: SymbolConcept | null = null
): Record<EngineName, number> {
  /** @type {Record<EngineName, number>} */
  const weights = {
    monogram: 0,
    wordmark: 0,
    lettermark: 0,
    apparatus: 0,
    construct: 0,
    abstract: 0,
    emblem: 0,
    pictogram: 0,
    badge: 0,
    plate: 0,
    halftone: 0,
    scanline: 0,
    glyph: 0,
    symbol: 0,
    recipe: 0,
  }

  for (const engine of ENGINE_NAMES) {
    weights[engine] = mood.mood.engineWeights[engine] ?? 0
  }

  const nameLength = request.letters.length
  const wordCount = Math.max(1, request.words.length)

  if (nameLength <= MONOGRAM_MAX) {
    // A two- or three-letter name has no room for a readable wordmark, and a mark that ignores the
    // name entirely is worse than one that does not.
    weights.monogram += 4
    weights.lettermark += 1.5
    weights.wordmark = Math.max(0, weights.wordmark - 1)
    weights.abstract = Math.max(0, weights.abstract - 1)
    weights.emblem = Math.max(0, weights.emblem - 0.5)
    // The ink engines draw the name too, but at two letters they spend their screen on almost nothing:
    // a dot field or a bar stack is a texture, and a texture of two letters is a texture of noise. Kept
    // possible, damped against the two engines that set those letters as letters.
    weights.pictogram = Math.max(0, weights.pictogram - 0.75)
    // Two or three letters belong inside the monogram or lettermark, not in a tile that would shrink
    // them again; the plate engine is for icon-led and longer-name briefs.
    weights.plate = 0
    // A circular badge is a composite emblem; a two-letter name belongs in a monogram or lettermark.
    weights.badge = 0
    weights.halftone = Math.max(0, weights.halftone - 0.75)
    weights.scanline = Math.max(0, weights.scanline - 0.75)
    // A two- or three-letter name is already the glyph engine's shortest case; the custom glyph
    // wordmark and symbol lockup are for names long enough to be read, so they yield to the container
    // monogram and plain lettermark here.
    weights.glyph = 0
    weights.symbol = 0
  } else if (nameLength <= WORDMARK_MAX) {
    weights.wordmark += 1.5
  } else {
    // Very long names favour a lettermark or an abstract mark over an unreadable wordmark.
    weights.wordmark = Math.max(0, weights.wordmark - 1)
    weights.lettermark += 2
    weights.abstract += 0.5
  }

  if (wordCount > 1 && nameLength > MONOGRAM_MAX) {
    // Multi-word names read badly as a single lockup.
    weights.monogram += 1
    weights.emblem += 0.5
    weights.abstract += 0.5
  }

  if (hasCjk(request.letters)) {
    // A Chinese name is set as a full wordmark or constructed glyph rather than reduced to a single
    // initial: one Han character inside a container carries far less of the name than two or three.
    // The dot-screen and bar-cut engines are tuned to Latin stroke skeletons and do not suit Han
    // squares, so they yield to the name-bearing and geometric engines.
    weights.wordmark += 2.5
    weights.glyph += 2.5
    weights.symbol += 1.5
    weights.emblem += 0.75
    weights.monogram = Math.max(0, weights.monogram - 0.5)
    weights.lettermark = Math.max(0, weights.lettermark - 1)
    weights.halftone = Math.max(0, weights.halftone - 1)
    weights.scanline = Math.max(0, weights.scanline - 1)
  }

  // When the name itself names an object, lift the engines that can show that object. The abstract
  // engine cannot: however good it looks, it carries no part of the name. A name with no concrete cue
  // is left alone, because there is nothing to depict and the abstract mark is a legitimate answer.
  const cue = findNameCue(request.nameWords)
  if (cue !== null) {
    weights.wordmark += 1.5
    weights.emblem += 1.5
    weights.pictogram += 1.5
    weights.badge += 1.5
    weights.plate += 1.5
    weights.abstract = Math.max(0, weights.abstract - 0.5)
  }

  // When the request matches a semantic concept, the literal reading outranks every abstract
  // interpretation. The weight is deliberately well above the mood range: a brand called Fox or a
  // keyword saying 咖啡 should draw that object, not a generic prism that happens to share a palette.
  if (concept !== null) {
    weights.recipe = 12
    weights.abstract = Math.max(0, weights.abstract - 1)
  }

  return weights
}

/**
 * Routes a request to an engine.
 *
 * @param request - The validated request.
 * @param mood - The resolved mood.
 * @param seed - The deterministic stream for this concept.
 * @param concept - The matched semantic concept, when the request names one.
 * @returns The engine id to use.
 */
export function route(
  request: ResolvedRequest,
  mood: MoodMatch,
  seed: SeedResolver,
  concept: SymbolConcept | null = null
): EngineName {
  if (request.engine !== null) {
    return request.engine
  }
  // A concept match is a literal reading of the request, not a style vote, so it bypasses the
  // weighted draw. Recipe variants rotate by concept index; icon concepts cycle presentation modes.
  if (concept !== null) {
    return 'recipe'
  }
  const weights = engineWeights(request, mood, concept)
  return seed.weighted(ENGINE_NAMES.map(engine => ({ value: engine, weight: weights[engine] })))
}

/**
 * Explains the routing decision in one line.
 *
 * @param request - The validated request.
 * @param mood - The resolved mood.
 * @param engine - The engine that was chosen.
 * @param concept - The matched semantic concept, when one applies.
 * @returns A short rationale.
 */
export function explainRoute(
  request: ResolvedRequest,
  mood: MoodMatch,
  engine: EngineName,
  concept: SymbolConcept | null = null
): string {
  const isIconConcept = concept !== null && typeof concept.iconKey === 'string'
  if (request.engine !== null) {
    if (engine === 'recipe' && concept !== null) {
      return `Engine "recipe" was requested explicitly; semantic ${isIconConcept ? 'concept' : 'recipe'} "${concept.id}" applies.`
    }
    return `Engine "${engine}" was requested explicitly.`
  }
  if (engine === 'recipe' && concept !== null) {
    if (isIconConcept) {
      return `Engine "recipe": semantic concept "${concept.id}" matched the request and supplies the literal mark.`
    }
    return `Engine "recipe": semantic recipe "${concept.id}" matched the request and outranks the mood weights.`
  }
  const nameLength = request.letters.length
  let structure = `${nameLength}-letter name is too long for a wordmark alone`
  if (nameLength <= MONOGRAM_MAX) {
    structure = `${nameLength}-letter name favours a monogram`
  } else if (nameLength <= WORDMARK_MAX) {
    structure = `${nameLength}-letter name favours a wordmark`
  }
  const declared = mood.mood.engineWeights[engine] ?? 0
  return `Engine "${engine}": ${structure}; mood "${mood.mood.id}" weights it ${declared}.`
}
