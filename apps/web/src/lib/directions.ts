import {
  generateBrandDirections,
  type BrandDirection,
  type DirectionLogoQa,
} from '@sigilgen/directions'
import type { LogoResult } from '@sigilgen/types'
import type { MessageKey } from '../i18n/locales/zh'
import { classifyGenerationError, type StudioConfig } from './generate'

/** Most directions the interface offers, matching the library's per-call limit. */
export const MAX_DIRECTIONS = 12

/** A reader-authored meaning hypothesis / brand direction. */
export interface DirectionDraft {
  /** Stable kebab-case id, unique within the draft list. */
  id: string
  /** Short display title for the direction. */
  title: string
  /** Why this direction exists: meaning, origin, association or positioning hypothesis. */
  meaning: string
}

/** The direction context attached to one generated concept. */
export interface DirectionContext {
  /**
   * Edit/React key for one concept, unique within the result set.
   *
   * The generator's seed fingerprint does not include the direction, so two directions sharing
   * keywords can report the same fingerprint; the UI keys edits by direction and fingerprint together
   * so the two marks stay independent.
   */
  key: string
  /** The direction's stable id. */
  directionId: string
  /** The direction's display title. */
  title: string
  /** The meaning hypothesis the direction was generated from. */
  meaning: string
  /** What shaped the mark: a concept, a mood, explicit controls or the procedural fallback. */
  basis: LogoResult['basis']
  /** True when no brain concept or mood matched and the procedural fallback picked the engine. */
  procedural: boolean
  /** True when this concept passed the deterministic QA. */
  qaOk: boolean
  /** The full QA report for this concept. */
  qa: DirectionLogoQa
}

/** Result of exploring brand directions in the studio. */
export interface DirectionGenerationResult {
  /** All generated concepts, in direction order and then variation order. */
  concepts: LogoResult[]
  /** One context per concept, at the same index. */
  contexts: DirectionContext[]
  /** A translatable message key when generation failed. */
  errorKey: MessageKey | null
  /** The generator's own wording, kept for the error tooltip. */
  errorDetail: string | null
}

/** Message keys for the four bases a generated concept can report. */
export const BASIS_KEYS: Record<LogoResult['basis'], MessageKey> = {
  concept: 'basis.concept',
  mood: 'basis.mood',
  direction: 'basis.direction',
  neutral: 'basis.neutral',
}

/** Valid kebab-case id shape accepted by the library. */
const DIRECTION_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * The stable UI key for one concept.
 *
 * The generator's own seed fingerprint hashes the request and concept index, not the direction text,
 * so two directions sharing keywords can produce the same fingerprint. Keying edits and React rows by
 * direction and fingerprint together keeps two directions' concepts independent.
 *
 * @param concept - The generated concept.
 * @param directionId - The direction's id, when the concept came from directions exploration.
 * @returns A key unique within the current result set.
 */
export function conceptKey(concept: LogoResult, directionId?: string): string {
  return directionId === undefined ? concept.seed : `${directionId}:${concept.seed}`
}

/**
 * Turns readable drafts into the complete directions the library will render.
 *
 * A draft needs both a title and a meaning to be a real hypothesis; half-typed rows stay in the panel
 * without being sent to the generator. The first {@link MAX_DIRECTIONS} complete rows are used, and
 * invalid or duplicate ids are replaced deterministically so a hand-edited persisted draft can never
 * make the whole workspace fail validation.
 *
 * @param drafts - The reader's direction rows.
 * @returns Complete directions, in draft order.
 */
export function completeDirections(drafts: readonly DirectionDraft[]): BrandDirection[] {
  const out: BrandDirection[] = []
  const used = new Set<string>()
  let fallback = 0
  for (const draft of drafts) {
    const title = draft.title.trim()
    const meaning = draft.meaning.trim()
    if (title === '' || meaning === '') {
      continue
    }
    let id = DIRECTION_ID.test(draft.id) ? draft.id : ''
    if (id === '' || used.has(id)) {
      do {
        fallback += 1
        id = `direction-${fallback}`
      } while (used.has(id))
    }
    used.add(id)
    out.push({ id, title, meaning })
    if (out.length === MAX_DIRECTIONS) {
      break
    }
  }
  return out
}

/**
 * Generates one labelled batch of concepts per complete brand direction.
 *
 * The shared studio controls (keywords, brief, engine, palette, font, icon, preferences, size,
 * background, seed and variation count) apply to every direction, while each direction's meaning is
 * passed through the generator as mood-only keywords. No per-direction recipe is required: a concept
 * or mood match is preserved, and otherwise an explicit control or a deterministic procedural engine
 * fallback synthesises the marks. Each concept carries its QA report.
 *
 * @param config - The studio's current design controls.
 * @param drafts - Direction hypotheses authored in the studio.
 * @returns Flattened concepts with matching contexts and any validation error.
 */
export function generateDirections(
  config: StudioConfig,
  drafts: readonly DirectionDraft[]
): DirectionGenerationResult {
  if (config.name.trim() === '') {
    return { concepts: [], contexts: [], errorKey: null, errorDetail: null }
  }
  const complete = completeDirections(drafts)
  if (complete.length === 0) {
    return { concepts: [], contexts: [], errorKey: null, errorDetail: null }
  }
  const preferences = config.preferences ?? {}
  const shared = {
    name: config.name,
    seed: config.seed,
    size: config.size,
    background: config.background,
    ...(config.keywords === '' ? {} : { keywords: config.keywords }),
    ...(config.brief === '' ? {} : { brief: config.brief }),
    ...(config.engine === 'auto' ? {} : { engine: config.engine }),
    ...(config.palette === '' ? {} : { palette: config.palette }),
    ...(config.font === '' ? {} : { font: config.font }),
    ...(config.icon === '' ? {} : { icon: config.icon }),
    ...(Object.keys(preferences).length === 0 ? {} : { preferences }),
  }

  try {
    const results = generateBrandDirections({
      ...(config.extraRecipes && { extraRecipes: config.extraRecipes }),
      name: shared.name,
      seed: shared.seed,
      size: shared.size,
      background: shared.background,
      directions: complete.map(direction => ({
        ...direction,
        ...(shared.keywords === undefined ? {} : { keywords: shared.keywords }),
        ...(shared.brief === undefined ? {} : { brief: shared.brief }),
        ...(shared.engine === undefined ? {} : { engine: shared.engine }),
        ...(shared.palette === undefined ? {} : { palette: shared.palette }),
        ...(shared.font === undefined ? {} : { font: shared.font }),
        ...(shared.icon === undefined ? {} : { icon: shared.icon }),
        ...(shared.preferences === undefined ? {} : { preferences: shared.preferences }),
        variations: config.variations,
      })),
    })
    const concepts: LogoResult[] = []
    const contexts: DirectionContext[] = []
    for (const result of results) {
      result.logos.forEach((logo, index) => {
        const qa = result.qa[index]
        if (qa === undefined) {
          return
        }
        concepts.push(logo)
        contexts.push({
          key: conceptKey(logo, result.direction.id),
          directionId: result.direction.id,
          title: result.direction.title,
          meaning: result.direction.meaning,
          basis: logo.basis,
          procedural: result.procedural,
          qaOk: qa.ok,
          qa,
        })
      })
    }
    return { concepts, contexts, errorKey: null, errorDetail: null }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return {
      concepts: [],
      contexts: [],
      errorKey: classifyGenerationError(detail),
      errorDetail: detail,
    }
  }
}
