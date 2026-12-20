import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { hasRasterSupport } from 'sigilgen'
import { createServer, SERVER_NAME, type ServerOptions } from '../src/server.js'

/**
 * The MCP surface, exercised over a real protocol session.
 *
 * The server is connected to a client through the SDK's in-memory transport rather than by spawning a
 * process: the handshake, schema validation and result envelopes are all the same code, and the suite
 * stays fast enough to run on every change.
 */

interface Session {
  client: Client
  close: () => Promise<void>
}

const open: Session[] = []

/**
 * Opens a fresh server/client pair.
 *
 * @returns The connected client and a closer.
 */
async function connect(options: ServerOptions = {}): Promise<Session> {
  const server = createServer(options)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'sigilgen-test', version: '1.0.0' })
  await client.connect(clientTransport)
  const session: Session = {
    client,
    close: async () => {
      await client.close()
      await server.close()
    },
  }
  open.push(session)
  return session
}

/** Text blocks from a tool result, in order. */
function texts(result: unknown): string[] {
  if (typeof result !== 'object' || result === null) {
    return []
  }
  const content = (result as { content?: unknown }).content
  if (!Array.isArray(content)) {
    return []
  }
  return content
    .filter((block): block is { type: 'text'; text: string } => {
      return (
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: string }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string'
      )
    })
    .map(block => block.text)
}

/** Image blocks from a tool result, in order. */
function images(result: unknown): { data: string; mimeType: string }[] {
  if (typeof result !== 'object' || result === null) {
    return []
  }
  const content = (result as { content?: unknown }).content
  if (!Array.isArray(content)) {
    return []
  }
  return content
    .filter((block): block is { type: 'image'; data: string; mimeType: string } => {
      return (
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: string }).type === 'image' &&
        typeof (block as { data?: unknown }).data === 'string' &&
        typeof (block as { mimeType?: unknown }).mimeType === 'string'
      )
    })
    .map(block => ({ data: block.data, mimeType: block.mimeType }))
}

/** A small scene shared by the render tests. */
const DEMO_SCENE = {
  version: 1 as const,
  title: 'Demo',
  size: 256,
  palette: 'ink-monolith',
  elements: [
    { type: 'rect' as const, x: 24, y: 24, width: 208, height: 208, rx: 24, fill: 'primary' },
    { type: 'circle' as const, cx: 128, cy: 120, r: 52, fill: 'accent' },
    {
      type: 'text' as const,
      text: 'DEMO',
      x: 48,
      y: 196,
      width: 160,
      height: 28,
      fill: 'background',
    },
  ],
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close()
  }
})

describe('handshake', () => {
  it('announces itself and its tools', async () => {
    const { client } = await connect()
    expect(client.getServerVersion()?.name).toBe(SERVER_NAME)
    const { tools } = await client.listTools()
    const names = tools.map(tool => tool.name).toSorted()
    expect(names).toEqual([
      'critique_scene',
      'explore_brand',
      'export_brand_kit',
      'generate_logo',
      'import_logo',
      'lint_scene',
      'list_options',
      'measure_scene',
      'render_scene',
      'render_scenes',
      'submit_concept_recipe',
    ])
    const generate = tools.find(tool => tool.name === 'generate_logo')
    expect(generate?.inputSchema.required).toContain('name')
    const render = tools.find(tool => tool.name === 'render_scene')
    expect(render?.inputSchema.required).toContain('scene')
  })
})

