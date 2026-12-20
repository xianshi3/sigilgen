# 001 — Logo engine architecture

- **Status:** implemented
- **Date:** 2026-10-04
- **Supersedes:** nothing. This is the original design, updated to match what shipped.

## 1. Overview

### 1.1 Problem

Existing open-source logo generators — Logoly, Hexalith — solve "get something that looks like a logo
out quickly". They do not make decisions that can be justified. For an open-source project, a
microservice or a small product, what a developer wants is a deterministic, reproducible generator
with no AI dependency: give it a brand name and a few keywords, get back a set of flat geometric SVG
concepts, and be able to say _why_ it chose that palette, that typeface and that shape.

### 1.2 Goals

- **G1** — Input `{ name, keywords }` produces 1–6 flat geometric SVG concepts, deterministically.
  Identical input always yields byte-identical output.
- **G2** — Every design decision comes from a curated JSON knowledge base. No model calls, no network.
- **G3** — Type is a structural part of the logo — monogram, lettermark, wordmark — not text dropped on
  top of a shape.
- **G4** — Output is a plain SVG string with zero runtime dependencies. Rasterising to PNG is optional.
- **G5** — The repository carries the full set of open-source community health files.

### 1.3 Non-goals

| ID  | Not doing                            | Why                                                                                                                                                                              |
| --- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NG1 | Image generation or diffusion models | This is an algorithm, and determinism is the product                                                                                                                             |
| NG2 | A general vector editor              | Generation only: no dragging, no layer management                                                                                                                                |
| NG3 | A design teaching tool               | No design theory; just output and a short rationale                                                                                                                              |
| NG4 | Full CJK coverage in the core        | A full CJK set is impractical; instead the brain carries a curated 512-character Noto Sans SC subset in three per-weight lazy chunks, and unsupported Han characters are removed |
| NG5 | A hosted service or public API       | Local library and CLI only                                                                                                                                                       |

### 1.4 Alternatives considered

| Option                              | Pros                                                     | Cons                                                  | Verdict                          |
| ----------------------------------- | -------------------------------------------------------- | ----------------------------------------------------- | -------------------------------- |
| A. Pure random geometry             | Simple, high variety                                     | Unrelated to the brand, unexplainable                 | Rejected                         |
| B. Templates with parameters        | Controllable, consistent                                 | Reads as templates                                    | Rejected as the primary approach |
| C. Curated JSON brain               | Deterministic, explainable, brand-relevant, clean output | Up-front curation effort                              | **Adopted**                      |
| D. AI generation plus vectorisation | High creative ceiling                                    | Not reproducible, needs an API, output needs cleaning | Rejected; violates G2            |

C was adopted because the hard part of logo generation is not drawing geometry, it is making
defensible decisions. The brain encodes a designer's reasoning as structured data, which is what lets
the generator produce the same reasoning on demand.

## 2. Technology

| Layer           | Choice                        | Rationale                                                         |
| --------------- | ----------------------------- | ----------------------------------------------------------------- |
| Language        | TypeScript, `strict`          | Type safety across a pipeline where every stage shares interfaces |
| Runtime         | Node.js 22.12+ (CI on 24 LTS) | Current LTS                                                       |
| Package manager | pnpm 9+                       | Disk-efficient, monorepo-friendly                                 |
| Tests           | Vitest 3                      | Shares Vite's transform pipeline with the build                   |
| Lint/format     | oxc-standard                  | Rust implementation, one dependency instead of two                |
| Output          | SVG 1.1 strings               | Pure string assembly, zero dependencies                           |
| Rasterisation   | `sharp`, optional             | Imported dynamically; absence never affects SVG output            |
| Build           | tsup                          | Zero-config ESM + CJS + declarations                              |

See [ADR-001](../architecture/decisions/ADR-001-typescript-baseline.md).

## 3. Core data structures

```ts
interface Brain {
  palettes: PaletteEntry[]
  fonts: FontEntry[]
  icons: IconEntry[]
  moods: MoodRule[]
  recipes: SymbolRecipe[]
  concepts: SymbolConcept[]
}
```

`PaletteEntry`, `FontEntry`, `IconEntry`, `MoodRule`, `SymbolRecipe` and `SymbolConcept` are
specified in [002 — brain schema](002-brain-schema.md). `FontEntry` carries a `metrics` block alongside `glyphs`;
the original design omitted it, but without per-glyph advance widths the wordmark engine cannot lay out
a name without measuring text, which would mean a canvas or a font parser.

### Input and output

