# 006 — Algorithmic brand directions, no per-logo pre-made assets

- **Status:** implemented
- **Date:** 2026-12-20

## 1. Why this layer exists

A bare brand name with no keywords or brief routed to the neutral mood and produced typographic
lettermarks. Adding a hand-authored recipe for every conceivable brand meaning is not a solution:
that turns a generator into a catalogue and does not scale. Sigilgen exists to **generate** logos
algorithmically, not to pre-make an asset for every logo.

At the same time a deterministic offline algorithm cannot know what an arbitrary name means. The
split is therefore:

- **Meaning belongs to the user/client model.** It establishes the actual dictionary/cultural
  meaning, name etymology, homophone/association or explicit positioning hypothesis, and translates
  the idea into **design-direction controls** (mood keywords, engine, palette, font, preferences).
- **Geometry is generated algorithmically.** The existing engines (`abstract`, `symbol`, `emblem`,
  `badge`, `plate`, `construct`, `monogram`, `wordmark`, `glyph`, `apparatus`,
  `lettermark`, `pictogram`, `halftone`, `scanline`) draw fresh marks from the brand name, seed and
  direction controls. No per-brand recipe is required. The curated concepts/recipes are an optional
  bonus when words already match them.
- **No hardcoded brand names or pre-made brand assets.** Product code, MCP schemas, plugin text and
  docs never name a specific brand or ship a direction recipe per brand; tests use generic fixtures.
- **A literal `SymbolRecipe` is optional.** `submit_concept_recipe` remains for the narrow case where
  a specific literal pictogram is essential and no algorithmic engine can express it.
- **Presentation is gated by preview and visual review.** The OpenCode skill, agent and `/sigilgen`
  command require rendering a preview and inspecting it (plus `critique_scene`/`lint_scene`/
  `measure_scene`) before any logo is shown to a user.

## 2. Core algorithm

### 2.1 `LogoResult.basis`

`LogoResult` gains:

```ts
type LogoBasis = 'concept' | 'mood' | 'direction' | 'neutral'
```

- `concept` — a curated or cached `SymbolRecipe` / icon concept matched the name, keywords or brief.
- `mood` — no concept matched, but a non-neutral mood rule matched the words.
- `neutral` — direct generator call with no word reaching the brain; the neutral fallback drew it.
- `direction` — attached by `generateBrandDirections` when explicit direction controls were supplied
  or the deterministic procedural fallback synthesised the mark.

`basis` is derived from the resolved mood/concept and adds no rendering work; SVG bytes are unchanged.

### 2.2 `generateBrandDirections(input)`

`src/directions.ts` exports pure, deterministic exploration:

```ts
interface BrandDirection {
  id: string // kebab-case, unique in the call
  title: string
  meaning: string // why this direction exists; passed as mood-only keywords
  keywords?: string
  brief?: string
  engine?: EngineName
  palette?: string
  font?: string
  icon?: string
  preferences?: DesignPreferences
  variations?: number // 1..6, default 1
}

interface BrandDirectionsInput {
  name: string
  directions: readonly BrandDirection[]
  seed?: number
  size?: number
  background?: boolean
  extraRecipes?: readonly SymbolRecipe[]
}
```

For each direction it runs `generateLogos` independently with the shared `name`, `seed`, `size`,
`background` and `extraRecipes`. The direction `meaning` is passed through `GenerateOptions.moodKeywords`
so the `MoodResolver` can react to its vocabulary (palette/font/engine weights) while
`findConceptCue` only sees the name, keywords, brief and extra recipes — prose words such as
“direction” therefore steer mood instead of accidentally selecting a literal pictogram. Then:

1. If any logo matches a concept or non-neutral mood, that basis is preserved.
2. Otherwise, if the direction supplied explicit controls (`engine`, `palette`, `font`, `icon`,
   `preferences`), those algorithm controls drive generation and the result basis is `direction`.
3. Otherwise a deterministic procedural engine fallback is selected by SHA-256 over
   `name + id + meaning` from `DIRECTION_FALLBACK_ENGINES`:
   `abstract`, `symbol`, `emblem`, `badge`, `plate`, `construct`, `monogram`. The generator runs again
   with that engine forced, produces fresh geometry from the name/seed/engine grammar, and labels the
   result `basis: "direction"`, `procedural: true`.

Every result contains `direction`, `logos`, `basis`, `procedural`, `qaOk` and per-logo QA
(`DirectionLogoQa`: zero lint errors, zero lint warnings, balanced ink). Validation rejects
empty/duplicate direction lists, more than 12 directions, non-kebab ids and missing
`title`/`meaning` with field-oriented `TypeError`s. The function performs no I/O and never requires a
pre-authored recipe for a brand.

## 3. MCP `explore_brand`

`explore_brand` accepts `{ name, directions, seed?, size?, background?, format? }`, loads the local
recipe cache as `extraRecipes`, calls `generateBrandDirections`, and enforces one gate: if any logo
fails deterministic QA, it returns `isError: true` with `stage: "qa"` and the per-logo report.

On success:

- `format: "svg"` returns labelled blocks: `Direction i of N · id · title`, `meaning: …`,
  `basis: …[/ · procedural] · qa: ok`, then the standard concept header (with `basis`) and SVG.
