/**
 * Builds the self-contained, cross-platform OpenCode plugin release bundle.
 *
 * The bundle carries the compiled plugin, its skill/command/agent definitions, the local Sigilgen
 * MCP server, the `sigilgen` library and the MCP server's production Node dependencies. Only the
 * OpenCode host runtime (`@opencode/plugin` and `effect`) and the optional `sharp` raster backend
 * are left out, so the same zip works on Windows, macOS and Linux with Node.js 22.12+.
 *
 * Run via `pnpm run release:opencode` (which builds the three packages first) or directly after the
 * packages have been built. The script writes `Sigilgen-OpenCode-Plugin-<version>.zip` into
 * `apps/opencode-plugin/release/` and verifies the bundled MCP server over stdio before zipping.
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

/** Absolute path to the repository root. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * One file stored in the release zip.
 *
 * @typedef {object} ZipEntry
 * @property {string} name - Forward-slash path inside the archive.
 * @property {Uint8Array | string} data - File contents.
 */

const CRC_TABLE = new Uint32Array(256).map((_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  return value >>> 0
})

/**
 * Computes the zip CRC-32 of a byte sequence.
 *
 * @param {Uint8Array} data - Bytes to checksum.
 * @returns {number} Unsigned 32-bit checksum.
 */
export function crc32(data) {
  let value = 0xffffffff
  for (const byte of data) {
    value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8)
  }
  return (value ^ 0xffffffff) >>> 0
}

/**
 * Creates a deterministic zip archive. Entries are sorted by name, timestamps are pinned to
 * 1980-01-01, and paths use forward slashes. UTF-8 filenames are flagged for every platform.
 *
 * @param {ReadonlyArray<ZipEntry>} entries - Files to store.
 * @returns {Buffer} The zip archive bytes.
 */
export function createZip(entries) {
  const sorted = entries.toSorted((a, b) => {
    if (a.name < b.name) return -1
    if (a.name > b.name) return 1
    return 0
  })
  const localParts = []
  const centralParts = []
  let offset = 0
  for (const entry of sorted) {
    const name = Buffer.from(entry.name.replaceAll('\\', '/'), 'utf8')
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)
    const compressed = deflateRawSync(data, { level: 9 })
    const checksum = crc32(data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0x0021, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    localParts.push(local, name, compressed)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0x0021, 14)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0o100644 * 0x10000, 38)
    central.writeUInt32LE(offset, 42)
    centralParts.push(central, name)
    offset += local.length + name.length + compressed.length
  }

  const centralDirectory = Buffer.concat(centralParts)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(sorted.length, 8)
  end.writeUInt16LE(sorted.length, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralDirectory, end])
}

/**
 * Rewrites the MCP package manifest for packing: pnpm's workspace `link:` becomes the published
 * library version so npm can resolve it inside the bundle install.
 *
 * @param {Record<string, unknown>} manifest - Original `apps/mcp/package.json`.
 * @param {string} libraryVersion - Version of the `sigilgen` library to require.
 * @returns {Record<string, unknown>} A new manifest with the dependency pinned.
 */
export function rewriteMcpManifest(manifest, libraryVersion) {
  return {
    ...manifest,
    dependencies: {
      ...manifest.dependencies,
      sigilgen: libraryVersion,
    },
  }
}

/**
 * Rewrites the plugin manifest for the bundle: its workspace `link:` dependency becomes the actual
 * MCP server version installed in the bundle's `node_modules`.
 *
 * @param {Record<string, unknown>} manifest - Original `apps/opencode-plugin/package.json`.
 * @param {string} mcpVersion - Version of the bundled `@sigilgen/mcp` package.
 * @returns {Record<string, unknown>} A new manifest with the dependency pinned.
 */
export function bundledPluginManifest(manifest, mcpVersion) {
  return {
    ...manifest,
    dependencies: {
      ...manifest.dependencies,
      '@sigilgen/mcp': mcpVersion,
    },
  }
}

/**
 * Builds the temporary package manifest used to install the bundle's production dependencies.
 *
 * @param {{ libraryTarball: string, mcpTarball: string, mcpSdkVersion: string, zodVersion: string }} input - Tarball names and installed dependency versions.
 * @returns {Record<string, unknown>} The manifest for `npm install`.
 */
