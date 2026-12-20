/**
 * Brand-direction exploration: labelled batches of algorithmically generated logo concepts.
 *
 * The generator is deterministic and offline, so it cannot know what an arbitrary brand name means.
 * Instead of hardcoding a recipe for each possible meaning, directions carry their own `title` and
 * `meaning`; the generator turns them into logos with the same procedural engines, mood matching,
 * palette/font selection and QA used everywhere else. If no brain concept or mood matches the
 * direction words, an explicit direction or a deterministic procedural engine fallback still
 * produces a synthesised mark — never a hand-authored asset per brand.
 */

import { generateLogos } from './generate'
import { critiqueScene, lintScene, sceneFromLogo } from './scene'
import { sha256 } from './sha256'
import type {
  DesignPreferences,
  EngineName,
  GenerateOptions,
  LogoResult,
  SymbolRecipe,
} from './types'

/** Most directions accepted in one exploration call. */
const MAX_DIRECTIONS = 12

/** Pattern for a stable, URL-safe direction id. */
const DIRECTION_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Procedural engines used when a direction has no brain match and no explicit design controls.
 *
 * These generate fresh marks from the brand name, seed and engine grammar rather than requiring a
 * pre-authored recipe for every idea. The selection is deterministic from the direction text.
 */
export const DIRECTION_FALLBACK_ENGINES: readonly EngineName[] = [
  'abstract',
  'symbol',
  'emblem',
  'badge',
  'plate',
  'construct',
  'monogram',
]

/** One meaning hypothesis or brand direction to render. */
export interface BrandDirection {
  /** Stable kebab-case id, unique within the call. */
  id: string
  /** Short display title for the direction. */
  title: string
  /** Why this direction exists: the name meaning, origin, positioning or association being tested. */
  meaning: string
  /** Optional keyword string passed to the generator for this direction. */
  keywords?: string
  /** Optional free-text brief passed to the generator for this direction. */
  brief?: string
  /** Optional forced engine. */
  engine?: EngineName
  /** Optional palette id or colour list. */
  palette?: string
  /** Optional font id. */
  font?: string
  /** Optional pictogram key. */
  icon?: string
  /** Optional per-dimension design pins. */
  preferences?: DesignPreferences
  /** Concepts to generate for this direction, 1–6. Defaults to 1. */
  variations?: number
}

/** Deterministic quality report for one generated concept. */
export interface DirectionLogoQa {
  /** True when lint has no errors or warnings and the ink centre is balanced. */
  ok: boolean
  /** True when the ink centre is within 3% of the canvas centre on both axes. */
  balanced: boolean
  /** Lint error count. */
  errors: number
  /** Lint warning count. */
  warnings: number
  /** Lint issue codes with messages, in deterministic order. */
  issues: string[]
  /** Painted ink coverage as a share of the canvas. */
  coverage: number
}

/** Generated concepts and QA for one brand direction. */
export interface BrandDirectionResult {
  /** The direction definition that was rendered. */
  direction: BrandDirection
  /** Generated logos, in variation order. */
  logos: LogoResult[]
  /**
   * What shaped the direction: `concept` for a matched concept/recipe, `mood` for a matched mood,
   * or `direction` when explicit direction controls or the procedural fallback synthesised it.
   */
  basis: LogoResult['basis']
  /** True when the deterministic procedural fallback engine had to choose the engine. */
  procedural: boolean
  /** True when every logo passed deterministic QA. */
  qaOk: boolean
  /** One QA report per logo, in the same order. */
  qa: DirectionLogoQa[]
}

/** Input for {@link generateBrandDirections}. */
export interface BrandDirectionsInput {
  /** Brand name shared by every direction. */
  name: string
  /** Meaning hypotheses / directions to generate. */
  directions: readonly BrandDirection[]
  /** Optional shared seed. */
  seed?: number
  /** Optional shared square canvas size. */
  size?: number
  /** Optional shared opaque background flag. */
  background?: boolean
  /** Optional validated extra recipes, e.g. cached MCP-authored symbols. */
  extraRecipes?: readonly SymbolRecipe[]
}

/**
 * Runs deterministic scene QA over one generated logo.
 *
 * @param logo - The generated logo concept.
 * @param title - Optional scene title for QA context.
 * @returns The compact QA report.
 */