- `format: "summary"` returns JSON with the same labelling, `basis`, `procedural`, QA and concept
  metadata.

`generate_logo` includes `basis` in every concept header and summary entry so a direct call with no
meaning still exposes `neutral`; however `explore_brand` itself always produces generated marks (brain
match, explicit controls, or the procedural fallback), never a rejection that demands a pre-made
recipe.

Tests cover concept/mood/custom-recipe directions, explicit controls, uncurated directions
synthesised by the procedural fallback, mood-only meaning prose that must not trigger literal
concepts, per-direction overrides, deterministic repeat, summary output, QA output and
schema/validation errors.

## 4. Plugin, skill and command

The bundled skill (`integrations/opencode/skills/sigilgen-logo-design/SKILL.md` and
`apps/opencode-plugin/src/skill.ts`) and the `logo-designer` agent now require:

1. **Understand the brand before designing.** Ask for missing meaning/industry/audience or present
   2–6 labelled, grounded meaning hypotheses (actual meaning, etymology, homophone, positioning).
   Never present an invented motif as fact or a bare-name neutral lettermark set as branding.
2. **Translate meaning into algorithmic direction controls.** Use `list_options` to inspect engines,
   modes, palettes and fonts, then choose keywords/brief and optional engine/palette/font/preferences
   (e.g. sharp → prism/symbol, flowing → waves/meridian, connection → lattice/interlock). Use
   `explore_brand` for multi-hypothesis sets; `generate_logo` for one confirmed direction.
   `submit_concept_recipe` is optional, only when a literal custom pictogram is essential.
3. **Validate every concept before showing it.** Render a PNG preview (`import_logo` or
   `render_scene` with light/dark and multi-size sheets), run `critique_scene`, `lint_scene` and
   `measure_scene`, and visually inspect for container/ring collisions, clipping, overlaps and
   legibility. Defective concepts are rejected and regenerated, never shown.

`/sigilgen` and the agent instructions carry the same meaning-first, algorithmic-generation contract.

## 5. Studio directions workspace

`apps/web` exposes the same layer in the Generate workspace:

- **`DirectionsPanel`** drafts up to 12 directions (`title` + `meaning`) and persists them with an
  Explore switch. Only complete rows reach the generator; incomplete drafts stay visible and are left
  out. `completeDirections()` trims values and deterministically repairs invalid or duplicate ids.
- **`generateDirections()`** merges the shared studio controls (keywords, brief, engine, palette, font,
  icon, preferences and variation count) with each draft. A draft can override the engine, palette,
  font, icon and variation count independently. On reload the store drops unknown resource IDs,
  invalid engines and counts outside 1–6. The generator uses the shared size, background and seed, calls
  `generateBrandDirections`, and flattens concepts with their direction context (`title`, `meaning`,
  `basis`, `procedural`, per-concept QA report).
- **Concept strip and inspector** caption each direction concept with its direction title; the
  inspector shows the grounding `Basis` for every concept and a Direction section with the hypothesis,
  QA pass/fail, coverage, balance, issues and the procedural-fallback note.
- **Direction-scoped keys** (`conceptKey`, `directionId:seed`) keep edits and React rows independent:
  the generator seed fingerprint hashes the request and index but not the direction, so two
  directions sharing keywords can report the same fingerprint.
- **Desktop open** shares the studio's validated route: File → Open Scene… (`Cmd/Ctrl+O`) and the
  File section's Open button both parse through `openSceneDocument`/`parseSceneFile`, switch to the
  draw workspace and update the recent list. The main process bounds the read and checks the same
  scene shape before handing the text across IPC; a cancelled dialog is not an error, and a refused
  file lands as a message in the draw workspace's File section.

## 6. Tests and documentation

- `tests/directions.test.ts`: `LogoResult.basis` values, concept/mood/explicit-control/procedural
  directions, uncurated directions with no pre-made recipe, per-direction overrides, deterministic
  output and validation errors.
- `apps/web/tests/directions.test.ts` and `directionsPanel.test.tsx`: draft completion, shared
  controls, prose exclusion, flattened context keys, QA, persistence/sanitising, the panel controls
  and the workspace/inspector integration.
- `apps/web/tests/desktop.test.tsx`, `desktop-commands.test.tsx` and `scenePanel.test.tsx`: native
  open parsing/refusals, menu routing, recent-list updates and the shared Open button.
- `apps/mcp/tests/mcp.test.ts`: `explore_brand` tool listing/handshake, labelled SVG and summary
  outputs, deterministic repeat, algorithmic synthesis without recipes, cached recipe use and schema
  errors; `generate_logo` exposes `basis`.
- `apps/opencode-plugin/tests/plugin.test.ts`: SKILL.md stays byte-identical to the registered skill
  content and the meaning-first contract is present.
- `tests/recipe-hybrid.test.ts`: geometric containment of hybrid marks (the earlier ring/icon
  collision regression).
- `README.md`, `apps/mcp/README.md`, `apps/opencode-plugin/README.md`,
  `integrations/opencode/README.md`, `AGENTS.md` and `CHANGELOG.md` document the same contract.