describe('generate_logo', () => {
  it('returns one SVG block per concept', async () => {
    const { client } = await connect()
    const result = await client.callTool({ name: 'generate_logo', arguments: { name: 'Acme' } })
    expect(result.isError).toBeFalsy()
    const blocks = texts(result)
    expect(blocks).toHaveLength(3)
    for (const block of blocks) {
      expect(block).toContain('<svg')
      expect(block).toContain('engine:')
      expect(block).toContain('seed:')
      expect(block).toContain('basis:')
    }
  })

  it('is byte-identical for identical input', async () => {
    // The generator's contract, through the protocol: same call, same bytes.
    const { client } = await connect()
    const args = { name: 'Northwind Coffee', keywords: 'coffee, artisan', seed: 7 }
    const first = await client.callTool({ name: 'generate_logo', arguments: args })
    const second = await client.callTool({ name: 'generate_logo', arguments: args })
    expect(texts(first)).toEqual(texts(second))
  })

  it('honours a forced engine', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'generate_logo',
      arguments: { name: 'Vela', engine: 'scanline', variations: 2 },
    })
    const blocks = texts(result)
    expect(blocks).toHaveLength(2)
    for (const block of blocks) {
      expect(block).toContain('engine: scanline')
    }
  })

  it('reports a rejected name instead of throwing', async () => {
    const { client } = await connect()
    const result = await client.callTool({ name: 'generate_logo', arguments: { name: '!!!' } })
    expect(result.isError).toBe(true)
    expect(texts(result).join(' ')).toContain('letter')
  })

  it('rejects arguments outside the schema', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'generate_logo',
      arguments: { name: 'Acme', variations: 9 },
    })
    expect(result.isError).toBe(true)
  })

  it('returns a JSON summary without markup when asked', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'generate_logo',
      arguments: { name: 'Acme', format: 'summary' },
    })
    const text = texts(result).join('\n')
    expect(text).not.toContain('<svg')
    const summary = JSON.parse(text) as { engine: string; seed: string; basis: string }[]
    expect(summary).toHaveLength(3)
    expect(summary[0]?.engine).toBeTruthy()
    expect(summary[0]?.seed).toBeTruthy()
    expect(['concept', 'mood', 'neutral']).toContain(summary[0]?.basis)
  })

  it('reports the matched semantic concept for a Chinese icon concept', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'generate_logo',
      arguments: { name: '咖啡', variations: 1, format: 'summary' },
    })
    const summary = JSON.parse(texts(result).join('')) as {
      engine: string
      concept: { id: string; title: string } | null
      pictogram: string | null
    }[]
    expect(summary[0]?.engine).toBe('recipe')
    expect(summary[0]?.concept?.id).toBe('coffee')
    expect(summary[0]?.pictogram).toBe('coffee-cup')
  })

  it('writes files when an output directory is given', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-mcp-'))
    try {
      const { client } = await connect()
      const result = await client.callTool({
        name: 'generate_logo',
        arguments: { name: 'Northwind Coffee', variations: 2, outputDir: directory },
      })
      expect(result.isError).toBeFalsy()
      const files = (await readdir(directory)).toSorted()
      expect(files).toEqual(['northwind-coffee-1.svg', 'northwind-coffee-2.svg'])
      const svg = await readFile(join(directory, 'northwind-coffee-1.svg'), 'utf8')
      expect(svg.startsWith('<svg')).toBe(true)
      for (const block of texts(result)) {
        expect(block).toContain('file:')
      }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe('explore_brand', () => {
  it('renders labelled grounded directions deterministically', async () => {
    const { client } = await connect()
    const args = {
      name: 'Acme',
      directions: [
        {
          id: 'coffee',
          title: 'Coffee house',
          meaning: 'A warm coffee-house brand',
          keywords: 'coffee',
          palette: 'ember-roast',
          variations: 1,
        },
        {
          id: 'editorial',
          title: 'Editorial',
          meaning: 'A quiet editorial direction',
          keywords: 'minimal',
          engine: 'lettermark',
          variations: 1,
        },
      ],
    }
    const first = await client.callTool({ name: 'explore_brand', arguments: args })
    const second = await client.callTool({ name: 'explore_brand', arguments: args })
    expect(first.isError).toBeFalsy()
    expect(texts(first)).toEqual(texts(second))
    const blocks = texts(first)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toContain('Direction 1 of 2')
    expect(blocks[0]).toContain('coffee')
    expect(blocks[0]).toContain('meaning: A warm coffee-house brand')
    expect(blocks[0]).toContain('qa: ok')
    expect(blocks[0]).toContain('basis: concept')
    expect(blocks[0]).toContain('<svg')
    expect(blocks[1]).toContain('editorial')
    expect(blocks[1]).toContain('basis: mood')
  })

  it('returns a JSON summary with meaning, basis and QA', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'explore_brand',
      arguments: {
        name: 'Acme',
        format: 'summary',
        directions: [
          {
            id: 'coffee',
            title: 'Coffee house',
            meaning: 'A warm coffee-house brand',
            keywords: 'coffee',
            variations: 2,
          },
        ],
      },
    })
    expect(result.isError).toBeFalsy()
    const summary = JSON.parse(texts(result).join('')) as {
      directionCount: number
      conceptCount: number
      directions: {
        id: string
        meaning: string
        basis: string
        procedural: boolean
        qaOk: boolean
        concepts: { basis: string; engine: string; qa: { ok: boolean } }[]
      }[]
    }
    expect(summary.directionCount).toBe(1)
    expect(summary.conceptCount).toBe(2)
    expect(summary.directions[0]?.id).toBe('coffee')
    expect(summary.directions[0]?.meaning).toBe('A warm coffee-house brand')
    expect(summary.directions[0]?.basis).toBe('concept')
    expect(summary.directions[0]?.procedural).toBe(false)
    expect(summary.directions[0]?.qaOk).toBe(true)
    expect(summary.directions[0]?.concepts).toHaveLength(2)
    for (const concept of summary.directions[0]?.concepts ?? []) {
      expect(concept.basis).toBe('concept')
      expect(concept.qa.ok).toBe(true)
    }
  })

  it('synthesises an uncurated direction algorithmically without a pre-made recipe', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'explore_brand',
      arguments: {
        name: 'Acme',
        directions: [{ id: 'uncurated', title: 'Uncurated', meaning: 'Xyzzy plugh quux' }],
      },
    })
    expect(result.isError).toBeFalsy()
    const raw = texts(result).join('\n')
    expect(raw).toContain('Direction 1 of 1')
    expect(raw).toContain('basis: direction · procedural · qa: ok')
    expect(raw).toContain('basis: direction')
    expect(raw).toContain('<svg')
    const summaryResult = await client.callTool({
      name: 'explore_brand',
      arguments: {
        name: 'Acme',
        format: 'summary',
        directions: [{ id: 'uncurated', title: 'Uncurated', meaning: 'Xyzzy plugh quux' }],
      },
    })
    expect(summaryResult.isError).toBeFalsy()
    const summary = JSON.parse(texts(summaryResult).join('')) as {
      directions: {
        basis: string
        procedural: boolean
        qaOk: boolean
        concepts: { basis: string; engine: string }[]
      }[]
    }
    expect(summary.directions[0]?.basis).toBe('direction')
    expect(summary.directions[0]?.procedural).toBe(true)
    expect(summary.directions[0]?.qaOk).toBe(true)
    expect(summary.directions[0]?.concepts[0]?.basis).toBe('direction')
    expect(['abstract', 'symbol', 'emblem', 'badge', 'plate', 'construct', 'monogram']).toContain(
      summary.directions[0]?.concepts[0]?.engine
    )
  })

  it('grounds a bespoke direction through a cached recipe alias', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-directions-'))
    try {
      const cachePath = join(directory, 'recipes.json')
      const { client } = await connect({ env: { SIGILGEN_RECIPE_CACHE: cachePath } })
      const saved = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: { recipe: OWL_CANDIDATE },
      })
      expect(saved.isError).toBeFalsy()
      const result = await client.callTool({
        name: 'explore_brand',
        arguments: {
          name: 'Acme',
          directions: [
            {
              id: 'owl',
              title: 'Owl',
              meaning: 'A bespoke owl mascot',
              keywords: 'owl',
              engine: 'recipe',
              variations: 1,
            },
          ],
        },
      })
      expect(result.isError).toBeFalsy()
      const block = texts(result)[0] ?? ''
      expect(block).toContain('concept: owl')
      expect(block).toContain('basis: concept')
      expect(block).toContain('qa: ok')
      expect(block).toContain('<svg')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('rejects malformed direction definitions', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'explore_brand',
      arguments: {
        name: 'Acme',
        directions: [{ id: 'missing-meaning', title: 'Missing meaning' }],
      },
    })
    expect(result.isError).toBe(true)
  })
})

