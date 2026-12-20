import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  bundledPluginManifest,
  createInstallManifest,
  createZip,
  crc32,
  rewriteMcpManifest,
} from '../scripts/build-opencode-release.mjs'

interface ReadEntry {
  name: string
  data: Buffer
  crc: number
}

/**
 * Reads the local file headers of an archive written by `createZip`.
 *
 * @param zip - Archive bytes.
 * @returns Entries in stored order.
 */
function readLocalEntries(zip: Buffer): ReadEntry[] {
  const entries: ReadEntry[] = []
  let offset = 0
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    expect(zip.readUInt16LE(offset + 6)).toBe(0x0800)
    expect(zip.readUInt16LE(offset + 8)).toBe(8)
    const checksum = zip.readUInt32LE(offset + 14)
    const compressedSize = zip.readUInt32LE(offset + 18)
    const size = zip.readUInt32LE(offset + 22)
    const nameLength = zip.readUInt16LE(offset + 26)
    const extraLength = zip.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const dataStart = nameStart + nameLength + extraLength
    const data = inflateRawSync(zip.subarray(dataStart, dataStart + compressedSize))
    expect(data.length).toBe(size)
    entries.push({
      name: zip.subarray(nameStart, nameStart + nameLength).toString('utf8'),
      data: Buffer.from(data),
      crc: checksum,
    })
    offset = dataStart + compressedSize
  }
  expect(offset + 22).toBeLessThanOrEqual(zip.length)
  expect(zip.readUInt32LE(offset)).toBe(0x02014b50)
  expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50)
  expect(zip.readUInt16LE(zip.length - 12)).toBe(entries.length)
  return entries
}

describe('release zip writer', () => {
  it('computes standard CRC-32 checksums', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
    expect(crc32(Buffer.from('hello'))).toBe(0x3610a686)
  })

  it('writes sorted, compressed, UTF-8 entries deterministically', () => {
    const entries = [
      { name: 'sigilgen-plugin/README.md', data: 'hello' },
      { name: 'sigilgen-plugin/docs/咖啡.txt', data: '咖啡' },
    ]
    const zip = createZip(entries)
    const reordered = createZip(entries.toReversed())
    expect(reordered.equals(zip)).toBe(true)
    const parsed = readLocalEntries(zip)
    expect(parsed.map(entry => entry.name)).toEqual([
      'sigilgen-plugin/README.md',
      'sigilgen-plugin/docs/咖啡.txt',
    ])
    expect(parsed[0]?.data.toString('utf8')).toBe('hello')
    expect(parsed[1]?.data.toString('utf8')).toBe('咖啡')
    expect(parsed[0]?.crc).toBe(crc32(Buffer.from('hello')))
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50)
  })
})

describe('release manifests', () => {
  it('pins the workspace link in the MCP manifest without mutating the source', () => {
    const source = {
      name: '@sigilgen/mcp',
      dependencies: {
        '@modelcontextprotocol/sdk': '^1.20.0',
        sigilgen: 'link:../..',
        zod: '^3.25.0',
      },
    }
    const rewritten = rewriteMcpManifest(source, '1.1.0')
    expect(rewritten['dependencies']).toEqual({
      '@modelcontextprotocol/sdk': '^1.20.0',
      sigilgen: '1.1.0',
      zod: '^3.25.0',
    })
    expect(source.dependencies.sigilgen).toBe('link:../..')
  })

  it('pins the bundled MCP version in the plugin manifest', () => {
    const source = {
      name: '@sigilgen/opencode-plugin',
      dependencies: {
        '@opencode/plugin': '^2.6.5',
        '@sigilgen/mcp': 'link:../mcp',
      },
    }
    const rewritten = bundledPluginManifest(source, '0.3.0')
    expect(rewritten['dependencies']).toEqual({
      '@opencode/plugin': '^2.6.5',
      '@sigilgen/mcp': '0.3.0',
    })
    expect(source.dependencies['@sigilgen/mcp']).toBe('link:../mcp')
  })

  it('builds the temporary install manifest from the packed tarballs', () => {
    expect(
      createInstallManifest({
        libraryTarball: 'sigilgen-1.1.0.tgz',
        mcpTarball: 'sigilgen-mcp-0.3.0.tgz',
        mcpSdkVersion: '1.32.2',
        zodVersion: '3.25.76',
      })
    ).toEqual({
      name: 'sigilgen-opencode-plugin-bundle',
      private: true,
      dependencies: {
        '@modelcontextprotocol/sdk': '1.32.2',
        '@sigilgen/mcp': 'file:../sigilgen-mcp-0.3.0.tgz',
        sigilgen: 'file:../sigilgen-1.1.0.tgz',
        zod: '3.25.76',
      },
    })
  })
})
