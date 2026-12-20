# Sigilgen — AI Agent Guidelines

> This file is the **single source of truth** for AI coding agents working on this repository.
> Every tool-specific file (`CLAUDE.md`, `.cursorrules`, `.windsurfrules`,
> `.github/copilot-instructions.md`) is a symlink to this file. Never edit those; edit this.

## What Sigilgen Is

A deterministic, offline, flat-geometric SVG logo generator. Input is a brand name plus keywords;
output is 1–6 SVG concepts. Identical input always yields byte-identical output. All design
decisions come from a curated JSON knowledge base ("the brain"), never from an AI model or a
network call.

## Build and Test Commands

| Task                       | Command                       |
| -------------------------- | ----------------------------- |
| Install dependencies       | `pnpm install`                |
| Create AI tool symlinks    | `pnpm run links`              |
| Build (ESM + CJS + d.ts)   | `pnpm build`                  |
| Test                       | `pnpm test`                   |
| Test in watch mode         | `pnpm run test:watch`         |
| Test with coverage         | `pnpm run test:coverage`      |
| List uncovered lines       | `pnpm run test:coverage:gaps` |
| Lint (auto-fix)            | `pnpm lint`                   |
| Lint (check only)          | `pnpm run lint:check`         |
| Format                     | `pnpm fmt`                    |
| Format check               | `pnpm run fmt:check`          |
| Typecheck                  | `pnpm run typecheck`          |
| Full CI gate               | `pnpm run check`              |
| Regenerate font brain data | `pnpm run build:brain`        |

`apps/web` is a **separate package** with its own `package.json`, lockfile and gate. The root
`pnpm run check` does not cover it.

| Task                        | Command                          |
| --------------------------- | -------------------------------- |
| Install studio dependencies | `pnpm --dir apps/web install`    |
| Studio test                 | `pnpm --dir apps/web test`       |
| Studio CI gate              | `pnpm --dir apps/web run check`  |
| Studio dev server           | `pnpm --dir apps/web dev` (5173) |

The studio imports `@sigilgen/*` from the library's **TypeScript source**, not its build output, so a
library change is a studio change with no rebuild in between. Keep its `vitest.config.ts` aliases in step
with `tsconfig.json` when a new entry point appears.

`apps/mcp` is the other separate package: a Model Context Protocol server, with its own `package.json`,
lockfile, gate and the same arrangement — the root `pnpm run check` does not cover it.

| Task                      | Command                         |
| ------------------------- | ------------------------------- |
| Install MCP dependencies  | `pnpm --dir apps/mcp install`   |
| MCP test                  | `pnpm --dir apps/mcp test`      |
| MCP CI gate               | `pnpm --dir apps/mcp run check` |
| Run the server over stdio | `pnpm --dir apps/mcp start`     |

Unlike the studio, the MCP server imports the **built** `sigilgen` package (`link:../..`), because it
is deployed next to the published library rather than inside the bundler. Build the root first
(`pnpm build`) after any library change; the package README says so once, here says it again because a
stale `dist/` is the one failure mode this arrangement has.

`apps/opencode-plugin` is the official OpenCode V2 server plugin package. It registers the
`sigilgen-logo-design` skill, `/sigilgen` command, `logo-designer` agent and local `sigilgen` MCP
server automatically. It has its own `package.json`, lockfile and gate, depends on `@opencode/plugin`
and links to `@sigilgen/mcp` (`link:../mcp`), and never calls a model or network. The copyable skill
and manual MCP-only OpenCode configuration live in `integrations/opencode/`.

| Task                         | Command                                     |
| ---------------------------- | ------------------------------------------- |
| Install OpenCode plugin deps | `pnpm --dir apps/opencode-plugin install`   |
| OpenCode plugin test         | `pnpm --dir apps/opencode-plugin test`      |
| OpenCode plugin CI gate      | `pnpm --dir apps/opencode-plugin run check` |
| Build plugin release zip     | `pnpm run release:opencode`                 |

`apps/desktop` is the third separate package: an Electron shell whose renderer **is** `apps/web`. Its
build points Vite at the studio's source, so the desktop app cannot drift from the browser app. It has
its own `package.json`, lockfile and gate, and the root gate does not cover it.