```ts
interface LogoConfig {
  name: string // required
  keywords?: string
  brief?: string
  engine?:
    | 'monogram'
    | 'wordmark'
    | 'lettermark'
    | 'apparatus'
    | 'construct'
    | 'abstract'
    | 'emblem'
    | 'pictogram'
    | 'badge'
    | 'plate'
    | 'halftone'
    | 'scanline'
    | 'glyph'
    | 'symbol'
    | 'recipe'
  palette?: string // palette id, or a colour list
  font?: string
  icon?: string
  seed?: number
  size?: number // 16–4096, default 512
  variations?: number // 1–6, default 3
  background?: boolean
  preferences?: DesignPreferences // per-dimension pins; see 4.6
  extraRecipes?: readonly SymbolRecipe[] // validated cached recipes, e.g. MCP-authored
}

interface LogoResult {
  svg: string
  palette: PaletteEntry
  font: FontEntry
  icon: IconEntry | null
  engine: EngineName
  conceptNotes: string[]
  seed: string // fingerprint of this concept's stream
}
```

`LogoResult.seed` is a string rather than the numeric seed: it identifies one concept inside a
multi-concept run, which is what you need in order to reproduce exactly that one.

## 4. Pipeline

```text
LogoConfig
  → normaliseConfig     validate, clamp, derive letters and words
  → MoodResolver        keywords + brief + name words → MoodMatch
  → EngineRouter        mood weights + name structure + name cue → engine
  → Resolvers           FontResolver / PaletteResolver / IconResolver
  → Engine              SVGElement[]
  → serialiseDocument   SVGElement[] → SVG string
  → LogoResult
```

### 4.1 SeedResolver

Hashes `name`, `keywords`, `brief`, `seed`, engine preference and concept index with SHA-256, then
hands out values read from the digest four bytes at a time. Each pipeline stage calls `derive(label)`
to get an independent child stream, so concept 2 never depends on how many values concept 1 consumed.
That is what makes `variations: 3` return the same three concepts whether you asked for three or for six.

The original design used `node:crypto`. That would have tied the library to Node and made "identical
output everywhere" untrue, so SHA-256 is implemented in `src/sha256.ts` and verified against the
published FIPS 180-4 vectors.

### 4.2 MoodResolver

Scores every mood rule against the words found in the name, keywords and brief. Matching is prefix
based rather than substring based — see [002 — brain schema](002-brain-schema.md) for why — and scores
are normalised by rule size so a rule cannot win by listing more synonyms. Name words carry `0.65` of a
keyword's weight: a reader who typed `tech` on a coffee brand meant the style, while a name that says
`coffee` should still reach the coffee mood when no keyword speaks.

### 4.3 EngineRouter

| Engine       | Selected when                                           | Output                                                                   |
| ------------ | ------------------------------------------------------- | ------------------------------------------------------------------------ |
| `monogram`   | Name has ≤ 3 letters, or the mood weights it heavily    | Initials inside a geometric container                                    |
| `wordmark`   | Name has 4–12 letters                                   | Pictogram plus brand name, horizontal or stacked                         |
| `lettermark` | Minimal or abbreviation brands                          | Letters only, no pictogram                                               |
| `apparatus`  | Technical, instrument or signage briefs                 | Initials in a chamfered core, framed by hairlines                        |
| `construct`  | Industrial-software, automation or manufacturing briefs | Initials reversed out of a rigid chamfered plate with a built accent     |
| `abstract`   | Abstract or generative concepts                         | Seed-driven pure geometry                                                |
| `emblem`     | Badge, manufacturing or hospitality concepts            | Pictogram and name inside one frame                                      |
| `pictogram`  | Product, app or icon-led briefs                         | The pictogram alone, ringed or reversed out                              |
| `badge`      | Industrial, vision or institutional briefs              | A circular instrument badge with a graduated bezel and a centred symbol  |
| `plate`      | Modern product, app or vision briefs                    | A flat tile with concentric depth and pictogram                          |
| `halftone`   | Print, craft or editorial briefs                        | The initial set as a dot screen                                          |
| `scanline`   | Developer, cyber or signal briefs                       | The initial cut into horizontal bars                                     |
| `glyph`      | Logotype, custom-lettering and poster briefs            | Geometric stroke wordmark, plain, on a tile or with an accent rule       |
| `symbol`     | Symbol-composition and product briefs                   | Constructed orbit, prism, interlock or lens symbol over the name         |
| `recipe`     | Name, keywords or brief match a semantic concept        | Recipe geometry or concept pictogram in literal, hybrid or abstract mode |