describe('render_scene', () => {
  it('returns SVG and a PNG preview by default', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'render_scene',
      arguments: { scene: DEMO_SCENE },
    })
    expect(result.isError).toBeFalsy()
    const text = texts(result).join('\n')
    expect(text).toContain('<svg')
    expect(text).toContain('<rect')
    const preview = images(result)
    expect(preview).toHaveLength(1)
    expect(preview[0]?.mimeType).toBe('image/png')
    expect((preview[0]?.data.length ?? 0) > 100).toBe(true)
  })

  it('is byte-identical for identical input', async () => {
    const { client } = await connect()
    const args = { scene: DEMO_SCENE, format: 'svg' as const }
    const first = await client.callTool({ name: 'render_scene', arguments: args })
    const second = await client.callTool({ name: 'render_scene', arguments: args })
    expect(texts(first)).toEqual(texts(second))
  })

  it('returns a summary without markup', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'render_scene',
      arguments: { scene: DEMO_SCENE, format: 'summary' },
    })
    const summary = JSON.parse(texts(result).join('')) as {
      elementCount: number
      palette: string
    }
    expect(summary.elementCount).toBe(3)
    expect(summary.palette).toBe('ink-monolith')
  })

  it('reports a bad scene instead of throwing', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'render_scene',
      arguments: { scene: { elements: [{ type: 'circle', cx: 10, cy: 10 }] } },
    })
    expect(result.isError).toBe(true)
    expect(texts(result).join(' ')).toContain('scene')
  })

  it('writes the SVG, editable scene and preview', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-scene-'))
    try {
      const { client } = await connect()
      const result = await client.callTool({
        name: 'render_scene',
        arguments: { scene: DEMO_SCENE, outputDir: directory },
      })
      expect(result.isError).toBeFalsy()
      const files = (await readdir(directory)).toSorted()
      expect(files).toContain('demo.svg')
      expect(files).toContain('demo.scene.json')
      const written = await readFile(join(directory, 'demo.scene.json'), 'utf8')
      const scene = JSON.parse(written) as { elementCount?: number; elements: unknown[] }
      expect(scene.elements).toHaveLength(3)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe('measure_scene', () => {
  it('reports the painted ink and per-element bounds as JSON', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'measure_scene',
      arguments: {
        scene: {
          size: 512,
          elements: [
            { type: 'rect', name: 'Tile', x: 100, y: 100, width: 120, height: 80, fill: '#000000' },
            {
              type: 'text',
              name: 'Label',
              text: 'MES-01',
              font: 'inter-bold',
              x: 100,
              y: 300,
              width: 312,
              height: 60,
              fill: '#000000',
            },
          ],
        },
      },
    })
    expect(result.isError).toBeFalsy()
    const measured = JSON.parse(texts(result).join('')) as {
      size: number
      centre: { x: number; y: number }
      ink: { x: number; y: number; width: number; height: number }
      offset: { x: number; y: number }
      elements: { name?: string; type: string; bounds: { width: number } | null }[]
    }
    expect(measured.size).toBe(512)
    expect(measured.centre).toEqual({ x: 256, y: 256 })
    expect(measured.elements).toHaveLength(2)
    expect(measured.elements[1]?.name).toBe('Label')
    expect(measured.elements[1]?.bounds?.width).toBeLessThan(312)
    expect(measured.ink.width).toBeGreaterThan(0)
    expect(typeof measured.offset.x).toBe('number')
  })

  it('rejects a bad scene without throwing', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'measure_scene',
      arguments: { scene: { elements: [{ type: 'circle', cx: 10, cy: 10 }] } },
    })
    expect(result.isError).toBe(true)
    expect(texts(result).join(' ')).toContain('scene')
  })
})

