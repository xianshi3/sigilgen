<p align="center">
  <img src="docs/images/demo.svg" alt="Sigilgen animated demo: one brand name rendered by all fifteen deterministic engines" width="100%">
</p>

<p align="center">
  <strong>Give Sigilgen a name and a few keywords, and get deterministic, flat-geometric SVG logos — the same bytes every time, offline, with zero runtime dependencies.</strong>
</p>

<p align="center">
  <a href="https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1"><img src="https://img.shields.io/badge/Download-Windows%20x64-1d1a16?style=for-the-badge&logo=windows&logoColor=white" alt="Download Sigilgen Desktop for Windows"></a>
  <a href="https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1"><img src="https://img.shields.io/badge/Download-macOS%20x64%20%7C%20arm64-1d1a16?style=for-the-badge&logo=apple&logoColor=white" alt="Download Sigilgen Desktop for macOS"></a>
  <a href="https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1"><img src="https://img.shields.io/badge/Download-Linux%20x64-1d1a16?style=for-the-badge&logo=linux&logoColor=white" alt="Download Sigilgen Desktop for Linux"></a>
  <a href="https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1"><img src="https://img.shields.io/badge/Download-OpenCode%20Plugin-1d1a16?style=for-the-badge" alt="Download Sigilgen for OpenCode"></a>
</p>

<p align="center">
  <sub>Desktop 0.1.1 · Windows x64 · macOS Intel &amp; Apple silicon · Linux x64 · OpenCode Plugin 0.1.0 (cross-platform) — or run the CLI, Studio or MCP server below.</sub>
</p>

<p align="center">
  <a href="https://github.com/xianshi3/sigilgen/actions/workflows/ci.yml"><img src="https://github.com/xianshi3/sigilgen/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1d1a16?style=flat-square" alt="MIT licence"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-22.12%2B-1d1a16?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 22.12 or newer"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/runtime_deps-0-1d1a16?style=flat-square" alt="Zero runtime dependencies"></a>
  <a href="tsconfig.json"><img src="https://img.shields.io/badge/typescript-strict-1d1a16?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript strict"></a>
  <a href="https://github.com/xianshi3/sigilgen/labels/good%20first%20issue"><img src="https://img.shields.io/badge/PRs-welcome-1d1a16?style=flat-square&logo=github&logoColor=white" alt="Good first issues"></a>
</p>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="#studio"><b>Studio</b></a> ·
  <a href="#desktop-app"><b>Desktop</b></a> ·
  <a href="#cli"><b>CLI</b></a> ·
  <a href="#mcp-server"><b>MCP</b></a> ·
  <a href="#opencode"><b>OpenCode</b></a> ·
  <a href="#api"><b>API</b></a> ·
  <a href="ROADMAP.md"><b>Roadmap</b></a> ·
  <a href="https://github.com/xianshi3/sigilgen/labels/good%20first%20issue"><b>Good first issues</b></a> ·
  <a href="docs/README.md"><b>Docs</b></a>
</p>

## Why Sigilgen

Most logo generators are a diffusion model behind an API: you get one image, you cannot ask for it
again, and you cannot ask why. Sigilgen takes the opposite position. Every decision — the mood, the
engine, the palette, the typeface, the container — comes from a curated table the project ships, and
every one of them is reported back to you in words.

<table>
  <tr>
    <td width="33%" valign="top"><strong>Reproducible</strong><br>The same input gives the same bytes on any machine, any Node version, any working directory. CI asserts it against a recorded hash across Linux, macOS and Windows, on two Node versions.</td>
    <td width="33%" valign="top"><strong>Explainable</strong><br>A mark you dislike can be <em>diagnosed</em> rather than rerolled: the notes name the pool it drew from, the basis that grounded it and the reason it chose.</td>
    <td width="33%" valign="top"><strong>Editable</strong><br>Type ships as path data compiled at build time, not as a font file read at runtime, so a palette, a typeface or a letterform is a change to data.</td>
  </tr>
</table>

### At a glance

- **Fifteen engines.** `monogram`, `wordmark`, `lettermark`, `apparatus`, `construct`, `abstract`,
  `emblem`, `pictogram`, `badge`, `plate`, `halftone`, `scanline`, `glyph`, `symbol` and `recipe` —
  each a different structural reading of the same input, not a recolouring. Every engine draws flat
  geometry only and centres its mark on measured ink.
- **Meaning first, geometry algorithmically.** `generateBrandDirections` and MCP `explore_brand`
  turn explicit meaning or positioning hypotheses into labelled direction sets. Brain concepts and
  moods are preserved when they match; otherwise explicit controls or a deterministic procedural
  engine fallback synthesise fresh marks with QA — no per-brand recipe is required.
- **Curated brain and bilingual inputs.** 34 palettes, 15 Latin typefaces, 73 pictograms, 3 geometry
  recipes, 76 concepts and 35 mood rules live as JSON data. Letters `A–Z` and 512 curated Han
  characters are accepted, with Chinese keywords mapping into the mood vocabulary and a lazy
  per-weight Noto Sans SC subset.
- **A studio, not just a generator.** `apps/web` is a bilingual browser interface with live
  concept generation, brand directions, inspector QA, SVG/PNG/WebP/ICO exports, a brand-kit builder
  and a freeform Draw workspace; `apps/desktop` wraps the same source in an Electron client with
  native Open/Save dialogs and a themed caption strip.