| Task                   | Command                             |
| ---------------------- | ----------------------------------- |
| Install desktop deps   | `pnpm --dir apps/desktop install`   |
| Desktop dev (Electron) | `pnpm --dir apps/desktop dev`       |
| Desktop CI gate        | `pnpm --dir apps/desktop run check` |
| Desktop installer      | `pnpm --dir apps/desktop run dist`  |

Electron downloads its binary in a postinstall step; on a network that cannot reach GitHub releases,
set `ELECTRON_MIRROR` as described in `apps/desktop/README.md`. Installers are unsigned unless a release
pipeline supplies certificates.

Never hand-edit `src/brain/fonts.json`. It is generated by `scripts/build-brain.mjs`. Never hand-edit
the `path` values in `src/brain/icons.json` either: they are generated by `scripts/build-icons.mjs` from
the mapping in that script. Keys, categories and tags are curated by hand and preserved by the generator.

`test:coverage:gaps` prints the uncovered line ranges per file. Use it to judge coverage: a low
percentage is only interesting when the uncovered lines are reachable behaviour. Reachable code with
no test is a defect; an unreachable defensive fallback is not. Prefer deleting dead code over testing
it.

## Commit and PR Conventions

Conventional Commits: `<type>(<scope>): <summary>`

- Types: `feat`, `fix`, `perf`, `docs`, `test`, `refactor`, `chore`, `ci`, `build`, `style`
- SemVer: `feat` → minor, `fix`/`perf` → patch, everything else → none
- Breaking changes: `feat(cli)!: ...` or a `BREAKING CHANGE:` footer. Either forces a major bump.
- Scope should name the area: `engines`, `resolver`, `brain`, `cli`, `serializer`.
- Summary in imperative mood, ≤ 72 characters, no trailing period.

## Architecture Summary

JSON Brain driven deterministic generation pipeline.

```text
LogoConfig
  → SeedResolver        hash(name, keywords, seed) → deterministic numeric stream
  → MoodResolver        keywords/brief + name words → MoodMatch (mood rules + notes)
  → EngineRouter        semantic concept match, mood weights + name length + name cue → engine id
  → Resolvers           FontResolver / PaletteResolver / IconResolver → Brain resources
  → Engine              SVGElement[] (pure geometry, no I/O)
  → SVGSerializer       SVGElement[] → flat SVG string
  → LogoResult
```

Optional MCP-native concept synthesis is an opt-in outer layer: the MCP client's own model authors a
`SymbolRecipe`, `submit_concept_recipe` in `apps/mcp` validates/QA-checks/previews it, and accepted
recipes are cached as validated data; `src/synthesis.ts` holds the pure helpers. Cached recipes enter
the generator only through `extraRecipes`, which is validated in `normaliseConfig`, so Sigilgen itself
never calls a model or the network and stays zero-dependency and byte-deterministic.

Brand-meaning exploration is the algorithmic outer layer: `LogoResult.basis` reports whether a
concept matched a `concept`, a non-neutral `mood`, was generated from explicit `direction` controls
or a procedural fallback, or fell back to `neutral` on a direct generator call. `src/directions.ts`
(`generateBrandDirections`) passes the direction meaning as mood-only keywords (`moodKeywords`, kept
out of concept matching so prose words cannot trigger unrelated pictograms), preserves brain matches,
honours explicit engine/palette/font/preferences controls, and otherwise deterministically selects a
procedural engine fallback (`DIRECTION_FALLBACK_ENGINES`) so every direction yields newly generated
geometry without a pre-authored recipe for each logo. The MCP `explore_brand` tool wraps it with
deterministic QA; `submit_concept_recipe` remains optional for literal pictograms. Brand names are
never hardcoded in the API, MCP or plugin; the client model supplies meaning and controls. See
[docs/design/006-brand-directions.md](docs/design/006-brand-directions.md).

A **scene** is a separate document, not a tenth engine. It bypasses the router and the brain's mood
rules, and goes straight from `LogoScene` to the same `SVGElement` and serializer boundary:

