export interface ZipEntry {
  name: string
  data: Uint8Array | string
}

export interface InstallManifestInput {
  libraryTarball: string
  mcpTarball: string
  mcpSdkVersion: string
  zodVersion: string
}

export const REPO_ROOT: string

export function crc32(data: Uint8Array): number
export function createZip(entries: readonly ZipEntry[]): Buffer
export function rewriteMcpManifest(
  manifest: Record<string, unknown>,
  libraryVersion: string
): Record<string, unknown>
export function bundledPluginManifest(
  manifest: Record<string, unknown>,
  mcpVersion: string
): Record<string, unknown>
export function createInstallManifest(input: InstallManifestInput): Record<string, unknown>