- **MCP-native synthesis, cached as data.** The MCP client's own model can author a new
  flat-geometry recipe and submit it to `submit_concept_recipe`; the offline server validates it,
  runs scene QA, returns SVG/PNG previews for the host model to inspect, and caches the accepted
  recipe. Cached recipes join `generate_logo`, `explore_brand` and the CLI as ordinary
  deterministic brain recipes.
- **Official OpenCode plugin and skill.** `apps/opencode-plugin` registers the
  `sigilgen-logo-design` skill, `/sigilgen` command, `logo-designer` agent and local MCP server
  automatically; the model drives the workflow while Sigilgen stays offline.
- **Flat SVG only, zero runtime dependencies.** No gradients, filters, masks, clips, patterns,
  images, text or scripts. `sharp` is an optional dependency used only for raster exports. Nothing
  calls a model or the network at runtime.

## Quick start

Not yet on npm — install straight from the repository, where the `prepare` script builds the package
for you:

```bash
pnpm add github:xianshi3/sigilgen
# or
npm install github:xianshi3/sigilgen
```

Then run the CLI:

```bash
npx sigilgen --name "Acme" --keywords "tech, minimal"
```

Or clone, build and run in place (Node.js 22.12 or newer):

```bash
git clone https://github.com/xianshi3/sigilgen.git
cd sigilgen
pnpm install
pnpm build
node dist/cli.js --name "Acme" --keywords "tech, minimal"
```

```ts
import { generateLogo } from 'sigilgen'

const logo = generateLogo({ name: 'Acme', keywords: 'tech, minimal' })

logo.svg // '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" ...>'
logo.engine // 'glyph' | 'symbol' | 'recipe' | 'monogram' | 'wordmark' | 'lettermark' | 'apparatus' | 'construct' | 'abstract' | 'emblem' | 'pictogram' | 'badge' | 'plate' | 'halftone' | 'scanline'
logo.palette.id // 'graphite-signal'
logo.font.family // 'Orbit Grotesk'
logo.concept // matched semantic concept, e.g. { id: 'coffee', title: 'Coffee', iconKey: 'coffee-cup' }
logo.conceptNotes // why this palette, this typeface, this engine
```

The package has no runtime dependencies; `sharp` is optional and only needed for PNG/WebP/ICO output.

## Showcase

### Six concepts from one call

![Six concepts from one call](docs/images/concepts.svg)

<sub>Unedited output of `generateLogos({ name: 'Lumen', keywords: 'light, studio', variations: 6 })`,
drawn by `scripts/build-docs-images.mjs`.</sub>

### Fifteen engines, one name

![Fifteen engines, one name](docs/images/engines.svg)

<sub>One name through each engine. Unedited output, drawn by `scripts/build-docs-images.mjs`.</sub>

## Studio

`apps/web` is a bilingual browser interface for the same generator: type a name, pick a concept, hold
the decisions you like still while the rest vary, and copy or download the SVG. The **Brand directions**
section lets you write meaning or positioning hypotheses and explores each as labelled algorithmic
concepts with their basis and QA in the inspector. It also has a **Draw** workspace: import the
generated mark as editable paths, add rectangles, ellipses, stars, rings, text and pictograms, move
them with alignment guides, and save the scene as JSON or SVG.

![The Sigilgen studio](docs/images/studio-v.jpg)

<sub>Captured from the running app. The generated diagrams on this page come from
`pnpm run docs:images`; the screenshots are photographs of the user interface.</sub>

![The Sigilgen draw workspace](docs/images/draw-v.jpg)

<sub>The Draw workspace: the generated mark imported as editable paths, a coffee-cup pictogram and a
wordmark placed on the scene, layers on the left and the element inspector on the right.</sub>

```bash
cd apps/web
pnpm install
pnpm dev        # http://localhost:5173
pnpm run check  # its own gate: lint, format, typecheck, tests, build
```

It imports the generator's source directly, so editing an engine in `src/` hot-reloads the app. It is a
separate package with its own gate — the root `pnpm run check` does not cover it. See
[apps/web/README.md](apps/web/README.md).

## Desktop app

`apps/desktop` is the desktop client: the same studio, wrapped in an Electron shell with native window
controls, a localized application menu, native Open/Save dialogs for scene documents and SVGs, a
clipboard that works outside a secure context, and window geometry that survives a restart. It runs on
Windows, macOS and Linux.

![The Sigilgen desktop client](docs/images/desktop-v.png)

<sub>Captured from the packaged Windows build. Like the studio image above, this is a photograph of the
user interface rather than generated art.</sub>

**Download:** [GitHub Releases](https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1)
has the Windows x64, macOS x64/arm64 and Linux x64 packages. The 0.1.1 install notes and checksums
policy are in [docs/releases/desktop-0.1.1.md](docs/releases/desktop-0.1.1.md).

```bash
pnpm install
pnpm --dir apps/web install
pnpm --dir apps/desktop install
pnpm --dir apps/desktop dev      # Electron + HMR
```

On Windows the native caption buttons sit on the custom strip, which keeps Snap Layouts and
double-click-to-maximize working; macOS keeps its traffic lights; Linux uses its ordinary window frame.
Packaging is `pnpm --dir apps/desktop run dist`, and builds are unsigned until a release pipeline
supplies certificates. See [apps/desktop/README.md](apps/desktop/README.md).

## CLI

```bash
sigilgen --name "Acme" --keywords "tech, minimal"
sigilgen --name "Ledgerly" --keywords fintech -N 4 --output ./out/
sigilgen --name "Ember" --keywords coffee --palette "#2B1B12,cream,rust"
sigilgen --name "Relay" --keywords "mesh networking" --json
sigilgen --name "Acme" --keywords owl --png --png-size 1024
```

