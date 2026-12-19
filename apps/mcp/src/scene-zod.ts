/**
 * Derives the MCP server's scene input schema from Sigilgen's JSON Schema.
 *
 * `src/scene-schema.ts` is the single source of truth for the scene grammar. Translating its
 * JSON Schema subset into Zod keeps MCP argument validation and the library's normaliser in step:
 * adding an element type or field to the schema updates the tool surface without a second copy.
 */

import { z } from 'zod'
import { SCENE_JSON_SCHEMA, type JsonSchemaNode } from 'sigilgen'

/** Any Zod schema the converter can produce. */
type ZodType = z.ZodTypeAny

/** Reads a JSON object node, or `null` when the value is not an object. */
function asNode(value: unknown): JsonSchemaNode | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonSchemaNode)
    : null
}

/** Builds a union from a dynamic list, narrowing to Zod's tuple requirement. */
function unionOf(branches: readonly ZodType[]): ZodType {
  if (branches.length === 0) {
    return z.never()
  }
  if (branches.length === 1) {
    return branches[0] as ZodType
  }
  return z.union(branches as [ZodType, ZodType, ...ZodType[]])
}

/** Applies a JSON Schema description when present. */
function withDescription(schema: ZodType, node: JsonSchemaNode): ZodType {
  const description = node['description']
  return typeof description === 'string' && description !== ''
    ? schema.describe(description)
    : schema
}

/** Numeric bounds shared by number and integer schemas. */
function withNumberBounds(schema: z.ZodNumber, node: JsonSchemaNode): z.ZodNumber {
  let next = schema
  const minimum = node['minimum']
  if (typeof minimum === 'number') {
    next = next.min(minimum)
  }
  const maximum = node['maximum']
  if (typeof maximum === 'number') {
    next = next.max(maximum)
  }
  const exclusiveMinimum = node['exclusiveMinimum']
  if (typeof exclusiveMinimum === 'number') {
    next = next.gt(exclusiveMinimum)
  }
  const exclusiveMaximum = node['exclusiveMaximum']
  if (typeof exclusiveMaximum === 'number') {
    next = next.lt(exclusiveMaximum)
  }
  return next
}

/**
 * Converts one JSON Schema node into a Zod schema.
 *
 * @param root - The full schema, for `$defs` lookup.
 * @returns The Zod schema and a description of the root.
 */
