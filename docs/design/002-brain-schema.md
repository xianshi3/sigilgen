# The curated JSON brain

- **Status:** implemented
- **Date:** 2026-10-04

## Why the brain exists

Generating a logo is not hard. Generating one that can be _explained_ is. Anyone can write code that
picks colours at random; the question a designer asks next is "why that blue, and why that typeface?"

Sigilgen answers that by moving the decisions into data. A mood rule is a small, human-authored
statement about a design language: which keywords suggest it, which palettes belong to it, which
typefaces suit it, which pictograms fit, and how much each engine should be preferred. Everything the
generator draws follows from those statements, and the concept notes quote them back.

## Files

| File                                                   | Contents                                                                                                                                                        |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `palettes.json`                                        | 34 colour schemes with primary, secondary, accent, optional highlight, optional background, and matching tags                                                   |
| `fonts.json`                                           | **Generated.** 15 Latin family-weight entries — `A`–`Z`, `a`–`z`, `0`–`9`, punctuation and a space, with metrics, advances and kerning                          |
| `cjk-regular.json`, `cjk-medium.json`, `cjk-bold.json` | **Generated.** Curated Noto Sans SC subset, one file per weight (512 Han + Latin/punctuation), loaded lazily per weight by `loadCjkFont(id)` / `loadCjkFonts()` |
| `cjk-characters.json`                                  | **Generated.** The 512 supported Han characters, so normalisation filters unsupported ones without loading outlines                                             |
| `icons.json`                                           | 73 pictograms on a `0 0 24 24` grid                                                                                                                             |
| `recipes.json`                                         | Curated symbol recipes: bilingual aliases, palette ids and flat geometry variants for fox, cat and whale                                                        |
| `concepts.json`                                        | 73 icon-backed semantic concepts: bilingual aliases, synonyms, palette hints and one pictogram key each                                                         |
| `moods.json`                                           | 35 mood rules binding keywords to resources and engine weights                                                                                                  |
| `colors.json`                                          | Colour names for `--palette "cream,rust"`, plus `none` and `transparent`                                                                                        |

## Schemas

### Palette

```ts
interface PaletteEntry {
  id: string // kebab-case, stable, referenced by moods
  primary: string // #rrggbb
  secondary: string // #rrggbb
  accent: string // #rrggbb
  highlight?: string // #rrggbb
  background: string | null // null means "transparent unless asked"
  tags: string[]
}
```

Palettes lead with `primary`, because the primary is the brand colour a brief would name first.
`accent` is chosen to be usable as a small area against `primary`, and should clear a contrast ratio of
3:1 against it so it works as an icon colour on a primary ground.

### Font

```ts
interface FontEntry {
  id: string
  family: string
  category: 'geometric-sans' | 'humanist-sans' | 'serif' | 'display'
  weight: number // 100–900
  letterSpacing: number // authoring provenance; already baked into each advance
  glyphs: Record<string, string> // Latin letters, digits, punctuation and Han — absolute SVG path data
  metrics: {
    capHeight: number
    xHeight: number
    ascender: number
    descender: number
    advance: Record<string, number> // glyph advances plus a space
  }
  kerning?: Record<string, number> // pair adjustments in font units, keyed by the two characters
  tags: string[]
}
```

Each `advance` is the font's own advance width, scaled to the brain's 1000-unit em, and the space carries
the font's space advance. Real designs carry their spacing in those widths, so `letterSpacing` is `0` for
every entry and nothing is added on top. Engines add optical tracking through
`opticalTracking(font, fraction)`, expressed as a fraction of cap height rather than as a multiple of
`letterSpacing`: multiplying an authoring constant put a wordmark's gap at 309 thousandths of cap height in
one family and made a lettermark's letters overlap in another.

The outlines are extracted from real, OFL-licensed fonts by `scripts/glyph-source.mjs` and committed as
`src/brain/fonts.json`, so nothing parses a font at runtime. `scripts/build-brain.mjs` lists the entries —
Inter (300, 400, 600, 700), Space Grotesk (500, 700), Archivo (400, 700, 900 and expanded 900), Work Sans
(300, 500), IBM Plex Serif (Regular, SemiBold) and IBM Plex Mono (Regular) — and instances a variable
font at the weight it names. The fonts and their licences live in `assets/fonts/`; `fontkit` is a
devDependency. The letters used to be constructed from a skeleton of strokes; [the 1.1.0 changelog](../../CHANGELOG.md)
says why that was replaced.

