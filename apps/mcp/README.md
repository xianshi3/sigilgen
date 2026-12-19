# Sigilgen MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server for Sigilgen. Any MCP client —
Claude Desktop, Cursor, VS Code, an agent framework — can generate deterministic, flat SVG logo
concepts without leaving the conversation.

The server is an adapter, not a second generator: every design decision still comes from Sigilgen's
curated JSON brain, and the same call always returns the same bytes.

## Tools

| Tool                 | What it does                                                                                                                                                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generate_logo`      | Generate 1–6 concepts for a brand. Returns each concept's SVG (default) or a JSON summary. Can write files into a directory.                                                                                                                                   |
| `import_logo`        | Run the generator once and return that concept as an editable scene, with a PNG preview by default.                                                                                                                                                            |
| `render_scene`       | Draw an explicit scene of shapes, booleans, groups, text and pictograms. Returns SVG and a PNG preview by default; supports trim/padding and preview backgrounds/size sheets.                                                                                  |
| `render_scenes`      | Render up to 16 scenes in one batch call, with per-scene labels, previews and files.                                                                                                                                                                           |
| `measure_scene`      | Measure painted ink bounds, per-text metrics and the offset of the centre from the canvas centre, as JSON.                                                                                                                                                     |
| `lint_scene`         | Report duplicate, invisible, off-canvas, low-contrast, tiny-text and empty-scene issues with element ids and field paths.                                                                                                                                      |
| `critique_scene`     | Run the lint and add ink coverage, balance and design notes.                                                                                                                                                                                                   |
| `export_brand_kit`   | Build light/dark logos, horizontal/vertical lockups, mono marks, icon mark/tile, apple-touch source, maskable icon, safe-area guide, tokens, CSS variables and notes; rasterise favicon/ICO/apple/maskable PNG and WebP with `raster`, `sizes`, `ico`, `webp`. |
| `list_options`       | The ids the generator accepts, one catalogue at a time: `engines`, `palettes`, `fonts` (including CJK weights), `icons`, `moods`, `recipes`, `concepts`.                                                                                                       |
| `synthesize_concept` | Opt-in AI recipe authoring: validates a model-authored `SymbolRecipe` with deterministic scene QA, optionally reviews a PNG with a vision model, and caches the accepted recipe for deterministic reuse.                                                       |

The brand name's own words are matched as well: `Northwind Coffee` reaches the coffee mood and a
coffee-cup pictogram without repeating `coffee` in `keywords`. Explicit keywords still outrank the name
when the two disagree. A request that names a semantic concept (`咖啡`/`coffee`, `火箭`/`rocket`,
`狐狸`/`fox`, `猫`/`cat`, `鲸`/`whale` and their synonyms) routes to the literal `recipe` engine and
draws that concept's pictogram or geometry; `preferences.mode` accepts `literal`, `hybrid`, `abstract`
or a recipe variant such as `fox-sitting`.

### `generate_logo` arguments

| Argument        | Type               | Notes                                                                                                                                                                                      |
| --------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`          | string             | **Required.** Latin letters `A`–`Z` and curated Chinese characters are used; other characters are ignored.                                                                                 |
| `keywords`      | string             | Comma or space separated, e.g. `"tech, minimal"`; Chinese design terms map to the mood vocabulary.                                                                                         |
| `brief`         | string             | Free text; its words are matched alongside the keywords.                                                                                                                                   |
| `engine`        | string             | Force an engine: `monogram`, `wordmark`, `lettermark`, `apparatus`, `construct`, `abstract`, `emblem`, `pictogram`, `badge`, `plate`, `halftone`, `scanline`, `glyph`, `symbol`, `recipe`. |
| `palette`       | string             | A palette id, or a colour list such as `"ink, copper"`.                                                                                                                                    |
| `font` / `icon` | string             | Force a typeface id / pictogram key.                                                                                                                                                       |
| `seed`          | integer            | Mixed into the hash. Default `0`.                                                                                                                                                          |
| `size`          | integer            | Square canvas, 16–4096. Default `512`.                                                                                                                                                     |
| `variations`    | integer            | 1–6 concepts. Default `3`.                                                                                                                                                                 |
| `background`    | boolean            | Emit an opaque background rectangle. Default transparent.                                                                                                                                  |
| `preferences`   | object             | Hold decisions still, e.g. `{"container": "hexagon"}`.                                                                                                                                     |
| `format`        | `svg` \| `summary` | `svg` (default) returns the markup; `summary` returns JSON metadata only.                                                                                                                  |
| `outputDir`     | string             | When set, writes `<stem>-<n>.svg` into that directory.                                                                                                                                     |

### `synthesize_concept` (optional AI)