describe('import_logo', () => {
  it('returns an editable scene and a preview', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'import_logo',
      arguments: { name: 'Northwind Coffee', seed: 1 },
    })
    expect(result.isError).toBeFalsy()
    const block = texts(result).find(text => text.includes('"elements"')) ?? ''
    const json = block.slice(block.indexOf('{'))
    const scene = JSON.parse(json) as {
      palette: string
      font: string
      elements: unknown[]
    }
    expect(scene.palette).toBeTruthy()
    expect(scene.font).toBeTruthy()
    expect(scene.elements.length).toBeGreaterThan(0)
    expect(images(result)).toHaveLength(1)
  })

  it('can return the equivalent SVG instead of the scene', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'import_logo',
      arguments: { name: 'Northwind Coffee', format: 'svg' },
    })
    expect(result.isError).toBeFalsy()
    expect(texts(result).join('\n')).toContain('<svg')
  })
})

describe('list_options', () => {
  it('lists every engine with a hint', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'list_options',
      arguments: { kind: 'engines' },
    })
    const engines = JSON.parse(texts(result).join('')) as { id: string; hint: string }[]
    expect(engines).toHaveLength(15)
    expect(engines.map(engine => engine.id)).toContain('pictogram')
    expect(engines.map(engine => engine.id)).toContain('badge')
    expect(engines.map(engine => engine.id)).toContain('plate')
    expect(engines.map(engine => engine.id)).toContain('construct')
    expect(engines.map(engine => engine.id)).toContain('glyph')
    expect(engines.map(engine => engine.id)).toContain('symbol')
    expect(engines.map(engine => engine.id)).toContain('recipe')
    for (const engine of engines) {
      expect(engine.hint.length).toBeGreaterThan(0)
    }
  })

  it('returns the palettes a caller can pin', async () => {
    const { client } = await connect()
    const result = await client.callTool({ name: 'list_options', arguments: { kind: 'palettes' } })
    const palettes = JSON.parse(texts(result).join('')) as { id: string }[]
    expect(palettes.map(palette => palette.id)).toContain('ink-monolith')
  })

  it('lists the curated symbol recipes with their aliases and variants', async () => {
    const { client } = await connect()
    const result = await client.callTool({ name: 'list_options', arguments: { kind: 'recipes' } })
    const recipes = JSON.parse(texts(result).join('')) as {
      id: string
      aliases: string[]
      variants: { id: string }[]
    }[]
    const fox = recipes.find(recipe => recipe.id === 'fox')
    expect(fox).toBeDefined()
    expect(fox?.aliases).toContain('狐狸')
    expect(fox?.variants.map(variant => variant.id)).toContain('fox-sitting')
  })

  it('lists the semantic concept index including Chinese aliases', async () => {
    const { client } = await connect()
    const result = await client.callTool({ name: 'list_options', arguments: { kind: 'concepts' } })
    const concepts = JSON.parse(texts(result).join('')) as {
      id: string
      iconKey: string | null
      recipeId: string | null
      aliases: string[]
    }[]
    const coffee = concepts.find(concept => concept.id === 'coffee')
    const fox = concepts.find(concept => concept.id === 'fox')
    expect(coffee?.iconKey).toBe('coffee-cup')
    expect(coffee?.aliases).toContain('咖啡')
    expect(fox?.recipeId).toBe('fox')
  })
})

