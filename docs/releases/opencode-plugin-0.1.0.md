# Sigilgen OpenCode Plugin 0.1.0

The first release of the official [OpenCode](https://opencode.ai/) V2 plugin for Sigilgen, shipped
alongside Sigilgen Desktop 0.1.1 as a single cross-platform bundle. OpenCode's configured model
authors logos, while Sigilgen validates, renders and caches them deterministically offline.

## Download

| Platform                 | Asset                                |
| ------------------------ | ------------------------------------ |
| Windows, macOS and Linux | `Sigilgen-OpenCode-Plugin-0.1.0.zip` |

The zip is self-contained and platform-independent: Windows, macOS and Linux all use the same file
with Node.js 22.12+ and OpenCode V2. `SHA256SUMS.txt` on the
[Sigilgen Desktop 0.1.1 release](https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1)
covers the download.

## Install

Unzip the archive, then point `opencode.jsonc` at the extracted folder (use an absolute path;
forward slashes work on Windows):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/sigilgen-opencode-plugin-0.1.0"],
}
```

No build or `npm install` step is needed. The bundle contains:

- the compiled `@sigilgen/opencode-plugin` package and its skill, command and agent definitions;
- the local `@sigilgen/mcp` 0.3.0 server;
- the `sigilgen` 1.1.0 library;
- the MCP server's production dependencies (`@modelcontextprotocol/sdk`, `zod` and transitive
  packages).

OpenCode supplies the host plugin runtime (`@opencode/plugin` and `effect`). The optional `sharp`
PNG backend is omitted so the same bundle works on every platform; SVG generation and all MCP tools
work without it. For PNG rasterisation, run `npm install sharp --no-save` inside the extracted
folder.

## What it registers

| Kind       | Id / name              | Purpose                                                              |
| ---------- | ---------------------- | -------------------------------------------------------------------- |
| Skill      | `sigilgen-logo-design` | Design/synthesis workflow: options, generation, QA, export.          |
| Command    | `/sigilgen`            | Injects the workflow prompt with the typed request into the session. |
| Agent      | `logo-designer`        | Primary agent focused on Sigilgen logo work.                         |
| MCP server | `sigilgen`             | Local stdio server, skipped if already configured or `mcp: false`.   |

## Highlights

- **Meaning-first workflow.** The skill, `/sigilgen` prompt and `logo-designer` agent require
  understanding the brand meaning or stating grounded hypotheses, then translate them into
  algorithmic direction controls.
- **Algorithmic brand directions.** `explore_brand` synthesises every direction through the
  brain, explicit controls or a deterministic procedural engine fallback, with QA and a grounding
  `basis` for each concept — no per-brand pre-made recipe is required.
- **MCP-native synthesis.** `generate_logo` returns deterministic concepts; `submit_concept_recipe`
  validates, QA-checks, previews and optionally caches a recipe authored by OpenCode's model.
- **Scene and brand-kit tools.** Draw, measure, lint and critique scenes and export complete
  identity kits through the local MCP server.
- **Offline and deterministic.** The plugin makes no model calls and no network I/O; cached recipes
  are matched deterministically, and rendering never calls a model or network.

## Verification

- Plugin package gate: 1 test file / 9 tests pass, typecheck, lint, format and build pass.
- MCP server gate: 43 tests pass.
- The extracted release bundle resolves `@sigilgen/mcp` and answers MCP `initialize` and
  `tools/list` over stdio.
- Library: 39 test files / 821 tests pass; determinism manifest matches across platforms.

## Known limitations

- Distributed as a GitHub Release bundle for OpenCode V2; publishing `@sigilgen/opencode-plugin`
  and `@sigilgen/mcp` to npm is not done yet.
- Requires Node.js 22.12+ on `PATH` inside OpenCode's bundled runtime.
- The optional `sharp` raster backend is not bundled; install it inside the extracted folder for
  PNG exports.