`synthesize_concept` is the only tool that can call a model, and only when configured. It asks an
OpenAI-compatible `/chat/completions` endpoint for a flat-geometry `SymbolRecipe`, validates it with
`normaliseRecipeCandidate` / `parseRecipeCandidateResponse`, runs deterministic QA through
`reviewRecipeCandidate` (512-scene lint, bounds, coverage and centring), retries up to three times
with concrete feedback, and optionally sends a PNG preview to a vision model for a
`{ pass, score, issues }` verdict. Accepted recipes are saved into the shared recipe cache.

| Argument       | Type          | Notes                                                                                               |
| -------------- | ------------- | --------------------------------------------------------------------------------------------------- |
| `id`           | string        | **Required.** Kebab-case concept id, e.g. `owl`; built-in ids stay reserved.                        |
| `title`        | string        | Display title; defaults to title-cased `id`.                                                        |
| `description`  | string        | Visual description of the object to draw.                                                           |
| `aliases`      | string[]      | Extra aliases, including Chinese names such as `猫头鹰`.                                            |
| `paletteIds`   | string[]      | Allowed palette ids; defaults to `ink-monolith`, `graphite-signal`, `paper-ledger`, `cobalt-forge`. |
| `variants`     | integer (1–3) | Number of distinct drawing variants to request. Default 2.                                          |
| `overwrite`    | boolean       | Replace an existing _cached_ recipe with this id. Built-in ids remain reserved.                     |
| `visualReview` | boolean       | Ask `SIGILGEN_AI_VISION_MODEL` to review a PNG preview when configured.                             |
| `save`         | boolean       | Write the accepted recipe to the cache. Default `true`.                                             |

| Environment variable       | Meaning                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `SIGILGEN_AI_MODEL`        | Required chat model name.                                                             |
| `SIGILGEN_AI_API_KEY`      | Bearer token for non-local endpoints; optional for localhost/127.0.0.1 (e.g. Ollama). |
| `SIGILGEN_AI_BASE_URL`     | OpenAI-compatible base URL; defaults to `https://api.openai.com/v1`.                  |
| `SIGILGEN_AI_VISION_MODEL` | Optional vision model for `visualReview`.                                             |
| `SIGILGEN_RECIPE_CACHE`    | Cache path; defaults to `~/.sigilgen/recipes.json`.                                   |

The cache is a validated JSON document (`{ "version": 1, "recipes": [...] }`). `generate_logo`,
`import_logo`, `export_brand_kit`, `list_options` (`recipes` and `concepts`), the option resources and
the CLI read it automatically; cached concepts match English/Chinese aliases and render through the
`recipe` engine with no model or network at render time. The API key is sent only in the
`Authorization` header and is never written to the cache or tool output. See
[docs/design/005-concept-synthesis.md](../../docs/design/005-concept-synthesis.md) for the schema,
QA thresholds and loop details.

```json
{
  "mcpServers": {
    "sigilgen": {
      "command": "node",
      "args": ["<repo>/apps/mcp/dist/index.js"],
      "env": {
        "SIGILGEN_AI_BASE_URL": "http://127.0.0.1:11434/v1",
        "SIGILGEN_AI_MODEL": "qwen2.5:7b",
        "SIGILGEN_AI_VISION_MODEL": "llava:7b"
      }
    }
  }
}
```

## Resources

Eight JSON resources mirror the tools, for clients that read resources:

- `sigilgen://options/engines`
- `sigilgen://options/palettes`
- `sigilgen://options/fonts`
- `sigilgen://options/icons`
- `sigilgen://options/moods`
- `sigilgen://options/recipes`
- `sigilgen://options/concepts`
- `sigilgen://scene/schema` — the scene grammar, worked example and `SCENE_JSON_SCHEMA` (the same JSON
  Schema the server derives its Zod input validation from)

## Drawing a scene

`render_scene` takes a complete `LogoScene` rather than a sequence of server-side edits: the call is
stateless, reproducible, and cannot expire between messages. A scene is a square or rectangular canvas
of flat elements painted in order. Coordinates are user units with the origin at the top-left, and
colours may be a hex literal, a CSS colour name, or a palette role (`primary`, `secondary`, `accent`,
`highlight`, `background`). Roles need a `palette` id; text uses a brain font and is compiled to
outlines. The canvas may be given as `width`/`height`, square `size`, or `aspect`.

Elements include rectangles with rounded or cut corners, circles, ellipses, polygons with holes, stars,
rings, lines, polylines, arcs, sectors, dots, grids, boolean operations (union/subtract/intersect),
recursively nested groups (up to four levels), safe paths, text runs and pictograms. Strokes can set
`strokeLinecap`, `strokeLinejoin`, `strokeMiterlimit`, `dash` and `fillRule`. `trim`/`padding` crop the
exported viewBox to visible ink, and `bleed` expands the canvas with background fill for full-bleed
artwork. Text defaults to uppercase; set `textCase: "preserve"` for lowercase or mixed case. Curated Han
characters (`noto-sans-sc-regular`/`medium`/`bold`, 512-character subset, one lazy chunk per weight) are
loaded automatically by the server when a name, scene or forced font needs them; characters outside the
subset are removed.