describe('resources', () => {
  it('lists the option catalogues', async () => {
    const { client } = await connect()
    const { resources } = await client.listResources()
    const uris = resources.map(resource => resource.uri).toSorted()
    expect(uris).toEqual([
      'sigilgen://options/concepts',
      'sigilgen://options/engines',
      'sigilgen://options/fonts',
      'sigilgen://options/icons',
      'sigilgen://options/moods',
      'sigilgen://options/palettes',
      'sigilgen://options/recipes',
      'sigilgen://scene/schema',
    ])
  })

  it('serves a catalogue as JSON', async () => {
    const { client } = await connect()
    const { contents } = await client.readResource({ uri: 'sigilgen://options/fonts' })
    const first = contents[0] as { text?: string; mimeType?: string }
    expect(first.mimeType).toBe('application/json')
    const fonts = JSON.parse(first.text ?? '[]') as { id: string; family: string }[]
    expect(fonts.length).toBeGreaterThanOrEqual(12)
    expect(fonts[0]?.family).toBeTruthy()
    expect(fonts.map(font => font.id)).toContain('noto-sans-sc-bold')
  })

  it('serves the scene grammar and a worked example', async () => {
    const { client } = await connect()
    const { contents } = await client.readResource({ uri: 'sigilgen://scene/schema' })
    const first = contents[0] as { text?: string; mimeType?: string }
    expect(first.mimeType).toBe('application/json')
    const guide = JSON.parse(first.text ?? '{}') as {
      elementTypes?: Record<string, string>
      example?: { elements?: unknown[] }
    }
    expect(guide.elementTypes?.rect).toContain('width')
    expect(guide.elementTypes?.group).toContain('children')
    expect(guide.example?.elements?.length).toBeGreaterThan(0)
    expect(
      (guide as { jsonSchema?: { $defs?: Record<string, unknown> } }).jsonSchema?.$defs
    ).toBeDefined()
  })
})

describe('scene extensions', () => {
  it('exports a trimmed viewBox and renders preview backgrounds and size sheets', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'render_scene',
      arguments: {
        scene: {
          width: 400,
          height: 200,
          elements: [{ type: 'rect', x: 100, y: 50, width: 120, height: 60, fill: '#000000' }],
        },
        format: 'both',
        trim: true,
        padding: 10,
        previewBackground: 'both',
      },
    })
    expect(result.isError).toBeFalsy()
    const text = texts(result).join('\n')
    expect(text).toContain('viewBox="90 40 140 80"')
    expect(images(result)).toHaveLength(1)

    const bled = await client.callTool({
      name: 'render_scene',
      arguments: {
        scene: {
          width: 400,
          height: 200,
          background: '#ffffff',
          elements: [{ type: 'rect', x: -10, y: -10, width: 420, height: 220, fill: '#000000' }],
        },
        format: 'svg',
        bleed: 10,
      },
    })
    expect(bled.isError).toBeFalsy()
    expect(texts(bled).join('\n')).toContain('viewBox="-10 -10 420 220"')

    const sheet = await client.callTool({
      name: 'render_scene',
      arguments: {
        scene: DEMO_SCENE,
        format: 'png',
        previewSizes: [16, 32, 128],
      },
    })
    expect(sheet.isError).toBeFalsy()
    expect(images(sheet)).toHaveLength(1)
    expect(texts(sheet).join(' ')).toContain('16, 32, 128')

    const bothSheet = await client.callTool({
      name: 'render_scene',
      arguments: {
        scene: DEMO_SCENE,
        format: 'png',
        previewSizes: [16, 32, 128],
        previewBackground: 'both',
      },
    })
    expect(bothSheet.isError).toBeFalsy()
    expect(images(bothSheet)).toHaveLength(2)
    expect(texts(bothSheet).join(' ')).toContain('16, 32, 128 px (light, dark)')
  })

  it('reports a field path for an invalid scene', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'render_scene',
      arguments: {
        scene: {
          elements: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: 'url(#gradient)' }],
        },
      },
    })
    expect(result.isError).toBe(true)
    expect(texts(result).join(' ')).toContain('elements[0].fill')
  })

  it('renders several scenes in one batch call', async () => {
    const { client } = await connect()
    const summary = await client.callTool({
      name: 'render_scenes',
      arguments: {
        scenes: [DEMO_SCENE, { ...DEMO_SCENE, title: 'Second' }],
        format: 'summary',
      },
    })
    expect(summary.isError).toBeFalsy()
    const parsed = JSON.parse(texts(summary).join('')) as { title: string }[]
    expect(parsed.map(item => item.title)).toEqual(['Demo', 'Second'])

    const rendered = await client.callTool({
      name: 'render_scenes',
      arguments: { scenes: [DEMO_SCENE, { ...DEMO_SCENE, title: 'Second' }], format: 'svg' },
    })
    expect(rendered.isError).toBeFalsy()
    expect(texts(rendered).join('\n').match(/<svg/g)?.length).toBe(2)
  })
})

