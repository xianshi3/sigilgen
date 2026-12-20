import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import plugin, {
  resolveMcpCommand,
  resolveNodeExecutable,
  type SigilgenPluginOptions,
} from '../src/index.js'
import {
  AGENT_ID,
  AGENT_INSTRUCTIONS,
  COMMAND_NAME,
  SKILL_CONTENT,
  SKILL_ID,
  commandPrompt,
} from '../src/skill.js'

/** Context parameter type inferred from the plugin definition. */
type PluginContext = Parameters<typeof plugin.setup>[0]

/** Records transform registrations and lets tests inspect their editors. */
interface Registration {
  dispose: ReturnType<typeof vi.fn>
}

/**
 * Builds a fake OpenCode context for exercising the plugin without an OpenCode service.
 *
 * @param options - Plugin options exposed through `ctx.options`.
 * @param existing - Existing MCP server configuration to simulate.
 * @returns The fake context and the recorded edits.
 */
function fakeContext(
  options: SigilgenPluginOptions = {},
  existing: { mcp?: Record<string, unknown> } = {}
): {
  ctx: PluginContext
  skills: Record<string, unknown>[]
  commands: Record<string, unknown>[]
  agents: Record<string, Record<string, unknown>>
  mcpServers: Record<string, Record<string, unknown>>
  registrations: Registration[]
  prompt: ReturnType<typeof vi.fn>
} {
  const skills: Record<string, unknown>[] = []
  const commands: Record<string, unknown>[] = []
  const agents: Record<string, Record<string, unknown>> = {}
  const mcpServers: Record<string, Record<string, unknown>> = {
    ...((existing.mcp ?? {}) as Record<string, Record<string, unknown>>),
  }
  const registrations: Registration[] = []
  const makeTransform = (
    editor: unknown
  ): ((callback: (target: unknown) => void) => Promise<Registration>) => {
    return callback => {
      callback(editor)
      const registration = { dispose: vi.fn(async () => {}) }
      registrations.push(registration)
      return Promise.resolve(registration)
    }
  }
  const prompt = vi.fn(async () => ({}))

  const skillEditor = {
    list: () => Object.values(skills),
    get: (id: string) => skills.find(skill => skill['id'] === id),
    add: (skill: Record<string, unknown>) => {
      skills.push(skill)
    },
    update: () => {},
    remove: () => {},
  }
  const commandEditor = {
    add: (command: Record<string, unknown>) => {
      commands.push(command)
    },
  }
  const agentEditor = {
    list: () => Object.values(agents),
    get: (id: string) => agents[id],
    default: () => {},
    update: (id: string, update: (agent: Record<string, unknown>) => void) => {
      const agent: Record<string, unknown> = agents[id] ?? {}
      update(agent)
      agents[id] = agent
    },
    remove: () => {},
  }
  const mcpEditor = {
    list: () => Object.entries(mcpServers),
    get: (name: string) => mcpServers[name],
    set: (name: string, config: Record<string, unknown>) => {
      mcpServers[name] = config
    },
    update: (name: string, update: (config: Record<string, unknown>) => void) => {
      const config = mcpServers[name] ?? {}
      update(config)
      mcpServers[name] = config
    },
    remove: (name: string) => {
      delete mcpServers[name]
    },
  }
  const skillTransform = makeTransform(skillEditor)
  const commandTransform = makeTransform(commandEditor)
  const agentTransform = makeTransform(agentEditor)
  const mcpTransform = makeTransform(mcpEditor)

  const ctx = {
    app: { version: '2.6.5' },
    location: { directory: '/workspace/logo-project' },
    options,
    session: { prompt },
    skill: { transform: skillTransform },
    command: { transform: commandTransform },
    agent: { transform: agentTransform },
    mcp: { transform: mcpTransform },
  } as unknown as PluginContext

  return { ctx, skills, commands, agents, mcpServers, registrations, prompt }
}

describe('resolveMcpCommand', () => {
  it('uses a configured command when every argument is a non-empty string', () => {
    expect(resolveMcpCommand({ mcpCommand: [' node ', ' custom.js '] })).toEqual([
      'node',
      'custom.js',
    ])
  })

  it('defaults to the installed @sigilgen/mcp server entry under Node', () => {
    const command = resolveMcpCommand({ mcpCommand: [''] }, 'C:\\Program Files\\nodejs\\node.exe')
    expect(command[0]).toBe('C:\\Program Files\\nodejs\\node.exe')
    expect(command[1]?.replaceAll('\\', '/')).toMatch(/apps\/mcp\/dist\/index\.js$/)
  })

  it('falls back to node from PATH inside a bundled OpenCode runtime', () => {
    expect(resolveNodeExecutable('C:\\Program Files\\OpenCode\\opencode.exe')).toBe('node')
    expect(resolveNodeExecutable('/usr/local/bin/opencode')).toBe('node')
    expect(resolveNodeExecutable('/usr/local/bin/node')).toBe('/usr/local/bin/node')
    expect(resolveNodeExecutable('C:\\nodejs\\nodejs.exe')).toBe('C:\\nodejs\\nodejs.exe')

    const command = resolveMcpCommand({}, 'C:\\Program Files\\OpenCode\\opencode.exe')
    expect(command[0]).toBe('node')
    expect(command[1]?.replaceAll('\\', '/')).toMatch(/apps\/mcp\/dist\/index\.js$/)
  })
})

