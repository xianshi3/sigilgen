import { BADGE_MODES } from '@sigilgen/engines/badge'
import { MODES } from '@sigilgen/engines/abstract'
import { APPARATUS_STYLES } from '@sigilgen/engines/apparatus'
import { CONSTRUCT_STYLES } from '@sigilgen/engines/construct'
import { FRAMES } from '@sigilgen/engines/emblem'
import { GLYPH_TREATMENTS } from '@sigilgen/engines/glyph'
import { ACCENTS } from '@sigilgen/engines/lettermark'
import { PICTOGRAM_MODES } from '@sigilgen/engines/pictogram'
import { PLATE_MODES, PLATE_SHAPES } from '@sigilgen/engines/plate'
import { RECIPE_MODES } from '@sigilgen/engines/recipe'
import { CONTAINERS, LETTER_LAYOUTS } from '@sigilgen/engines/shared'
import { SYMBOL_MODES } from '@sigilgen/engines/symbol'
import { LAYOUTS, TREATMENTS } from '@sigilgen/engines/wordmark'
import type { DesignDimension, EngineName } from '@sigilgen/types'
import type { MessageKey } from '../i18n/locales/zh'

/**
 * One pinnable decision, as the interface presents it.
 *
 * The candidate lists are imported from the engines rather than copied here, because the engine's own
 * list is the only thing that decides whether a value is usable. A second copy would be free to drift
 * and would eventually offer a choice that silently does nothing.
 */
export interface DimensionSpec {
  dimension: DesignDimension
  /** Heading for the group of choices. */
  label: MessageKey
  /** Every value the engine will accept, in the engine's own order. */
  values: readonly string[]
}

/**
 * The dimensions each engine reads, in the order they should be offered.
 *
 * Only these appear. A pinned value for a dimension the active engine never reads would be a control
 * that does nothing, which is worse than not offering it at all.
 */
export const DIMENSIONS: Record<EngineName, readonly DimensionSpec[]> = {
  monogram: [
    { dimension: 'container', label: 'dimension.container', values: CONTAINERS },
    { dimension: 'layout', label: 'dimension.layout', values: LETTER_LAYOUTS },
  ],
  wordmark: [
    { dimension: 'layout', label: 'dimension.layout', values: LAYOUTS },
    { dimension: 'treatment', label: 'dimension.treatment', values: TREATMENTS },
  ],
  lettermark: [{ dimension: 'accent', label: 'dimension.accent', values: ACCENTS }],
  apparatus: [{ dimension: 'style', label: 'dimension.style', values: APPARATUS_STYLES }],
  construct: [{ dimension: 'style', label: 'dimension.style', values: CONSTRUCT_STYLES }],
  emblem: [{ dimension: 'frame', label: 'dimension.frame', values: FRAMES }],
  abstract: [{ dimension: 'mode', label: 'dimension.mode', values: MODES }],
  pictogram: [{ dimension: 'mode', label: 'dimension.mode', values: PICTOGRAM_MODES }],
  badge: [{ dimension: 'mode', label: 'dimension.mode', values: BADGE_MODES }],
  plate: [
    { dimension: 'container', label: 'dimension.container', values: PLATE_SHAPES },
    { dimension: 'mode', label: 'dimension.mode', values: PLATE_MODES },
  ],
  // The two letterform engines draw their ink from the glyph itself; there is nothing to hold still.
  halftone: [],
  scanline: [],
  glyph: [{ dimension: 'treatment', label: 'dimension.treatment', values: GLYPH_TREATMENTS }],
  symbol: [{ dimension: 'mode', label: 'dimension.mode', values: SYMBOL_MODES }],
  recipe: [{ dimension: 'mode', label: 'dimension.mode', values: RECIPE_MODES }],
}

/**
 * Renders a candidate value as a label.
 *
 * Candidate values are the engines' own identifiers, and they appear verbatim in the design notes the
 * generator writes, so they are shown unchanged rather than replaced by a translation. Hyphens become
 * spaces and the first letter is capitalised — presentation, not translation, and the same in both
 * languages. `corner-frame` reads as `Corner frame`, which a reader can match against the note.
 */
export function valueLabel(value: string): string {
  const spaced = value.replace(/-/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