The same build compiles the curated Noto Sans SC subset (`assets/fonts/noto-sans-sc/`, OFL) into
`src/brain/cjk-regular.json`, `cjk-medium.json` and `cjk-bold.json`: each weight carries the 512
curated Han characters plus the Latin and punctuation set in its own lazy chunk. The tiny
`src/brain/cjk-characters.json` index lets `normaliseText` filter unsupported Han without importing
any multi-megabyte outline chunk. `loadCjkFont(id)` dynamically imports and validates one weight;
`loadCjkFonts()` loads all three by default and accepts an id list for a subset. Synchronously
rendering a name or scene with Han characters requires awaiting a weight (or all) first.

Coordinates are the brain's, not the font's: 1000 units per em, y down, cap top at `0` and the baseline at
`capHeight`. Quadratic curves are converted to cubics, so every glyph uses only `M`, `L`, `C` and `Z` — the
alphabet the parser and the path transforms already handle, and the reason
[ADR-002](../architecture/decisions/ADR-002-no-elliptical-arcs.md) bans arcs. Coordinates are rounded to
two decimals so the output is stable across platforms.

Each entry compiles `A`–`Z`, `a`–`z`, `0`–`9`, `. , : - / + & % # ( )` and a space: 73 outlines plus the
space advance for Latin families, 585 outlines for each CJK weight. Pair kerning is extracted from the
font's shaping engine into `kerning`, keyed by the ordered pair. Measurement and drawing both apply
kerning by default (`pairKerning`, `runAdvance`, `measureText`, `textPath` and `measureTextInk`).
Three invariants are enforced:

- **The ink lies inside the advance box.** Checked at build time with 1% slack for uppercase letters,
  10% for lowercase (real designs let lowercase terminals overhang more) and 5% for punctuation, and
  again by `tests/brain.test.ts`. A letter outside its own advance collides with the one after it.
- **Every capital reaches the cap line and the baseline**, to within 3.5% of cap height. Round letters
  overshoot both edges on purpose, which is why `O` is outside the guard, and `Q`'s tail descends.
- **Only safe absolute commands.** No arcs, no relative commands, nothing a path parser could reinterpret.

**Do not hand-edit `fonts.json`, `cjk-*.json` or `cjk-characters.json`.** Run `pnpm run build:brain`. CI
verifies the committed files match what `scripts/build-brain.mjs` produces. All of them are excluded
from the formatter in `.oxfmtignore` because they belong to the generator.

### Icon

```ts
interface IconEntry {
  key: string
  path: string // absolute commands on the viewBox grid
  viewBox: string // always "0 0 24 24"
  category: string
  tags: string[]
}
```

Icons are scaled to fill their own bounding box when placed, so an icon that uses less of the grid
still reads at the same optical size as one that uses all of it.

### SymbolRecipe

```ts
interface SymbolRecipe {
  id: string // kebab-case, e.g. "fox"
  title: string
  aliases: string[] // bilingual names: "fox", "狐狸", "vixen", …
  tags: string[] // catalogue tags
  paletteIds: string[] // preferred palettes when this recipe matches
  variants: RecipeVariant[]
}

interface RecipeVariant {
  id: string // stable variant id, usable as preferences.mode
  title: string
  shapes: RecipeShape[] // painted in order on a 0..100 grid
}

type RecipeShape =
  | {
      type: 'polygon'
      points: [number, number][]
      fill?: ColourRole
      stroke?: ColourRole
      strokeWidth?: number
      opacity?: number
    }
  | {
      type: 'circle'
      cx: number
      cy: number
      r: number
      fill?: ColourRole
      stroke?: ColourRole
      strokeWidth?: number
      opacity?: number
    }
  | {
      type: 'ellipse'
      cx: number
      cy: number
      rx: number
      ry: number
      fill?: ColourRole
      stroke?: ColourRole
      strokeWidth?: number
      opacity?: number
    }
  | {
      type: 'rect'
      x: number
      y: number
      width: number
      height: number
      rx?: number
      fill?: ColourRole
      stroke?: ColourRole
      strokeWidth?: number
      opacity?: number
    }

type ColourRole = 'primary' | 'secondary' | 'accent' | 'highlight' | 'background' | 'none'
```

Recipes are deterministic geometry, not generated bitmaps. A request word matches a recipe when it
equals the id or an alias, shares a Latin prefix of at least three characters, or contains a CJK alias
of at least two characters (so `狐狸科技` finds `狐狸`). Ties break on recipe id. A matched recipe is
drawn by the `recipe` engine and takes its palette from `paletteIds` unless the caller forced one.

### SymbolConcept

```ts
interface SymbolConcept {
  id: string // kebab-case, e.g. "coffee" or "fox"
  title: string
  aliases: string[] // bilingual names and synonyms: "coffee", "espresso", "咖啡", "拿铁", …
  tags: string[] // catalogue tags
  paletteIds: string[] // preferred palettes when the concept matches
  iconKey?: string | null // brain pictogram key for icon-backed concepts
  recipeId?: string | null // recipe id for geometry-backed concepts
}
```

