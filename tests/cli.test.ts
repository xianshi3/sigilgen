import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { main, parseArgs, slugify } from '../src/cli'
import { hasRasterSupport } from '../src/rasterize'
import { ENGINE_NAMES } from '../src/types'

/** Captured stdout writes. */
let out = ''

/** Captured stderr writes. */
let err = ''

/** Original `process.stdout.write`. */
const realStdout = process.stdout.write.bind(process.stdout)

/** Original `process.stderr.write`. */
const realStderr = process.stderr.write.bind(process.stderr)

/** Temporary directory used for file output tests. */
let scratch = ''

beforeAll(() => {
  out = ''
  err = ''
  vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
    out += String(chunk)
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation(chunk => {
    err += String(chunk)
    return true
  })
  scratch = mkdtempSync(join(tmpdir(), 'sigilgen-cli-'))
})

afterAll(() => {
  vi.restoreAllMocks()
  process.stdout.write = realStdout
  process.stderr.write = realStderr
  rmSync(scratch, { recursive: true, force: true })
})

/**
 * Runs the CLI with captured output.
 *
 * @param args - Command line arguments.
 * @returns The exit code.
 */
async function run(...args: string[]): Promise<number> {
  out = ''
  err = ''
  return main(args)
}

describe('parseArgs', () => {
  it('reads long and short flags', () => {
    const options = parseArgs(['--name', 'Acme', '-k', 'tech', '-N', '4'])
    expect(options.name).toBe('Acme')
    expect(options.keywords).toBe('tech')
    expect(options.variations).toBe(4)
  })

  it('reads every documented flag', () => {
    const options = parseArgs([
      '--name',
      'Acme',
      '--keywords',
      'tech',
      '--brief',
      'a brief',
      '--engine',
      'monogram',
      '--palette',
      '#000000,#ffffff',
      '--font',
      'inter-regular',
      '--icon',
      'mountain-peak',
      '--seed',
      '5',
      '--size',
      '256',
      '--variations',
      '2',
      '--background',
      '--output',
      './out',
      '--json',
      '--png',
      '--png-size',
      '512',
      '--quiet',
    ])
    expect(options).toMatchObject({
      name: 'Acme',
      keywords: 'tech',
      brief: 'a brief',
      engine: 'monogram',
      palette: '#000000,#ffffff',
      font: 'inter-regular',
      icon: 'mountain-peak',
      seed: 5,
      size: 256,
      variations: 2,
      background: true,
      output: './out',
      json: true,
      png: true,
      pngSize: 512,
      quiet: true,
    })
  })

  it('applies the documented defaults', () => {
    const options = parseArgs(['--name', 'Acme'])
    expect(options.size).toBe(512)
    expect(options.variations).toBe(3)
    expect(options.seed).toBe(0)
    expect(options.pngSize).toBe(1024)
    expect(options.json).toBe(false)
    expect(options.background).toBe(false)
    expect(options.webp).toBe(false)
    expect(options.ico).toBe(false)
    expect(options.sizes).toBeNull()
    expect(options.brandKit).toBe(false)
  })

  it('reads raster and brand-kit flags', () => {
    const options = parseArgs([
      '--name',
      'Acme',
      '--webp',
      '--ico',
      '--sizes',
      '32,16,32,180',
      '--brand-kit',
    ])
    expect(options.webp).toBe(true)
    expect(options.ico).toBe(true)
    expect(options.sizes).toEqual([16, 32, 180])
    expect(options.brandKit).toBe(true)
  })

  it('rejects malformed size lists', () => {
    expect(() => parseArgs(['--name', 'Acme', '--sizes', 'wide'])).toThrow(/needs a number/)
    expect(() => parseArgs(['--name', 'Acme', '--sizes', '0'])).toThrow(/1 to 4096/)
    expect(() => parseArgs(['--name', 'Acme', '--sizes', ''])).toThrow(/at least one size/)
  })

  it('reads repeated scene files, bleed and preview flags', () => {
    const options = parseArgs([
      '--scene',
      'one.scene.json',
      '--scene',
      'two.scene.json',
      '--measure',
      '--lint',
      '--critique',
      '--trim',
      '--padding',
      '8',
      '--bleed',
      '4',
      '--preview-background',
      'both',
      '--sheet',
      '--raster',
    ])
    expect(options.scenes).toEqual(['one.scene.json', 'two.scene.json'])
    expect(options.measure).toBe(true)
    expect(options.lint).toBe(true)
    expect(options.critique).toBe(true)
    expect(options.trim).toBe(true)
    expect(options.padding).toBe(8)
    expect(options.bleed).toBe(4)
    expect(options.previewBackground).toBe('both')
    expect(options.sheet).toBe(true)
    expect(options.raster).toBe(true)
  })

  it('rejects negative padding or bleed', () => {
    expect(() => parseArgs(['--name', 'Acme', '--padding', '-1'])).toThrow(/zero or greater/)
    expect(() => parseArgs(['--name', 'Acme', '--bleed', '-2'])).toThrow(/zero or greater/)
  })

  it('accepts = syntax', () => {
    // The flag table is hand written, so `=` is not part of the contract; this documents that.
    expect(() => parseArgs(['--name=Acme'])).toThrow()
  })

  it('rejects an unknown flag', () => {
    expect(() => parseArgs(['--nope'])).toThrow(/unknown option/)
  })

  it('rejects a flag with a missing value', () => {
    expect(() => parseArgs(['--name'])).toThrow(/needs a value/)
    expect(() => parseArgs(['--name', '--keywords'])).toThrow(/needs a value/)
  })

  it('rejects a non-numeric number', () => {
    expect(() => parseArgs(['--name', 'Acme', '--seed', 'abc'])).toThrow(/needs a number/)
  })

  it('recognises help and version', () => {
    expect(parseArgs(['--help']).help).toBe(true)
    expect(parseArgs(['-h']).help).toBe(true)
    expect(parseArgs(['--version']).version).toBe(true)
    expect(parseArgs(['-v']).version).toBe(true)
  })

  it('recognises --list-engines', () => {
    expect(parseArgs([]).listEngines).toBe(false)
    expect(parseArgs(['--list-engines']).listEngines).toBe(true)
  })
})