describe('lint and critique', () => {
  it('reports geometry issues with codes and field paths', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'lint_scene',
      arguments: {
        scene: {
          width: 400,
          height: 400,
          elements: [
            { type: 'rect', x: 350, y: 10, width: 100, height: 50, fill: '#111111' },
            { type: 'text', text: 'HI', x: 10, y: 300, size: 4, fill: '#111111' },
          ],
        },
      },
    })
    expect(result.isError).toBeFalsy()
    const report = JSON.parse(texts(result).join('')) as {
      ok: boolean
      score: number
      issues: { code: string; path?: string }[]
    }
    const codes = report.issues.map(issue => issue.code)
    expect(codes).toContain('outside-canvas')
    expect(codes).toContain('small-text')
    expect(report.ok).toBe(true)
    expect(report.score).toBeLessThan(100)
    expect(report.issues.some(issue => issue.path !== undefined)).toBe(true)
  })

  it('adds coverage, balance and notes in a critique', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'critique_scene',
      arguments: {
        scene: {
          width: 400,
          height: 200,
          elements: [
            { type: 'rect', x: 100, y: 50, width: 200, height: 100, fill: '#111111' },
            {
              type: 'text',
              text: 'A',
              x: 200,
              y: 100,
              size: 40,
              anchor: 'center',
              fill: '#ffffff',
            },
          ],
        },
      },
    })
    expect(result.isError).toBeFalsy()
    const critique = JSON.parse(texts(result).join('')) as {
      balanced: boolean
      coverage: number
      notes: string[]
      measure: { texts: unknown[] }
    }
    expect(critique.balanced).toBe(true)
    expect(critique.coverage).toBeGreaterThan(0.2)
    expect(critique.notes.join(' ')).toContain('text run')
    expect(critique.measure.texts).toHaveLength(1)
  })
})

describe('Chinese and new engines', () => {
  it('loads the curated CJK subset for a Chinese brand name', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'generate_logo',
      arguments: { name: '现实博客', keywords: 'design', engine: 'glyph', variations: 1 },
    })
    expect(result.isError).toBeFalsy()
    const text = texts(result).join('\n')
    expect(text).toContain('engine: glyph')
    expect(text).toContain('Noto Sans SC')
    expect(text).toContain('<svg')
  })

  it('draws a forced symbol scene in a measure call', async () => {
    const { client } = await connect()
    const result = await client.callTool({
      name: 'measure_scene',
      arguments: {
        scene: {
          elements: [
            {
              type: 'boolean',
              operation: 'subtract',
              shapes: [
                { type: 'rect', x: 20, y: 20, width: 160, height: 160 },
                { type: 'circle', cx: 100, cy: 100, r: 40 },
              ],
            },
            { type: 'text', text: 'AV', x: 200, y: 80, size: 48, anchor: 'center' },
          ],
        },
      },
    })
    expect(result.isError).toBeFalsy()
    const measured = JSON.parse(texts(result).join('')) as {
      texts: { metrics: { capHeight: number } }[]
    }
    expect(measured.texts).toHaveLength(1)
    expect(measured.texts[0]?.metrics.capHeight).toBeCloseTo(48, 1)
  })
})