### Options

| Flag                                     | Meaning                                                                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `-n`, `--name <brand>`                   | **Required** unless `--scene` or `--list-engines` is given. Brand name; letters A–Z and curated Han characters are used.                                                                   |
| `-k`, `--keywords <list>`                | Comma or space separated keywords, e.g. `"tech, minimal"`; Chinese keywords are mapped to the mood vocabulary.                                                                             |
| `-b`, `--brief <text>`                   | Free-text brief. Keywords are extracted from it too.                                                                                                                                       |
| `-e`, `--engine <id>`                    | Force an engine: `monogram`, `wordmark`, `lettermark`, `apparatus`, `construct`, `abstract`, `emblem`, `pictogram`, `badge`, `plate`, `halftone`, `scanline`, `glyph`, `symbol`, `recipe`. |
| `--list-engines`                         | Print engine IDs, one per line in canonical order, and exit. Generation options are ignored.                                                                                               |
| `-c`, `--palette <spec>`                 | A palette id, or a colour list. Colours may be hex or a name from the brain.                                                                                                               |
| `--font <id>`                            | Force a typeface id (including `noto-sans-sc-regular`, `noto-sans-sc-medium` or `noto-sans-sc-bold`).                                                                                      |
| `--icon <key>`                           | Force a pictogram key.                                                                                                                                                                     |
| `-s`, `--seed <number>`                  | Numeric seed mixed into the hash. Default `0`.                                                                                                                                             |
| `--size <number>`                        | Square canvas size, 16–4096. Default `512`.                                                                                                                                                |
| `-N`, `--variations <1-6>`               | Number of concepts. Default `3`.                                                                                                                                                           |
| `--background`                           | Emit an opaque background rectangle.                                                                                                                                                       |
| `-o`, `--output <path>`                  | Write files instead of stdout. Directories are created.                                                                                                                                    |
| `--json`                                 | Print a machine-readable summary instead of SVG.                                                                                                                                           |
| `--png`                                  | Also write a PNG. Requires the optional `sharp` dependency.                                                                                                                                |
| `--png-size <number>`                    | PNG and WebP edge length in pixels. Default `1024`.                                                                                                                                        |
| `--webp`                                 | Also write a WebP at `--png-size`. Requires `sharp`.                                                                                                                                       |
| `--ico`                                  | Also write a multi-size favicon `.ico` (default sizes 16, 32, 48, 64, or `--sizes`). Requires `sharp`.                                                                                     |
| `--sizes <list>`                         | Also write PNG icons at comma separated sizes, e.g. `16,32,48,180,512`. Requires `sharp`.                                                                                                  |
| `--preview-background <spec>`            | Raster background: `light`, `dark`, `both` (light/dark sheet), `transparent` or a colour.                                                                                                  |
| `--sheet`                                | Also write a multi-size comparison sheet using `--sizes` (or `16,32,48,64`). Requires `sharp`.                                                                                             |
| `--brand-kit`                            | With `--output`, write the full brand kit (light/dark logos, lockups, icons, `tokens.css`, `brand-kit.json`) instead of concept SVGs; with `--json` alone print its summary.               |
| `--raster`                               | With `--brand-kit`, also write favicon PNGs, `favicon.ico`, `apple-touch-icon.png`, a maskable PNG and WebP asset previews. Requires `sharp`.                                              |
| `--scene <file>`                         | Render a `.scene.json` document instead of generating a brand logo. Repeat to batch several scenes.                                                                                        |
| `--trim`, `--padding <n>`, `--bleed <n>` | Scene export viewBox controls: crop to ink, add margin, add bleed (background fills it).                                                                                                   |
| `--measure`                              | With `--scene`, print painted ink bounds and per-text metrics as JSON.                                                                                                                     |
| `--lint`                                 | With `--scene`, print geometry/tidiness issues and field paths as JSON.                                                                                                                    |
| `--critique`                             | With `--scene`, print coverage, balance, lint and design notes as JSON.                                                                                                                    |
| `-q`, `--quiet`                          | Suppress the summary line on stderr.                                                                                                                                                       |
| `-h`, `--help`                           | Show help.                                                                                                                                                                                 |
| `-v`, `--version`                        | Show the version.                                                                                                                                                                          |

### Exit codes

| Code | Meaning                                              |
| ---- | ---------------------------------------------------- |
| `0`  | Success                                              |
| `1`  | Output could not be written                          |
| `2`  | Invalid arguments, configuration or scene document   |
| `3`  | Raster output requested but `sharp` is not installed |

### JSON summary

```bash
sigilgen --name "Ledgerly" --keywords fintech -N 2 --json
```

The CLI also reads the optional synthesized-recipe cache (`SIGILGEN_RECIPE_CACHE`, default
`~/.sigilgen/recipes.json`) and passes it to the generator, so concepts created by the MCP server are
available to CLI runs without network access at render time.

```jsonc
{
  "name": "Ledgerly",
  "seed": 0,
  "size": 512,
  "count": 2,
  "logos": [
    {
      "engine": "lettermark",
      "concept": null,
      "seed": "a3f19c02d4e1",
      "palette": {
        "id": "blue-chip",
        "primary": "#1e40af",
        "secondary": "#1e3a8a",
        "accent": "#eff6ff",
        "highlight": "#60a5fa",
        "background": null,
      },
      "font": { "id": "baseline-humanist", "family": "Baseline Humanist", "weight": 600 },
      "icon": null,
      "basis": "mood",
      "conceptNotes": ["Mood \"fintech\" matched on fintech.", "…"],
      "svg": "<svg …>",
    },
  ],
}
```