`concepts.json` holds the icon-backed entries; the loader composes `CONCEPTS` from those plus one
concept per recipe, so every recipe is also searchable through the same bilingual index. Each concept
must name exactly one usable `iconKey` or `recipeId` and reference existing palettes. Matching uses
the same rules as recipes; the brand name's words are checked before keywords and the brief, and
exact matches outrank containment and prefixes. An icon-backed match draws its pictogram through the
`recipe` engine in the chosen presentation mode; a recipe-backed match draws the recipe geometry.
`GenerateOptions.extraRecipes` can attach validated recipes (for example from the optional synthesis
cache); they are validated again by `normaliseConfig` and participate in the same index without
changing built-in output when the field is absent.

### Mood

```ts
interface MoodRule {
  id: string
  keywords: string[]
  paletteIds: string[]
  fontIds: string[]
  iconKeys: string[]
  engineWeights: Record<EngineName, number>
}
```

Exactly one rule must be `neutral`, with an empty `keywords` array. It is the fallback whenever nothing
matches, so it needs to work for any brand.

## How a brief becomes a logo

1. **Extract words.** Brand name, keywords and brief are split into lowercase words, de-duplicated,
   and bounded.
2. **Score every mood.** Each word is matched against each rule's keywords. Matching is _prefix_ based
   rather than substring based, because plain containment is far too eager at this scale: `sustainable`
   contains `ai` and `batch` contains `bar`, and a broad substring rule matches almost everything.
   An exact match scores `1`; a prefix match scores `0.6`.
3. **Normalise and rank.** Scores are divided by the square root of how many keywords a rule declares,
   so a rule does not win merely for listing more synonyms. Ties break on rule id, which keeps the
   outcome stable.
4. **Match a semantic concept and route.** Before the weighted mood draw, words are checked against
   the concept index: 73 icon-backed concepts plus the symbol recipes (fox, cat, whale) with their
   bilingual aliases and synonyms. A match routes directly to the literal `recipe` engine and prefers
   that concept's palette pool. Otherwise engine weights come from the winning rule, adjusted for the
   shape of the name: a name of three letters or fewer strongly favours a monogram, more than twelve
   favours a lettermark, a multi-word name gains a little monogram and emblem weight, and a Chinese
   name lifts the name-bearing `wordmark`, `glyph`, `symbol` and `emblem` engines. Chinese terms in
   keywords, briefs or names are expanded through a small alias table to the English mood vocabulary.
   A name with no drawable letters is rejected unless a semantic concept matches it, in which case
   the concept mark speaks for the brand.
5. **Resolve.** Palettes, typefaces and pictograms are drawn from the mood's pools (or the concept's
   palette pool), with engines applying further rules — letter marks drop serif and display faces,
   because a slab serif has no personality at 24px. A Chinese name uses the loaded Noto Sans SC
   fallback (or merges an explicit Latin face with it).
6. **Draw and explain.** Each stage appends a line to `conceptNotes`.

## Authoring rules

- **Ids are kebab-case and stable.** Renaming an id is a breaking change to every mood that references it.
- **Every reference must resolve.** `src/brain/index.ts` validates this at load time and throws with the
  offending `mood → id` pair. A test asserts every palette and font is reachable from at least one mood,
  so unused entries get noticed.
- **Colours are lowercase `#rrggbb`.** They are normalised at load, but authoring them normalised avoids
  surprise.
- **Tags are lowercase, single words.** They exist so a human can search the library.
- **Icons must survive 16px.** Minimum feature thickness is 1.8 grid units. Anything thinner disappears
  at logo size, which is the most common way an icon library quietly becomes useless.
- **New moods need new colours to express.** If a mood cannot be distinguished from an existing one by its
  resources, it will not be distinguishable in the output either.

## Extending it

To add a palette, append to `palettes.json` and reference it from at least one mood.

To add a typeface, vendor its OFL files under `assets/fonts/`, add an entry to the spec list in
`scripts/build-brain.mjs`, and run `pnpm run build:brain`. The build refuses a glyph whose ink leaves its
advance box; review the rendered specimen before committing.

To add an icon, append to `icons.json`, reference it from a mood, and add a matching entry in
`concepts.json` with bilingual aliases and palette hints when the icon should be directly nameable.

To add a mood, append to `moods.json`. Pick keywords that are _specific_. `coffee` is useful; `design`
is not, because it is already claimed and would make every studio brief resolve to the same direction.