The semantic concept index (`src/brain/concepts.json` + `recipes.json`) merges 73 icon-backed
concepts with the geometry recipes. English synonyms and Chinese aliases (`咖啡`, `咖啡店`, `拿铁`,
`火箭`, `spaceship`, `狐狸`, `狐狸科技`) resolve before the weighted mood draw: the brand name wins
over a keyword, exact aliases outrank CJK containment and Latin prefixes, and ties break on concept
id. A match routes straight to `recipe` and takes priority over the weighted draw, preferring the
concept's palette ids unless the caller forced one. Recipe concepts draw the variant selected by
concept index (`variations: 3` shows every variant); icon-backed concepts draw their resolved brain
pictogram and cycle `literal`, `hybrid` and `abstract` across variations. `preferences.mode` pins
either presentation or a recipe variant id such as `fox-sitting`. A Han-only name matching any
concept is accepted with an empty letter run, because the mark carries the identity; other names with
no drawable letters remain invalid.

When the name itself names an object, the router lifts `wordmark`, `emblem`, `pictogram`, `badge` and
`plate` and trims `abstract`: an abstract mark cannot carry a name. A coined name has no cue and keeps the normal weights,
so `Zephyr` is free to become a wordmark or an abstract composition. Chinese names lift `wordmark`,
`glyph`, `symbol` and `emblem` and damp `monogram`, `lettermark`, `halftone` and `scanline`, because a
Han run carries the name better than a single initial or a Latin-skeleton screen. Short names (≤ 3
letters) set `glyph` and `symbol` to zero so monogram/lettermark keep their share; a recipe match wins
regardless of name length.

### 4.4 Resolvers

- **Palette** — a palette id, or a colour list such as `"#2B1B12,cream,rust"` where names come from
  `src/brain/colors.json`. An unrecognised value falls back to the mood pool rather than failing the run.
- **Font** — letter marks drop serif and display faces. A slab serif has no personality at 24px, which is
  exactly where a letter mark has to work. A Chinese name requires loaded CJK outlines
  (`loadCjkFont(id)` or `loadCjkFonts()`) and uses a Noto Sans SC weight chosen closest to the resolved
  Latin weight; an explicit Latin font is merged with the CJK fallback through `mergeFonts`.
- **Icon** — the matched semantic concept's pictogram first, then a pictogram named by a brand-name
  word (key segment or tag), then the mood pool, or `null` for the engines that draw none. The
  `recipe` engine receives the concept pictogram for icon-backed concepts and `null` for geometry
  recipes; a forced icon key still wins for other engines.

### 4.5 serialiseDocument