## MCP server

`apps/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server, so any MCP client —
Claude Desktop, Cursor, VS Code, an agent framework — can generate logos without leaving the
conversation. It is an adapter over the same generator: no second brain, no second routing table, and
the same input still returns the same bytes.

Eleven tools: `generate_logo` (1–6 concepts, SVG or a JSON summary, optionally written to disk),
`explore_brand` (algorithmically synthesises labelled brand-meaning directions with a deterministic
procedural fallback and QA — no pre-authored recipe is required per logo), `import_logo` (run the
generator once and return the concept as an editable scene), `render_scene`
(draw an explicit scene, with trim/padding, `previewBackground` light/dark/both and `previewSizes`
multi-size sheets), `render_scenes` (batch up to 16 scenes), `measure_scene` (report the painted ink
bounds, detailed text metrics and the offset of the centre), `lint_scene` and `critique_scene`
(geometry, contrast, balance and design notes with field paths), `export_brand_kit` (light/dark,
lockup, mono, maskable icon, safe-area and token assets), `list_options` (engine ids, palettes,
fonts including CJK weights, pictograms, moods, symbol recipes, semantic concepts) and
`submit_concept_recipe` (validates and caches a recipe authored by the MCP client model, with
deterministic QA and SVG/PNG previews for client-side visual inspection). Seven
`sigilgen://options/*` resources mirror the catalogues, and `sigilgen://scene/schema` serves both the
human guide and the JSON Schema.

The server is deliberately not a model client: MCP hosts already have a model, so Sigilgen supplies
the schema, validation, QA, preview and local cache (`SIGILGEN_RECIPE_CACHE`, default
`~/.sigilgen/recipes.json`) and lets the client model author and revise drafts with `save: false`
before committing them with `save: true`. `generate_logo`, `import_logo`, `export_brand_kit`, the CLI
and the options resources read the cache automatically; there are no API keys and no network calls in
Sigilgen.

The drawing tools close the loop for a model: it can start from a curated concept, read the scene
JSON, measure the ink, lint and critique it, render it over light and dark surfaces, combine shapes
with booleans or groups, export a favicon ICO or icon sheet, and inspect the PNG before answering.
Scenes support non-square canvases, trim/padding, `strokeLinecap`, `strokeLinejoin`,
`strokeMiterlimit`, `dash` and `fillRule`, plus lowercase and curated Han text from the brain's
outlines. Nothing calls an image model; the output is still flat vector geometry, and the same scene
always returns the same bytes.

```jsonc
// claude_desktop_config.json — after `pnpm build` at the repository root
{
  "mcpServers": {
    "sigilgen": { "command": "node", "args": ["<repo>/apps/mcp/dist/index.js"] },
  },
}
```

See [apps/mcp/README.md](apps/mcp/README.md) for the tool schema, client configuration and the
package's own commands. The server keeps its dependencies — the official MCP SDK and `zod` — in that
package; the root library still has none.

## OpenCode

`apps/opencode-plugin` is the official OpenCode V2 plugin, and `integrations/opencode/` carries the
copyable skill and configuration examples. Download
`Sigilgen-OpenCode-Plugin-0.1.0.zip` from
[GitHub Releases](https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1) — one
cross-platform bundle for Windows, macOS and Linux with the compiled plugin, local MCP server,
library and Node dependencies — unzip it, then add the extracted folder to `opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/sigilgen-opencode-plugin-0.1.0"],
}
```

To build from a checkout instead, run `pnpm install`, `pnpm build`, `pnpm --dir apps/mcp install`,
`pnpm --dir apps/mcp run build`, `pnpm --dir apps/opencode-plugin install` and
`pnpm --dir apps/opencode-plugin run build`, then point `plugins` at
`/absolute/path/to/Sigilgen/apps/opencode-plugin`.

The plugin registers:

| Kind       | Id / name              | Purpose                                                              |
| ---------- | ---------------------- | -------------------------------------------------------------------- |
| Skill      | `sigilgen-logo-design` | Design/synthesis workflow: options, generation, QA, export.          |
| Command    | `/sigilgen`            | Injects the workflow prompt with the typed request into the session. |
| Agent      | `logo-designer`        | Primary agent focused on Sigilgen logo work.                         |
| MCP server | `sigilgen`             | Local `apps/mcp` server, skipped if already configured.              |

```text
/sigilgen 咖啡店 Coffee — warm, artisan, 拿铁色
```

OpenCode's configured model authors and revises logos; the Sigilgen MCP server validates recipes,
runs deterministic QA, returns previews and caches accepted results. No API key is needed and
Sigilgen never calls a model or network. See
[integrations/opencode/README.md](integrations/opencode/README.md) for plugin options, the manual
MCP + skill setup and troubleshooting; [apps/opencode-plugin/README.md](apps/opencode-plugin/README.md)
covers the package's commands and tests.

## API

### `generateLogo(config): LogoResult`

One concept. When `variations` is omitted or greater than one, only the first is returned.

```ts
import { generateLogo } from 'sigilgen'

const logo = generateLogo({
  name: 'Northwind Coffee',
  keywords: 'roastery, artisan, warm',
  brief: 'A small-batch roastery that wants to look established, not trendy',
  variations: 1,
})
```

### `generateLogos(config): LogoResult[]`

Between one and six concepts. Each is independently seeded from the concept index, so concept 2 is the
same whether you asked for two concepts or six.

