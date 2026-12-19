import type { MessageKey } from '../i18n/locales/zh'
import type { EngineName } from '@sigilgen/types'

/**
 * Display metadata for each engine.
 *
 * The engine ids are domain terms that appear in the generator's own notes, so they are shown
 * unchanged in the inspector and paired with a translated gloss in the picker rather than replaced by
 * it. A user reading `emblem` in the notes should be able to find it in the control that produced it.
 */

/** Label for the engine picker. */
export const ENGINE_LABEL: Record<EngineName, MessageKey> = {
  monogram: 'engine.monogram',
  wordmark: 'engine.wordmark',
  lettermark: 'engine.lettermark',
  apparatus: 'engine.apparatus',
  construct: 'engine.construct',
  abstract: 'engine.abstract',
  emblem: 'engine.emblem',
  pictogram: 'engine.pictogram',
  badge: 'engine.badge',
  plate: 'engine.plate',
  halftone: 'engine.halftone',
  scanline: 'engine.scanline',
  glyph: 'engine.glyph',
  symbol: 'engine.symbol',
  recipe: 'engine.recipe',
}

/** One-line explanation shown under the picker. */
export const ENGINE_HINT: Record<EngineName, MessageKey> = {
  monogram: 'engine.monogramHint',
  wordmark: 'engine.wordmarkHint',
  lettermark: 'engine.lettermarkHint',
  apparatus: 'engine.apparatusHint',
  construct: 'engine.constructHint',
  abstract: 'engine.abstractHint',
  emblem: 'engine.emblemHint',
  pictogram: 'engine.pictogramHint',
  badge: 'engine.badgeHint',
  plate: 'engine.plateHint',
  halftone: 'engine.halftoneHint',
  scanline: 'engine.scanlineHint',
  glyph: 'engine.glyphHint',
  symbol: 'engine.symbolHint',
  recipe: 'engine.recipeHint',
}

/**
 * Whether an engine places a pictogram.
 *
 * Five do: a wordmark pairs the name with one, an emblem puts one inside its frame, a badge centres
 * one in a precision seal, a plate centres one in a tile, and a pictogram is nothing but one. The
 * rest draw letterforms or pure geometry and never touch `resources.icon`. Offering seventy-three
 * icons to those engines would be offering controls that do nothing.
 *
 * `'auto'` counts as using one, because the router may land on an icon-led engine and the reader is not
 * in a position to know which before generating.
 */
export const ENGINE_USES_ICON: Record<EngineName | 'auto', boolean> = {
  monogram: false,
  lettermark: false,
  apparatus: false,
  construct: false,
  abstract: false,
  halftone: false,
  scanline: false,
  glyph: false,
  symbol: false,
  recipe: false,
  wordmark: true,
  emblem: true,
  pictogram: true,
  badge: true,
  plate: true,
  auto: true,
}
