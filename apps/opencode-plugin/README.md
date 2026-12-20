# @sigilgen/opencode-plugin

Official OpenCode V2 server plugin for [Sigilgen](../../README.md). It registers the Sigilgen design
skill, `/sigilgen` command, `logo-designer` agent and the local Sigilgen MCP server automatically.

The plugin itself performs no model calls and no network I/O. OpenCode's configured model authors
logos; the Sigilgen MCP server validates recipes, runs deterministic QA, renders previews and caches
accepted recipes. The bundled skill, agent and `/sigilgen` prompt require understanding the brand
meaning first, translating it into algorithmic direction controls via `explore_brand` / `generate_logo`,
and validating previews before showing any logo. See
[`../../integrations/opencode/README.md`](../../integrations/opencode/README.md)
for installation, configuration examples and the MCP-only alternative.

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
      "package": "/absolute/path/to/Sigilgen/apps/opencode-plugin",
      "options": {
        "mcp": true,
        "mcpCommand": ["node", "/absolute/path/to/Sigilgen/apps/mcp/dist/index.js"],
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

The package is currently `"private": true` like the other app packages. Remove that flag and publish
`@sigilgen/opencode-plugin` together with `@sigilgen/mcp` when distributing through npm; the plugin
already resolves the MCP entry from its dependency.