```ts
import { generateLogos } from 'sigilgen'

for (const concept of generateLogos({ name: 'Vela', keywords: 'marine, travel', variations: 4 })) {
  console.log(concept.engine, concept.palette.id, concept.font.family, concept.basis)
  console.log(concept.conceptNotes.join('\n'))
}
```

Both functions accept `moodKeywords` (on `GenerateOptions`) for extra words that feed the mood
resolver only; they never participate in semantic concept matching.

### `generateBrandDirections(input): BrandDirectionResult[]`

Explore explicit brand meanings algorithmically rather than defaulting a bare name to lettermarks or
requiring a pre-authored recipe for every idea. Each direction carries a stable `id`, a `title`, a
required `meaning` (the actual word meaning, name origin or explicit positioning hypothesis) and
optional generator controls (`keywords`, `brief`, `engine`, `palette`, `font`, `icon`, `preferences`,
`variations`), sharing one brand `name`, `seed`, `size`, `background` and `extraRecipes`.

The `meaning` is passed as mood-only keywords (`GenerateOptions.moodKeywords`) so mood rules can
respond to its vocabulary without prose words triggering literal concept matches. Explicit keywords
and brief still participate in concept matching normally. When the brain matches a concept or mood,
that basis is preserved. Otherwise explicit design controls are honoured; if none were given, a
deterministic engine fallback (selected from the direction text by SHA-256) synthesises the mark with
the generator's procedural engines. Every result reports `basis` (`concept`, `mood` or `direction`),
`procedural`, `qaOk` and per-logo QA.

```ts
import { generateBrandDirections } from 'sigilgen'

const directions = generateBrandDirections({
  name: 'Northwind',
  directions: [
    {
      id: 'coffee',
      title: 'Coffee house',
      meaning: 'A warm neighbourhood coffee house',
      keywords: 'coffee, artisan',
      palette: 'ember-roast',
      variations: 2,
    },
    {
      id: 'sharp-modern',
      title: 'Sharp modern',
      meaning: 'A precise, angular studio identity',
      engine: 'symbol',
      palette: 'electric-signal',
      preferences: { mode: 'prism' },
    },
  ],
})
for (const direction of directions) {
  console.log(direction.direction.id, direction.basis, direction.procedural, direction.qaOk)
}
```

The procedural fallback engines are `abstract`, `symbol`, `emblem`, `badge`, `plate`, `construct`
and `monogram` (`DIRECTION_FALLBACK_ENGINES`). They generate fresh geometry from the brand name,
seed and engine grammar, so new directions do not need a hand-authored recipe. `LogoResult.basis`
exposes the same grounding state on `generateLogo`/`generateLogos` results (`concept`, `mood` or
`neutral`); `direction` is attached by `generateBrandDirections` when a direction controls or
synthesises the mark. The MCP `explore_brand` tool runs this API and rejects QA failures. See
[docs/design/006-brand-directions.md](docs/design/006-brand-directions.md).

### `renderScene(scene, options?): string`

Draw an explicit scene rather than asking the generator to choose one. A scene is a square or
rectangular canvas of ordered flat elements — rectangles (rounded or cut corners), circles, ellipses,
polygons (with holes), stars, rings, lines, polylines, arcs, sectors, dots, grids, boolean
operations, groups, paths, text runs and brain pictograms — with palette roles instead of hard-coded
colours where possible.

```ts
import { renderScene } from 'sigilgen'

const svg = renderScene({
  width: 640,
  height: 360,
  palette: 'ink-monolith',
  font: 'inter-bold',
  elements: [
    { type: 'ring', cx: 180, cy: 180, rx: 120, ry: 120, weight: 12, fill: 'accent' },
    {
      type: 'text',
      text: 'Northwind',
      x: 330,
      y: 180,
      size: 56,
      anchor: 'left',
      baseline: 'cap-top',
      textCase: 'preserve',
      fill: 'primary',
    },
  ],
})
```

`normaliseScene(input)` validates a document, assigns missing ids and clamps positions; `sceneFromLogo`
turns a generated concept into the same document; `sceneElementToSvg`, `sceneElementBounds`,
`sceneElementInkBounds`, `sceneElementWorldBounds` and `sceneElementTransform` expose one element at a
time (including nested groups) for an editor. Text is compiled from the brain's glyph outlines
(including 512 curated Chinese characters from Noto Sans SC after `await loadCjkFont(id)` /
`await loadCjkFonts()`), so a scene uses the same typefaces as the generator and never touches a font
file. `measureScene` returns ink bounds plus detailed text metrics; `lintScene` and
`critiqueScene` flag off-canvas shapes, contrast, tiny text and balance; `renderScene(scene, { trim,
padding, bleed })` crops the viewBox to visible ink, adds margin, or expands the canvas for full-bleed
artwork. The same scene always serialises to the same bytes, and
the flat-SVG contract still applies.

`buildBrandKit({ name, ... })` builds a deterministic kit of light/dark logos, horizontal/vertical
lockups, mono variants, icon mark, icon tile, apple-touch icon source, maskable icon, safe-area guide,
palette tokens, CSS variables and notes. `rasteriseBrandKit(kit, { sizes, ico, webp })` turns the kit's
icon assets into the matching browser-less icon set: favicon PNGs, `favicon.ico`, `apple-touch-icon.png`,
a maskable PNG and optional WebP previews. `buildBrandKit` is synchronous and I/O-free, accepts
`preferences`, and `rasteriseSizes`, `rasteriseIco`, `rasteriseWebp`, `encodeIco`, `contactSheet`,
`rasterisePreviewSheet` and `rasteriseSizeSheet` extend the optional `sharp` raster path.

