# @sigilgen/opencode-plugin

Official OpenCode V2 server plugin for [Sigilgen](https://github.com/xianshi3/sigilgen#readme). It
registers the Sigilgen design skill, `/sigilgen` command, `logo-designer` agent and the local Sigilgen
MCP server automatically.

The plugin itself performs no model calls and no network I/O. OpenCode's configured model authors
logos; the Sigilgen MCP server validates recipes, runs deterministic QA, renders previews and caches
accepted recipes. The bundled skill, agent and `/sigilgen` prompt require understanding the brand
meaning first, translating it into algorithmic direction controls via `explore_brand` / `generate_logo`,
and validating previews before showing any logo. See
[integrations/opencode](https://github.com/xianshi3/sigilgen/blob/main/integrations/opencode/README.md)
for configuration examples and the MCP-only alternative.

## Install from the release bundle

Download `Sigilgen-OpenCode-Plugin-0.1.0.zip` from
[GitHub Releases](https://github.com/xianshi3/sigilgen/releases/tag/desktop-v0.1.1), unzip it, and
point `opencode.jsonc` at the extracted folder (use an absolute path; forward slashes work on
Windows):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/sigilgen-opencode-plugin-0.1.0"],
}
```

The same zip works on Windows, macOS and Linux with Node.js 22.12+ and OpenCode V2. It ships the
compiled plugin, the local Sigilgen MCP server, the `sigilgen` library and every runtime dependency
except OpenCode's host runtime (`@opencode/plugin` and `effect`) and the optional `sharp` PNG backend.
No `npm install` or build step is needed, and `SHA256SUMS.txt` on the release covers the download.
Without `sharp`, SVG generation and every MCP tool still work; run `npm install sharp --no-save`
inside the extracted folder if you want PNG rasterisation.

When developing from a checkout instead, see the scripts below and the repository's
[integrations/opencode](https://github.com/xianshi3/sigilgen/blob/main/integrations/opencode/README.md)
guide.

## What it registers

| Kind       | Id / name              | Notes                                                                  |
| ---------- | ---------------------- | ---------------------------------------------------------------------- |
| Skill      | `sigilgen-logo-design` | Advertised to the model; full workflow for generation and synthesis.   |
| Command    | `/sigilgen`            | Injects the workflow prompt and typed request into the active session. |
| Agent      | `logo-designer`        | Primary agent with focused Sigilgen instructions.                      |
| MCP server | `sigilgen`             | Local server resolved from `@sigilgen/mcp`; skipped if already set.    |

## Options

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/absolute/path/to/sigilgen-opencode-plugin-0.1.0",
      "options": {
        "mcp": true,
        "mcpCommand": [
          "node",
          "/absolute/path/to/sigilgen-opencode-plugin-0.1.0/node_modules/@sigilgen/mcp/dist/index.js",
        ],
      },
    },
  ],
}
```

- `mcp` (`boolean`, default `true`): set `false` to leave OpenCode's MCP configuration untouched.
- `mcpCommand` (`string[]`): override the local MCP server argv. By default the plugin resolves
  `@sigilgen/mcp/package.json` and runs `dist/index.js` with Node. It uses the current Node binary
  when the plugin runs under Node, and `node` from `PATH` inside OpenCode's bundled runtime (where
  `process.execPath` is the OpenCode binary, not Node).

## Scripts

| Command                 | Purpose                                             |
| ----------------------- | --------------------------------------------------- |
| `pnpm run build`        | Compile the plugin to `dist/` (ESM + declarations). |
| `pnpm run typecheck`    | Type-check source and tests.                        |
| `pnpm run lint`         | oxlint.                                             |
| `pnpm run format:check` | Verify formatting.                                  |
| `pnpm test`             | Run the plugin unit tests.                          |
| `pnpm run check`        | Full package gate, same pattern as `apps/mcp`.      |

From the repository root, `pnpm run release:opencode` builds all three packages and writes
`apps/opencode-plugin/release/Sigilgen-OpenCode-Plugin-<version>.zip`.

The package stays `"private": true` inside the monorepo and ships as the self-contained release zip
above. Publishing `@sigilgen/opencode-plugin` and `@sigilgen/mcp` to npm is tracked separately; the
plugin already resolves the MCP entry from its dependency.