describe('bundled skill document', () => {
  it('keeps the copyable SKILL.md body identical to the plugin-registered content', () => {
    const file = readFileSync(
      new URL(
        '../../../integrations/opencode/skills/sigilgen-logo-design/SKILL.md',
        import.meta.url
      ),
      'utf8'
    ).replaceAll('\r\n', '\n')
    const body = file.replace(/^---\n[\s\S]*?\n---\n\n/, '')
    expect(body).toBe(SKILL_CONTENT)
  })
})

describe('commandPrompt', () => {
  it('embeds the typed request and the skill workflow', () => {
    const text = commandPrompt('  狐狸 Fox，咖啡色  ')
    expect(text).toContain('sigilgen-logo-design')
    expect(text).toContain('Design request: 狐狸 Fox，咖啡色')
    expect(text).toContain('submit_concept_recipe')
    expect(text).toContain('explore_brand')
    expect(text).toContain('understand the brand meaning')
  })

  it('asks for a brief when the command has no arguments', () => {
    const text = commandPrompt('   ')
    expect(text).toContain('Ask the user for the brand name')
    expect(text).not.toContain('Design request:')
  })
})

describe('bundled skill meaning-first contract', () => {
  it('requires brand meaning, explore_brand and neutral-fallback rejection', () => {
    expect(SKILL_CONTENT).toContain('Understand the brand before designing')
    expect(SKILL_CONTENT).toContain('explore_brand')
    expect(SKILL_CONTENT).toContain('basis: neutral')
    expect(SKILL_CONTENT).toContain('Validate every concept before showing it')
    expect(SKILL_CONTENT).toContain('submit_concept_recipe')
  })
})

describe('OpenCode Sigilgen plugin', () => {
  it('registers the skill, /sigilgen command, logo-designer agent and MCP server', async () => {
    const fake = fakeContext()
    const cleanup = await plugin.setup(fake.ctx)
    expect(typeof cleanup).toBe('function')

    expect(fake.skills).toHaveLength(1)
    const skill = fake.skills[0]
    expect(skill?.['id']).toBe(SKILL_ID)
    expect(skill?.['description']).toContain('Sigilgen')
    expect(skill?.['content']).toBe(SKILL_CONTENT)
    expect(String(skill?.['path']).replaceAll('\\', '/')).toContain(
      `/.opencode/skills/${SKILL_ID}/SKILL.md`
    )

    expect(fake.commands).toHaveLength(1)
    const command = fake.commands[0]
    expect(command?.['name']).toBe(COMMAND_NAME)
    const execute = command?.['execute'] as (input: {
      sessionID: string
      prompt: { text: string }
      delivery: 'steer'
    }) => Promise<void>
    await execute({ sessionID: 'ses_1', prompt: { text: '猫头鹰 logo' }, delivery: 'steer' })
    expect(fake.prompt).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionID: 'ses_1',
        delivery: 'steer',
        text: expect.stringContaining('猫头鹰 logo'),
      })
    )

    const agent = fake.agents[AGENT_ID]
    expect(agent?.['mode']).toBe('primary')
    expect(agent?.['instructions']).toBe(AGENT_INSTRUCTIONS)

    expect(fake.mcpServers['sigilgen']).toEqual({
      type: 'local',
      command: resolveMcpCommand({}),
    })
    expect(fake.registrations).toHaveLength(4)
    if (typeof cleanup === 'function') {
      await cleanup()
    }
    for (const registration of fake.registrations) {
      expect(registration.dispose).toHaveBeenCalledOnce()
    }
  })

  it('honours explicit mcpCommand and can disable or preserve MCP configuration', async () => {
    const custom = fakeContext({ mcpCommand: ['node', '/opt/sigilgen-mcp.js'] })
    await plugin.setup(custom.ctx)
    expect(custom.mcpServers['sigilgen']).toEqual({
      type: 'local',
      command: ['node', '/opt/sigilgen-mcp.js'],
    })

    const disabled = fakeContext({ mcp: false })
    await plugin.setup(disabled.ctx)
    expect(disabled.mcpServers['sigilgen']).toBeUndefined()
    expect(disabled.registrations).toHaveLength(3)

    const existing = fakeContext(
      {},
      { mcp: { sigilgen: { type: 'remote', url: 'https://x.test' } } }
    )
    await plugin.setup(existing.ctx)
    expect(existing.mcpServers['sigilgen']).toEqual({
      type: 'remote',
      url: 'https://x.test',
    })
  })
})
