/**
 * Official OpenCode server plugin for Sigilgen.
 *
 * V2 plugin part (`@opencode/plugin`) that registers:
 * - the `sigilgen-logo-design` skill, with the complete design/synthesis workflow;
 * - the `/sigilgen` command, which injects the workflow prompt into the active session;
 * - the `logo-designer` primary agent, with focused Sigilgen instructions;
 * - the local Sigilgen MCP server (unless already configured or disabled with option `mcp: false`).
 *
 * The plugin performs no model calls and no network I/O; it only uses OpenCode's transform APIs and
 * resolves the local MCP server entry point.
 */

import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { Plugin, Skill, type Mcp } from '@opencode/plugin'
import {
  AGENT_DESCRIPTION,
  AGENT_ID,
  AGENT_INSTRUCTIONS,
  COMMAND_NAME,
  SKILL_CONTENT,
  SKILL_DESCRIPTION,
  SKILL_ID,
  SKILL_NAME,
  commandPrompt,
} from './skill.js'

/** Options read from `ctx.options` (configured in `opencode.jsonc`). */
export interface SigilgenPluginOptions {
  /** Command used to launch the Sigilgen MCP server; defaults to the bundled dependency entry. */
  mcpCommand?: readonly string[]
  /** Set to `false` to leave MCP server configuration untouched. Defaults to true. */
  mcp?: boolean
}

/**
 * Chooses the executable that should run the JavaScript MCP server.
 *
 * Inside OpenCode's bundled runtime `process.execPath` is the OpenCode binary, not Node, so the
 * server must be launched through `node` from `PATH` instead.
 *
 * @param execPath - Runtime executable to inspect; defaults to `process.execPath`.
 * @returns The Node executable to place at the head of the MCP command.
 */
export function resolveNodeExecutable(execPath: string = process.execPath): string {
  const name = basename(execPath.replaceAll('\\', '/'))
    .toLowerCase()
    .replace(/\.exe$/, '')
  return name === 'node' || name === 'nodejs' ? execPath : 'node'
}

/**
 * Resolves the command that launches the local Sigilgen MCP server.
 *
 * @param options - Plugin options from OpenCode.
 * @param execPath - Runtime executable to inspect; defaults to `process.execPath`.
 * @returns The argv array for the local MCP server process.
 */
export function resolveMcpCommand(
  options: SigilgenPluginOptions,
  execPath: string = process.execPath
): string[] {
  const configured = options.mcpCommand
  if (
    Array.isArray(configured) &&
    configured.length > 0 &&
    configured.every(entry => typeof entry === 'string' && entry.trim() !== '')
  ) {
    return configured.map(entry => entry.trim())
  }
  try {
    const require = createRequire(import.meta.url)
    const manifest = require.resolve('@sigilgen/mcp/package.json')
    return [resolveNodeExecutable(execPath), join(dirname(manifest), 'dist', 'index.js')]
  } catch {
    return ['sigilgen-mcp']
  }
}

export default Plugin.define({
  id: 'sigilgen',
  async setup(ctx) {
    const options = (ctx.options ?? {}) as SigilgenPluginOptions
    const registrations: { dispose: () => Promise<void> }[] = []

    registrations.push(
      await ctx.skill.transform(editor => {
        if (editor.get(SKILL_ID) !== undefined) {
          return
        }
        editor.add({
          id: Skill.ID.make(SKILL_ID),
          name: Skill.Name.make(SKILL_NAME),
          description: SKILL_DESCRIPTION,
          autoinvoke: true,
          path: Skill.Info.fields.path.make(
            join(ctx.location.directory, '.opencode', 'skills', SKILL_ID, 'SKILL.md')
          ),
          content: SKILL_CONTENT,
        })
      })
    )

    registrations.push(
      await ctx.command.transform(editor => {
        editor.add({
          name: COMMAND_NAME,
          description: 'Design a deterministic logo with Sigilgen',
          execute: async ({ sessionID, prompt, delivery }) => {
            await ctx.session.prompt({
              ...prompt,
              sessionID,
              text: commandPrompt(prompt.text),
              delivery,
            })
          },
        })
      })
    )

    registrations.push(
      await ctx.agent.transform(editor => {
        editor.update(AGENT_ID, agent => {
          agent.description = AGENT_DESCRIPTION
          agent.mode = 'primary'
          agent.instructions = AGENT_INSTRUCTIONS
        })
      })
    )

    if (options.mcp !== false) {
      registrations.push(
        await ctx.mcp.transform(editor => {
          if (editor.get('sigilgen') !== undefined) {
            return
          }
          const server: Mcp.ServerConfig = {
            type: 'local',
            command: resolveMcpCommand(options),
          }
          editor.set('sigilgen', server)
        })
      )
    }

    return async () => {
      for (const registration of registrations) {
        await registration.dispose()
      }
    }
  },
})