```text
LogoScene
  → normaliseScene      validate, assign ids, default, clamp
  → sceneToSvgElements  flat shapes, text compiled from font outlines, pictograms from the brain
  → serialiseDocument   same allow-list and escaping as the generator
  → SVG string
```

### Hard Constraints

These are the invariants the test suite enforces. Breaking one is a bug, not a trade-off.

1. **Zero runtime dependencies in the root package.** `dependencies` is `{}`. `sharp` is the only
   optional package and only the PNG path may import it, via dynamic `import()`. The app packages
   (`apps/web`, `apps/mcp`, `apps/desktop`) carry their own dependencies — React and motion, the MCP SDK
   and `zod`, Electron — because they are deployed surfaces, not the library. Nothing here may leak
   into `src/`. `@mdi/js` is a devDependency used only by `scripts/build-icons.mjs`; its path data is
   committed as `src/brain/icons.json`.
2. **Byte-identical output.** Same input ⇒ same bytes. Banned: `Date.now()`, `Math.random()`,
   `crypto.randomUUID`, locale-sensitive comparisons (`toLocaleUpperCase`, `localeCompare`), and any
   reliance on `Object`/`Set`/`Map` iteration order for numeric choices.
3. **Flat SVG only.** Emitted SVG contains no `<linearGradient>`, `<radialGradient>`, `<filter>`,
   `<mask>`, `<clipPath>`, `<pattern>`, `<image>`, `<foreignObject>` or `<script>`, and no `on*`
   event attributes.
4. **Font paths come from the JSON brain.** Never parse a font file at runtime. `fontkit` runs at build
   time only (`scripts/glyph-source.mjs`), against the OFL fonts vendored in `assets/fonts/`; nothing in
   `src/` reads a font, and no `measureText` or canvas is used anywhere. Runtime dependencies stay empty —
   `fontkit` is a devDependency and its output is committed as `src/brain/fonts.json`. The curated 3-weight
   Noto Sans SC subset (`src/brain/cjk-regular.json`, `cjk-medium.json`, `cjk-bold.json` plus
   `cjk-characters.json`) lives in three separate lazy chunks imported by `loadCjkFont(id)`/`loadCjkFonts()`;
   `tsup.config.ts` sets `splitting: true` so each weight stays its own lazy chunk, and the small character
   index lets text normalisation filter unsupported Han without importing outlines.
5. **Untrusted input is escaped or rejected.** Brand names and keywords are attacker-controlled.
   See the escaping contract in `src/serializer.ts`.
6. **No import cycles.** `import/no-cycle` is an error. Engines never import the router; the router
   imports engines. Engines never import resolvers — they receive resolved resources as arguments.
7. **Winding is part of the output contract.** With no `mask` and no `clipPath`, the only way a hole is
   cut is a sub-path wound against its parent. Two overlapping shapes that wind alike merge; two that
   wind against each other erase one another under `fill-rule: nonzero`. **Every primitive must pin its
   winding** rather than inherit it from the order the caller happened to ask for — `arcBandPath`,
   `ringPath`, and the glyph compiler's bands and apex wedges all do. A winding bug is invisible to a
   bounding box, because the geometry _around_ the hole is correct; it shows only as a seam, a gap or a
   notch. Test orientation by signed area, and test overlap by sampling the overlap itself.
8. **A mark is centred on its measured ink.** Not on the layout box, and not on the construction that
   built it. All three differ, and only the first is what a reader sees. Centring on the box leaves a
   bearing's width of slack on one side; centring on the construction leaves an orbit whose satellites
   happen to fall one way pushed off to one side.
9. **A hybrid ring encloses measured ink, not a nominal box.** In the recipe engine's `hybrid`
   presentation the ring is sized from the lockup box, while the mark (icon or recipe variant) must be
   scaled to its real radial ink reach (including stroke) and fitted inside the ring's inner circle with
   8% clear space. `tests/recipe-hybrid.test.ts` checks every icon-backed concept and recipe variant
   across seeds, palettes and mark-only/wordmark lockups; path-count assertions alone are not enough.