export function createInstallManifest(input) {
  return {
    name: 'sigilgen-opencode-plugin-bundle',
    private: true,
    dependencies: {
      '@modelcontextprotocol/sdk': input.mcpSdkVersion,
      '@sigilgen/mcp': `file:../${input.mcpTarball}`,
      sigilgen: `file:../${input.libraryTarball}`,
      zod: input.zodVersion,
    },
  }
}

/**
 * Quotes an argument for a Windows `cmd.exe` command line.
 *
 * @param {string} value - Raw argument.
 * @returns {string} Quoted argument.
 */
function quoteWindows(value) {
  return /[\s"&|<>^()]/.test(value) ? `"${value.replaceAll('"', String.raw`\"`)}"` : value
}

/**
 * Runs an external command and throws a readable error with its output on failure.
 *
 * @param {string} command - Executable name.
 * @param {string[]} args - Arguments.
 * @param {string} cwd - Working directory.
 * @returns {string} Standard output.
 */
function run(command, args, cwd) {
  const windows = process.platform === 'win32'
  const result = spawnSync(
    windows ? `${quoteWindows(command)} ${args.map(quoteWindows).join(' ')}` : command,
    windows ? [] : args,
    {
      cwd,
      encoding: 'utf8',
      shell: windows,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    }
  )
  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
    throw new Error(`${command} ${args.join(' ')} failed in ${cwd}\n${output}`)
  }
  return result.stdout ?? ''
}

/**
 * Packs a package directory with npm and returns the tarball path.
 *
 * @param {string} cwd - Package directory to pack.
 * @param {string} destination - Directory for the tarball.
 * @returns {string} Absolute path to the generated `.tgz`.
 */
function npmPack(cwd, destination) {
  const output = run(
    'npm',
    ['pack', '--ignore-scripts', '--json', '--pack-destination', destination],
    cwd
  )
  const parsed = JSON.parse(output)
  const filename = parsed?.[0]?.filename
  if (typeof filename !== 'string' || filename === '') {
    throw new Error(`npm pack did not report a tarball in ${cwd}`)
  }
  return join(destination, filename)
}

/**
 * Reads and parses a JSON file.
 *
 * @param {string} file - Path to a JSON file.
 * @returns {unknown} Parsed JSON.
 */
function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

/**
 * Verifies that a bundled MCP server launches over stdio and answers initialize and tools/list.
 *
 * @param {string} entry - Path to the bundled MCP `dist/index.js`.
 */
function probeMcp(entry) {
  const messages = [
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'sigilgen-release-check', version: '1.0.0' },
      },
    }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    '',
  ].join('\n')
  const result = spawnSync(process.execPath, [entry], {
    input: messages,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.status !== 0) {
    throw new Error(
      `Bundled MCP server failed (status ${result.status})\n${result.stderr || result.stdout}`
    )
  }
  const output = result.stdout ?? ''
  for (const needle of ['"serverInfo":{"name":"sigilgen"', '"generate_logo"', '"explore_brand"']) {
    if (!output.includes(needle)) {
      throw new Error(`Bundled MCP server response is missing ${needle}`)
    }
  }
}

/**
 * Collects every file under a directory in deterministic order.
 *
 * @param {string} root - Directory to walk.
 * @param {string} prefix - Archive folder prefix.
 * @returns {ZipEntry[]} The file entries.
 */
function collectFiles(root, prefix) {
  const entries = []
  const walk = dir => {
    const names = readdirSync(dir).toSorted()
    for (const name of names) {
      const full = join(dir, name)
      const stats = statSync(full)
      if (stats.isDirectory()) {
        walk(full)
      } else if (stats.isFile()) {
        const archiveName = `${prefix}/${relative(root, full).split(sep).join('/')}`
        entries.push({ name: archiveName, data: readFileSync(full) })
      }
    }
  }
  walk(root)
  return entries
}

/**
 * Builds the release bundle and prints its path, size and SHA-256.
 */