The schema is documented in [docs/design/004-scene-document.md](docs/design/004-scene-document.md).

### Configuration

```ts
interface LogoConfig {
  name: string // required, max 64 characters, at least one A–Z or curated Han character
  keywords?: string // max 240 characters
  brief?: string // max 600 characters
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
  palette?: string // palette id, or "#2B1B12,cream,rust"
  font?: string // font id, e.g. "orbit-grotesk" or "noto-sans-sc-bold"
  icon?: string // icon key, e.g. "mountain-peak"
  seed?: number
  size?: number // 16–4096, default 512
  variations?: number // 1–6, default 3
  background?: boolean
  preferences?: {
    container?: 'circle' | 'squircle' | 'hexagon' | 'shield' | 'seal'
    layout?: string // monogram and wordmark layouts
    treatment?: 'plain' | 'badge' | 'rule' | 'tile' | 'underline'
    accent?: 'none' | 'rule' | 'dot' | 'corner-frame'
    frame?: 'shield' | 'hexagon' | 'circle' | 'banner'
    mode?:
      | 'orbit'
      | 'venn'
      | 'arcs'
      | 'burst'
      | 'waves'
      | 'lattice'
      | 'gridframe'
      | 'portal'
      | 'helix'
      | 'aperture'
      | 'prism'
      | 'scatter'
      | 'meridian'
      | 'chevrons'
      | 'stacked'
      // badge bezel modes
      | 'scale'
      | 'segmented'
      | 'reticle'
      // plate depth modes
      | 'solid'
      | 'ring'
      | 'lens'
      // symbol compositions
      | 'interlock'
      | 'orbit'
      | 'prism'
      | 'lens'
      // recipe presentation, or a variant id such as 'fox-sitting'
      | 'literal'
      | 'hybrid'
      | 'abstract'
  }
  extraRecipes?: readonly SymbolRecipe[] // cached synthesized recipes, validated before use
}
```

**`extraRecipes` loads cached model-authored concepts.** Passing validated recipes from a local cache lets them
match and render through the same `recipe` engine as built-in recipes; omitting the field keeps output
identical to the curated brain alone. `normaliseRecipeLibrary` validates the cache document, and the
MCP server plus CLI load it automatically from `SIGILGEN_RECIPE_CACHE` / `~/.sigilgen/recipes.json`.

**Out-of-range numbers clamp.** `--size 99999` still produces a logo, at 4096. Values that cannot be
repaired are rejected with a message that says what to do: an empty name, a name with no drawable
letters and no matching semantic concept, or an unknown engine.

**`preferences` holds a decision still.** Each engine draws its container, layout, accent and so on from
the seed, which is what makes a reroll produce genuinely different compositions — but it also means a
reader who liked the hexagon in concept two has no way to ask for the hexagon again. Pinning a
dimension keeps it fixed across every concept while everything else keeps varying. A value the engine
does not offer is ignored rather than rejected: a preference is a hint about taste, and a hint must not
be able to fail a render. Omitting `preferences` produces byte-identical output to a version of the
library that had no such field.

### `rasterise(result, options): Promise<RasterResult>`

Optional PNG output. Loads `sharp` dynamically, so SVG users never pay for it.

```ts
import { generateLogo, rasterise, hasRasterSupport } from 'sigilgen'

if (await hasRasterSupport()) {
  const { data, size } = await rasterise(generateLogo({ name: 'Acme' }), { size: 1024 })
  await writeFile('acme.png', data)
}
```

Throws `RasterSupportError` with an actionable message when `sharp` is absent.

### Lower-level modules

Also exported, for building your own pipeline:

| Export                                                                                                                                                                             | Purpose                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `SeedResolver`                                                                                                                                                                     | The reproducible numeric stream                                 |
| `MoodResolver`                                                                                                                                                                     | Keywords, brief and brand-name words to a design direction      |
| `route`, `engineWeights`, `ENGINES`                                                                                                                                                | Engine selection                                                |
| `RECIPES`, `CONCEPTS`, `ICON_CONCEPTS`, `findRecipe`, `findConcept`, `findRecipeCue`, `findConceptCue`, `searchConcepts`, `pickRecipeVariant`, `drawRecipeVariant`, `RECIPE_MODES` | Semantic concepts, search and recipe geometry                   |
| `SynthesisError`, `normaliseRecipeCandidate`, `normaliseRecipeLibrary`, `parseRecipeCandidateResponse`, `recipeVariantScene`, `renderRecipePreviewSvg`, `reviewRecipeCandidate`    | MCP-authored recipe validation, scene QA and preview            |
| `generateBrandDirections`, `DIRECTION_FALLBACK_ENGINES`, `BrandDirection`, `BrandDirectionResult`, `BrandDirectionsInput`, `DirectionLogoQa`                                       | Algorithmic direction sets, procedural fallback and per-logo QA |
| `resolvePalette`, `resolveFont`, `resolveIcon`                                                                                                                                     | Resource selection                                              |
| `serialiseDocument`                                                                                                                                                                | The serializer, including its safety checks                     |
| `BRAIN`, `PALETTES`, `FONTS`, `ICONS`, `MOODS`, `RECIPES`, `CONCEPTS`                                                                                                              | The curated data                                                |
| `CJK_FONT_IDS`, `CJK_FONT_INFO`, `loadCjkFont`, `loadCjkFonts`, `allFonts`                                                                                                         | Curated Chinese outlines, loaded per weight                     |
| `sha256`, `fmt`, `parsePath`, `transformPath`                                                                                                                                      | Primitives                                                      |
| `measureText`, `measureTextInk`, `textPath`, `placeTextInk`, `mergeFonts`                                                                                                          | Setting, measuring and drawing runs                             |
| `textInk`, `normaliseBrandLetters`, `normaliseText`, `pairKerning`, `hasCjk`                                                                                                       | Ink and text normalisation                                      |
| `buildBrandKit`, `brandKitTokenMap`, `rasteriseBrandKit`                                                                                                                           | Deterministic light/dark/lockup/icon kit and raster icons       |
| `measureScene`, `lintScene`, `critiqueScene`, `renderScene`, `sceneElementInkBounds`                                                                                               | Scene render and QA                                             |
| `booleanPolygons`, `polygonsPath`, `dotsPath`, `gridPath`, `sectorPath`, `cutRectPath`                                                                                             | Construction geometry                                           |
| `rasteriseSizes`, `rasteriseIco`, `rasteriseWebp`, `encodeIco`, `contactSheet`, `rasteriseSizeSheet`                                                                               | Optional raster exports                                         |
| `sceneElementWorldBounds`, `SCENE_JSON_SCHEMA`, `SCENE_GUIDE`                                                                                                                      | Nested selection bounds and the single-source scene schema      |