function reviewLogo(logo: LogoResult, title: string): DirectionLogoQa {
  try {
    const scene = sceneFromLogo(logo, title)
    const lint = lintScene(scene)
    const critique = critiqueScene(scene)
    return {
      ok: lint.ok && lint.summary.errors === 0 && lint.summary.warnings === 0 && critique.balanced,
      balanced: critique.balanced,
      errors: lint.summary.errors,
      warnings: lint.summary.warnings,
      issues: lint.issues.map(issue => `${issue.code}: ${issue.message}`),
      coverage: critique.coverage,
    }
  } catch (error) {
    return {
      ok: false,
      balanced: false,
      errors: 1,
      warnings: 0,
      issues: [error instanceof Error ? error.message : String(error)],
      coverage: 0,
    }
  }
}

/**
 * Validates a single direction definition and returns a defensive copy.
 *
 * @param value - Raw direction input.
 * @param index - Position in the direction list for error messages.
 * @returns A validated direction.
 * @throws {TypeError} When required fields are missing or malformed.
 */
function normaliseDirection(value: unknown, index: number): BrandDirection {
  const prefix = `directions[${index}]`
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${prefix} must be an object`)
  }
  const raw = value as Record<string, unknown>
  const { id: rawId, title: rawTitle, meaning: rawMeaning, variations } = raw
  const id = typeof rawId === 'string' ? rawId.trim() : ''
  if (id === '' || !DIRECTION_ID.test(id)) {
    throw new TypeError(`${prefix}.id must be a kebab-case id such as "brand-direction"`)
  }
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : ''
  if (title === '') {
    throw new TypeError(`${prefix}.title must be a non-empty string`)
  }
  const meaning = typeof rawMeaning === 'string' ? rawMeaning.trim() : ''
  if (meaning === '') {
    throw new TypeError(`${prefix}.meaning must explain the brand meaning or hypothesis`)
  }
  if (
    variations !== undefined &&
    (typeof variations !== 'number' ||
      !Number.isInteger(variations) ||
      variations < 1 ||
      variations > 6)
  ) {
    throw new TypeError(`${prefix}.variations must be an integer from 1 to 6`)
  }
  return {
    id,
    title,
    meaning,
    ...(typeof raw['keywords'] === 'string' ? { keywords: raw['keywords'] } : {}),
    ...(typeof raw['brief'] === 'string' ? { brief: raw['brief'] } : {}),
    ...(typeof raw['engine'] === 'string' ? { engine: raw['engine'] as EngineName } : {}),
    ...(typeof raw['palette'] === 'string' ? { palette: raw['palette'] } : {}),
    ...(typeof raw['font'] === 'string' ? { font: raw['font'] } : {}),
    ...(typeof raw['icon'] === 'string' ? { icon: raw['icon'] } : {}),
    ...(raw['preferences'] !== undefined && raw['preferences'] !== null
      ? { preferences: raw['preferences'] as DesignPreferences }
      : {}),
    ...(typeof variations === 'number' ? { variations } : {}),
  }
}

/**
 * Picks the deterministic procedural fallback engine for a direction.
 *
 * @param name - Brand name.
 * @param direction - Direction whose id and meaning identify the idea.
 * @returns One of {@link DIRECTION_FALLBACK_ENGINES}.
 */
function fallbackEngine(name: string, direction: BrandDirection): EngineName {
  const digest = sha256(`${name}\u0000${direction.id}\u0000${direction.meaning}`)
  const index = (digest[0] ?? 0) % DIRECTION_FALLBACK_ENGINES.length
  return DIRECTION_FALLBACK_ENGINES[index] as EngineName
}

/**
 * Selects the strongest grounding across a set of generated logos.
 *
 * @param logos - Generated logos for one direction.
 * @returns `concept`, `mood` or `neutral`.
 */
function strongestBasis(logos: readonly LogoResult[]): LogoResult['basis'] {
  if (logos.some(logo => logo.basis === 'concept')) {
    return 'concept'
  }
  if (logos.some(logo => logo.basis === 'mood')) {
    return 'mood'
  }
  return 'neutral'
}

/**
 * Annotates generated logos with the direction rationale and final basis.
 *
 * @param logo - Generated logo.
 * @param direction - The direction it belongs to.
 * @param basis - Final basis label.
 * @param proceduralEngine - Engine chosen by the procedural fallback, when used.
 * @returns A copy with direction notes and the final basis.
 */
function annotateLogo(
  logo: LogoResult,
  direction: BrandDirection,
  basis: LogoResult['basis'],
  proceduralEngine: EngineName | null
): LogoResult {
  return {
    ...logo,
    basis,
    conceptNotes: [
      `Direction "${direction.title}" (${direction.id}): ${direction.meaning}`,
      ...(proceduralEngine === null
        ? []
        : [
            `No brain concept or mood matched the direction words, so the "${proceduralEngine}" engine synthesised the mark algorithmically.`,
          ]),
      ...logo.conceptNotes,
    ],
  }
}

/**
 * Generates explicit, labelled brand directions algorithmically and attaches QA per concept.
 *
 * Each direction becomes its own independent generator call with the shared name, seed, size,
 * background and extra recipes. The direction `meaning` joins the brief so mood rules can respond to
 * its vocabulary. If the brain matches a concept or mood, that basis is preserved. Otherwise an
 * explicit engine/preference still synthesises the mark, and when no design controls were given a
 * deterministic procedural fallback engine is selected from the direction text. This means a new
 * brand meaning never needs a pre-authored recipe to get a generated mark. Deterministic QA is
 * attached per logo.
 *
 * @param input - Shared brand name and the direction hypotheses.
 * @returns One result per direction, in input order.
 * @throws {TypeError} When the direction list is empty, too large, duplicated or malformed.
 */
export function generateBrandDirections(input: BrandDirectionsInput): BrandDirectionResult[] {
  if (input === null || typeof input !== 'object') {
    throw new TypeError('generateBrandDirections() requires an object with "name" and "directions"')
  }
  if (!Array.isArray(input.directions) || input.directions.length === 0) {
    throw new TypeError('generateBrandDirections() requires at least one direction')
  }
  if (input.directions.length > MAX_DIRECTIONS) {
    throw new TypeError(
      `generateBrandDirections() accepts at most ${MAX_DIRECTIONS} directions per call`
    )
  }
  const directions: BrandDirection[] = []
  const seen = new Set<string>()
  for (const [index, entry] of input.directions.entries()) {
    const direction = normaliseDirection(entry, index)
    if (seen.has(direction.id)) {
      throw new TypeError(`directions[${index}].id "${direction.id}" is duplicated`)
    }
    seen.add(direction.id)
    directions.push(direction)
  }

  const results: BrandDirectionResult[] = []
  for (const direction of directions) {
    const brief = [direction.brief, direction.meaning]
      .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
      .join('. ')
    const makeConfig = (engine?: EngineName): GenerateOptions => {
      const chosenEngine = engine ?? direction.engine
      return {
        name: input.name,
        ...(direction.keywords === undefined ? {} : { keywords: direction.keywords }),
        ...(brief === '' ? {} : { brief }),
        ...(chosenEngine === undefined ? {} : { engine: chosenEngine }),
        ...(direction.palette === undefined ? {} : { palette: direction.palette }),
        ...(direction.font === undefined ? {} : { font: direction.font }),
        ...(direction.icon === undefined ? {} : { icon: direction.icon }),
        ...(direction.preferences === undefined ? {} : { preferences: direction.preferences }),
        ...(input.seed === undefined ? {} : { seed: input.seed }),
        ...(input.size === undefined ? {} : { size: input.size }),
        ...(input.background === undefined ? {} : { background: input.background }),
        ...(input.extraRecipes === undefined ? {} : { extraRecipes: input.extraRecipes }),
        variations: direction.variations ?? 1,
      }
    }

    let logos = generateLogos(makeConfig())
    let basis = strongestBasis(logos)
    let procedural = false
    let proceduralEngine: EngineName | null = null
    let annotated = logos

    if (basis === 'neutral') {
      const hasExplicitControls =
        direction.engine !== undefined ||
        direction.palette !== undefined ||
        direction.font !== undefined ||
        direction.icon !== undefined ||
        (direction.preferences !== undefined && Object.keys(direction.preferences).length > 0)
      if (!hasExplicitControls) {
        proceduralEngine = fallbackEngine(input.name, direction)
        logos = generateLogos(makeConfig(proceduralEngine))
        procedural = true
      }
      basis = 'direction'
      annotated = logos.map(logo => annotateLogo(logo, direction, 'direction', proceduralEngine))
    } else {
      annotated = logos.map(logo => annotateLogo(logo, direction, basis, null))
    }

    const qa = annotated.map(logo => reviewLogo(logo, input.name))
    results.push({
      direction,
      logos: annotated,
      basis,
      procedural,
      qaOk: qa.every(entry => entry.ok),
      qa,
    })
  }
  return results
}