10. **Meaning precedes logos; generate algorithmically instead of pre-making each logo.** `LogoResult.basis`
    must distinguish `concept`, `mood`, `direction` and `neutral`; `generateBrandDirections` and MCP
    `explore_brand` must synthesise every direction through engines (brain match, explicit controls, or
    a deterministic procedural fallback) with QA, never require a hand-authored `SymbolRecipe` per brand
    idea; the skill, agent and `/sigilgen` command require understanding/hypotheses and preview
    validation before showing a logo. Never hardcode a specific brand name in product code, schemas,
    plugin text or docs — tests use generic fixtures only.
11. **Lockup parts share one axis and one rhythm.** Marks with a name are laid out on measured ink: the
    mark's ink (recipe variant, pictogram or symbol) is centred on the canvas/ring axis, the wordmark
    ink is centred on that same axis, and the vertical gap between mark and name is constant for every
    variant, icon and seed. `recipe` variants are fitted and centred by their measured ink, never by
    their nominal 0..100 artboard; hybrid rings stay concentric with the mark inside. Wordmark,
    emblem, symbol, glyph and the recipe fallback follow the same contract, and
    `tests/lockup-alignment.test.ts` audits those lockups plus every engine's canvas centring. A
    monogram's glyph outlines are likewise checked against the container's real silhouette (not its
    bounding box) and scaled to stay inside it with clearance; `tests/monogram-containment.test.ts`
    covers every container and layout.

### Studio Layout Contract

These are enforced by `apps/web` tests, and they are about what a reader sees rather than style taste.

- **Both side panels share one width** (`PANEL_WIDTH`, 300px). Unequal widths shift the stage, the
  titlebar island and the sheet off the window's centre.
- **The narrow breakpoint is derived** from the panel widths plus `MIN_STAGE_WIDTH` (currently 1020px).
  Never type a breakpoint literal into a class; branch on `narrow` or use the exported constants.
- **Scrollbar gutters belong to scroll containers** (`.scroll-gutter`), never to `html`. A stable gutter
  on the document reserves about 10px on the right of the window even when nothing scrolls, which makes
  the side margins asymmetric.
- **Native controls follow the app theme, not the operating system.** `color-scheme` is declared per
  theme — `light` on `:root`, `dark` on `:root[data-theme='dark']` — never `light dark`. The latter hands
  the select popup, number spinners and scrollbars to the OS while the app's ink comes from `data-theme`,
  which paints light text on a white option list. Option rows are themed once in `tokens.css`; a
  component never styles its own `<option>`, so a select added later inherits the fix.
- **The desktop shell adds a 38px strip above this layout** on Windows and macOS; it must not change the
  studio's internal widths or breakpoint.

### Studio Editing Contract

- **Snapping is measured in screen pixels.** Six of them, so the gesture feels the same at every zoom.
  A drag captures the sheet's left/centre/right and top/middle/bottom plus every other visible part's,
  and draws a guide only on the axis it captured.
- **The guide toggle is persisted.** It belongs beside the design, not with transient view state: a
  reader who turned it off did so deliberately.
- **A snap that changes nothing is not an edit.** The undo snapshot is taken when the part first moves,
  not when the pointer first moves.
- **Draw mode is a workspace, not a layout.** It swaps the panels and the stage content but keeps the
  same 300px panel widths, derived breakpoint, sheet, zoom, backdrops and alignment guides. A scene is a
  document (`src/scene.ts`), not a tenth engine; do not route it through the mood rules.
- **A drawing is a file.** The File section opens and saves the same `.scene.json` the MCP server's
  `render_scene` accepts, keeps the last five documents in local storage by title, and treats opening
  one as an undoable edit. The draft autosaves either way. Do not introduce a second studio-only
  document format: a file the studio writes must be one the MCP server can draw.
- **Save has one meaning.** The File section, `Cmd/Ctrl+S` and the desktop File menu all call
  `saveCurrentDocument`: the document in the draw workspace, the edited SVG in the generator. The
  recent list lives in the store, not in the panel, because all three routes update it. A cancelled
  dialog is not a save.
- **Open has one validated route.** The File section's Open button and the desktop File > Open menu
  share `openSceneDocument`/parse and switch to the draw workspace with the same recent-list update;
  the store holds the last scene-file error so both routes can show it. Do not add a second desktop
  file reader that skips the shape check.