describe('export_brand_kit', () => {
  it('returns kit tokens, assets and SVG blocks', async () => {
    const { client } = await connect()
    const summary = await client.callTool({
      name: 'export_brand_kit',
      arguments: { name: 'Northwind', keywords: 'industrial software', seed: 3, format: 'summary' },
    })
    expect(summary.isError).toBeFalsy()
    const parsed = JSON.parse(texts(summary).join('')) as {
      tokens: { name: string }[]
      assets: { id: string; kind: string }[]
      safeArea: { maskableRatio: number }
    }
    expect(parsed.tokens.map(token => token.name)).toContain('primary')
    expect(parsed.assets.map(asset => asset.id)).toContain('lockup-horizontal-light')
    expect(parsed.assets.map(asset => asset.kind)).toContain('maskable')
    expect(parsed.safeArea.maskableRatio).toBe(0.8)

    const svg = await client.callTool({
      name: 'export_brand_kit',
      arguments: { name: 'Northwind', format: 'svg' },
    })
    expect(svg.isError).toBeFalsy()
    expect(texts(svg).join('\n').match(/<svg/g)?.length).toBe(parsed.assets.length)
  })

  it('writes kit files and supports a Chinese brand name', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-kit-'))
    try {
      const { client } = await connect()
      const result = await client.callTool({
        name: 'export_brand_kit',
        arguments: {
          name: '现实博客',
          keywords: 'design',
          format: 'summary',
          raster: true,
          webp: true,
          outputDir: directory,
        },
      })
      expect(result.isError).toBeFalsy()
      const files = (await readdir(directory)).toSorted()
      expect(files).toContain('logo-light.svg')
      expect(files).toContain('lockup-vertical-light.svg')
      expect(files).toContain('icon-apple.svg')
      expect(files).toContain('tokens.css')
      expect(files).toContain('brand-kit.json')
      expect(files).toContain('favicon-16.png')
      expect(files).toContain('favicon.ico')
      expect(files).toContain('apple-touch-icon.png')
      expect(files).toContain('maskable-icon-512.png')
      expect(files).toContain('logo-light.webp')
      const summary = JSON.parse(texts(result).join('')) as {
        rasterFiles: { filename: string }[]
        files: string[]
      }
      expect(summary.rasterFiles.map(file => file.filename)).toContain('apple-touch-icon.png')
      expect(summary.files.some(file => file.endsWith('favicon.ico'))).toBe(true)
      const css = await readFile(join(directory, 'tokens.css'), 'utf8')
      expect(css).toContain('--brand-primary:')
      const lockup = await readFile(join(directory, 'lockup-vertical-light.svg'), 'utf8')
      expect(lockup).toContain('<svg')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

/** A compact, centred candidate recipe used by the MCP-native recipe tests. */
const OWL_CANDIDATE = {
  id: 'owl',
  title: 'Owl',
  aliases: ['owl', 'owls'],
  tags: ['animal', 'bird'],
  paletteIds: ['ink-monolith', 'graphite-signal'],
  variants: [
    {
      id: 'owl-head',
      title: 'Owl head',
      shapes: [
        { type: 'ellipse', cx: 50, cy: 50, rx: 26, ry: 30, fill: 'primary' },
        { type: 'circle', cx: 38, cy: 46, r: 9, fill: 'accent' },
        { type: 'circle', cx: 62, cy: 46, r: 9, fill: 'accent' },
        { type: 'circle', cx: 38, cy: 46, r: 3.5, fill: 'secondary' },
        { type: 'circle', cx: 62, cy: 46, r: 3.5, fill: 'secondary' },
        {
          type: 'polygon',
          points: [
            [50, 54],
            [45, 60],
            [55, 60],
          ],
          fill: 'highlight',
        },
      ],
    },
  ],
}

describe('submit_concept_recipe', () => {
  it('validates a draft recipe, returns QA and preview, and leaves the cache untouched when save is false', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-recipe-'))
    try {
      const cachePath = join(directory, 'recipes.json')
      const { client } = await connect({ env: { SIGILGEN_RECIPE_CACHE: cachePath } })
      const result = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: { recipe: OWL_CANDIDATE, save: false },
      })
      expect(result.isError).toBeFalsy()
      const summary = JSON.parse(texts(result)[0] ?? '{}') as {
        ok: boolean
        saved: boolean
        cachePath: string
        recipe: { id: string }
        review: { ok: boolean }
      }
      expect(summary.ok).toBe(true)
      expect(summary.saved).toBe(false)
      expect(summary.cachePath).toBe(cachePath)
      expect(summary.recipe.id).toBe('owl')
      expect(summary.review.ok).toBe(true)
      expect(texts(result).join('\n')).toContain('<svg')
      if (await hasRasterSupport()) {
        expect(images(result)).toHaveLength(1)
      }
      await expect(readFile(cachePath, 'utf8')).rejects.toThrow()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('reports field paths for invalid recipes and actionable QA feedback for failed drafts', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-recipe-'))
    try {
      const cachePath = join(directory, 'recipes.json')
      const { client } = await connect({ env: { SIGILGEN_RECIPE_CACHE: cachePath } })
      const invalid = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: {
          recipe: { ...OWL_CANDIDATE, paletteIds: ['no-such-palette'] },
          save: false,
        },
      })
      expect(invalid.isError).toBe(true)
      const invalidBody = JSON.parse(texts(invalid).join('')) as {
        ok: boolean
        stage: string
        path: string
      }
      expect(invalidBody.ok).toBe(false)
      expect(invalidBody.stage).toBe('validation')
      expect(invalidBody.path).toBe('paletteIds[0]')

      const poor = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: {
          recipe: {
            ...OWL_CANDIDATE,
            variants: [
              {
                id: 'dot',
                title: 'Dot',
                shapes: [{ type: 'circle', cx: 20, cy: 20, r: 8, fill: 'primary' }],
              },
            ],
          },
          save: false,
        },
      })
      expect(poor.isError).toBe(true)
      const poorBody = JSON.parse(texts(poor).join('')) as {
        ok: boolean
        stage: string
        feedback: string[]
      }
      expect(poorBody.ok).toBe(false)
      expect(poorBody.stage).toBe('qa')
      expect(poorBody.feedback.join(' ')).toMatch(/shapes|off centre/)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('saves accepted recipes and exposes them to generation, options and resources', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-recipe-'))
    try {
      const cachePath = join(directory, 'recipes.json')
      const { client } = await connect({ env: { SIGILGEN_RECIPE_CACHE: cachePath } })
      const saved = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: { recipe: OWL_CANDIDATE },
      })
      expect(saved.isError).toBeFalsy()
      const savedBody = JSON.parse(texts(saved)[0] ?? '{}') as { saved: boolean; ok: boolean }
      expect(savedBody.ok).toBe(true)
      expect(savedBody.saved).toBe(true)
      const cache = JSON.parse(await readFile(cachePath, 'utf8')) as {
        version: number
        recipes: { id: string }[]
      }
      expect(cache.version).toBe(1)
      expect(cache.recipes.map(recipe => recipe.id)).toEqual(['owl'])

      const generated = await client.callTool({
        name: 'generate_logo',
        arguments: { name: 'Owl', variations: 1, format: 'summary' },
      })
      const logos = JSON.parse(texts(generated).join('')) as {
        engine: string
        concept: { id: string } | null
      }[]
      expect(logos[0]?.engine).toBe('recipe')
      expect(logos[0]?.concept?.id).toBe('owl')

      const recipes = await client.callTool({
        name: 'list_options',
        arguments: { kind: 'recipes' },
      })
      expect(JSON.parse(texts(recipes).join(''))).toContainEqual(
        expect.objectContaining({ id: 'owl' })
      )
      const concepts = await client.callTool({
        name: 'list_options',
        arguments: { kind: 'concepts' },
      })
      expect(JSON.parse(texts(concepts).join(''))).toContainEqual(
        expect.objectContaining({ id: 'owl', recipeId: 'owl' })
      )
      const resource = await client.readResource({ uri: 'sigilgen://options/recipes' })
      const body = JSON.parse((resource.contents[0] as { text?: string }).text ?? '[]') as {
        id: string
      }[]
      expect(body.map(recipe => recipe.id)).toContain('owl')

      const duplicate = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: { recipe: OWL_CANDIDATE },
      })
      expect(duplicate.isError).toBe(true)
      expect(texts(duplicate).join(' ')).toContain('overwrite')
      const overwritten = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: { recipe: { ...OWL_CANDIDATE, title: 'Owl v2' }, overwrite: true },
      })
      expect(overwritten.isError).toBeFalsy()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('refuses to shadow curated brain concept ids', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sigilgen-recipe-'))
    try {
      const cachePath = join(directory, 'recipes.json')
      const { client } = await connect({ env: { SIGILGEN_RECIPE_CACHE: cachePath } })
      const result = await client.callTool({
        name: 'submit_concept_recipe',
        arguments: { recipe: { ...OWL_CANDIDATE, id: 'fox' } },
      })
      expect(result.isError).toBe(true)
      expect(texts(result).join(' ')).toContain('reserved')
      await expect(readFile(cachePath, 'utf8')).rejects.toThrow()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