Before finalising a layout, call `measure_scene` with the same scene: it returns each element's painted
ink bounds (text measured from its compiled outlines, strokes at half width), detailed text metrics
(cap height, x-height, baseline, advance, side bearings, suggested centring offset) and the offset of
the overall ink centre from the canvas centre. `lint_scene` and `critique_scene` add geometry, contrast,
balance and design notes with field paths; `render_scenes` batches up to 16 scenes.

```json
{
  "size": 512,
  "palette": "ink-monolith",
  "font": "inter-bold",
  "elements": [
    { "type": "circle", "cx": 256, "cy": 232, "r": 132, "fill": "primary" },
    { "type": "ring", "cx": 256, "cy": 232, "rx": 106, "ry": 106, "weight": 10, "fill": "accent" },
    { "type": "text", "text": "NORTHWIND", "x": 56, "y": 392, "width": 400, "height": 52 }
  ]
}
```

`import_logo` is the bridge from the curated generator to that document: call it with the same
arguments as `generate_logo`, receive the scene JSON and a preview, edit the scene, and send the result
to `render_scene`. The `format` argument selects `scene`, `svg`, `png`, `both` (the default) or
`summary`; `previewSize` controls the PNG and `outputDir` writes the SVG, the scene JSON and the PNG.

A model cannot see SVG text, which is why the preview is a PNG image content block. A client that cannot
display images still receives the SVG and the scene JSON. PNG needs the optional `sharp` dependency; SVG
works without it. `previewBackground` accepts `light`, `dark`, `both` (side-by-side sheet),
`transparent` or a colour; `previewSizes` returns a multi-size comparison sheet instead of one preview.

| Tool               | Arguments                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `render_scene`     | `scene` (required), `format` (`svg`, `png`, `both`, `summary`), `previewSize`, `previewSizes`, `previewBackground`, `trim`, `padding`, `outputDir`                                                |
| `render_scenes`    | `scenes` (1–16), `format` (`svg`, `scene`, `png`, `both`, `summary`), preview/trim options, `outputDir`                                                                                           |
| `measure_scene`    | `scene` (required)                                                                                                                                                                                |
| `lint_scene`       | `scene` (required)                                                                                                                                                                                |
| `critique_scene`   | `scene` (required)                                                                                                                                                                                |
| `import_logo`      | the brand arguments from `generate_logo`, plus `format` (`scene`, `svg`, `png`, `both`, `summary`), `previewSize`, `previewSizes`, `previewBackground`, `trim`, `padding`, `bleed`, `outputDir`   |
| `export_brand_kit` | the brand arguments, plus `format` (`summary`, `svg`, `both`), `raster`, `sizes`, `ico`, `webp` and `outputDir` (writes every asset, optional raster icon set, `tokens.css` and `brand-kit.json`) |

## Install and run

The server consumes the **built** library, so build the repository root first:

```bash
pnpm install
pnpm build
pnpm --dir apps/mcp install
pnpm --dir apps/mcp build
```

Then point a client at `apps/mcp/dist/index.js` (or the `sigilgen-mcp` bin once linked).

### Claude Desktop

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "sigilgen": {
      "command": "node",
      "args": ["<repo>/apps/mcp/dist/index.js"]
    }
  }
}
```

### Cursor

`.cursor/mcp.json` in a project, or the global equivalent:

```json
{
  "mcpServers": {
    "sigilgen": {
      "command": "node",
      "args": ["<repo>/apps/mcp/dist/index.js"]
    }
  }
}
```

### Any stdio client

Speak newline-delimited JSON-RPC over the process's stdin/stdout. A single `console.log` would
corrupt the session, so the server writes diagnostics to stderr only.

## Try it without a client

```bash
node dist/index.js <<'EOF'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"shell","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"generate_logo","arguments":{"name":"Vela","engine":"halftone","variations":2}}}
EOF
```

## Development

| Task      | Command              |
| --------- | -------------------- |
| Typecheck | `pnpm run typecheck` |
| Test      | `pnpm run test`      |
| Full gate | `pnpm run check`     |

The suite drives a real MCP session over the SDK's in-memory transport: handshake, `tools/list`,
`tools/call`, schema rejection, file output and resource reads all go through the same code path a
client uses. It imports the built `sigilgen` package, so run `pnpm build` at the repository root
before the first test run — a library change is a server change, with a rebuild in between.