- **Brand directions are hypotheses, not assets.** The Directions panel sends only complete rows
  (title and meaning) to `generateBrandDirections`, applies the shared studio controls to every
  direction, persists the drafts and the explore switch like the design, and shows each concept's
  `basis` and QA in the inspector. Concept edits are keyed by `directionId:seed` because two
  directions can share the generator's seed fingerprint; never key them by raw seed alone.

### Determinism Rules

- Every random-looking decision must come from a `SeedResolver` stream.
- When picking from a keyed object, sort keys first, then choose by index.
- Format numbers through `src/format.ts` (`fmt`) so output is stable across platforms.
- Node's `Number.prototype.toFixed` is deterministic; `String(0.1 + 0.2)` style output is not
  acceptable inside a path string.

## New Code Placement Rules

| Change type             | Directory                     |
| ----------------------- | ----------------------------- |
| New rendering engine    | `src/engines/`                |
| Scene document/renderer | `src/scene.ts`                |
| New decision resolver   | `src/resolvers/`              |
| New brain data          | `src/brain/`                  |
| Semantic concept index  | `src/concepts.ts`             |
| Core pipeline stage     | `src/`                        |
| New test                | `tests/`                      |
| Studio component        | `apps/web/src/`               |
| Studio test             | `apps/web/tests/`             |
| MCP server code         | `apps/mcp/src/`               |
| MCP server test         | `apps/mcp/tests/`             |
| OpenCode plugin code    | `apps/opencode-plugin/src/`   |
| OpenCode plugin test    | `apps/opencode-plugin/tests/` |
| OpenCode skill/config   | `integrations/opencode/`      |
| Desktop main/preload    | `apps/desktop/src/`           |
| Desktop test            | `apps/desktop/tests/`         |
| Build-time tooling      | `scripts/`                    |
| Vendored font           | `assets/fonts/`               |

## Testing Rules

- Location: `tests/` for the library, `apps/web/tests/` for the studio, `apps/desktop/tests/` for the
  shell, `apps/mcp/tests/` for the MCP server and `apps/opencode-plugin/tests/` for the OpenCode plugin
- Naming: `<module-name>.test.ts` (mirrors the module under test); `.test.tsx` where JSX is involved
- Framework: Vitest 3 in every package with a test suite — a second runner version is a trapdoor
- The library suite runs in `node`; the studio suite runs in `jsdom` and covers persistence, clipboard
  and locale, which are unreachable from the library's environment; the desktop, MCP and OpenCode
  plugin suites run in `node` and cover the pure geometry, validation, cache and transform rules
- Use `vi.fn()` for spies, `vi.mock()` only when a real mock would be brittle

Required test coverage:

| Test kind        | What it asserts                                             | Required |
| ---------------- | ----------------------------------------------------------- | -------- |
| Determinism      | Identical inputs produce byte-identical SVG                 | yes      |
| Seed stream      | Identical inputs produce identical float sequences          | yes      |
| Engine routing   | Short names favour monogram/lettermark                      | yes      |
| SVG validity     | Output parses as XML                                        | yes      |
| Flatness         | No gradient/filter/mask/script/handler output               | yes      |
| Escaping         | Quotes, `<`, `&`, `url(` cannot escape attributes           | yes      |
| Glyph data       | Every referenced glyph has valid path data                  | yes      |
| Brain integrity  | Every mood references existing palette/font/icon ids        | yes      |
| Input validation | Clamping and rejection of bad configs                       | yes      |
| Brand directions | Algorithmic directions pass (brain, controls, fallback), QA | yes      |
| Scene rendering  | Same scene → same SVG; flat, safe, palette roles            | yes      |
| Scene editing    | Add/move/reorder/delete survive undo and reload             | yes      |

## Documentation Sync Points