export function zodFromJsonSchema(root: JsonSchemaNode): ZodType {
  const rawDefs = asNode(root['$defs']) ?? {}
  const resolvedDefs = new Map<string, ZodType>()
  const lazyDefs = new Map<string, ZodType>()

  /** Builds a named definition once. */
  function buildDef(name: string): ZodType {
    const cached = resolvedDefs.get(name)
    if (cached !== undefined) {
      return cached
    }
    const raw = asNode(rawDefs[name])
    if (raw === null) {
      throw new Error(`scene schema references unknown definition "${name}"`)
    }
    const built = convert(raw)
    resolvedDefs.set(name, built)
    return built
  }

  /** Returns a definition, wrapping recursive references in `z.lazy`. */
  function getDef(name: string): ZodType {
    const resolved = resolvedDefs.get(name)
    if (resolved !== undefined) {
      return resolved
    }
    const existing = lazyDefs.get(name)
    if (existing !== undefined) {
      return existing
    }
    const lazy = z.lazy(() => buildDef(name))
    lazyDefs.set(name, lazy)
    return lazy
  }

  /** Converts a primitive `type` keyword. */
  function convertType(type: string, node: JsonSchemaNode): ZodType {
    switch (type) {
      case 'string': {
        let schema = z.string()
        const minLength = node['minLength']
        if (typeof minLength === 'number') {
          schema = schema.min(minLength)
        }
        const maxLength = node['maxLength']
        if (typeof maxLength === 'number') {
          schema = schema.max(maxLength)
        }
        return schema
      }
      case 'number':
        return withNumberBounds(z.number(), node)
      case 'integer':
        return withNumberBounds(z.number().int(), node)
      case 'boolean':
        return z.boolean()
      case 'null':
        return z.null()
      case 'array': {
        const prefix = node['prefixItems']
        if (Array.isArray(prefix) && prefix.length > 0) {
          const items = prefix.map(item => {
            const child = asNode(item)
            if (child === null) {
              throw new Error('scene schema prefixItems must be schema objects')
            }
            return convert(child)
          })
          return z.tuple(items as [ZodType, ...ZodType[]])
        }
        const rawItems = asNode(node['items'])
        const itemSchema = rawItems === null ? z.unknown() : convert(rawItems)
        let schema = z.array(itemSchema)
        const minItems = node['minItems']
        if (typeof minItems === 'number') {
          schema = schema.min(minItems)
        }
        const maxItems = node['maxItems']
        if (typeof maxItems === 'number') {
          schema = schema.max(maxItems)
        }
        return schema
      }
      case 'object': {
        const rawProperties = asNode(node['properties']) ?? {}
        const required = new Set(
          Array.isArray(node['required'])
            ? node['required'].filter((entry): entry is string => typeof entry === 'string')
            : []
        )
        const shape: Record<string, ZodType> = {}
        for (const [key, value] of Object.entries(rawProperties)) {
          const child = asNode(value)
          if (child === null) {
            throw new Error(`scene schema property "${key}" must be an object`)
          }
          const converted = convert(child)
          shape[key] = required.has(key) ? converted : converted.optional()
        }
        const object = z.object(shape)
        const strict = node['additionalProperties'] === false
        return strict ? object.strict() : object.passthrough()
      }
      default:
        return z.unknown()
    }
  }

  /** Converts one schema node. */
  function convert(node: JsonSchemaNode): ZodType {
    const ref = node['$ref']
    if (typeof ref === 'string' && ref.startsWith('#/$defs/')) {
      return getDef(ref.slice('#/$defs/'.length))
    }
    if ('const' in node) {
      const value = node['const']
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        return withDescription(z.literal(value), node)
      }
      if (value === null) {
        return withDescription(z.null(), node)
      }
    }
    const choices = node['oneOf']
    if (Array.isArray(choices)) {
      const branches = choices.map(choice => {
        const child = asNode(choice)
        if (child === null) {
          throw new Error('scene schema oneOf entries must be objects')
        }
        return convert(child)
      })
      return withDescription(unionOf(branches), node)
    }
    const values = node['enum']
    if (Array.isArray(values)) {
      const strings = values.filter((value): value is string => typeof value === 'string')
      if (strings.length === values.length && strings.length > 0) {
        return withDescription(z.enum(strings as [string, ...string[]]), node)
      }
      const literals = values
        .map(value =>
          typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
            ? z.literal(value)
            : null
        )
        .filter((value): value is z.ZodLiteral<string | number | boolean> => value !== null)
      return withDescription(unionOf(literals), node)
    }
    const rawType = node['type']
    const types = Array.isArray(rawType)
      ? rawType.filter((entry): entry is string => typeof entry === 'string')
      : typeof rawType === 'string'
        ? [rawType]
        : []
    if (types.length === 0) {
      return z.unknown()
    }
    const nullable = types.includes('null')
    const concrete = types.filter(type => type !== 'null')
    const schemas = concrete.map(type => convertType(type, node))
    const base =
      schemas.length === 0
        ? z.null()
        : schemas.length === 1
          ? (schemas[0] as ZodType)
          : unionOf(schemas)
    return withDescription(nullable && schemas.length > 0 ? base.nullable() : base, node)
  }

  return convert(root)
}

/** Scene-document input schema derived from Sigilgen's JSON Schema. */
export const sceneDocumentSchema: ZodType = zodFromJsonSchema(SCENE_JSON_SCHEMA)