#### `textInk(font, letters, scale, tracking?): TextInk`

The ink a run will draw, measured rather than assumed: `{ offsetX, offsetY, width, height }` relative
to the run's origin and cap top. `measureText` answers a different question — how wide the advance boxes
are — and the two differ by the outer side bearings, and in height by however far the tallest letter
falls short of the cap line. Anything that _composes around_ a run needs this rather than
`measureText`; `fitText` returns it as `FittedText.ink`, and the engines centre on it.

## How a logo is decided

The pipeline is a pure function, and every stage says what it did.

1. **Normalise.** The name is validated, letters and words are extracted, numbers are clamped. Word
   splitting distinguishes the name's own words from keywords, so `Ledgerly` with a `fintech` brief
   produces an `L` monogram rather than an accidental `LF`.
2. **Match a mood.** Keywords, the brief and the name's own words are matched against 35 mood rules by
   prefix; name words count at 0.65 of a keyword, so explicit direction still wins. `sustainable
outdoor` selects the `nature` mood, and `Northwind Coffee` reaches `coffee` without a keyword. The
   mood's pools narrow the choice to a handful of palettes, typefaces and pictograms; a name that
   literally says `rocket` or `coffee` also selects that pictogram.
3. **Match a semantic concept.** The name, keywords and brief are scanned for curated concept ids
   and aliases: 73 icon-backed concepts from the local vector library plus the geometry recipes
   (`fox`, `cat`, `whale`). English synonyms and Chinese aliases (such as `咖啡`/`coffee`,
   `火箭`/`rocket`, `狐狸`/`fox`) all resolve deterministically, with the brand name outranking a
   keyword and exact matches outranking prefixes. A match routes straight to the `recipe` engine,
   selects that concept's palette pool, and draws either the recipe geometry or the concept's
   pictogram; `variations` rotate recipe variants and cycle literal/hybrid/abstract icon lockups. A
   Han-only name matching any concept is accepted even when its characters sit outside the curated
   font subset, and is drawn as a symbol without type.
4. **Route to an engine.** Without a recipe match, mood weights are adjusted for the shape of the
   name. Three letters or fewer strongly favours a monogram; more than twelve favours a lettermark.
5. **Resolve resources.** Letter marks drop serif and display faces, because a slab serif has no
   personality at 24px. The pictogram is selected or, for the typographic engines, skipped.
6. **Draw.** The engine returns geometry only. No I/O, no randomness beyond the supplied stream.
7. **Serialise.** Markup is produced in exactly one place, and that place allow-lists everything.

### Example concept notes

```text
Mood "fintech" matched on fintech.
Palette pool: ledger-green, blue-chip, ink-monolith, cobalt-forge.
Typeface pool: classic-serif, baseline-humanist, orbit-grotesk, slab-serif.
Engine "lettermark": 8-letter name favours a wordmark; mood "fintech" weights it 2.5.
Typeface "Baseline Humanist" (humanist-sans, weight 600, mood pool): letterforms must survive at icon size.
Palette "blue-chip" (mood) with background transparent.
Pictogram: none, because this engine is typographic by definition.
Lettermark in 2 letters with a rule accent; tracking tightened to -23 units.
```

## Guarantees

**Byte-identical output.** Identical input produces identical bytes. This is enforced by tests that
compare repeated runs, interleaved runs, and runs at different times. It is why the codebase contains
no `Math.random`, no `Date.now`, and no reliance on object iteration order for numeric choices: every
such decision reads from a SHA-256 stream instead.

**Zero runtime dependencies.** There is no `dependencies` section. `sharp` is the single
`optionalDependencies` entry, reached through a dynamic `import()` on the PNG path alone and marked
`external` in the build, so it is never bundled into the artefact. Install it only if you want PNGs.

**Flat output.** No gradient, filter, mask, clip path, pattern, image, text element, script or event
handler. Verified for every engine.

**Untrusted input cannot escape an attribute.** Brand names, keywords, briefs and colour lists are
validated against conservative patterns and rejected rather than escaped and passed through. File names
are slugified so they cannot traverse out of the output directory.

**Type comes from the brain.** Glyph outlines are compiled at build time and shipped as data. No font
file is parsed at runtime, no text is measured through a canvas, and no `measureText` is called.

