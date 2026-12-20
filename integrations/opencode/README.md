# Sigilgen for OpenCode

Official [OpenCode](https://opencode.ai/) integration for Sigilgen: deterministic, offline,
flat-geometric SVG logos plus an MCP-native concept synthesis workflow. OpenCode's own model is the
designer; the Sigilgen MCP server never calls a model or the network.

Two setup options are provided:

1. **Official plugin (recommended)** — `apps/opencode-plugin` registers the skill, `/sigilgen`
   command, `logo-designer` agent and the Sigilgen MCP server automatically.
2. **MCP-only manual setup** — configure `apps/mcp` directly and copy the skill directory, with no
   plugin code loaded.

## 1. Official plugin

### Install from the release bundle (no build)

Download `Sigilgen-OpenCode-Plugin-0.1.0.zip` from
[GitHub Releases](https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1), unzip it, and
point `opencode.jsonc` at the extracted folder (absolute path; forward slashes work on Windows):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/sigilgen-opencode-plugin-0.1.0"],
}
```

The bundle is cross-platform (Windows, macOS, Linux) on Node.js 22.12+ and OpenCode V2. It includes
the compiled plugin, the local Sigilgen MCP server, the `sigilgen` library and all runtime
dependencies except OpenCode's host runtime and the optional `sharp` PNG backend. No build or
`npm install` step is needed; verify the download against `SHA256SUMS.txt` on the release.

### Build from a checkout

Build the local packages once:

```bash
pnpm install
pnpm build
pnpm --dir apps/mcp install
pnpm --dir apps/mcp run build
pnpm --dir apps/opencode-plugin install
pnpm --dir apps/opencode-plugin run build
```

Add the plugin to your OpenCode configuration (`opencode.jsonc`), using an absolute path to this
checkout (forward slashes work on Windows too):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/Sigilgen/apps/opencode-plugin"],
}
```

Or pass options:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/absolute/path/to/Sigilgen/apps/opencode-plugin",
      "options": {
        "mcpCommand": ["node", "/absolute/path/to/Sigilgen/apps/mcp/dist/index.js"],
      },
    },
  ],
}
```

The plugin reads plugin options from `ctx.options`:

| Option       | Default                                          | Meaning                                                                  |
| ------------ | ------------------------------------------------ | ------------------------------------------------------------------------ |
| `mcp`        | `true`                                           | Auto-register the local `sigilgen` MCP server unless one already exists. |
| `mcpCommand` | `[node, <resolved @sigilgen/mcp>/dist/index.js]` | Explicit argv used to launch the MCP server.                             |

What it registers:

| Kind       | Id / name              | Purpose                                                              |
| ---------- | ---------------------- | -------------------------------------------------------------------- |
| Skill      | `sigilgen-logo-design` | Design workflow: options, generation, recipe synthesis, QA, export.  |
| Command    | `/sigilgen`            | Injects the workflow prompt with the typed request into the session. |
| Agent      | `logo-designer`        | Primary agent focused on Sigilgen logo work.                         |
| MCP server | `sigilgen`             | Local stdio server from `apps/mcp` (skipped if already configured).  |

Then in OpenCode:

```text
/sigilgen 咖啡店 Coffee — warm, artisan, 拿铁色
```

or simply ask for a logo in a session using the `logo-designer` agent or mentioning
`@skill-sigilgen-logo-design` (the skill is also advertised automatically).

## 2. MCP-only manual setup

No plugin is required if you prefer to configure MCP yourself. Build the library and MCP server:

```bash
pnpm install
pnpm build
pnpm --dir apps/mcp install
pnpm --dir apps/mcp run build
```

Use `opencode.mcp-only.example.jsonc` as a template:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "sigilgen": {
        "type": "local",
        "command": ["node", "/absolute/path/to/Sigilgen/apps/mcp/dist/index.js"],
      },
    },
  },
  "skills": ["/absolute/path/to/Sigilgen/integrations/opencode/skills"],
}
```

Alternatively copy `skills/sigilgen-logo-design/` into your project's `.opencode/skills/` directory.

Verify the connection with:

```bash
opencode mcp list
```

## What works through the integration

- **Meaning-first workflow.** The skill, `/sigilgen` prompt and `logo-designer` agent require
  establishing what the brand name means (or labelling explicit meaning hypotheses) before designing;
  bare-name neutral lettermark sets are not presented as brand strategy.
- Explore grounded meaning hypotheses with `explore_brand`; each direction carries `id`, `title`,
  `meaning` and optional keywords/brief/engine/palette/font/preferences. The generator synthesises
  marks algorithmically — matched brain concepts/moods, explicit controls, or a deterministic
  procedural engine fallback — so no per-brand pre-made recipe is required. Deterministic QA runs
  before results return. A single confirmed direction can use `generate_logo` (check its `basis`).
- Generate 1–6 deterministic concepts with `generate_logo` (curated brain: 76 semantic concepts,
  15 engines, 34 palettes, 15 Latin + 3 CJK typefaces).
- For a missing concept, the OpenCode model authors a `SymbolRecipe` JSON and calls
  `submit_concept_recipe({ recipe, save: false })` for field-path validation, deterministic QA,
  preview and optional PNG inspection; then `save: true` writes the local cache
  (`~/.sigilgen/recipes.json`, override with `SIGILGEN_RECIPE_CACHE`).
- Draw, measure, lint and critique scenes with `render_scene`, `measure_scene`, `lint_scene` and
  `critique_scene`; export complete identity kits with `export_brand_kit`.
- Cached recipes are matched by `generate_logo` and the CLI deterministically; rendering never uses a
  model or network. No API key is needed. The optional `sharp` dependency only adds PNG previews and
  raster exports.

## Requirements

- Node.js 22.12 or newer.
- OpenCode V2 plugin API (`@opencode/plugin` 2.6.5 tested). V1 supports the same MCP + skill manual
  path.
- Paths in config should be absolute; use `/` or escaped `\\` on Windows.

## Troubleshooting

- `opencode mcp list` shows no `sigilgen` server: confirm `apps/mcp/dist/index.js` exists
  (`pnpm --dir apps/mcp run build`), or set `mcpCommand`.
- Plugin not loaded: confirm the `plugins` entry points at the directory containing
  `apps/opencode-plugin/package.json` and that `dist/index.js` was built.
- Recipe cache errors include the cache path; delete or fix the JSON file. Curated brain ids remain
  reserved and cannot be replaced in the cache.