describe('slugify', () => {
  it('lowercases and hyphenates', () => {
    expect(slugify('Northwind Coffee')).toBe('northwind-coffee')
  })

  it('collapses punctuation runs', () => {
    expect(slugify('A  B!!C')).toBe('a-b-c')
  })

  it('trims leading and trailing separators', () => {
    expect(slugify('  --Acme--  ')).toBe('acme')
  })

  it('falls back when nothing survives', () => {
    expect(slugify('!!!')).toBe('logo')
    expect(slugify('')).toBe('logo')
  })

  it('cannot escape the output directory', () => {
    expect(slugify('../../etc/passwd')).toBe('etc-passwd')
    expect(slugify('a/../../b')).toBe('a-b')
  })
})

describe('main', () => {
  it('prints usage for --help', async () => {
    expect(await run('--help')).toBe(0)
    expect(out).toContain('USAGE')
    expect(out).toContain('--name')
    expect(out).toContain('--json')
  })

  it('prints the version for --version', async () => {
    expect(await run('--version')).toBe(0)
    expect(out.trim()).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('prints engine IDs in canonical order for --list-engines without a brand name', async () => {
    expect(await run('--list-engines')).toBe(0)
    expect(out).toBe(`${ENGINE_NAMES.join('\n')}\n`)
    expect(err).toBe('')
  })

  it('prints only engine IDs when --list-engines is combined with generation options', async () => {
    expect(await run('--list-engines', '--name', 'Acme', '--engine', 'monogram', '--json')).toBe(0)
    expect(out).toBe(`${ENGINE_NAMES.join('\n')}\n`)
    expect(err).toBe('')
  })

  it('requires a name', async () => {
    expect(await run('--keywords', 'tech')).toBe(2)
    expect(err).toContain('--name is required')
  })

  it('writes one SVG to stdout', async () => {
    expect(await run('--name', 'Acme', '--keywords', 'tech, minimal')).toBe(0)
    expect(out).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(out.trimEnd().endsWith('</svg>')).toBe(true)
  })

  it('is byte-identical across runs', async () => {
    await run('--name', 'Acme', '--keywords', 'tech', '--seed', '3')
    const first = out
    await run('--name', 'Acme', '--keywords', 'tech', '--seed', '3')
    expect(out).toBe(first)
  })

  it('emits a machine-readable summary with --json', async () => {
    expect(await run('--name', 'Ledgerly', '--keywords', 'fintech', '-N', '2', '--json')).toBe(0)
    const parsed = JSON.parse(out) as {
      name: string
      count: number
      logos: {
        engine: string
        palette: Record<string, unknown>
        font: Record<string, unknown>
        icon: unknown
        conceptNotes: string[]
        svg: string
      }[]
    }
    expect(parsed.name).toBe('Ledgerly')
    expect(parsed.count).toBe(2)
    expect(parsed.logos).toHaveLength(2)
    for (const logo of parsed.logos) {
      expect(typeof logo.engine).toBe('string')
      expect(typeof logo.palette).toBe('object')
      expect(typeof logo.font).toBe('object')
      expect(Array.isArray(logo.conceptNotes)).toBe(true)
      expect(logo.svg).toContain('<svg')
    }
  })

  it('reports the matched semantic concept in --json summaries', async () => {
    expect(await run('--name', 'Coffee', '--keywords', 'coffee', '-N', '1', '--json')).toBe(0)
    const parsed = JSON.parse(out) as {
      logos: {
        engine: string
        concept: { id: string; iconKey: string | null; recipeId: string | null } | null
        icon: { key: string } | null
      }[]
    }
    expect(parsed.logos[0]?.engine).toBe('recipe')
    expect(parsed.logos[0]?.concept?.id).toBe('coffee')
    expect(parsed.logos[0]?.concept?.iconKey).toBe('coffee-cup')
    expect(parsed.logos[0]?.icon?.key).toBe('coffee-cup')
  })

  it('loads cached synthesized recipes when generating', async () => {
    const cache = join(scratch, 'cli-recipes.json')
    writeFileSync(
      cache,
      JSON.stringify({
        version: 1,
        recipes: [
          {
            id: 'owl',
            title: 'Owl',
            aliases: ['owl', '猫头鹰'],
            tags: ['animal'],
            paletteIds: ['ink-monolith'],
            variants: [
              {
                id: 'owl-head',
                title: 'Owl head',
                shapes: [
                  { type: 'ellipse', cx: 50, cy: 50, rx: 26, ry: 30, fill: 'primary' },
                  { type: 'circle', cx: 38, cy: 46, r: 8, fill: 'accent' },
                  { type: 'circle', cx: 62, cy: 46, r: 8, fill: 'accent' },
                ],
              },
            ],
          },
        ],
      })
    )
    const previous = process.env['SIGILGEN_RECIPE_CACHE']
    process.env['SIGILGEN_RECIPE_CACHE'] = cache
    try {
      expect(await run('--name', 'Owl', '-N', '1', '--json')).toBe(0)
      const parsed = JSON.parse(out) as {
        logos: { engine: string; concept: { id: string } | null; icon: unknown }[]
      }
      expect(parsed.logos[0]?.engine).toBe('recipe')
      expect(parsed.logos[0]?.concept?.id).toBe('owl')
      expect(parsed.logos[0]?.icon).toBeNull()
    } finally {
      if (previous === undefined) {
        delete process.env['SIGILGEN_RECIPE_CACHE']
      } else {
        process.env['SIGILGEN_RECIPE_CACHE'] = previous
      }
    }
  })

  it('reports a corrupt recipe cache clearly', async () => {
    const cache = join(scratch, 'broken-recipes.json')
    writeFileSync(cache, '{broken')
    const previous = process.env['SIGILGEN_RECIPE_CACHE']
    process.env['SIGILGEN_RECIPE_CACHE'] = cache
    try {
      expect(await run('--name', 'Acme', '-N', '1')).toBe(2)
      expect(err).toContain('recipe cache')
    } finally {
      if (previous === undefined) {
        delete process.env['SIGILGEN_RECIPE_CACHE']
      } else {
        process.env['SIGILGEN_RECIPE_CACHE'] = previous
      }
    }
  })

  it('rejects an unknown engine before doing any work', async () => {
    expect(await run('--name', 'Acme', '--engine', 'nope')).toBe(2)
    expect(err).toContain('unknown engine')
    expect(out).toBe('')
  })

  it('surfaces a configuration error without a stack trace', async () => {
    expect(await run('--name', '!!!')).toBe(2)
    expect(err).toContain('at least one letter')
  })

  it('accepts a custom colour list', async () => {
    expect(
      await run('--name', 'Ember', '--keywords', 'coffee', '--palette', '#2B1B12,cream,rust')
    ).toBe(0)
    expect(out).toContain('#2b1b12')
  })

  it('writes files with --output', async () => {
    const target = join(scratch, 'nested', 'out')
    expect(
      await run(
        '--name',
        'Acme Corp',
        '--keywords',
        'tech',
        '-N',
        '2',
        '--output',
        target,
        '--quiet'
      )
    ).toBe(0)
    const files = readdirSync(target).toSorted()
    expect(files).toEqual(['acme-corp-1.svg', 'acme-corp-2.svg'])
    for (const file of files) {
      expect(readFileSync(join(target, file), 'utf8')).toContain('<svg')
    }
    expect(out).toBe('')
  })

  it('writes a single unnumbered file for one concept', async () => {
    const target = join(scratch, 'single')
    expect(
      await run('--name', 'Vela', '--keywords', 'marine', '-N', '1', '--output', target, '--quiet')
    ).toBe(0)
    expect(readdirSync(target)).toEqual(['vela.svg'])
  })

  it('keeps files inside the requested directory', async () => {
    const target = join(scratch, 'contained')
    mkdirSync(target)
    await run(
      '--name',
      '../../escape',
      '--keywords',
      'tech',
      '-N',
      '1',
      '--output',
      target,
      '--quiet'
    )
    expect(readdirSync(target)).toEqual(['escape.svg'])
  })

  it('reports an unusable output directory', async () => {
    const blocker = join(scratch, 'blocked')
    writeFileSync(blocker, 'not a directory', 'utf8')
    expect(await run('--name', 'Acme', '--output', join(blocker, 'inner'))).toBe(1)
    expect(err).toContain('cannot create output directory')
  })

  it('includes a summary on stderr unless --quiet', async () => {
    await run('--name', 'Acme', '--keywords', 'tech')
    expect(err).toContain('concept')
    await run('--name', 'Acme', '--keywords', 'tech', '--quiet')
    expect(err).toBe('')
  })

  it('emits a background rectangle only when asked', async () => {
    await run('--name', 'Acme', '--keywords', 'tech')
    expect(out).not.toContain('<rect')
    await run('--name', 'Acme', '--keywords', 'tech', '--background')
    expect(out).toContain('<rect')
  })

  it('generates a Chinese brand name with the curated CJK subset', async () => {
    expect(
      await run('--name', '现实博客', '--keywords', 'design', '--engine', 'glyph', '-N', '1')
    ).toBe(0)
    expect(out).toContain('<svg')
    expect(out).not.toContain('<text')
  })

  it('accepts the new glyph, symbol and recipe engines', async () => {
    expect(await run('--name', 'Northwind', '--engine', 'glyph', '-N', '1')).toBe(0)
    expect(out).toContain('<svg')
    expect(await run('--name', 'Northwind', '--engine', 'symbol', '-N', '1')).toBe(0)
    expect(out).toContain('<svg')
    expect(await run('--name', 'Fox', '--keywords', 'fox', '--engine', 'recipe', '-N', '1')).toBe(0)
    expect(out).toContain('<svg')
  })

  it('writes a full brand kit with --brand-kit', async () => {
    const target = join(scratch, 'kit')
    expect(
      await run(
        '--name',
        'Northwind',
        '--keywords',
        'industrial',
        '--output',
        target,
        '--brand-kit',
        '--quiet'
      )
    ).toBe(0)
    const files = readdirSync(target).toSorted()
    expect(files).toContain('logo-light.svg')
    expect(files).toContain('logo-dark.svg')
    expect(files).toContain('lockup-horizontal-light.svg')
    expect(files).toContain('icon-maskable.svg')
    expect(files).toContain('tokens.css')
    expect(files).toContain('brand-kit.json')
    expect(readFileSync(join(target, 'tokens.css'), 'utf8')).toContain('--brand-primary:')
  })

  it('requires --output for --brand-kit unless --json asks for a summary', async () => {
    expect(await run('--name', 'Acme', '--brand-kit')).toBe(2)
    expect(err).toContain('--brand-kit needs --output')
    expect(await run('--name', 'Acme', '--brand-kit', '--json')).toBe(0)
    const summary = JSON.parse(out) as { name: string; assets: { id: string }[] }
    expect(summary.name).toBe('Acme')
    expect(summary.assets.map(asset => asset.id)).toContain('icon-apple')
  })

  it('writes the full raster kit with --brand-kit --raster when sharp is present', async () => {
    if (!(await hasRasterSupport())) {
      expect(await run('--name', 'Acme', '--brand-kit', '--raster')).toBe(3)
      expect(err).toContain('sharp')
      return
    }
    const target = join(scratch, 'kit-raster')
    expect(
      await run(
        '--name',
        'Northwind',
        '--keywords',
        'industrial',
        '--output',
        target,
        '--brand-kit',
        '--raster',
        '--quiet'
      )
    ).toBe(0)
    const files = readdirSync(target).toSorted()
    expect(files).toContain('favicon-16.png')
    expect(files).toContain('favicon.ico')
    expect(files).toContain('apple-touch-icon.png')
    expect(files).toContain('maskable-icon-512.png')
    expect(files).toContain('logo-light.webp')
    expect(files).toContain('icon-apple.svg')
  })
})

describe('raster exports', () => {
  it('reports whether rasterisation is available', async () => {
    expect(typeof (await hasRasterSupport())).toBe('boolean')
  })

  it('rejects raster flags with an actionable message when sharp is missing', async () => {
    if (await hasRasterSupport()) {
      return
    }
    expect(await run('--name', 'Acme', '--webp', '-N', '1')).toBe(3)
    expect(err).toContain('sharp')
    expect(await run('--name', 'Acme', '--ico', '-N', '1')).toBe(3)
    expect(await run('--name', 'Acme', '--sizes', '16,32', '-N', '1')).toBe(3)
  })

  it('writes WebP, multi-size PNG icons and an ICO when sharp is installed', async () => {
    if (!(await hasRasterSupport())) {
      expect(await run('--name', 'Acme', '--ico', '-N', '1')).toBe(3)
      expect(err).toContain('sharp')
      return
    }
    const target = join(scratch, 'formats')
    expect(
      await run(
        '--name',
        'Acme',
        '--keywords',
        'tech',
        '-N',
        '1',
        '--webp',
        '--ico',
        '--sizes',
        '16,32',
        '--png-size',
        '128',
        '--output',
        target,
        '--quiet'
      )
    ).toBe(0)
    const files = readdirSync(target).toSorted()
    expect(files).toContain('acme.svg')
    expect(files).toContain('acme.webp')
    expect(files).toContain('acme.ico')
    expect(files).toContain('acme-16.png')
    expect(files).toContain('acme-32.png')
    const webp = readFileSync(join(target, 'acme.webp'))
    expect(webp.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(webp.subarray(8, 12).toString('ascii')).toBe('WEBP')
    const ico = readFileSync(join(target, 'acme.ico'))
    expect([...ico.subarray(0, 4)]).toEqual([0, 0, 1, 0])
    expect([...ico.subarray(4, 6)]).toEqual([2, 0])
  })
})

describe('png output', () => {
  it('reports whether rasterisation is available', async () => {
    expect(typeof (await hasRasterSupport())).toBe('boolean')
  })

  it('writes a PNG when sharp is installed', async () => {
    if (!(await hasRasterSupport())) {
      // Documented behaviour: SVG still works, PNG is refused with an actionable message.
      expect(await run('--name', 'Acme', '--png', '-N', '1')).toBe(3)
      expect(err).toContain('sharp')
      return
    }
    const target = join(scratch, 'png')
    expect(
      await run(
        '--name',
        'Acme',
        '--keywords',
        'tech',
        '-N',
        '1',
        '--png',
        '--png-size',
        '128',
        '--output',
        target,
        '--quiet'
      )
    ).toBe(0)
    const files = readdirSync(target).toSorted()
    expect(files).toContain('acme.png')
    const bytes = readFileSync(join(target, 'acme.png'))
    // PNG magic number.
    expect([...bytes.subarray(0, 4)]).toEqual([137, 80, 78, 71])
  })
})

describe('scene mode', () => {
  const sampleScene = {
    version: 1,
    title: 'Sample',
    width: 400,
    height: 200,
    palette: 'ink-monolith',
    elements: [
      { type: 'rect', x: 100, y: 50, width: 120, height: 60, fill: 'primary' },
      { type: 'text', text: 'AV', x: 200, y: 100, size: 32, anchor: 'center' },
    ],
  }

  it('renders a scene document to stdout', async () => {
    const file = join(scratch, 'sample.scene.json')
    writeFileSync(file, JSON.stringify(sampleScene), 'utf8')
    expect(await run('--scene', file)).toBe(0)
    expect(out).toContain('<svg')
    expect(out).toContain('viewBox="0 0 400 200"')
  })

  it('reports measure, lint and critique JSON for scene files', async () => {
    const file = join(scratch, 'report.scene.json')
    writeFileSync(file, JSON.stringify(sampleScene), 'utf8')
    expect(await run('--scene', file, '--measure')).toBe(0)
    const measured = JSON.parse(out) as { texts: { metrics: { capHeight: number } }[] }
    expect(measured.texts[0]?.metrics.capHeight).toBeCloseTo(32, 1)

    expect(await run('--scene', file, '--lint')).toBe(0)
    const lint = JSON.parse(out) as { ok: boolean; issues: unknown[] }
    expect(lint.ok).toBe(true)

    expect(await run('--scene', file, '--critique')).toBe(0)
    const critique = JSON.parse(out) as { coverage: number; notes: string[] }
    expect(critique.coverage).toBeGreaterThan(0)
    expect(critique.notes.length).toBeGreaterThan(0)
  })

  it('batches several scenes into an output directory', async () => {
    const first = join(scratch, 'first.scene.json')
    const second = join(scratch, 'second.scene.json')
    writeFileSync(first, JSON.stringify(sampleScene), 'utf8')
    writeFileSync(second, JSON.stringify({ ...sampleScene, title: 'Second Scene' }), 'utf8')
    const target = join(scratch, 'scenes-out')
    expect(await run('--scene', first, '--scene', second, '--output', target, '--quiet')).toBe(0)
    const files = readdirSync(target).toSorted()
    expect(files).toEqual([
      'sample-1.scene.json',
      'sample-1.svg',
      'second-scene-2.scene.json',
      'second-scene-2.svg',
    ])
  })

  it('supports trim, padding, bleed and JSON scene summaries', async () => {
    const file = join(scratch, 'geometry.scene.json')
    writeFileSync(
      file,
      JSON.stringify({
        title: 'Geometry',
        width: 400,
        height: 200,
        elements: [{ type: 'rect', x: 100, y: 50, width: 120, height: 60, fill: '#000000' }],
      }),
      'utf8'
    )
    expect(await run('--scene', file, '--trim', '--padding', '10')).toBe(0)
    expect(out).toContain('viewBox="90 40 140 80"')
    expect(await run('--scene', file, '--bleed', '10')).toBe(0)
    expect(out).toContain('viewBox="-10 -10 420 220"')
    expect(await run('--scene', file, '--json')).toBe(0)
    const summary = JSON.parse(out) as { title: string; width: number; height: number }
    expect(summary).toMatchObject({ title: 'Geometry', width: 400, height: 200 })
  })

  it('writes preview and size sheets when sharp is present', async () => {
    if (!(await hasRasterSupport())) {
      return
    }
    const file = join(scratch, 'sheet.scene.json')
    writeFileSync(
      file,
      JSON.stringify({
        title: 'Sheet',
        width: 400,
        height: 200,
        elements: [{ type: 'rect', x: 100, y: 50, width: 120, height: 60, fill: '#000000' }],
      }),
      'utf8'
    )
    const target = join(scratch, 'sheet-out')
    expect(
      await run(
        '--scene',
        file,
        '--output',
        target,
        '--preview-background',
        'both',
        '--sizes',
        '16,32',
        '--sheet',
        '--quiet'
      )
    ).toBe(0)
    const files = readdirSync(target).toSorted()
    expect(files).toContain('sheet-preview.png')
    expect(files).toContain('sheet-sizes.png')
    expect(files).toContain('sheet-16.png')
    expect(files).toContain('sheet-32.png')
  })

  it('reports an invalid scene with its field path', async () => {
    const file = join(scratch, 'bad.scene.json')
    writeFileSync(
      file,
      JSON.stringify({
        elements: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: 'url(#x)' }],
      }),
      'utf8'
    )
    expect(await run('--scene', file)).toBe(2)
    expect(err).toContain('elements[0].fill')
  })

  it('loads CJK outlines for a Chinese scene', async () => {
    const file = join(scratch, 'cjk.scene.json')
    writeFileSync(
      file,
      JSON.stringify({
        textCase: 'preserve',
        width: 400,
        height: 200,
        elements: [{ type: 'text', text: '现实博客', x: 200, y: 80, size: 48, anchor: 'center' }],
      }),
      'utf8'
    )
    expect(await run('--scene', file)).toBe(0)
    expect(out).toContain('<path')
    expect(out).not.toContain('<text')
  })
})

describe('VERSION', () => {
  it('is substituted from the manifest by the build, not written down in the source', async () => {
    // The guard for a defect that had been invisible: `VERSION` was a literal `1.0.0` carrying a
    // comment saying it was read from the manifest, and no `define` existed to make that true. The
    // number was duplicated, so bumping `package.json` left `sigilgen --version` reporting the old
    // release — silently, and through a comment that read as though the problem had been handled.
    //
    // Asserting the wiring is what matters, not the value: because `define` reads `pkg.version` at
    // config-load time it follows the manifest on its own, so a test comparing the two would pass
    // even if the `define` were deleted. This fails if it is.
    const { default: config } = await import('../tsup.config')
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version: string
    }

    // Typed as a record, so the key is reached by index below: `noPropertyAccessFromIndexSignature`
    // is on, and it is the right rule here — the shape really is "whatever the build injected", not
    // a known set of names.
    const { define } = config as { define?: Record<string, string> }
    // oxlint-disable-next-line no-underscore-dangle -- the name comes from tsup's `define`
    expect(define?.['__SIGILGEN_VERSION__']).toBe(JSON.stringify(pkg.version))
  })

  it('reports a plain semver when running from unbuilt source', async () => {
    // The fallback path. `package.json` forbids prerelease and build metadata in `version`, so `0.0.0`
    // is the honest answer for source that has never been through a build, and keeping it bare means
    // the `--version` contract test above does not have to know the fallback exists.
    const { VERSION } = await import('../src/cli')
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