## The curated brain

All design decisions live in data, under `src/brain/`.

| Data       | Size                                    | Purpose                                                                  |
| ---------- | --------------------------------------- | ------------------------------------------------------------------------ |
| Palettes   | 34                                      | Colour schemes with matching tags                                        |
| Typefaces  | 15 Latin families, 1,095 glyphs + 3 CJK | Generated by `pnpm run build:brain`; CJK subset loads lazily             |
| Pictograms | 73                                      | Flat icons on a `0 0 24 24` grid                                         |
| Recipes    | 3                                       | Curated flat geometry for named concepts (fox, cat, whale)               |
| Concepts   | 76                                      | 73 pictogram-backed concepts + 3 recipes, with bilingual aliases         |
| Mood rules | 35                                      | Keywords and name words to palettes, typefaces, icons and engine weights |

Browse it:

```ts
import { CONCEPTS, MOODS, PALETTES, FONTS, ICONS, RECIPES } from 'sigilgen'

MOODS.find(mood => mood.id === 'fintech')
RECIPES.find(recipe => recipe.id === 'fox')
CONCEPTS.find(concept => concept.id === 'coffee')
```

Adding data is the supported way to change the design behaviour — see
[docs/design/002-brain-schema.md](docs/design/002-brain-schema.md).

## Documentation

| Document                                                                                   | Contents                                                                     |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| [docs/README.md](docs/README.md)                                                           | Documentation index                                                          |
| [docs/design/001-logo-engine-architecture.md](docs/design/001-logo-engine-architecture.md) | The design document: goals, pipeline, engine specification, guarantees       |
| [docs/design/002-brain-schema.md](docs/design/002-brain-schema.md)                         | Brain schemas and authoring rules                                            |
| [docs/design/003-studio-visual-language.md](docs/design/003-studio-visual-language.md)     | The studio visual language, motion rules and responsive layout contract      |
| [docs/design/004-scene-document.md](docs/design/004-scene-document.md)                     | Scene documents, primitives, ink measurement, QA tools and MCP surface       |
| [docs/design/005-concept-synthesis.md](docs/design/005-concept-synthesis.md)               | MCP-native recipe synthesis, deterministic QA, preview loop and cache format |
| [docs/design/006-brand-directions.md](docs/design/006-brand-directions.md)                 | Algorithmic brand directions, procedural fallback, QA and `explore_brand`    |
| [docs/architecture/decisions/](docs/architecture/decisions/)                               | Architecture decision records                                                |
| [ROADMAP.md](ROADMAP.md)                                                                   | Public roadmap, milestones and good first issues                             |
| [AGENTS.md](AGENTS.md)                                                                     | Conventions and hard constraints for coding agents                           |
| [CONTRIBUTING.md](CONTRIBUTING.md)                                                         | Setup, workflow and review expectations                                      |
| [SECURITY.md](SECURITY.md)                                                                 | Supported versions, reporting, scope                                         |

## Roadmap

See [ROADMAP.md](ROADMAP.md) for the public roadmap, or pick a scoped starter task from the
[good first issues](https://github.com/xianshi3/sigilgen/labels/good%20first%20issue).

| Milestone                                                                           | Focus                           | Highlights                                                                                                                                                        |
| ----------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [v1.2 — Studio polish](https://github.com/xianshi3/sigilgen/milestone/1)            | Studio & desktop workflow depth | Per-direction overrides ([#8](https://github.com/xianshi3/sigilgen/issues/8)), local recipe cache in Studio ([#9](https://github.com/xianshi3/sigilgen/issues/9)) |
| [v1.3 — Distribution & ecosystem](https://github.com/xianshi3/sigilgen/milestone/2) | Install & integrations          | npm publishing with provenance ([#10](https://github.com/xianshi3/sigilgen/issues/10)), OpenCode plugin CI, desktop recent/export menu                            |

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; it covers the setup commands,
the commit convention, and what reviewers check. If you are new to the project, start with a
[good first issue](https://github.com/xianshi3/sigilgen/labels/good%20first%20issue) — each one has
scope, acceptance criteria and the relevant files in its description.

```bash
pnpm install
pnpm run links    # create the AI tool symlinks
pnpm run check    # lint, format check, typecheck, tests
```

The studio, the MCP server, the OpenCode plugin and the desktop shell are separate packages with
their own gates, so a change that touches one of them needs its own gate as well:
`pnpm --dir apps/web run check`, `pnpm --dir apps/mcp run check`,
`pnpm --dir apps/opencode-plugin run check` and `pnpm --dir apps/desktop run check`.

README art, the animated demo and the social preview are reproducible:

```bash
pnpm run docs:images   # concept sheet, engine sheet and docs/images/demo.svg
pnpm run docs:social   # docs/images/social-preview.svg + .png (1280×640)
```

## Security

Please do not report vulnerabilities through public issues. See [SECURITY.md](SECURITY.md) for the
private reporting channel, supported versions, response expectations and scope.

## If Sigilgen is useful

Star the repository, or send it to one person who is naming something. There is no marketing budget
behind this project; that is how it gets found.

## License

[MIT](LICENSE) © Sigilgen contributors

The pictogram paths in `src/brain/icons.json` are from
[Material Design Icons](https://materialdesignicons.com) by [Pictogrammers](https://pictogrammers.com),
licensed under Apache 2.0; the full text is in [src/brain/icons.LICENSE](src/brain/icons.LICENSE).
The vendored typefaces under `assets/fonts/` keep their own OFL licences.