function main() {
  const outFlag = process.argv.indexOf('--out')
  const outDir =
    outFlag !== -1 && process.argv[outFlag + 1]
      ? resolve(process.argv[outFlag + 1])
      : join(REPO_ROOT, 'apps', 'opencode-plugin', 'release')

  const libraryRoot = REPO_ROOT
  const mcpRoot = join(REPO_ROOT, 'apps', 'mcp')
  const pluginRoot = join(REPO_ROOT, 'apps', 'opencode-plugin')
  const library = readJson(join(libraryRoot, 'package.json'))
  const mcp = readJson(join(mcpRoot, 'package.json'))
  const plugin = readJson(join(pluginRoot, 'package.json'))

  const requiredBuilds = [
    join(libraryRoot, 'dist', 'index.js'),
    join(mcpRoot, 'dist', 'index.js'),
    join(pluginRoot, 'dist', 'index.js'),
    join(pluginRoot, 'dist', 'skill.js'),
  ]
  for (const file of requiredBuilds) {
    if (!existsSync(file)) {
      throw new Error(
        `Missing build output ${relative(REPO_ROOT, file)}. Run pnpm run release:opencode.`
      )
    }
  }

  const mcpSdkVersion = readJson(
    join(mcpRoot, 'node_modules', '@modelcontextprotocol', 'sdk', 'package.json')
  ).version
  const zodVersion = readJson(join(mcpRoot, 'node_modules', 'zod', 'package.json')).version
  if (typeof mcpSdkVersion !== 'string' || typeof zodVersion !== 'string') {
    throw new Error('Cannot read installed MCP SDK/zod versions; run pnpm --dir apps/mcp install.')
  }

  const work = mkdtempSync(join(tmpdir(), 'sigilgen-opencode-'))
  try {
    const libraryTarball = npmPack(libraryRoot, work)

    const mcpStage = join(work, 'mcp-package')
    mkdirSync(mcpStage, { recursive: true })
    cpSync(join(mcpRoot, 'dist'), join(mcpStage, 'dist'), { recursive: true })
    writeFileSync(
      join(mcpStage, 'package.json'),
      `${JSON.stringify(rewriteMcpManifest(mcp, library.version), null, 2)}\n`
    )
    const mcpTarball = npmPack(mcpStage, work)

    const installDir = join(work, 'install')
    mkdirSync(installDir, { recursive: true })
    writeFileSync(
      join(installDir, 'package.json'),
      `${JSON.stringify(
        createInstallManifest({
          libraryTarball: relative(work, libraryTarball),
          mcpTarball: relative(work, mcpTarball),
          mcpSdkVersion,
          zodVersion,
        }),
        null,
        2
      )}\n`
    )
    run(
      'npm',
      [
        'install',
        '--omit=dev',
        '--omit=optional',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--no-package-lock',
      ],
      installDir
    )

    const bundleName = `sigilgen-opencode-plugin-${plugin.version}`
    const stage = join(work, 'bundle', bundleName)
    mkdirSync(stage, { recursive: true })
    writeFileSync(
      join(stage, 'package.json'),
      `${JSON.stringify(bundledPluginManifest(plugin, mcp.version), null, 2)}\n`
    )
    cpSync(join(pluginRoot, 'dist'), join(stage, 'dist'), { recursive: true })
    cpSync(join(pluginRoot, 'README.md'), join(stage, 'README.md'))
    cpSync(join(libraryRoot, 'LICENSE'), join(stage, 'LICENSE'))

    const modules = join(installDir, 'node_modules')
    const bundledModules = join(stage, 'node_modules')
    renameSync(modules, bundledModules)
    rmSync(join(bundledModules, '.bin'), { recursive: true, force: true })
    rmSync(join(bundledModules, '.package-lock.json'), { force: true })

    const require = createRequire(join(stage, 'dist', 'index.js'))
    const mcpManifest = require.resolve('@sigilgen/mcp/package.json')
    const mcpEntry = join(dirname(mcpManifest), 'dist', 'index.js')
    if (!existsSync(mcpEntry)) {
      throw new Error(`Bundled MCP entry is missing: ${mcpEntry}`)
    }
    probeMcp(mcpEntry)

    const zipName = `Sigilgen-OpenCode-Plugin-${plugin.version}.zip`
    const zip = createZip(collectFiles(stage, bundleName))
    mkdirSync(outDir, { recursive: true })
    const zipPath = join(outDir, zipName)
    writeFileSync(zipPath, zip)
    const digest = createHash('sha256').update(zip).digest('hex')
    console.log(`${relative(REPO_ROOT, zipPath) || zipPath}`)
    console.log(`size: ${zip.length} bytes`)
    console.log(`sha256: ${digest}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