| If you change                  | You must update                                                                |
| ------------------------------ | ------------------------------------------------------------------------------ |
| Engine logic or engine list    | `docs/design/001-logo-engine-architecture.md`                                  |
| Public API                     | JSDoc in `src/` **and** the API section of `README.md`                         |
| CLI flags                      | the CLI table in `README.md`                                                   |
| Brain schema                   | `docs/design/` and the types in `src/types.ts`                                 |
| Scene schema or renderer       | `docs/design/004-scene-document.md` and the scene types                        |
| Icon set or its licence        | `src/brain/icons.README.md`, `CHANGELOG.md`, `README.md`                       |
| Architecture decisions         | a new ADR in `docs/architecture/decisions/`                                    |
| Dependencies or toolchain      | this file                                                                      |
| Studio behaviour or tooling    | `apps/web/README.md` and this file                                             |
| Desktop behaviour or tooling   | `apps/desktop/README.md` and this file                                         |
| MCP tools or resources         | `apps/mcp/README.md` and the MCP section of `README.md`                        |
| OpenCode plugin/skill          | `apps/opencode-plugin/README.md`, `integrations/opencode/README.md` and README |
| AI synthesis or recipe cache   | `docs/design/005-concept-synthesis.md` and MCP README                          |
| Recipe cache or `extraRecipes` | `docs/design/002-brain-schema.md` and README API section                       |
| Rendering output               | `pnpm run docs:images`, which redraws the README art and animated demo         |
| Social preview / brand card    | `pnpm run docs:social`, which redraws `docs/images/social-preview.{svg,png}`   |
| Roadmap or good first issues   | `ROADMAP.md`, the GitHub milestone and the issue bodies in this repository     |

## Generated Files

| Path                                                                                     | Built by                                                   | Verified by                  |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------- |
| `src/brain/fonts.json`                                                                   | `pnpm run build:brain`                                     | `pnpm run check:brain`       |
| `src/brain/cjk-regular.json`, `cjk-medium.json`, `cjk-bold.json` + `cjk-characters.json` | `pnpm run build:brain` (from `assets/fonts/noto-sans-sc/`) | `pnpm run check:brain`       |
| `src/brain/icons.json`                                                                   | `pnpm run build:icons`                                     | `pnpm run check:icons`       |
| `scripts/determinism.manifest.json`                                                      | `node scripts/check-determinism.mjs --update`              | `pnpm run check:determinism` |
| `docs/images/concepts.svg`, `engines.svg`, `demo.svg`                                    | `pnpm run docs:images`                                     | review the diff              |
| `docs/images/social-preview.svg`, `social-preview.png`                                   | `pnpm run docs:social`                                     | review the image             |
| `dist/`                                                                                  | `pnpm run build`                                           | `pnpm run check`             |
| `apps/desktop/build/icon.*`                                                              | `pnpm --dir apps/desktop run icons`                        | review the diff              |
| `apps/desktop/release/`                                                                  | `pnpm --dir apps/desktop run dist`                         | install and launch it        |

`docs/images/studio-v.jpg` is the exception: it is a photograph of a user interface, so no script can
produce it. Re-take it by hand when the app changes visibly. The desktop app's screenshot is the same
kind of artefact.

## Code Style

oxc-standard (oxlint + oxfmt), Standard Style:

- No semicolons, single quotes, 2-space indent, 100-column width, `arrowParens: avoid`
- `interface` over `type` for object shapes (`typescript/consistent-type-definitions`)
- `Array<T>` over `T[]` (`typescript/array-type`)
- `import type` for type-only imports (`typescript/consistent-type-imports`)
- No `any` anywhere (`typescript/no-explicit-any` is an error)
- JSDoc on every exported symbol
- `tsconfig` runs `strict` plus `noUncheckedIndexedAccess`, `noUnusedLocals`,
  `noUnusedParameters`. Treat `undefined` from index access as real.

## Definition of Done

A change is done when all of the following hold:

- `pnpm run check` passes locally.
- New behaviour has a test; changed behaviour has an updated test.
- Geometry/layout changes include a containment or collision check (not just a path count), and every
  logo shown to a user has first been rendered, visually inspected and QA-checked per the OpenCode
  skill workflow.
- Determinism, flatness and escaping tests still pass untouched.
- Public API or CLI changes are reflected in `README.md` and JSDoc.
- Commits follow Conventional Commits; the PR description states _why_, not just _what_.
