/**
 * Local recipe cache shared by the MCP server and the CLI.
 *
 * The MCP server itself never calls a model or the network. MCP clients already have a model: they
 * author a candidate recipe themselves and submit it to the server for deterministic validation, QA
 * and preview. Accepted recipes are stored in this validated JSON cache and then rendered offline by
 * the normal generator through `extraRecipes`.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { normaliseRecipeLibrary, type SymbolRecipe } from 'sigilgen'

/** Environment variables read by the cache client. */
export type CacheEnv = Record<string, string | undefined>

/**
 * Resolves the recipe cache path used by MCP and CLI.
 *
 * @param env - Environment map.
 * @returns An absolute path; defaults to `~/.sigilgen/recipes.json`.
 */
export function recipeCachePath(env: CacheEnv): string {
  const configured = env['SIGILGEN_RECIPE_CACHE']
  if (configured !== undefined && configured.trim() !== '') {
    return resolve(configured.trim())
  }
  return join(homedir(), '.sigilgen', 'recipes.json')
}

/**
 * Reads and validates the cached recipe library.
 *
 * @param env - Environment map.
 * @returns Cached recipes, or an empty list when the file does not exist.
 * @throws {Error} When the cache exists but is not a valid recipe library.
 */
export async function readRecipeCache(env: CacheEnv): Promise<SymbolRecipe[]> {
  const path = recipeCachePath(env)
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return normaliseRecipeLibrary(parsed)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`recipe cache ${path} is invalid: ${message}`, { cause: error })
  }
}

/**
 * Writes a validated recipe library to the cache path.
 *
 * @param env - Environment map.
 * @param recipes - Recipes to write.
 */
export async function writeRecipeCache(
  env: CacheEnv,
  recipes: readonly SymbolRecipe[]
): Promise<void> {
  const path = recipeCachePath(env)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify({ version: 1, recipes }, null, 2)}\n`, 'utf8')
}