The trust boundary. See [section 6](#6-flatness-and-safety).

### 4.6 Design preferences

Every engine draws its container, layout, accent, frame or style from the seed stream, which is what
makes a reroll produce genuinely different compositions rather than the same mark in new colours. It
also means a reader who liked the hexagon in concept two has no way to ask for the hexagon again.

`LogoConfig.preferences` is the escape hatch. Each dimension is optional, and an engine reads only the
ones it has candidates for:

| Dimension   | Read by    | Candidates                                        |
| ----------- | ---------- | ------------------------------------------------- |
| `container` | monogram   | `circle`, `squircle`, `hexagon`, `shield`, `seal` |
| `container` | plate      | `squircle`, `circle`, `hexagon`                   |
| `layout`    | monogram   | `side-by-side`, `stacked`, `overlap`              |
| `layout`    | wordmark   | `horizontal`, `vertical`                          |
| `treatment` | wordmark   | `plain`, `badge`, `rule`                          |
| `accent`    | lettermark | `none`, `rule`, `dot`, `corner-frame`             |
| `style`     | apparatus  | `dial`, `reticle`, `brackets`, `sector`           |
| `frame`     | emblem     | `shield`, `hexagon`, `circle`, `banner`           |
| `mode`      | abstract   | 15 modes, `orbit` … `stacked`                     |
| `mode`      | pictogram  | `plain`, `ring`, `disc`                           |
| `mode`      | badge      | `scale`, `segmented`, `reticle`                   |
| `mode`      | plate      | `solid`, `ring`, `lens`                           |
| `treatment` | glyph      | `plain`, `tile`, `underline`                      |
| `mode`      | symbol     | `orbit`, `prism`, `interlock`, `lens`             |
| `mode`      | recipe     | `literal`, `hybrid`, `abstract`, or a variant id  |

Recipe presentation modes change the lockup grammar: `literal` sets the recipe mark above the brand
name, `hybrid` encloses it in a ring above the name, and `abstract` draws the mark alone without type.
A variant id instead pins that specific drawing (for example `fox-head`, `fox-sitting` or `fox-badge`).
Every variant is fitted and centred on its **measured ink** (including visible strokes), not on the
nominal 0..100 artboard: asymmetric silhouettes such as a sitting fox's tail no longer shift the mark
or its name off-axis, and every variant fills the same optical box. The wordmark ink is centred on the
same axis and set a constant gap below the mark's measured bottom; the whole lockup is then centred on
the canvas. In `hybrid` mode the mark is fitted inside the ring's inner circle from its measured radial
ink reach — `iconInkSize` for icons and the furthest painted point (including stroke half-width) for
recipe shapes — keeping at least 8% of the inner radius as clear space and keeping the mark concentric
with the ring. `tests/recipe-hybrid.test.ts` checks containment for every icon-backed concept and recipe
variant across seeds and both wordmark and mark-only lockups; `tests/lockup-alignment.test.ts` checks
shared centres, concentric rings and the constant gap, plus symbol, glyph, wordmark, emblem, the
recipe fallback and every engine's canvas centring.

Three rules keep it safe, and all three are enforced by tests:

1. **An absent dimension behaves exactly as it did before the field existed.** The determinism manifest
   is the proof: it is a recorded hash of real output, so if adding the field had shifted a single byte
   it would have failed the build rather than passing quietly.
2. **An unrecognised value is ignored, not rejected.** `pick()` checks membership in the candidate list
   and falls through to the seeded choice. A preference is a hint about taste; an interface that offers
   "hexagon" and then throws when the engine draws no container is worse than one that quietly keeps
   the seeded answer.
3. **Unknown dimensions are dropped before an engine sees them.** `normaliseConfig` copies only the six
   recognised keys out of whatever object it was handed, so a stale saved document or a hand-edited
   local storage entry cannot smuggle a key into the engines.

The candidate lists themselves stay private to each engine. They are exported for the studio's option
panel to import rather than copied into it, because a second copy would be free to drift and would
eventually offer a choice that silently does nothing.

## 5. Engine specification

Each engine is a pure function from `EngineInput` to `SVGElement[]`: no I/O, no randomness beyond the
supplied stream, no dependency on the router or the resolvers.

### Centring is measured, not eyeballed

A mark is aligned when its **ink** is centred, not when the box the engine laid out in is centred, and
the two are not the same thing. Three rules follow, and each exists because ignoring it produced a
visible defect:

1. **Advance and ink are different widths.** `measureText` returns the advance box; `textPath` draws
   ink. The compiler gives every glyph equal side bearings so the outer bearings cancel, but the last
   letter's advance is counted while its glyph stops at the bearing. `fitText` therefore shifts the run
   by half a tracking unit, and the ink lands where it was asked to land.
2. **Measuring and drawing must resolve an advance the same way.** Both go through `letterAdvance`.
   When they disagreed — measurement counting a character the drawer skipped — the run was laid out
   wider than it was drawn, which put the ink off centre _and_ removed the gap. An undrawable
   character therefore still advances the cursor, which is the only reason a word space exists at all:
   the brain carries no space glyph.
3. **A composed lockup is centred as a whole, after it is measured.** The horizontal wordmark cannot
   know its left edge until the name has been fitted, because the name's width is what the lockup's
   width is. Anything that pins one element to the margin and centres the rest in the leftover space
   collects all its slack on one side.
4. **A shape is centred on its ink, not on the geometry that built it.** Centring on the construction is
   the same error as centring on a layout box, one level up: an orbit whose satellites happen to fall on
   one side is centred on the _circle_, not on the mark. Measured over the original five abstract modes,
   the worst sat 14% of the canvas width off centre.

`tests/text.test.ts` asserts the first two directly against all 18 typefaces: it measures the ink of a
fitted run and requires it to sit within 0.25% of the canvas of where `fitText` was told to centre it.
That guard is worth more than the fixes that prompted it — it fails at 2.6% against the previous code.

The abstract engine was the deliberate exception for a long time. Its marks are built from arcs, orbits
and lobes placed by angle, so their ink bounding box is not symmetric by construction, and the reasoning
was that forcing it square would mean not orbiting — the composition is centred on a circle and judged
against that.

That was the wrong trade. A mark centred on its construction rather than on its ink reads as _loose_, not
as designed, and nobody can say why. Measured across the five original modes, the worst sat 69.6 units off
centre on a 512 canvas — 14% of the width — with `orbit` at 35.0, `arcs` at 31.5 and `waves` at 23.4.

So the engine now centres on measured ink: the whole composition is measured and translated so its ink
box is centred on the canvas. The geometry is unchanged, so a mark still _reads_ as an orbit, and it now
also _sits_ centred. Every mode measures 0.0 for every seed and every canvas size.

### Monogram

Containers: `circle`, `squircle`, `hexagon`, `shield`, `seal`. Letter layouts: side by side, stacked,
overlapping. Two rules are enforced rather than left to taste — never mix typefaces inside one mark,
and keep the container to at most 84% of the canvas so it cannot overpower the letters. The letter
colour is chosen by WCAG contrast ratio against the container, with a neutral fallback, because a
palette accent is often the one colour that would vanish.

Every line is centred on its own ink (including both lines of a stacked pair), then the completed
glyph outline is tested point-by-point against the container's **real silhouette** and scaled about
the container centre when any point approaches an edge: circle/seal use their radius, the squircle
uses its superellipse equation, and the hexagon and shield use their true polygons (the shield's
taper starts at the shoulders, not at the bottom of a bounding box). A 10% radial clearance keeps
the letters inside the badge with breathing room instead of poking through a sloped flank or a cut
corner. `tests/monogram-containment.test.ts` checks every container × layout × typeface × letter pair
against the painted container path.

### Wordmark

Horizontal (pictogram left, name right) or vertical (pictogram above, name below). The name gets the
larger share; the icon is sized to sit beside it rather than compete with it. Type is fitted to the
space the icon leaves, and the two colours are drawn from one palette so the lockup reads as one object.

### Lettermark

One or two letters with tightened tracking so the pair reads as one glyph, plus at most one accent:
a rule, a dot, or a corner frame. Used for abbreviation brands and restrained briefs, where an icon
would be one decision too many.

The corner frame is four brackets, each the last `arm` of one edge of a padded square, so two are
horizontal and two are vertical. It is drawn with `segmentPath`, which takes its direction from the two
endpoints: a horizontal-only capsule helper silently draws the vertical brackets as horizontal bars,
which puts two of the four outside the square.

### Abstract

Fifteen seed-driven modes with no type at all.

| Group        | Modes                               | Reads as                                                 |
| ------------ | ----------------------------------- | -------------------------------------------------------- |
| Orbital      | `orbit`, `scatter`                  | a body with satellites; a phyllotactic dot field         |
| Interference | `venn`, `lattice`                   | overlapping circles; a dot grid                          |
| Radiating    | `arcs`, `portal`, `burst`           | nested crescents and rays; signal, energy, launch        |
| Continuous   | `waves`, `helix`                    | stacked ribbons; a double strand; flow, sound, molecules |
| Faceted      | `aperture`, `prism`, `stacked`      | blades and nested polygons; optics, depth, gems          |
| Instrument   | `gridframe`, `meridian`, `chevrons` | a frame, a globe, a signal bar; precision                |

Ten of these were added for space and technology briefs, where the library was thin. Two rules keep the
set coherent rather than merely larger:

- **Depth comes from layered tone, not from perspective.** With gradients and shadows banned, depth has
  to be built from nested shapes in descending tones, which is why the faceted and orbital groups read as
  receding. This only works if the engine actually has three distinct tones to hand — see below.
- **Every mode is measured, never eyeballed.** All fifteen are centred on measured ink and kept on the
  canvas across every size, both asserted in `tests/engines.test.ts`.

The three fill roles are resolved as a _set_ rather than a chain. Resolving each with the previous as its
fallback — which is what the engine used to do — means a palette whose accent equals its background
pushes `second` onto `lead` and `third` onto both. On `azure-current`, whose accent is literally
`#f0f9ff` on an `#f0f9ff` background, every mark came out one flat tone, and the layered modes lost the
depth that is the whole point of them. Measured across the brain: 2 palettes offer three legible tones,
26 offer two, and 5 are genuinely monochrome.

The floor is **3:1**, the WCAG non-text threshold, not the 4.5:1 text threshold. These are large
graphic shapes, and the text floor discarded a rust accent on white (about 4.3:1), flattening every
layered mode on a light page. Three still rejects a tone that would disappear and keeps the palette's
second colour available.

A palette that is dark-background will still come out flat when rendered transparent, because a
transparent mark is judged against an assumed white and only one of its tones clears the floor there.
That is `applyBackground` working as designed; passing `background: true` restores the tones and takes
`neon-synth` from 1.00 distinct fills per mark to 2.87.

### Emblem

Frames: `shield`, `hexagon`, `circle`, `banner`. Every frame's icon and name live inside one
silhouette, so the interior is budgeted rather than positioned by eye.

Two rules make that budget hold:

- **One source of geometry.** `frameBox` measures each frame, and both the frame's path and its
  interior layout read it. Deriving the layout from the same numbers that draw the outline is what
  stops the composition from being positioned against a rectangle the frame does not occupy.
- **Measured, not assumed, width.** Three of the four frames are narrower at some rows than at their
  widest point — the shield tapers to a point, the hexagon has shoulders, the banner has notched
  corners. `frameHalfWidth` reports a frame's width at any row, and the name is fitted to the
  _narrowest_ row of the band it occupies. Budgeting it against the frame's maximum width instead is
  how names end up hanging outside their own badge.

### Apparatus

Styles: `dial`, `reticle`, `brackets`, `sector`. The technical reading: initials reversed out of a
chamfered core, with the grammar around them — arcs, ticks, brackets, a base rule — drawn as hairlines.

Three things hold it together, and none of them is a taste call:

- **One mass, everything else a hairline.** The core is the only filled shape; the rest is a rule 0.009
  of the canvas thick, which is 4.6 units at 512. Drawn at the weight the other engines give their
  shapes it reads as generic geometry, and drawn thinner it stops existing when the mark is scaled to a
  favicon.
- **The chamfer bounds the type.** A letter's ink can reach the corner of its box, and the cut is the
  one place that can bite into it: the safe half-width is `CORE - CHAMFER / 2`, which is 0.186 of the
  canvas at these constants, against a letter box of 0.174.
- **Order is the layout guarantee.** The grammar is drawn first, the core over it and the type last, so
  no tick, arc or bracket can cross an initial whatever the seed picked. Nothing is clipped: the core
  simply covers the band of canvas where the layers could meet.

The styles vary only the grammar. `dial` is a segmented bezel over a tick band, its gaps sitting under
the long ticks; `reticle` runs crosshair arms through a ring; `brackets` sets four corner marks and one
base rule; `sector` puts a heavy arc over a thin ring, which is the only style with a direction. The
initials are identical across all four, and a test asserts it: a style that nudged the letters would
make the same name look like a different name in each.

### Pictogram

Modes: `plain`, `ring`, `disc`. The pictogram is the whole identity — no type at all — which is the
grammar of an app icon or a favicon rather than of a lockup. `plain` sets the mark on the open page,
`ring` seals it inside a band with clear space measured from the ring's _inner_ edge, and `disc`
reverses it out of a filled plate in the page's own colour. The emblem engine is the one that puts a
name under a pictogram; asking both to do it would produce two engines with the same reading.

### Badge

The badge engine is the circular instrument seal: a closed outer rim, a coloured bezel band, a
graduated tick scale, an inner ring and a solid core carrying the resolved pictogram (or the initials
when none resolves). Every radius and weight is a fixed fraction of the canvas and every layer shares
the canvas centre, so nothing can drift off-axis. Its three modes are `scale` (continuous band and a
32- or 40-tick scale), `segmented` (four quadrant arcs bridged by four ink index bars) and `reticle`
(accent arms on the cardinals through a diagonal-only tick ring). The band uses the palette's primary
colour, the structure uses its dominant contrast ink, and the symbol uses the lightest ink against the
core — all flat fills. It answers industrial software, machine-vision and institutional briefs where
an emblem's single frame is too plain; short names stay in the monogram and lettermark.

### Plate

The plate engine is the flat app-tile grammar: one rounded field — squircle, circle or hexagon — with a
centred pictogram (or initials when no pictogram resolves) and depth built from concentric layers
rather than gradients or shadows. Its three modes are `solid` (one filled field), `ring` (a concentric
ring around the content) and `lens` (an inset contrasting disc, so the content sits in a portal). The
tile fill is chosen from the palette colours that clear a legibility floor against the canvas, and
content colour is contrast-picked against the layer beneath it. It answers modern product, camera and
3D-vision briefs, where a solid tile with a clean pictogram reads as an app icon rather than a
monogram; the short-name router keeps two- and three-letter names in the monogram and lettermark.

### Halftone

The initial is not drawn, it is screened: the glyph is sampled into a grid (13, 15 or 17 rows, columns
following the letter's own aspect), and one disc is set per filled cell, sized by how deeply the cell
sits inside the shape. That is a halftone screen's own rule — a gradient of dot size across the field —
applied to a letterform, and it is what makes the mark read as ink rather than as a stroke. The sample
is taken with the nonzero winding rule, so a counter (`O`, `Q`, `A`) comes out open rather than filled.

### Scanline

The initial is cut instead of drawn: for each of 11, 13 or 15 rows the engine finds the runs of that
scanline that fall inside the outline and paints a bar for each run, with a gap between rows. The runs
are the _exact_ crossings of the scanline with the flattened outline, not a fixed-step sample, so a
curve is cut where the curve is and the tips of a run stay honest. Ends are capsules or squares,
chosen by the seed: the two read as two different registers of the same mark.

Two properties are shared by the two ink engines:

- **The glyph is sampled, never parsed as a font.** Outlines come from the brain like every other
  letterform in the project (see constraint 4 in `AGENTS.md`); the sampler flattens them into edges and
  asks a winding question per cell centre.
- **The ink is centred on its measured box**, not on the glyph's advance: a screen or a stack of bars
  built inside a run's advance box sits off-centre by the side bearings, which is the same failure the
  monogram engine documents.

### Glyph

A constructed wordmark: Latin capitals and digits are drawn from a compact stroke table on a 4 × 6 grid
as filled capsules (`segmentPath`), so the alphabet is independent of the typeface files. The run is
fitted to the canvas, centred on measured ink, and given one of three treatments: `plain`, reversed out
of a rounded or chamfered `tile`, or underscored by an accent rule. A seeded accent swap and tile shape
give real variation. Han runs (which a Latin stroke alphabet cannot construct) switch to the curated
Noto Sans SC outlines inside the same composition.

### Symbol

A composed geometric mark: `orbit` (ring, core, accent arc and satellites), `prism` (triangle, disc and
accent dot), `interlock` (overlapping rings with a core) or `lens` (overlapping discs with an accent
lens). The whole composition is centred on measured ink, and the full brand name is fitted beneath it
unless the run is empty, in which case the symbol stands alone.

### Recipe

A literal semantic mark drawn from `src/brain/concepts.json` and `src/brain/recipes.json`. Recipe-backed
concepts carry bilingual aliases, a palette pool and one or more variants authored on a 0..100 grid as
polygons, circles, ellipses and rounded rectangles painted through palette roles; icon-backed concepts
carry aliases and palette hints for one of the 73 local vector pictograms. `drawRecipeVariant` measures
each variant's painted ink and fits it centred into the requested box, `placeIcon` centres the concept
pictogram on its own ink, and the engine builds the `literal` (mark over the name), `hybrid` (ring
around the mark, over the name) or `abstract` (mark alone) lockup with the mark and name on one axis
and a constant ink-to-ink gap, then centres the whole composition on measured ink. The seeded fallback
shifts its mark onto that same axis and hangs the name off the mark's measured bottom too. When the
palette background collides with a recipe role (such as `deep-ocean`'s background equalling its
primary), the primary role falls back to `highlight` so the mark never disappears on an opaque canvas.
Recipe concepts can carry several variants: `fox` ships a head, a sitting silhouette and a badge; `cat`
ships head and badge variants; `whale` ships tail and body. Icon-backed concepts cycle literal, hybrid
and abstract presentations by concept index unless `preferences.mode` pins one. Forcing `recipe` on a
request that matches nothing draws a seeded geometric fallback with the same type lockup, so the engine
contract holds on every input.

## 6. Flatness and safety

### Flatness

Emitted SVG contains no `<linearGradient>`, `<radialGradient>`, `<filter>`, `<mask>`, `<clipPath>`,
`<pattern>`, `<image>`, `<foreignObject>`, `<script>` or `<use>`, and no `on*` attributes. Only `fill`,
`stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `opacity`, `fill-rule`, geometry
attributes and `viewBox` are emitted. A `viewBox` is always used so the output scales.

### Winding is part of the output contract

Flat output has no `mask` and no `clipPath`, so the only way a hole is cut is a sub-path wound against
its parent. That makes the _orientation_ of every emitted contour load-bearing: two overlapping shapes
that wind alike merge, and two that wind against each other erase one another under `fill-rule: nonzero`.

Every primitive therefore pins its winding rather than inheriting it from the order its caller happened to
ask for. `arcBandPath` walks its outer arc with increasing angle and its inner one back, whichever
direction the sweep runs; `ringPath` walks its outer ellipse the way strokes wind and its inner one
against it; the glyph compiler's bands, rings and apex wedges all do the same. Each of these was wrong at
some point and the symptom was always the same shape — a seam, a gap, or a notch — that no bounding box
could see, because the geometry around the hole was perfectly correct.

Two tests hold the rule. `tests/path.test.ts` requires a band's signed area to be positive for all six
sweep signs, and separately requires a band drawn over a disc to stay solid. `tests/brain.test.ts`
requires every contour of a stroke-only letter to wind the same way, which is the only check that reaches
an apex wedge — a wedge is _designed_ to overlap its arms by barely more than a hair, so no grid samples
its overlap reliably.

- **An arc band's winding must be pinned, and it must match the strokes.** See the winding contract in
  section 6. Measured, a +180° sweep wound the opposite way from a −180° one, and 21 of 42 sweep and size
  combinations erased the shape underneath the band.
- **A shape is centred on its ink, not on the geometry that built it.** Rule 4 in the centring section.
- **Fill roles are resolved as a set, not as a chain.** See the abstract engine section.

### Escaping contract

A brand name, keyword or brief is attacker-controlled input. The serializer therefore:

1. Allow-lists elements. Anything outside the list throws.
2. Allow-lists attributes. `on*`, `href`, `xlink:href` and `style` throw explicitly by name.
3. Validates every attribute value against a conservative pattern. A value containing a quote, `<` or
   `>` is rejected outright rather than escaped and passed through.
4. Escapes `&`, `<` and `>` in the values that survive.
5. Uses a `viewBox` and fixed `width`/`height`, never user text.

The CLI resolves and creates its output directory before writing anything, and slugifies file stems, so
a brand name like `../../etc/passwd` cannot escape the output directory.

## 7. CLI

```bash
# basic
sigilgen --name "Acme" --keywords "tech, minimal"

# four concepts to files
sigilgen --name "Ledgerly" --keywords "fintech" -N 4 --output ./out/

# custom colours
sigilgen --name "Ember" --keywords "coffee" --palette "#2B1B12,cream,rust"

# machine-readable summary
sigilgen --name "Relay" --keywords "mesh networking" --json

# PNG, needs sharp
sigilgen --name "Acme" --keywords "owl" --png --png-size 1024

# WebP, multi-size icons and a favicon ICO
sigilgen --name "Acme" --keywords "tech" --output ./out/ --webp --ico --sizes 16,32,48,180

# full brand kit including SVG assets, tokens, manifest and raster icon set
sigilgen --name "Northwind" --keywords "industrial" --output ./kit/ --brand-kit --raster

# scene render with trim/padding/bleed, batch and analysis
sigilgen --scene mark.scene.json --trim --padding 8 --bleed 4 --lint
sigilgen --scene one.scene.json --scene two.scene.json --output ./scenes/ --png --preview-background both --sheet
```

The `glyph` and `symbol` engines and Chinese names work through the same generator; a Chinese name or
scene loads the required curated CJK weight chunk before rendering (`loadCjkFont(id)` for one weight,
`loadCjkFonts()` for all). `renderScene(scene, { trim, padding, bleed })` crops to ink, adds margin or
expands the canvas with background fill for full-bleed export.

## 8. Development conventions

### Commits

`<type>(<scope>): <summary>`, with `feat` → minor, `fix` and `perf` → patch, and everything else none.
Breaking changes use `!` after the type or a `BREAKING CHANGE:` footer.

### Testing

Required coverage, all of it present in `tests/`:

| Kind             | Assertion                                                                            |
| ---------------- | ------------------------------------------------------------------------------------ |
| Determinism      | Identical input produces byte-identical SVG, over repeated runs and interleaved runs |
| Seed stream      | Identical input produces identical float sequences; output is uniformly distributed  |
| Routing          | Short names favour monogram and lettermark                                           |
| SVG validity     | Output parses; tags balance; attributes are quoted                                   |
| Flatness         | No gradient, filter, mask, script or handler in output                               |
| Escaping         | Quotes, `<`, `&` and `url()` cannot escape an attribute                              |
| Glyph data       | Every family defines all 26 glyphs with valid path data and plausible metrics        |
| Brain integrity  | Every mood reference resolves; every palette and font is reachable                   |
| Input validation | Out-of-range values clamp; unusable values reject with a useful message              |

## 9. Milestones

| Milestone | Contents                                       | Status |
| --------- | ---------------------------------------------- | ------ |
| M0        | Community health files, CI, AI tool symlinks   | Done   |
| M1        | SeedResolver, brain types, serializer skeleton | Done   |
| M2        | MoodResolver, EngineRouter, resolvers          | Done   |
| M3        | Monogram with typeface integration             | Done   |
| M4        | Lettermark and wordmark                        | Done   |
| M5        | Abstract and emblem                            | Done   |
| M6        | CLI, multi-concept output, JSON summary        | Done   |
| M7        | Optional PNG, test coverage, 1.0.0             | Done   |

## 10. Known limitations

- **CJK names are rejected.** v1 does not convert CJK characters to outlines. A name with no A–Z
  letters produces a clear error rather than a blank canvas.
- **The icon library is uneven.** Some pictograms are stronger than others. Icons are scaled to fill
  their own bounding box when placed, which keeps them optically consistent, but individual glyphs are
  worth reviewing before they appear in a real identity.
- **Layered marks are not supported.** Marks are one flat colour per shape with no strokes, so an
  emblem is built from filled geometry rather than outlines.
- **No lowercase.** The brain defines uppercase outlines only, so names are drawn in caps. This is a
  deliberate flat-design choice rather than an oversight, but it does limit typographic range.
