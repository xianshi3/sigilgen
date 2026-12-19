/**
 * A drawing document for logos.
 *
 * The generator answers "what mark should this brand have" from the curated brain. This module answers
 * a different question: "what did the reader or a model actually draw". A scene is an explicit,
 * ordered list of flat shapes, text runs and pictograms; the same scene always serialises to the same
 * SVG bytes, and it never contains a paint server, filter, mask or image.
 *
 * Scenes are deliberately separate from the engines. An engine is a design decision maker, while a
 * scene is a document. That separation is what lets a generated mark be imported into an editor and
 * changed without changing the generator's output, and it is what lets an MCP client compose a mark
 * from primitives without claiming to have guessed a mood.
 */

import {
  FONTS,
  findCjkFont,
  findFont,
  findIcon,
  findPalette,
  isCjkFontId,
  isKnownFontId,
} from './brain/index'
import type { FontEntry, LogoResult, PaletteEntry, SVGElement } from './types'
import { fmt, clamp, round } from './format'
import { isSafePathData, parsePath, pathBounds, transformPath } from './path'
import {
  cutRectPath,
  dotsPath,
  gridPath,
  openArcPath,
  polygonPath,
  polylinePath,
  ringPath,
  sectorPath,
  starPath,
  type Point,
} from './geometry'
import { booleanPolygons, orientPolygon, polygonsPath, type Polygon } from './boolean'
import { fitText, opticalTracking } from './engines/metrics'
import {
  hasCjk,
  measureTextInk,
  mergeFonts,
  normaliseText,
  placeTextInk,
  textPath,
  type TextInkMetrics,
} from './text'
import { serialiseDocument } from './serializer'

/** Largest canvas a scene may declare, in user units. */
export const SCENE_MIN_SIZE = 16

/** Largest canvas a scene may declare, in user units. */
export const SCENE_MAX_SIZE = 4096

/** Default canvas size for a new scene. */
export const SCENE_DEFAULT_SIZE = 512

/** Most elements one scene may hold. */
export const SCENE_MAX_ELEMENTS = 256

/** Most characters one text run may hold. */
export const SCENE_MAX_TEXT = 80

/** Most vertices one polygon may hold. */
export const SCENE_MAX_POINTS = 256

/** Most characters one path's data may hold. */
export const SCENE_MAX_PATH = 20_000

/** Palette roles a scene colour may name instead of a literal. */
export const SCENE_COLOUR_ROLES = [
  'primary',
  'secondary',
  'accent',
  'highlight',
  'background',
] as const

/** A palette role. */
export type SceneColourRole = (typeof SCENE_COLOUR_ROLES)[number]

/** A colour literal or palette role. */
export type SceneColour = string

/**
 * A problem in a scene document.
 *
 * Scenes come from storage and from language models, so every failure has to name the element it
 * belongs to. A generic `Error` would make a bad coordinate indistinguishable from a bad font id.
 */
export class SceneError extends Error {
  /** Field path of the failing value, e.g. `elements[0].height`, when known. */
  path?: string

  /**
   * @param message - Human-readable explanation, including the element index when known.
   * @param path - Optional field path of the failing value.
   */
  constructor(message: string, path?: string) {
    super(message)
    this.name = 'SceneError'
    this.path = path
  }
}

/** Fields shared by every scene element. */
export interface SceneElementBase {
  /** Stable identifier, unique inside the scene. */
  id: string
  /** Human-readable layer name, shown in the studio. */
  name?: string
  /** Hidden elements stay in the document and are skipped when drawing. */
  hidden?: boolean
  /** Translation applied after the element's own geometry, in user units. */
  translate?: [number, number]
  /** Clockwise rotation around the element's own centre, in degrees. */
  rotate?: number
  /** Uniform scale around the element's own centre. */
  scale?: number
  /** Opacity from 0 to 1. */
  opacity?: number
  /** Fill colour or palette role. Defaults to `primary` when the scene has a palette. */
  fill?: SceneColour
  /** Stroke colour or palette role, or `none`. */
  stroke?: SceneColour
  /** Stroke width in user units. Defaults to 2 when a stroke is present. */
  strokeWidth?: number
  /**
   * Stroke end caps. Defaults to `round` when omitted; set `butt` for ruled and machined geometry
   * where a rounded terminal would look soft.
   */
  strokeLinecap?: 'butt' | 'round' | 'square'
  /**
   * Stroke corner joins. Defaults to `round` when omitted; set `miter` for crisp 90° and 45°
   * corners, optionally with {@link strokeMiterlimit}.
   */
  strokeLinejoin?: 'miter' | 'round' | 'bevel'
  /** Miter join limit (1–20) when `strokeLinejoin` is `miter`. SVG's default is 4. */
  strokeMiterlimit?: number
  /** Dash pattern in user units (SVG `stroke-dasharray`), e.g. `[8, 6]` for drafting guides. */
  dash?: number[]
  /** Fill rule for paths that cut holes with sub-paths. */
  fillRule?: 'nonzero' | 'evenodd'
}

/** A rectangle. */
export interface SceneRect extends SceneElementBase {
  type: 'rect'
  x: number
  y: number
  width: number
  height: number
  /** Corner radius. */
  rx?: number
  /** Chamfered corners: one cut distance, or `[top-left, top-right, bottom-right, bottom-left]`. */
  cut?: number | [number, number, number, number]
}

/** A circle. */
export interface SceneCircle extends SceneElementBase {
  type: 'circle'
  cx: number
  cy: number
  r: number
}

/** An ellipse. */
export interface SceneEllipse extends SceneElementBase {
  type: 'ellipse'
  cx: number
  cy: number
  rx: number
  ry: number
}

/** A closed polygon. */
export interface ScenePolygon extends SceneElementBase {
  type: 'polygon'
  /** Vertices in drawing order, in user units. */
  points: [number, number][]
  /** Optional inner rings cut out of the polygon, each wound opposite to the outer ring. */
  holes?: [number, number][][]
}

/** A straight line segment. */
export interface SceneLine extends SceneElementBase {
  type: 'line'
  x1: number
  y1: number
  x2: number
  y2: number
}

/** An open or closed polyline. */
export interface ScenePolyline extends SceneElementBase {
  type: 'polyline'
  points: [number, number][]
  /** Whether the last point joins the first. Defaults to `false`. */
  closed?: boolean
}

/** An open elliptical arc stroke. */
export interface SceneArc extends SceneElementBase {
  type: 'arc'
  cx: number
  cy: number
  rx: number
  ry: number
  /** Start angle in degrees, clockwise on screen. Defaults to `0`. */
  from?: number
  /** End angle in degrees, clockwise on screen. Defaults to `180`. */
  to?: number
}

/** A filled pie or annular sector. */
export interface SceneSector extends SceneElementBase {
  type: 'sector'
  cx: number
  cy: number
  rx: number
  ry: number
  /** Inner radius; `0` (the default) gives a solid wedge. */
  inner?: number
  /** Start angle in degrees. Defaults to `0`. */
  from?: number
  /** End angle in degrees. Defaults to `90`. */
  to?: number
}

/** A compact dot matrix inside a box. */
export interface SceneDots extends SceneElementBase {
  type: 'dots'
  x: number
  y: number
  width: number
  height: number
  /** Columns of dots. */
  columns: number
  /** Rows of dots. */
  rows: number
  /** Dot radius; derived from the cell when omitted. */
  radius?: number
}

/** A ruled grid inside a box. */
export interface SceneGrid extends SceneElementBase {
  type: 'grid'
  x: number
  y: number
  width: number
  height: number
  /** Number of columns (cells); draws `columns - 1` interior vertical rules. */
  columns: number
  /** Number of rows (cells); draws `rows - 1` interior horizontal rules. */
  rows: number
  /** Inset of each rule from the box edge. Defaults to `0`. */
  inset?: number
}

/** A polygon boolean operand shape. */
export type SceneBooleanShape =
  | { type: 'rect'; x: number; y: number; width: number; height: number; rx?: number }
  | { type: 'circle'; cx: number; cy: number; r: number }
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { type: 'polygon'; points: [number, number][] }

/** A boolean combination of simple shapes, rendered as one path. */
export interface SceneBoolean extends SceneElementBase {
  type: 'boolean'
  /** Union, subtraction (`shapes[0] − shapes[1] − …`) or intersection. */
  operation: 'union' | 'subtract' | 'intersect'
  /** Two or more operand shapes, combined left to right. */
  shapes: SceneBooleanShape[]
}

/** A group of child elements transformed and painted as one unit. */
export interface SceneGroup extends SceneElementBase {
  type: 'group'
  /** Child elements in paint order. */
  children: SceneElement[]
}

/** A star with alternating outer and inner radii. */
export interface SceneStar extends SceneElementBase {
  type: 'star'
  cx: number
  cy: number
  outer: number
  inner: number
  /** Number of points. */
  points: number
  /** Rotation of the first point, in degrees; `-90` points up. */
  rotation?: number
}

/** A ring: an outline with a concentric hole. */
export interface SceneRing extends SceneElementBase {
  type: 'ring'
  cx: number
  cy: number
  rx: number
  ry: number
  /** Ring thickness. */
  weight: number
}

/** Arbitrary path data, validated before it is emitted. */
export interface ScenePath extends SceneElementBase {
  type: 'path'
  d: string
}

/** A text run set from the brain's own outlines. */
export interface SceneText extends SceneElementBase {
  type: 'text'
  /**
   * Letters A–Z (plus lowercase in `preserve` case), digits 0–9, spaces, punctuation and curated Han
   * characters; other characters are removed.
   */
  text: string
  /** A brain font id. Defaults to the scene's font, then `inter-regular`. */
  font?: string
  /** Left edge of the text box, or the anchor x when `size` is given. */
  x: number
  /** Top edge of the text box, or the anchor y when `size` is given. */
  y: number
  /** Box width the run is fitted into. Present in box mode. */
  width?: number
  /** Box height the run is fitted into. Present in box mode. */
  height?: number
  /** Cap height for ink-anchor placement; switches the element from box mode to anchor mode. */
  size?: number
  /** Which horizontal ink edge sits at `x` in anchor mode. Defaults to `left`. */
  anchor?: 'left' | 'center' | 'right'
  /** Whether `y` in anchor mode is the cap top or the baseline. Defaults to `cap-top`. */
  baseline?: 'cap-top' | 'baseline'
  /** Whether the run is uppercased or keeps its case. Defaults to the scene's `textCase`. */
  textCase?: 'upper' | 'preserve'
  /** Tracking as a fraction of cap height; positive opens the letters. */
  tracking?: number
}

/** A pictogram from the brain, fitted into a square box. */
export interface SceneIcon extends SceneElementBase {
  type: 'icon'
  /** A brain icon key. */
  key: string
  /** Left edge of the icon box. */
  x: number
  /** Top edge of the icon box. */
  y: number
  /** Box width and height. */
  size: number
}

/** One drawable element. */
export type SceneElement =
  | SceneRect
  | SceneCircle
  | SceneEllipse
  | ScenePolygon
  | SceneStar
  | SceneRing
  | ScenePath
  | SceneText
  | SceneIcon
  | SceneLine
  | ScenePolyline
  | SceneArc
  | SceneSector
  | SceneDots
  | SceneGrid
  | SceneBoolean
  | SceneGroup

/**
 * An element as a caller supplies it, before ids have been assigned.
 *
 * The helper distributes over the union, so each variant keeps its own discriminator and only `id`
 * becomes optional; group children are recursive specs.
 */
type WithOptionalId<T> = T extends unknown ? Omit<T, 'id'> & { id?: string } : never

/** An element as a caller supplies it, before ids have been assigned. */
export type SceneElementSpec =
  | WithOptionalId<Exclude<SceneElement, SceneGroup>>
  | (Omit<SceneGroup, 'id' | 'children'> & { id?: string; children?: SceneElementSpec[] })

/** A complete drawing document. */
export interface LogoScene {
  /** Schema version. Only `1` is understood. */
  version: 1
  /** Optional document name, used for file names and layer panels. */
  title?: string
  /** Legacy square canvas size: equal to `width` for compatibility with square-only callers. */
  size: number
  /** Canvas width in user units. */
  width: number
  /** Canvas height in user units. */
  height: number
  /** Palette id used to resolve roles, or `null` for literal colours only. */
  palette: string | null
  /** Default font id for text runs, or `null`. */
  font: string | null
  /** Background colour or palette role, or `null` for transparency. */
  background: SceneColour | null
  /** Whether scene text is uppercased by default or preserves its original case. */
  textCase: 'upper' | 'preserve'
  /** Elements in paint order, first at the bottom. */
  elements: SceneElement[]
}

/** A scene as a caller supplies it, before normalisation. */
export interface LogoSceneSpec {
  version?: 1
  title?: string
  /** Square canvas size; used when width/height/aspect are not given. */
  size?: number
  /** Canvas width; height defaults to `size` or to width divided by `aspect`. */
  width?: number
  /** Canvas height; width defaults to `size`. */
  height?: number
  /** Width divided by height when width and height are not both supplied. */
  aspect?: number
  palette?: string | null
  font?: string | null
  background?: SceneColour | null
  /** Default text case for runs that do not choose one. Defaults to `upper`. */
  textCase?: 'upper' | 'preserve'
  elements?: SceneElementSpec[]
}

/** A rectangle in user units. */
export interface SceneBounds {
  x: number
  y: number
  width: number
  height: number
}

/** True when the value is a plain object rather than an array or `null`. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reads a finite number, or throws a scene error. */
function numberField(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SceneError(`${label} must be a finite number`)
  }
  return value
}

/** Reads an optional finite number. */
function optionalNumber(value: unknown, label: string, fallback: number): number {
  return value === undefined || value === null ? fallback : numberField(value, label)
}

/** Reads an optional string. */
function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new SceneError(`${label} must be a string`)
  }
  return value.trim() === '' ? undefined : value.trim()
}

/** Limits a coordinate to a generous band around the canvas. */
function clampCoordinate(value: number, size: number): number {
  return round(clamp(value, -size * 4, size * 5))
}

/** Requires a positive size and clamps it to a drawable band. */
function positiveSize(value: unknown, label: string, size: number): number {
  const number = numberField(value, label)
  if (number <= 0) {
    throw new SceneError(`${label} must be greater than zero`)
  }
  return round(clamp(number, 0.01, size * 4))
}

/** Resolves a colour role or validates a literal. */
function resolvePaint(
  value: string | null | undefined,
  palette: PaletteEntry | null,
  fallback: string
): string {
  if (value === undefined || value === null) {
    return fallback
  }
  const trimmed = value.trim()
  const lowered = trimmed.toLowerCase()
  if (lowered === 'none' || lowered === 'transparent') {
    return 'none'
  }
  if ((SCENE_COLOUR_ROLES as readonly string[]).includes(lowered)) {
    if (palette === null) {
      throw new SceneError(`colour role "${lowered}" needs a palette`)
    }
    switch (lowered) {
      case 'primary':
        return palette.primary
      case 'secondary':
        return palette.secondary
      case 'accent':
        return palette.accent
      case 'highlight':
        return palette.highlight ?? palette.accent
      case 'background':
        return palette.background ?? 'none'
    }
  }
  if (!/^(#[0-9a-f]{3,8}|[a-zA-Z]+|currentColor)$/i.test(trimmed)) {
    throw new SceneError(`unsafe colour value ${JSON.stringify(trimmed)}`)
  }
  return trimmed
}

/** Validates a colour now and keeps the original role for later palette changes. */
function validatePaint(
  value: unknown,
  palette: PaletteEntry | null,
  label: string
): SceneColour | undefined {
  const text = optionalString(value, label)
  if (text === undefined) {
    return undefined
  }
  try {
    resolvePaint(text, palette, 'none')
  } catch (error) {
    if (error instanceof SceneError && !error.message.startsWith(label)) {
      throw new SceneError(`${label}: ${error.message}`)
    }
    throw error
  }
  return text
}

/** Makes an id unique, deterministically. */
function uniqueId(base: string, used: Set<string>): string {
  const clean = base.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  const stem = clean === '' ? 'element' : clean
  let candidate = stem
  let counter = 2
  while (used.has(candidate)) {
    candidate = `${stem}-${counter}`
    counter += 1
  }
  used.add(candidate)
  return candidate
}

/** Reads an optional enum field. */
function optionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string
): T | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new SceneError(`${label} must be one of ${allowed.map(item => `"${item}"`).join(', ')}`)
  }
  return value as T
}

/** Reads an optional dash pattern: one to eight positive lengths, in user units. */
function readDash(value: unknown, index: number, size: number): number[] | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) {
    throw new SceneError(`element ${index + 1}: dash must be an array of 1 to 8 positive numbers`)
  }
  return value.map((entry, entryIndex) => {
    const number = numberField(entry, `element ${index + 1} dash ${entryIndex + 1}`)
    if (number <= 0) {
      throw new SceneError(`element ${index + 1}: dash ${entryIndex + 1} must be greater than zero`)
    }
    return round(clamp(number, 0.01, size * 4))
  })
}

/** Reads the shared fields of an element. */
function commonFields(
  raw: Record<string, unknown>,
  index: number,
  size: number,
  palette: PaletteEntry | null,
  used: Set<string>
): SceneElementBase {
  const id = uniqueId(
    optionalString(raw['id'], `element ${index + 1} id`) ?? `element-${index + 1}`,
    used
  )
  const translateRaw = raw['translate']
  let translate: [number, number] | undefined
  if (translateRaw !== undefined && translateRaw !== null) {
    if (!Array.isArray(translateRaw) || translateRaw.length !== 2) {
      throw new SceneError(`element ${index + 1}: translate must be [x, y]`)
    }
    translate = [
      clampCoordinate(numberField(translateRaw[0], `element ${index + 1} translate x`), size),
      clampCoordinate(numberField(translateRaw[1], `element ${index + 1} translate y`), size),
    ]
  }
  const rotate = optionalNumber(raw['rotate'], `element ${index + 1} rotate`, 0)
  const scale = optionalNumber(raw['scale'], `element ${index + 1} scale`, 1)
  const opacity = optionalNumber(raw['opacity'], `element ${index + 1} opacity`, 1)
  const strokeWidth = optionalNumber(raw['strokeWidth'], `element ${index + 1} strokeWidth`, 2)
  const strokeLinecap = optionalEnum(
    raw['strokeLinecap'],
    ['butt', 'round', 'square'] as const,
    `element ${index + 1}: strokeLinecap`
  )
  const strokeLinejoin = optionalEnum(
    raw['strokeLinejoin'],
    ['miter', 'round', 'bevel'] as const,
    `element ${index + 1}: strokeLinejoin`
  )
  const miterRaw = raw['strokeMiterlimit']
  const strokeMiterlimit =
    miterRaw === undefined || miterRaw === null
      ? undefined
      : round(clamp(numberField(miterRaw, `element ${index + 1} strokeMiterlimit`), 1, 20))
  const dash = readDash(raw['dash'], index, size)
  const { fillRule } = raw
  if (fillRule !== undefined && fillRule !== 'nonzero' && fillRule !== 'evenodd') {
    throw new SceneError(`element ${index + 1}: fillRule must be "nonzero" or "evenodd"`)
  }
  return {
    id,
    name: optionalString(raw['name'], `element ${index + 1} name`),
    hidden: raw['hidden'] === true,
    translate,
    rotate: round(clamp(rotate, -3600, 3600)),
    scale: round(clamp(scale, 0.05, 20)),
    opacity: round(clamp(opacity, 0, 1)),
    fill: validatePaint(raw['fill'], palette, `element ${index + 1} fill`),
    stroke: validatePaint(raw['stroke'], palette, `element ${index + 1} stroke`),
    strokeWidth: round(clamp(strokeWidth, 0, size / 2)),
    strokeLinecap,
    strokeLinejoin,
    strokeMiterlimit,
    dash,
    fillRule: fillRule as 'nonzero' | 'evenodd' | undefined,
  }
}

/** Reads a point list with a minimum vertex count. */
function readPointList(
  value: unknown,
  index: number,
  size: number,
  minPoints: number,
  label: string
): [number, number][] {
  if (!Array.isArray(value) || value.length < minPoints || value.length > SCENE_MAX_POINTS) {
    throw new SceneError(
      `element ${index + 1}: ${label} needs ${minPoints} to ${SCENE_MAX_POINTS} points`
    )
  }
  const points: [number, number][] = []
  for (const [pointIndex, point] of value.entries()) {
    if (!Array.isArray(point) || point.length !== 2) {
      throw new SceneError(`element ${index + 1}: point ${pointIndex + 1} must be [x, y]`)
    }
    points.push([
      clampCoordinate(
        numberField(point[0], `element ${index + 1} point ${pointIndex + 1} x`),
        size
      ),
      clampCoordinate(
        numberField(point[1], `element ${index + 1} point ${pointIndex + 1} y`),
        size
      ),
    ])
  }
  return points
}

/** Reads a polygon's vertex list. */
function readPoints(value: unknown, index: number, size: number): [number, number][] {
  return readPointList(value, index, size, 3, 'polygon')
}

/** Reads optional polygon holes, each a closed ring. */
function readHoles(value: unknown, index: number, size: number): [number, number][][] | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (!Array.isArray(value) || value.length > 8) {
    throw new SceneError(`element ${index + 1}: holes must be an array of up to 8 point lists`)
  }
  return value.map(hole => readPointList(hole, index, size, 3, 'hole'))
}

/** Reads an integer field clamped into a range. */
function integerField(value: unknown, label: string, min: number, max: number): number {
  return Math.round(clamp(numberField(value, label), min, max))
}

/** Reads the textCase enum. */
function readTextCase(value: unknown, label: string): 'upper' | 'preserve' | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (value !== 'upper' && value !== 'preserve') {
    throw new SceneError(`${label} must be "upper" or "preserve"`)
  }
  return value
}

/** Reads one operand shape of a boolean element. */
function readBooleanShape(
  raw: unknown,
  index: number,
  shapeIndex: number,
  size: number
): SceneBooleanShape {
  const label = `element ${index + 1} shape ${shapeIndex + 1}`
  if (!isRecord(raw)) {
    throw new SceneError(`${label} must be an object`)
  }
  switch (raw['type']) {
    case 'rect': {
      const width = positiveSize(raw['width'], `${label} width`, size)
      const height = positiveSize(raw['height'], `${label} height`, size)
      const rx = optionalNumber(raw['rx'], `${label} rx`, 0)
      return {
        type: 'rect',
        x: clampCoordinate(numberField(raw['x'], `${label} x`), size),
        y: clampCoordinate(numberField(raw['y'], `${label} y`), size),
        width,
        height,
        rx: rx > 0 ? round(clamp(rx, 0, Math.min(width, height) / 2)) : undefined,
      }
    }
    case 'circle':
      return {
        type: 'circle',
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        r: positiveSize(raw['r'], `${label} r`, size),
      }
    case 'ellipse':
      return {
        type: 'ellipse',
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        rx: positiveSize(raw['rx'], `${label} rx`, size),
        ry: positiveSize(raw['ry'], `${label} ry`, size),
      }
    case 'polygon':
      return {
        type: 'polygon',
        points: readPointList(raw['points'], index, size, 3, `shape ${shapeIndex + 1}`),
      }
    default:
      throw new SceneError(
        `${label}: unknown shape type ${JSON.stringify(raw['type'])}; expected rect, circle, ellipse or polygon`
      )
  }
}

/** Converts an operand shape into a sampled polygon for boolean evaluation. */
function booleanShapeToPolygon(shape: SceneBooleanShape): Point[] {
  switch (shape.type) {
    case 'rect': {
      const radius = shape.rx ?? 0
      if (radius <= 0) {
        return [
          { x: shape.x, y: shape.y },
          { x: shape.x + shape.width, y: shape.y },
          { x: shape.x + shape.width, y: shape.y + shape.height },
          { x: shape.x, y: shape.y + shape.height },
        ]
      }
      const points: Point[] = []
      const corners = [
        { cx: shape.x + shape.width - radius, cy: shape.y + radius, start: -90 },
        { cx: shape.x + shape.width - radius, cy: shape.y + shape.height - radius, start: 0 },
        { cx: shape.x + radius, cy: shape.y + shape.height - radius, start: 90 },
        { cx: shape.x + radius, cy: shape.y + radius, start: 180 },
      ]
      for (const corner of corners) {
        for (let step = 0; step <= 8; step++) {
          const angle = ((corner.start + (90 * step) / 8) * Math.PI) / 180
          points.push({
            x: corner.cx + radius * Math.cos(angle),
            y: corner.cy + radius * Math.sin(angle),
          })
        }
      }
      return points
    }
    case 'circle': {
      const points: Point[] = []
      for (let step = 0; step < 64; step++) {
        const angle = (step / 64) * Math.PI * 2
        points.push({
          x: shape.cx + shape.r * Math.cos(angle),
          y: shape.cy + shape.r * Math.sin(angle),
        })
      }
      return points
    }
    case 'ellipse': {
      const points: Point[] = []
      for (let step = 0; step < 64; step++) {
        const angle = (step / 64) * Math.PI * 2
        points.push({
          x: shape.cx + shape.rx * Math.cos(angle),
          y: shape.cy + shape.ry * Math.sin(angle),
        })
      }
      return points
    }
    case 'polygon':
      return shape.points.map(([x, y]) => ({ x, y }))
  }
}

/** Maximum nesting depth for grouped elements. */
const MAX_GROUP_DEPTH = 4

/** Mutable count of normalised elements, including group children. */
interface ElementCounter {
  count: number
}

/** Formats a cut distance or per-corner tuple for a rect. */
function readCut(
  value: unknown,
  index: number,
  width: number,
  height: number
): number | [number, number, number, number] | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  const limit = Math.min(width, height) / 2
  if (typeof value === 'number') {
    const cut = round(clamp(numberField(value, `element ${index + 1} cut`), 0, limit))
    return cut > 0 ? cut : undefined
  }
  if (!Array.isArray(value) || value.length !== 4) {
    throw new SceneError(
      `element ${index + 1}: cut must be a number or [topLeft, topRight, bottomRight, bottomLeft]`
    )
  }
  const cuts = value.map((entry, corner) =>
    round(clamp(numberField(entry, `element ${index + 1} cut ${corner + 1}`), 0, limit))
  ) as [number, number, number, number]
  return cuts.some(entry => entry > 0) ? cuts : undefined
}

/** Normalises one raw element. */
function normaliseElement(
  raw: unknown,
  size: number,
  palette: PaletteEntry | null,
  defaultFont: string | null,
  used: Set<string>,
  counter: ElementCounter,
  depth: number,
  sceneTextCase: 'upper' | 'preserve',
  pathPrefix: string
): SceneElement {
  if (counter.count >= SCENE_MAX_ELEMENTS) {
    throw new SceneError(
      `scene has more than ${SCENE_MAX_ELEMENTS} elements; the limit is ${SCENE_MAX_ELEMENTS}`
    )
  }
  if (depth > MAX_GROUP_DEPTH) {
    throw new SceneError(`groups may not nest deeper than ${MAX_GROUP_DEPTH} levels`)
  }
  const index = counter.count
  counter.count += 1
  if (!isRecord(raw)) {
    throw new SceneError(`element ${index + 1} must be an object`)
  }
  const common = commonFields(raw, index, size, palette, used)
  const { type } = raw
  const label = `element ${index + 1}`
  switch (type) {
    case 'rect': {
      const x = clampCoordinate(numberField(raw['x'], `${label} x`), size)
      const y = clampCoordinate(numberField(raw['y'], `${label} y`), size)
      const width = positiveSize(raw['width'], `${label} width`, size)
      const height = positiveSize(raw['height'], `${label} height`, size)
      const rx = optionalNumber(raw['rx'], `${label} rx`, 0)
      const cut = readCut(raw['cut'], index, width, height)
      return {
        ...common,
        type,
        x,
        y,
        width,
        height,
        rx: round(clamp(rx, 0, Math.min(width, height) / 2)),
        cut,
      }
    }
    case 'circle': {
      const r = positiveSize(raw['r'], `${label} r`, size)
      return {
        ...common,
        type,
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        r,
      }
    }
    case 'ellipse': {
      return {
        ...common,
        type,
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        rx: positiveSize(raw['rx'], `${label} rx`, size),
        ry: positiveSize(raw['ry'], `${label} ry`, size),
      }
    }
    case 'polygon': {
      const holes = readHoles(raw['holes'], index, size)
      return {
        ...common,
        type,
        points: readPoints(raw['points'], index, size),
        ...(holes === undefined ? {} : { holes }),
      }
    }
    case 'line': {
      const stroke = common.stroke ?? (palette === null ? '#111111' : 'primary')
      return {
        ...common,
        fill: common.fill ?? 'none',
        stroke,
        type,
        x1: clampCoordinate(numberField(raw['x1'], `${label} x1`), size),
        y1: clampCoordinate(numberField(raw['y1'], `${label} y1`), size),
        x2: clampCoordinate(numberField(raw['x2'], `${label} x2`), size),
        y2: clampCoordinate(numberField(raw['y2'], `${label} y2`), size),
      }
    }
    case 'polyline': {
      const stroke = common.stroke ?? (palette === null ? '#111111' : 'primary')
      return {
        ...common,
        fill: common.fill ?? 'none',
        stroke,
        type,
        points: readPointList(raw['points'], index, size, 2, 'polyline'),
        closed: raw['closed'] === true,
      }
    }
    case 'star': {
      const outer = positiveSize(raw['outer'], `${label} outer`, size)
      const inner = positiveSize(raw['inner'], `${label} inner`, size)
      const points = numberField(raw['points'], `${label} points`)
      return {
        ...common,
        type,
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        outer,
        inner: round(clamp(inner, 0.01, outer * 0.99)),
        points: Math.round(clamp(points, 3, 24)),
        rotation: round(optionalNumber(raw['rotation'], `${label} rotation`, -90)),
      }
    }
    case 'ring': {
      const rx = positiveSize(raw['rx'], `${label} rx`, size)
      const ry = positiveSize(raw['ry'], `${label} ry`, size)
      const weight = positiveSize(raw['weight'], `${label} weight`, size)
      return {
        ...common,
        type,
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        rx,
        ry,
        weight: round(clamp(weight, 0.01, Math.min(rx, ry) - 0.01)),
      }
    }
    case 'arc': {
      const rx = positiveSize(raw['rx'], `${label} rx`, size)
      const ry =
        raw['ry'] === undefined || raw['ry'] === null
          ? rx
          : positiveSize(raw['ry'], `${label} ry`, size)
      const from = round(clamp(optionalNumber(raw['from'], `${label} from`, 0), -3600, 3600))
      const to = round(clamp(optionalNumber(raw['to'], `${label} to`, 180), -3600, 3600))
      if (from === to) {
        throw new SceneError(`${label}: arc from and to must differ`)
      }
      const stroke = common.stroke ?? (palette === null ? '#111111' : 'primary')
      return {
        ...common,
        fill: common.fill ?? 'none',
        stroke,
        type,
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        rx,
        ry,
        from,
        to,
      }
    }
    case 'sector': {
      const rx = positiveSize(raw['rx'], `${label} rx`, size)
      const ry =
        raw['ry'] === undefined || raw['ry'] === null
          ? rx
          : positiveSize(raw['ry'], `${label} ry`, size)
      const inner = Math.max(0, optionalNumber(raw['inner'], `${label} inner`, 0))
      const from = round(clamp(optionalNumber(raw['from'], `${label} from`, 0), -3600, 3600))
      const to = round(clamp(optionalNumber(raw['to'], `${label} to`, 90), -3600, 3600))
      if (from === to) {
        throw new SceneError(`${label}: sector from and to must differ`)
      }
      return {
        ...common,
        type,
        cx: clampCoordinate(numberField(raw['cx'], `${label} cx`), size),
        cy: clampCoordinate(numberField(raw['cy'], `${label} cy`), size),
        rx,
        ry,
        inner: round(clamp(inner, 0, Math.min(rx, ry) - 0.01)),
        from,
        to,
      }
    }
    case 'dots': {
      const width = positiveSize(raw['width'], `${label} width`, size)
      const height = positiveSize(raw['height'], `${label} height`, size)
      const radiusRaw = raw['radius']
      return {
        ...common,
        type,
        x: clampCoordinate(numberField(raw['x'], `${label} x`), size),
        y: clampCoordinate(numberField(raw['y'], `${label} y`), size),
        width,
        height,
        columns: integerField(raw['columns'], `${label} columns`, 1, 64),
        rows: integerField(raw['rows'], `${label} rows`, 1, 64),
        radius:
          radiusRaw === undefined || radiusRaw === null
            ? undefined
            : round(
                clamp(
                  positiveSize(radiusRaw, `${label} radius`, size),
                  0.01,
                  Math.min(width, height) / 2
                )
              ),
      }
    }
    case 'grid': {
      const width = positiveSize(raw['width'], `${label} width`, size)
      const height = positiveSize(raw['height'], `${label} height`, size)
      const stroke = common.stroke ?? (palette === null ? '#111111' : 'primary')
      return {
        ...common,
        fill: common.fill ?? 'none',
        stroke,
        type,
        x: clampCoordinate(numberField(raw['x'], `${label} x`), size),
        y: clampCoordinate(numberField(raw['y'], `${label} y`), size),
        width,
        height,
        columns: integerField(raw['columns'], `${label} columns`, 1, 64),
        rows: integerField(raw['rows'], `${label} rows`, 1, 64),
        inset: round(
          clamp(optionalNumber(raw['inset'], `${label} inset`, 0), 0, Math.min(width, height) / 2)
        ),
      }
    }
    case 'boolean': {
      const { operation } = raw
      if (operation !== 'union' && operation !== 'subtract' && operation !== 'intersect') {
        throw new SceneError(`${label}: operation must be one of "union", "subtract", "intersect"`)
      }
      const rawShapes = raw['shapes']
      if (!Array.isArray(rawShapes) || rawShapes.length < 2 || rawShapes.length > 8) {
        throw new SceneError(`${label}: shapes must be an array of 2 to 8 shapes`)
      }
      return {
        ...common,
        type,
        operation,
        shapes: rawShapes.map((shape, shapeIndex) =>
          readBooleanShape(shape, index, shapeIndex, size)
        ),
      }
    }
    case 'group': {
      if (depth >= MAX_GROUP_DEPTH) {
        throw new SceneError(`groups may not nest deeper than ${MAX_GROUP_DEPTH} levels`)
      }
      const rawChildren = raw['children'] ?? []
      if (!Array.isArray(rawChildren)) {
        throw new SceneError(`${label}: children must be an array`)
      }
      const children = rawChildren.map((child, childIndex) => {
        const childPath = `${pathPrefix}.children[${childIndex}]`
        try {
          return normaliseElement(
            child,
            size,
            palette,
            defaultFont,
            used,
            counter,
            depth + 1,
            sceneTextCase,
            childPath
          )
        } catch (error) {
          attachElementError(error, childPath)
          throw error
        }
      })
      return { ...common, type, children }
    }
    case 'path': {
      if (typeof raw['d'] !== 'string' || raw['d'].trim() === '') {
        throw new SceneError(`${label}: path needs non-empty d`)
      }
      const d = raw['d'].trim()
      if (d.length > SCENE_MAX_PATH || !isSafePathData(d) || parsePath(d).length === 0) {
        throw new SceneError(`${label}: path data is not safe or cannot be parsed`)
      }
      return { ...common, type, d }
    }
    case 'text': {
      if (typeof raw['text'] !== 'string') {
        throw new SceneError(`${label}: text must be a string`)
      }
      const textCase = readTextCase(raw['textCase'], `${label}: textCase`) ?? sceneTextCase
      const normalised = normaliseText(raw['text'])
      const cased = textCase === 'upper' ? normalised.toUpperCase() : normalised
      const text = cased.trim().slice(0, SCENE_MAX_TEXT)
      if (text === '' || !/[A-Za-z0-9\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(text)) {
        throw new SceneError(`${label}: text needs at least one letter or digit A–Z 0–9`)
      }
      const fontId = optionalString(raw['font'], `${label} font`) ?? defaultFont
      if (fontId !== null && fontId !== undefined && !isKnownFontId(fontId)) {
        throw new SceneError(`${label}: unknown font "${fontId}"`)
      }
      const x = clampCoordinate(numberField(raw['x'], `${label} x`), size)
      const y = clampCoordinate(numberField(raw['y'], `${label} y`), size)
      const sizeRaw = raw['size']
      const anchorMode = sizeRaw !== undefined && sizeRaw !== null
      const anchor = optionalEnum(
        raw['anchor'],
        ['left', 'center', 'right'] as const,
        `${label}: anchor`
      )
      const baseline = optionalEnum(
        raw['baseline'],
        ['cap-top', 'baseline'] as const,
        `${label}: baseline`
      )
      if (anchorMode) {
        return {
          ...common,
          type,
          text,
          font: fontId ?? undefined,
          x,
          y,
          size: positiveSize(sizeRaw, `${label} size`, size),
          anchor: anchor ?? 'left',
          baseline: baseline ?? 'cap-top',
          textCase,
          tracking: round(
            clamp(optionalNumber(raw['tracking'], `${label} tracking`, 0), -0.2, 0.5)
          ),
        }
      }
      return {
        ...common,
        type,
        text,
        font: fontId ?? undefined,
        x,
        y,
        width: positiveSize(raw['width'], `${label} width`, size),
        height: positiveSize(raw['height'], `${label} height`, size),
        ...(anchor === undefined ? {} : { anchor }),
        ...(baseline === undefined ? {} : { baseline }),
        textCase,
        tracking: round(clamp(optionalNumber(raw['tracking'], `${label} tracking`, 0), -0.2, 0.5)),
      }
    }
    case 'icon': {
      const key = optionalString(raw['key'], `${label} key`)
      if (key === undefined || findIcon(key) === undefined) {
        throw new SceneError(`${label}: unknown icon key "${key ?? ''}"`)
      }
      return {
        ...common,
        type,
        key,
        x: clampCoordinate(numberField(raw['x'], `${label} x`), size),
        y: clampCoordinate(numberField(raw['y'], `${label} y`), size),
        size: positiveSize(raw['size'], `${label} size`, size),
      }
    }
    default:
      throw new SceneError(
        `${label}: unknown type ${JSON.stringify(type)}; expected rect, circle, ellipse, polygon, star, ring, line, polyline, arc, sector, dots, grid, boolean, group, path, text or icon`
      )
  }
}

/**
 * Derives a field suffix from an element validation message.
 *
 * @param message - The thrown SceneError message.
 * @returns A dotted field suffix relative to the element, or `null` when it adds no information.
 */
function deriveErrorField(message: string): string | null {
  const element = /^element (\d+):?\s*(.*)$/.exec(message)
  if (element === null) {
    return null
  }
  const rest = element[2] as string
  const shape = /^shape (\d+) ([a-zA-Z][a-zA-Z0-9]*)/.exec(rest)
  if (shape !== null) {
    return `shapes[${Number(shape[1]) - 1}].${shape[2] as string}`
  }
  const point = /^point (\d+)(?: ([a-zA-Z]))?/.exec(rest)
  if (point !== null) {
    return `points[${Number(point[1]) - 1}]${point[2] === undefined ? '' : `.${point[2]}`}`
  }
  const dash = /^dash (\d+)/.exec(rest)
  if (dash !== null) {
    return `dash[${Number(dash[1]) - 1}]`
  }
  if (rest.startsWith('unknown type')) {
    return 'type'
  }
  if (rest.startsWith('unknown font')) {
    return 'font'
  }
  if (rest.startsWith('unknown icon key')) {
    return 'key'
  }
  if (rest.startsWith('arc from') || rest.startsWith('sector from')) {
    return 'from'
  }
  if (rest.startsWith('path ')) {
    return 'd'
  }
  const field = /^([a-zA-Z][a-zA-Z0-9]*)/.exec(rest)?.[1]
  return field ?? null
}

/**
 * Attaches a field path to a SceneError when it has none yet.
 *
 * @param error - The thrown error to annotate.
 * @param prefix - Field path of the element being normalised.
 */
function attachElementError(error: unknown, prefix: string): void {
  if (error instanceof SceneError && error.path === undefined) {
    const field = deriveErrorField(error.message)
    error.path = field === null ? prefix : `${prefix}.${field}`
  }
}

/**
 * Reads one scene field with a field path attached on failure.
 *
 * @param path - Field path reported on the SceneError.
 * @param read - Field reader.
 * @returns The read value.
 */
function readSceneField<T>(path: string, read: () => T): T {
  try {
    return read()
  } catch (error) {
    if (error instanceof SceneError && error.path === undefined) {
      error.path = path
    }
    throw error
  }
}

/**
 * Validates a scene and fills in its defaults.
 *
 * Positions and sizes are clamped into a band around the canvas rather than rejected, because a model
 * that places a shape four units outside the edge has still made a usable drawing. Structural mistakes
 * — an unknown type, a missing width, an unsafe path — are rejected, because silently dropping those
 * would leave the caller looking at a blank canvas with no explanation.
 *
 * @param input - A scene from storage, a model or the studio, of unknown shape.
 * @returns A complete scene with ids, defaults and normalised numbers.
 * @throws {SceneError} When the document is not a scene.
 */
export function normaliseScene(input: unknown): LogoScene {
  if (!isRecord(input)) {
    throw new SceneError('scene must be an object')
  }
  const sceneField = readSceneField
  const version = input['version'] ?? 1
  if (version !== 1) {
    throw new SceneError(`unsupported scene version ${JSON.stringify(version)}`, 'version')
  }
  const size = Math.round(
    clamp(
      sceneField('size', () => optionalNumber(input['size'], 'scene size', SCENE_DEFAULT_SIZE)),
      SCENE_MIN_SIZE,
      SCENE_MAX_SIZE
    )
  )
  const hasWidth = input['width'] !== undefined && input['width'] !== null
  const hasHeight = input['height'] !== undefined && input['height'] !== null
  const hasAspect = input['aspect'] !== undefined && input['aspect'] !== null
  const aspect = hasAspect
    ? sceneField('aspect', () => numberField(input['aspect'], 'scene aspect'))
    : undefined
  if (aspect !== undefined && aspect <= 0) {
    throw new SceneError('scene aspect must be greater than zero', 'aspect')
  }
  let width = size
  let height = size
  if (hasWidth) {
    width = Math.round(
      clamp(
        sceneField('width', () => numberField(input['width'], 'scene width')),
        SCENE_MIN_SIZE,
        SCENE_MAX_SIZE
      )
    )
    if (hasHeight) {
      height = Math.round(
        clamp(
          sceneField('height', () => numberField(input['height'], 'scene height')),
          SCENE_MIN_SIZE,
          SCENE_MAX_SIZE
        )
      )
    } else if (aspect === undefined) {
      height = width
    } else {
      height = Math.round(clamp(width / aspect, SCENE_MIN_SIZE, SCENE_MAX_SIZE))
    }
  } else if (hasHeight) {
    height = Math.round(
      clamp(
        sceneField('height', () => numberField(input['height'], 'scene height')),
        SCENE_MIN_SIZE,
        SCENE_MAX_SIZE
      )
    )
    if (aspect === undefined) {
      width = height
    } else {
      width = Math.round(clamp(height * aspect, SCENE_MIN_SIZE, SCENE_MAX_SIZE))
    }
  } else if (aspect !== undefined) {
    height = Math.round(clamp(size / aspect, SCENE_MIN_SIZE, SCENE_MAX_SIZE))
  }
  const paletteId = sceneField('palette', () => optionalString(input['palette'], 'scene palette'))
  const palette = paletteId === undefined ? null : (findPalette(paletteId) ?? null)
  if (paletteId !== undefined && palette === null) {
    throw new SceneError(`unknown palette "${paletteId}"`, 'palette')
  }
  const fontId = sceneField('font', () => optionalString(input['font'], 'scene font'))
  if (fontId !== undefined && !isKnownFontId(fontId)) {
    throw new SceneError(`unknown font "${fontId}"`, 'font')
  }
  const backgroundValue = sceneField('background', () =>
    optionalString(input['background'], 'scene background')
  )
  if (backgroundValue !== undefined) {
    try {
      resolvePaint(backgroundValue, palette, 'none')
    } catch (error) {
      if (error instanceof SceneError && error.path === undefined) {
        error.path = 'background'
      }
      throw error
    }
  }
  const textCase =
    sceneField('textCase', () => readTextCase(input['textCase'], 'scene textCase')) ?? 'upper'
  const title = sceneField('title', () => optionalString(input['title'], 'scene title'))
  const rawElements = input['elements']
  if (!Array.isArray(rawElements)) {
    throw new SceneError('scene elements must be an array', 'elements')
  }
  if (rawElements.length > SCENE_MAX_ELEMENTS) {
    throw new SceneError(
      `scene has ${rawElements.length} elements; the limit is ${SCENE_MAX_ELEMENTS}`,
      'elements'
    )
  }
  const used = new Set<string>()
  const counter: ElementCounter = { count: 0 }
  const bound = Math.max(width, height)
  const elements = rawElements.map((raw, index) => {
    const prefix = `elements[${index}]`
    try {
      return normaliseElement(
        raw,
        bound,
        palette,
        fontId ?? null,
        used,
        counter,
        0,
        textCase,
        prefix
      )
    } catch (error) {
      attachElementError(error, prefix)
      throw error
    }
  })
  return {
    version: 1,
    title,
    size: width,
    width,
    height,
    palette: palette?.id ?? null,
    font: fontId ?? null,
    background: backgroundValue ?? null,
    textCase,
    elements,
  }
}

/** Converts the path toolkit's bounds into the scene's rectangle. */
function toSceneBounds(bounds: {
  minX: number
  minY: number
  maxX: number
  maxY: number
}): SceneBounds {
  return {
    x: round(bounds.minX),
    y: round(bounds.minY),
    width: round(bounds.maxX - bounds.minX),
    height: round(bounds.maxY - bounds.minY),
  }
}

/** Bounding box of a point list. */
function pointsBox(points: readonly (readonly [number, number])[]): SceneBounds | null {
  if (points.length === 0) {
    return null
  }
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const [x, y] of points) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return { x: round(minX), y: round(minY), width: round(maxX - minX), height: round(maxY - minY) }
}

/** Union of two boxes. */
function unionBounds(a: SceneBounds | null, b: SceneBounds | null): SceneBounds | null {
  if (a === null) {
    return b
  }
  if (b === null) {
    return a
  }
  const minX = Math.min(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxX = Math.max(a.x + a.width, b.x + b.width)
  const maxY = Math.max(a.y + a.height, b.y + b.height)
  return {
    x: round(minX),
    y: round(minY),
    width: round(maxX - minX),
    height: round(maxY - minY),
  }
}

/** Bounds of one boolean operand shape. */
function booleanShapeBounds(shape: SceneBooleanShape): SceneBounds {
  switch (shape.type) {
    case 'rect':
      return { x: shape.x, y: shape.y, width: shape.width, height: shape.height }
    case 'circle':
      return {
        x: shape.cx - shape.r,
        y: shape.cy - shape.r,
        width: shape.r * 2,
        height: shape.r * 2,
      }
    case 'ellipse':
      return {
        x: shape.cx - shape.rx,
        y: shape.cy - shape.ry,
        width: shape.rx * 2,
        height: shape.ry * 2,
      }
    case 'polygon':
      return pointsBox(shape.points) ?? { x: 0, y: 0, width: 0, height: 0 }
  }
}

/** Layout box of a text element in anchor mode, used before a scene's font is known. */
function anchorTextBox(element: SceneText): SceneBounds {
  const size = element.size ?? SCENE_DEFAULT_SIZE
  const font = findFont(element.font ?? 'inter-regular') ?? FONTS[0]
  const length = Math.max(1, [...element.text].length)
  let width: number
  if (font === undefined) {
    width = length * size * 0.75
  } else {
    width = measureTextInk(font, element.text, {
      scale: size / (font.metrics.capHeight > 0 ? font.metrics.capHeight : 1),
    }).advance
  }
  const anchor = element.anchor ?? 'left'
  let left = element.x
  if (anchor === 'right') {
    left = element.x - width
  } else if (anchor === 'center') {
    left = element.x - width / 2
  }
  const top = element.baseline === 'baseline' ? element.y - size : element.y
  return { x: round(left), y: round(top), width: round(width), height: round(size) }
}

/** Reads the centre of an element's untransformed geometry. */
function baseCentre(element: SceneElement): { x: number; y: number } {
  switch (element.type) {
    case 'rect':
      return { x: element.x + element.width / 2, y: element.y + element.height / 2 }
    case 'circle':
      return { x: element.cx, y: element.cy }
    case 'ellipse':
      return { x: element.cx, y: element.cy }
    case 'polygon':
    case 'polyline':
    case 'line': {
      if (element.type === 'line') {
        return { x: (element.x1 + element.x2) / 2, y: (element.y1 + element.y2) / 2 }
      }
      const box = pointsBox(element.points)
      return box === null
        ? { x: 0, y: 0 }
        : { x: round(box.x + box.width / 2), y: round(box.y + box.height / 2) }
    }
    case 'star':
      return { x: element.cx, y: element.cy }
    case 'ring':
      return { x: element.cx, y: element.cy }
    case 'arc':
    case 'sector':
      return { x: element.cx, y: element.cy }
    case 'dots':
    case 'grid':
      return { x: element.x + element.width / 2, y: element.y + element.height / 2 }
    case 'path': {
      const bounds = pathBounds(element.d)
      if (bounds === null) {
        return { x: 0, y: 0 }
      }
      const box = toSceneBounds(bounds)
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    case 'boolean': {
      let box: SceneBounds | null = null
      for (const shape of element.shapes) {
        box = unionBounds(box, booleanShapeBounds(shape))
      }
      return box === null
        ? { x: 0, y: 0 }
        : { x: round(box.x + box.width / 2), y: round(box.y + box.height / 2) }
    }
    case 'group': {
      const box = baseBounds(element)
      return box === null
        ? { x: 0, y: 0 }
        : { x: round(box.x + box.width / 2), y: round(box.y + box.height / 2) }
    }
    case 'text': {
      if (element.size !== undefined) {
        const box = anchorTextBox(element)
        return { x: round(box.x + box.width / 2), y: round(box.y + box.height / 2) }
      }
      const width = element.width ?? 0
      const height = element.height ?? 0
      return { x: element.x + width / 2, y: element.y + height / 2 }
    }
    case 'icon':
      return { x: element.x + element.size / 2, y: element.y + element.size / 2 }
  }
}

/** Reads an element's untransformed bounds. */
function baseBounds(element: SceneElement): SceneBounds | null {
  switch (element.type) {
    case 'rect':
      return { x: element.x, y: element.y, width: element.width, height: element.height }
    case 'circle':
      return {
        x: element.cx - element.r,
        y: element.cy - element.r,
        width: element.r * 2,
        height: element.r * 2,
      }
    case 'ellipse':
      return {
        x: element.cx - element.rx,
        y: element.cy - element.ry,
        width: element.rx * 2,
        height: element.ry * 2,
      }
    case 'polygon':
      return pointsBox(element.points)
    case 'line': {
      const minX = Math.min(element.x1, element.x2)
      const minY = Math.min(element.y1, element.y2)
      return {
        x: minX,
        y: minY,
        width: Math.abs(element.x2 - element.x1),
        height: Math.abs(element.y2 - element.y1),
      }
    }
    case 'polyline':
      return pointsBox(element.points)
    case 'arc': {
      const bounds = pathBounds(
        openArcPath(
          element.cx,
          element.cy,
          element.rx,
          element.ry,
          element.from ?? 0,
          element.to ?? 180
        )
      )
      return bounds === null ? null : toSceneBounds(bounds)
    }
    case 'sector': {
      const bounds = pathBounds(
        sectorPath(
          element.cx,
          element.cy,
          element.rx,
          element.ry,
          element.inner ?? 0,
          element.from ?? 0,
          element.to ?? 90
        )
      )
      return bounds === null ? null : toSceneBounds(bounds)
    }
    case 'dots':
    case 'grid':
      return { x: element.x, y: element.y, width: element.width, height: element.height }
    case 'star':
      return {
        x: element.cx - element.outer,
        y: element.cy - element.outer,
        width: element.outer * 2,
        height: element.outer * 2,
      }
    case 'ring':
      return {
        x: element.cx - element.rx,
        y: element.cy - element.ry,
        width: element.rx * 2,
        height: element.ry * 2,
      }
    case 'path': {
      const bounds = pathBounds(element.d)
      return bounds === null ? null : toSceneBounds(bounds)
    }
    case 'boolean': {
      let box: SceneBounds | null = null
      for (const shape of element.shapes) {
        box = unionBounds(box, booleanShapeBounds(shape))
      }
      return box
    }
    case 'group': {
      let box: SceneBounds | null = null
      for (const child of element.children) {
        if (child.hidden === true) {
          continue
        }
        box = unionBounds(box, sceneElementBounds(child))
      }
      return box
    }
    case 'text':
      if (element.size !== undefined) {
        return anchorTextBox(element)
      }
      return {
        x: element.x,
        y: element.y,
        width: element.width ?? 0,
        height: element.height ?? 0,
      }
    case 'icon':
      return { x: element.x, y: element.y, width: element.size, height: element.size }
  }
}

/** The transform that places an element, or `null` when it is already in place. */
export function sceneElementTransform(element: SceneElement): string | null {
  const translateX = element.translate?.[0] ?? 0
  const translateY = element.translate?.[1] ?? 0
  const rotate = element.rotate ?? 0
  const scale = element.scale ?? 1
  if (translateX === 0 && translateY === 0 && rotate === 0 && scale === 1) {
    return null
  }
  const centre = baseCentre(element)
  const parts: string[] = []
  if (translateX !== 0 || translateY !== 0) {
    parts.push(`translate(${fmt(translateX)} ${fmt(translateY)})`)
  }
  if (rotate !== 0) {
    parts.push(`rotate(${fmt(rotate)} ${fmt(centre.x)} ${fmt(centre.y)})`)
  }
  if (scale !== 1) {
    parts.push(
      `translate(${fmt(centre.x)} ${fmt(centre.y)}) scale(${fmt(scale)}) translate(${fmt(-centre.x)} ${fmt(-centre.y)})`
    )
  }
  return parts.join(' ')
}

/** Applies an element's translate, rotate and scale about its base centre to a box. */
function transformBounds(
  bounds: SceneBounds,
  centre: { x: number; y: number },
  element: SceneElement
): SceneBounds {
  const scale = element.scale ?? 1
  const radians = ((element.rotate ?? 0) * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const corners: [number, number][] = [
    [bounds.x, bounds.y],
    [bounds.x + bounds.width, bounds.y],
    [bounds.x + bounds.width, bounds.y + bounds.height],
    [bounds.x, bounds.y + bounds.height],
  ]
  const transformed = corners.map(([x, y]) => {
    const scaledX = centre.x + (x - centre.x) * scale
    const scaledY = centre.y + (y - centre.y) * scale
    const rotatedX = centre.x + (scaledX - centre.x) * cos - (scaledY - centre.y) * sin
    const rotatedY = centre.y + (scaledX - centre.x) * sin + (scaledY - centre.y) * cos
    return [
      rotatedX + (element.translate?.[0] ?? 0),
      rotatedY + (element.translate?.[1] ?? 0),
    ] as const
  })
  const xs = transformed.map(point => point[0])
  const ys = transformed.map(point => point[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  return {
    x: round(minX),
    y: round(minY),
    width: round(Math.max(...xs) - minX),
    height: round(Math.max(...ys) - minY),
  }
}

/**
 * The axis-aligned bounds of an element after its transform.
 *
 * Used by the studio to draw the selection outline around rotated and scaled elements without reading
 * the DOM. The result is the box the reader sees, not the untransformed geometry.
 *
 * @param element - The element.
 * @returns Bounds in user units, or `null` when the geometry has no area.
 */
export function sceneElementBounds(element: SceneElement): SceneBounds | null {
  const bounds = baseBounds(element)
  if (bounds === null) {
    return null
  }
  return transformBounds(bounds, baseCentre(element), element)
}

/** A 2D affine matrix `[a b c d e f]` in SVG order. */
interface AffineMatrix {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

/** The element's local transform as an affine matrix. */
function elementMatrix(element: SceneElement): AffineMatrix {
  const centre = baseCentre(element)
  const scale = element.scale ?? 1
  const angle = ((element.rotate ?? 0) * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const a = cos * scale
  const b = sin * scale
  const c = -sin * scale
  const d = cos * scale
  return {
    a,
    b,
    c,
    d,
    e: centre.x - a * centre.x - c * centre.y + (element.translate?.[0] ?? 0),
    f: centre.y - b * centre.x - d * centre.y + (element.translate?.[1] ?? 0),
  }
}

/** Composes two affine matrices: the result applies `second` first, then `first`. */
function multiplyMatrix(first: AffineMatrix, second: AffineMatrix): AffineMatrix {
  return {
    a: first.a * second.a + first.c * second.b,
    b: first.b * second.a + first.d * second.b,
    c: first.a * second.c + first.c * second.d,
    d: first.b * second.c + first.d * second.d,
    e: first.a * second.e + first.c * second.f + first.e,
    f: first.b * second.e + first.d * second.f + first.f,
  }
}

/** Finds an element and its ancestor groups by id. */
function findElementWithAncestors(
  elements: readonly SceneElement[],
  id: string,
  ancestors: readonly SceneElement[] = []
): { element: SceneElement; ancestors: readonly SceneElement[] } | null {
  for (const element of elements) {
    if (element.id === id) {
      return { element, ancestors }
    }
    if (element.type === 'group') {
      const found = findElementWithAncestors(element.children, id, [...ancestors, element])
      if (found !== null) {
        return found
      }
    }
  }
  return null
}

/**
 * The axis-aligned bounds of any element in the scene after its own transform and every enclosing
 * group transform.
 *
 * Unlike {@link sceneElementBounds}, which takes a detached element and therefore cannot know about
 * enclosing groups, this resolves a child id inside nested groups and composes all ancestor
 * transforms in render order. Hidden elements and hidden ancestors return `null`.
 *
 * @param scene - The normalised scene.
 * @param id - Element id at any depth.
 * @returns Bounds in scene units, or `null` when the element is absent, hidden or has no area.
 */
export function sceneElementWorldBounds(scene: LogoScene, id: string): SceneBounds | null {
  const found = findElementWithAncestors(scene.elements, id)
  if (found === null || found.element.hidden === true) {
    return null
  }
  if (found.ancestors.some(ancestor => ancestor.hidden === true)) {
    return null
  }
  const local = baseBounds(found.element)
  if (local === null) {
    return null
  }
  let matrix: AffineMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (const ancestor of found.ancestors) {
    matrix = multiplyMatrix(matrix, elementMatrix(ancestor))
  }
  matrix = multiplyMatrix(matrix, elementMatrix(found.element))
  const corners: [number, number][] = [
    [local.x, local.y],
    [local.x + local.width, local.y],
    [local.x + local.width, local.y + local.height],
    [local.x, local.y + local.height],
  ]
  const xs: number[] = []
  const ys: number[] = []
  for (const [x, y] of corners) {
    xs.push(matrix.a * x + matrix.c * y + matrix.e)
    ys.push(matrix.b * x + matrix.d * y + matrix.f)
  }
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  return {
    x: round(minX),
    y: round(minY),
    width: round(Math.max(...xs) - minX),
    height: round(Math.max(...ys) - minY),
  }
}

/** Reads the bounds of a compiled SVG node, without transforms, including its stroke at half width. */
function nodeBounds(node: SVGElement): SceneBounds | null {
  const { attrs } = node
  const numeric = (key: string): number => {
    const value = Number(attrs[key])
    return Number.isFinite(value) ? value : 0
  }
  if (node.tag === 'g') {
    let box: SceneBounds | null = null
    for (const child of node.children ?? []) {
      box = unionBounds(box, nodeBounds(child))
    }
    return box
  }
  let bounds: SceneBounds | null = null
  if (node.tag === 'path') {
    const { d } = attrs
    const parsed = typeof d === 'string' ? pathBounds(d) : null
    bounds = parsed === null ? null : toSceneBounds(parsed)
  } else if (node.tag === 'rect') {
    bounds = {
      x: numeric('x'),
      y: numeric('y'),
      width: numeric('width'),
      height: numeric('height'),
    }
  } else if (node.tag === 'circle') {
    const r = numeric('r')
    bounds = { x: numeric('cx') - r, y: numeric('cy') - r, width: r * 2, height: r * 2 }
  } else if (node.tag === 'ellipse') {
    const rx = numeric('rx')
    const ry = numeric('ry')
    bounds = { x: numeric('cx') - rx, y: numeric('cy') - ry, width: rx * 2, height: ry * 2 }
  } else if (node.tag === 'line') {
    const x1 = numeric('x1')
    const y1 = numeric('y1')
    const x2 = numeric('x2')
    const y2 = numeric('y2')
    bounds = {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    }
  } else if (
    (node.tag === 'polygon' || node.tag === 'polyline') &&
    typeof attrs['points'] === 'string'
  ) {
    const numbers = attrs['points']
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter(Number.isFinite)
    const minPoints = node.tag === 'polygon' ? 3 : 2
    if (numbers.length >= minPoints * 2 && numbers.length % 2 === 0) {
      const xs = numbers.filter((_, index) => index % 2 === 0)
      const ys = numbers.filter((_, index) => index % 2 === 1)
      const minX = Math.min(...xs)
      const minY = Math.min(...ys)
      bounds = {
        x: minX,
        y: minY,
        width: Math.max(...xs) - minX,
        height: Math.max(...ys) - minY,
      }
    }
  }
  if (bounds === null) {
    return null
  }
  const { stroke } = attrs
  const strokeWidth = Number(attrs['stroke-width'])
  const pad =
    stroke !== undefined && stroke !== 'none' && Number.isFinite(strokeWidth) && strokeWidth > 0
      ? strokeWidth / 2
      : 0
  return {
    x: round(bounds.x - pad),
    y: round(bounds.y - pad),
    width: round(bounds.width + pad * 2),
    height: round(bounds.height + pad * 2),
  }
}

/**
 * The measured ink of one element after its transform, strokes counted at half their width.
 *
 * Unlike {@link sceneElementBounds}, which answers the editor's selection-box question and measures a
 * text run by its layout box, this compiles the element and measures what is actually painted. That is
 * the number a caller needs to centre a lockup: a text box carries side bearings and cap-line slack that
 * the ink does not fill.
 *
 * @param element - The element.
 * @param scene - The scene supplying palette and font.
 * @returns Bounds in user units, or `null` when the element paints nothing with area.
 */
export function sceneElementInkBounds(element: SceneElement, scene: LogoScene): SceneBounds | null {
  const node = sceneElementToSvg(element, scene)
  const bounds = nodeBounds(node)
  if (bounds === null) {
    return null
  }
  return transformBounds(bounds, baseCentre(element), element)
}

/** Measured ink bounds of one element in a scene. */
export interface SceneElementMeasure {
  /** Element id. */
  id: string
  /** Optional layer name. */
  name?: string
  /** Element type. */
  type: SceneElement['type']
  /** Whether the element is hidden and therefore skipped when measuring the scene's ink. */
  hidden: boolean
  /** Painted ink bounds, or `null` when the element has no area. */
  bounds: SceneBounds | null
}

/** Resolves the typeface for a text element, merging the CJK fallback when needed. */
function resolveSceneFont(requestedId: string, text: string): FontEntry {
  const requested = findFont(requestedId)
  if (requested === undefined) {
    if (isCjkFontId(requestedId)) {
      throw new SceneError(
        `font "${requestedId}" needs the CJK outlines; await loadCjkFonts() before rendering text`
      )
    }
    const fallback = findFont('inter-regular') ?? FONTS[0]
    if (fallback === undefined) {
      throw new SceneError('the brain has no typeface to set text with')
    }
    return resolveSceneFont(fallback.id, text)
  }
  if (hasCjk(text) && !isCjkFontId(requestedId)) {
    const cjk = findCjkFont(requested.weight)
    if (cjk === undefined) {
      throw new SceneError(
        'text contains Han characters but the CJK font data is not loaded; await loadCjkFonts() first'
      )
    }
    return mergeFonts(requested, cjk)
  }
  return requested
}

/** Detailed measurement of one text element. */
export interface SceneTextMeasure {
  /** Element id. */
  id: string
  /** Optional layer name. */
  name?: string
  /** Whether the element is hidden. */
  hidden: boolean
  /** Whether placement came from a box (`box`) or ink anchors (`anchor`). */
  mode: 'box' | 'anchor'
  /** The normalised text run. */
  text: string
  /** Font id that supplied the outlines. */
  font: string
  /** Glyph origin x in user units (left edge of the advance box). */
  x: number
  /** Top of the caps in user units. */
  topY: number
  /** Baseline y in user units. */
  baselineY: number
  /** Effective scale from font units to user units. */
  scale: number
  /** Detailed ink metrics of the run. */
  metrics: TextInkMetrics
}

/** Measures one text element, returning placement and detailed ink metrics. */
function measureSceneText(element: SceneText, scene: LogoScene): SceneTextMeasure {
  const font = resolveSceneFont(element.font ?? scene.font ?? 'inter-regular', element.text)
  const tracking = opticalTracking(font, element.tracking ?? 0)
  if (element.size !== undefined) {
    const capHeight = font.metrics.capHeight > 0 ? font.metrics.capHeight : 1
    const scale = element.size / capHeight
    const placed = placeTextInk(font, element.text, {
      x: element.x,
      y: element.y,
      anchor: element.anchor ?? 'left',
      baseline: element.baseline ?? 'cap-top',
      scale,
      tracking,
      kerning: true,
    })
    return {
      id: element.id,
      name: element.name,
      hidden: element.hidden === true,
      mode: 'anchor',
      text: element.text,
      font: placed.metrics.font,
      x: round(placed.x),
      topY: round(placed.topY),
      baselineY: round(placed.baselineY),
      scale: round(scale),
      metrics: placed.metrics,
    }
  }
  const width = element.width ?? SCENE_MAX_SIZE
  const height = element.height ?? SCENE_MAX_SIZE
  const fitted = fitText(
    font,
    element.text,
    element.x + width / 2,
    element.y,
    width,
    height,
    tracking
  )
  const metrics = measureTextInk(font, element.text, { scale: fitted.scale, tracking })
  return {
    id: element.id,
    name: element.name,
    hidden: element.hidden === true,
    mode: 'box',
    text: element.text,
    font: metrics.font,
    x: round(fitted.left),
    topY: round(fitted.top),
    baselineY: round(fitted.top + metrics.capHeight),
    scale: round(fitted.scale),
    metrics,
  }
}

/** Measured layout of a scene: canvas, overall ink bounds and per-element ink bounds. */
export interface SceneMeasure {
  /** Canvas width in user units (legacy square side for square scenes). */
  size: number
  /** Canvas width in user units. */
  width: number
  /** Canvas height in user units. */
  height: number
  /** Canvas centre. */
  centre: { x: number; y: number }
  /** Union of the visible elements' ink, or `null` when nothing visible paints. */
  ink: SceneBounds | null
  /** Offset of the ink's centre from the canvas centre; `[0, 0]` when there is no ink. */
  offset: { x: number; y: number }
  /** Per-element ink bounds, in paint order, including hidden elements. */
  elements: SceneElementMeasure[]
  /** Detailed placement and ink metrics of every text element, in paint order. */
  texts: SceneTextMeasure[]
}

/**
 * Measures a scene's painted ink.
 *
 * Validates and normalises the input exactly like `renderScene`, then compiles every element and
 * reports its true ink bounds, so a caller can align or centre with real numbers instead of guessing
 * from layout boxes. Text is measured from its compiled outlines; strokes are counted at half their
 * width; hidden elements stay in the list with `hidden: true` and do not contribute to `ink`.
 *
 * @param input - A scene from storage, a model or the studio.
 * @returns The measured layout, in user units.
 * @throws {SceneError} When the scene is structurally invalid.
 */
export function measureScene(input: unknown): SceneMeasure {
  const scene = normaliseScene(input)
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const elements: SceneElementMeasure[] = []
  const texts: SceneTextMeasure[] = []
  for (const element of scene.elements) {
    const bounds = sceneElementInkBounds(element, scene)
    const hidden = element.hidden === true
    if (element.type === 'text') {
      texts.push(measureSceneText(element, scene))
    }
    elements.push({
      id: element.id,
      name: element.name,
      type: element.type,
      hidden,
      bounds,
    })
    if (hidden || bounds === null) {
      continue
    }
    minX = Math.min(minX, bounds.x)
    minY = Math.min(minY, bounds.y)
    maxX = Math.max(maxX, bounds.x + bounds.width)
    maxY = Math.max(maxY, bounds.y + bounds.height)
  }
  const centre = { x: round(scene.width / 2), y: round(scene.height / 2) }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return {
      size: scene.size,
      width: scene.width,
      height: scene.height,
      centre,
      ink: null,
      offset: { x: 0, y: 0 },
      elements,
      texts,
    }
  }
  const ink: SceneBounds = {
    x: round(minX),
    y: round(minY),
    width: round(maxX - minX),
    height: round(maxY - minY),
  }
  return {
    size: scene.size,
    width: scene.width,
    height: scene.height,
    centre,
    ink,
    offset: {
      x: round(ink.x + ink.width / 2 - centre.x),
      y: round(ink.y + ink.height / 2 - centre.y),
    },
    elements,
    texts,
  }
}

/** The common paint attributes for one element. */
function paintAttributes(
  element: SceneElement,
  palette: PaletteEntry | null
): Record<string, string | number> {
  const attributes: Record<string, string | number> = {}
  const fill = resolvePaint(element.fill, palette, palette === null ? '#111111' : 'primary')
  attributes['fill'] = fill === 'none' ? 'none' : fill
  const stroke = resolvePaint(element.stroke, palette, 'none')
  if (stroke !== 'none') {
    attributes['stroke'] = stroke
    attributes['stroke-width'] = element.strokeWidth ?? 2
    attributes['stroke-linecap'] = element.strokeLinecap ?? 'round'
    attributes['stroke-linejoin'] = element.strokeLinejoin ?? 'round'
    if (element.strokeMiterlimit !== undefined) {
      attributes['stroke-miterlimit'] = element.strokeMiterlimit
    }
    if (element.dash !== undefined && element.dash.length > 0) {
      attributes['stroke-dasharray'] = element.dash.map(value => fmt(value)).join(' ')
    }
  }
  if ((element.opacity ?? 1) < 1) {
    attributes['opacity'] = element.opacity ?? 1
  }
  if (element.fillRule === 'evenodd') {
    attributes['fill-rule'] = 'evenodd'
  }
  return attributes
}

/**
 * Builds one element's SVG tree.
 *
 * Exported because the studio renders the same tree through React for live selection; keeping one
 * compiler for both the file and the screen is what stops the preview from drifting from the export.
 *
 * @param element - A normalised element.
 * @param scene - The scene that supplies the palette and default font.
 * @returns The element's SVG node.
 */
export function sceneElementToSvg(element: SceneElement, scene: LogoScene): SVGElement {
  const palette = scene.palette === null ? null : (findPalette(scene.palette) ?? null)
  const paint = paintAttributes(element, palette)
  switch (element.type) {
    case 'rect': {
      if (element.cut !== undefined) {
        const cuts: [number, number, number, number] = Array.isArray(element.cut)
          ? element.cut
          : [element.cut, element.cut, element.cut, element.cut]
        return {
          tag: 'path',
          attrs: {
            d: cutRectPath(element.x, element.y, element.width, element.height, cuts),
            ...paint,
          },
        }
      }
      const attrs: Record<string, string | number> = {
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
        ...paint,
      }
      if ((element.rx ?? 0) > 0) {
        attrs['rx'] = element.rx ?? 0
      }
      return { tag: 'rect', attrs }
    }
    case 'circle':
      return {
        tag: 'circle',
        attrs: { cx: element.cx, cy: element.cy, r: element.r, ...paint },
      }
    case 'ellipse':
      return {
        tag: 'ellipse',
        attrs: { cx: element.cx, cy: element.cy, rx: element.rx, ry: element.ry, ...paint },
      }
    case 'polygon': {
      const outer: [number, number][] = element.points
      const loops: [number, number][][] = [outer]
      if (element.holes !== undefined) {
        for (const hole of element.holes) {
          loops.push(hole)
        }
      }
      let d = ''
      if (loops.length === 1) {
        d = polygonPath(element.points.map(([x, y]) => ({ x, y })))
      } else {
        const points = loops.map((loop, loopIndex) =>
          orientPolygon(
            loop.map(([x, y]) => ({ x, y })),
            loopIndex === 0
          )
        )
        d = polygonsPath(points)
      }
      return { tag: 'path', attrs: { d, ...paint } }
    }
    case 'line':
      return {
        tag: 'path',
        attrs: {
          d: `M ${fmt(element.x1)} ${fmt(element.y1)} L ${fmt(element.x2)} ${fmt(element.y2)}`,
          ...paint,
        },
      }
    case 'polyline': {
      const points = element.points.map(([x, y]) => ({ x, y }))
      const d = element.closed === true ? polygonPath(points) : polylinePath(points)
      return { tag: 'path', attrs: { d, ...paint } }
    }
    case 'arc':
      return {
        tag: 'path',
        attrs: {
          d: openArcPath(
            element.cx,
            element.cy,
            element.rx,
            element.ry,
            element.from ?? 0,
            element.to ?? 180
          ),
          ...paint,
        },
      }
    case 'sector':
      return {
        tag: 'path',
        attrs: {
          d: sectorPath(
            element.cx,
            element.cy,
            element.rx,
            element.ry,
            element.inner ?? 0,
            element.from ?? 0,
            element.to ?? 90
          ),
          ...paint,
        },
      }
    case 'dots':
      return {
        tag: 'path',
        attrs: {
          d: dotsPath(
            element.x,
            element.y,
            element.width,
            element.height,
            element.columns,
            element.rows,
            element.radius
          ),
          ...paint,
        },
      }
    case 'grid':
      return {
        tag: 'path',
        attrs: {
          d: gridPath(
            element.x,
            element.y,
            element.width,
            element.height,
            element.columns,
            element.rows,
            element.inset ?? 0
          ),
          ...paint,
        },
      }
    case 'boolean': {
      let loops: Polygon[] = element.shapes.slice(0, 1).map(shape => booleanShapeToPolygon(shape))
      for (const shape of element.shapes.slice(1)) {
        const operand = booleanShapeToPolygon(shape)
        if (element.operation === 'union') {
          loops =
            loops.length === 0
              ? [operand]
              : [...booleanPolygons(loops[0] as Polygon, operand, 'union'), ...loops.slice(1)]
        } else if (element.operation === 'intersect') {
          loops = loops.flatMap(loop => booleanPolygons(loop, operand, 'intersect'))
        } else {
          loops = loops.flatMap(loop => booleanPolygons(loop, operand, 'subtract'))
        }
      }
      const d = polygonsPath(loops)
      if (d === '') {
        throw new SceneError(`boolean element "${element.id}" produces no filled area`)
      }
      return { tag: 'path', attrs: { d, ...paint } }
    }
    case 'group': {
      const children: SVGElement[] = []
      for (const child of element.children) {
        if (child.hidden === true) {
          continue
        }
        const node = sceneElementToSvg(child, scene)
        const transform = sceneElementTransform(child)
        children.push(
          transform === null ? node : { tag: 'g', attrs: { transform }, children: [node] }
        )
      }
      const attrs: Record<string, string | number> = {}
      if ((element.opacity ?? 1) < 1) {
        attrs['opacity'] = element.opacity ?? 1
      }
      if (element.fillRule === 'evenodd') {
        attrs['fill-rule'] = 'evenodd'
      }
      return { tag: 'g', attrs, children }
    }
    case 'star':
      return {
        tag: 'path',
        attrs: {
          d: starPath(
            element.cx,
            element.cy,
            element.outer,
            element.inner,
            element.points,
            element.rotation
          ),
          ...paint,
        },
      }
    case 'ring':
      return {
        tag: 'path',
        attrs: {
          d: ringPath(element.cx, element.cy, element.rx, element.ry, element.weight),
          ...paint,
        },
      }
    case 'path':
      return { tag: 'path', attrs: { d: element.d, ...paint } }
    case 'text': {
      const font = resolveSceneFont(element.font ?? scene.font ?? 'inter-regular', element.text)
      const tracking = opticalTracking(font, element.tracking ?? 0)
      let d = ''
      if (element.size === undefined) {
        const width = element.width ?? SCENE_DEFAULT_SIZE
        const height = element.height ?? SCENE_DEFAULT_SIZE
        const fitted = fitText(
          font,
          element.text,
          element.x + width / 2,
          element.y,
          width,
          height,
          tracking
        )
        d = textPath(font, element.text, fitted.left, fitted.top, fitted.scale, tracking)
      } else {
        const capHeight = font.metrics.capHeight > 0 ? font.metrics.capHeight : 1
        const placed = placeTextInk(font, element.text, {
          x: element.x,
          y: element.y,
          anchor: element.anchor ?? 'left',
          baseline: element.baseline ?? 'cap-top',
          scale: element.size / capHeight,
          tracking,
          kerning: true,
        })
        d = placed.path
      }
      if (d === '') {
        throw new SceneError(`text "${element.text}" has no drawable letters`)
      }
      return { tag: 'path', attrs: { d, ...paint } }
    }
    case 'icon': {
      const icon = findIcon(element.key)
      if (icon === undefined) {
        throw new SceneError(`unknown icon "${element.key}"`)
      }
      const numbers = icon.viewBox
        .split(/[\s,]+/)
        .filter(part => part !== '')
        .map(Number)
      const gridX = numbers[0] ?? 0
      const gridY = numbers[1] ?? 0
      const gridWidth = numbers[2] ?? 24
      const scale = element.size / (gridWidth > 0 ? gridWidth : 24)
      const d = transformPath(
        icon.path,
        scale,
        element.x - gridX * scale,
        element.y - gridY * scale
      )
      return { tag: 'path', attrs: { d, ...paint } }
    }
  }
}

/**
 * Builds every visible element in paint order.
 *
 * @param scene - A normalised scene.
 * @returns SVG nodes, wrapped in groups only where a transform is present.
 */
export function sceneToSvgElements(scene: LogoScene): SVGElement[] {
  const nodes: SVGElement[] = []
  for (const element of scene.elements) {
    if (element.hidden === true) {
      continue
    }
    const node = sceneElementToSvg(element, scene)
    const transform = sceneElementTransform(element)
    nodes.push(transform === null ? node : { tag: 'g', attrs: { transform }, children: [node] })
  }
  return nodes
}

/** Options for {@link renderScene}. */
export interface SceneRenderOptions {
  /** Crop the document viewBox to the visible ink instead of the whole canvas. */
  trim?: boolean
  /** Extra margin in user units added around trimmed ink. Defaults to `0`. */
  padding?: number
  /**
   * Extra bleed in user units around the exported canvas (or added to trim padding when `trim` is set).
   * Background fills the expanded window, so full-bleed artwork extending past the canvas survives.
   */
  bleed?: number
}

/**
 * Renders a scene to a flat SVG document.
 *
 * @param input - A scene from storage, a model or the studio.
 * @param options - Optional trim and padding for the exported viewBox.
 * @returns A complete SVG document, byte-identical for identical input.
 * @throws {SceneError} When the scene is structurally invalid.
 */
export function renderScene(input: unknown, options: SceneRenderOptions = {}): string {
  const scene = normaliseScene(input)
  const palette = scene.palette === null ? null : (findPalette(scene.palette) ?? null)
  const resolvedBackground =
    scene.background === null || scene.background === undefined
      ? 'none'
      : resolvePaint(scene.background, palette, 'none')
  const background = resolvedBackground === 'none' ? null : resolvedBackground
  const elements = sceneToSvgElements(scene)
  const bleed =
    options.bleed !== undefined && Number.isFinite(options.bleed) ? Math.max(0, options.bleed) : 0
  if (options.trim === true) {
    const measured = measureScene(scene)
    if (measured.ink !== null) {
      const rawPadding = options.padding ?? 0
      const padding = (Number.isFinite(rawPadding) ? Math.max(0, rawPadding) : 0) + bleed
      const viewBox = {
        x: round(measured.ink.x - padding),
        y: round(measured.ink.y - padding),
        width: round(measured.ink.width + padding * 2),
        height: round(measured.ink.height + padding * 2),
      }
      if (viewBox.width > 0 && viewBox.height > 0) {
        return serialiseDocument(elements, {
          width: viewBox.width,
          height: viewBox.height,
          viewBox,
          background,
        })
      }
    }
  }
  if (bleed > 0) {
    const viewBox = {
      x: round(-bleed),
      y: round(-bleed),
      width: round(scene.width + bleed * 2),
      height: round(scene.height + bleed * 2),
    }
    return serialiseDocument(elements, {
      width: viewBox.width,
      height: viewBox.height,
      viewBox,
      background,
    })
  }
  return serialiseDocument(elements, {
    width: scene.width,
    height: scene.height,
    background,
  })
}

/** Reads one attribute out of an opening tag's attribute text. */
function attr(attributes: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(attributes)
  return match?.[1] ?? null
}

/**
 * Turns a generated concept into an editable scene.
 *
 * The generated document is a fixed shape — an optional full-canvas background rect followed by
 * top-level paths — so it can be read without a general XML parser. The palette and typeface ids come
 * from the result rather than from the markup, which keeps the scene independent of the generator's
 * current seed.
 *
 * @param logo - A generated concept.
 * @param title - Optional document title, usually the brand name.
 * @returns A scene whose paths paint the same mark.
 * @throws {SceneError} When the concept contains no drawable path.
 */
export function sceneFromLogo(logo: LogoResult, title?: string): LogoScene {
  const tag = logo.svg.match(/<svg\b[^>]*>/i)?.[0] ?? ''
  const viewBox = tag.match(/viewBox\s*=\s*"([^"]*)"/i)?.[1] ?? ''
  const numbers = viewBox
    .split(/[\s,]+/)
    .filter(part => part !== '')
    .map(Number)
  const size = numbers[2] !== undefined && numbers[2] > 0 ? numbers[2] : SCENE_DEFAULT_SIZE
  const raw: Record<string, unknown>[] = []
  let background: string | null = null

  for (const match of logo.svg.matchAll(/<rect\b([^>]*?)\/?>/gi)) {
    const attributes = match[1] ?? ''
    const x = Number(attr(attributes, 'x') ?? '0')
    const y = Number(attr(attributes, 'y') ?? '0')
    const width = Number(attr(attributes, 'width') ?? '0')
    const height = Number(attr(attributes, 'height') ?? '0')
    const fill = attr(attributes, 'fill') ?? null
    if (x === 0 && y === 0 && width === size && height === size && fill !== null) {
      background = fill
      continue
    }
    raw.push({
      type: 'rect',
      x,
      y,
      width,
      height,
      fill: fill ?? undefined,
      name: `Rectangle ${raw.length + 1}`,
    })
  }

  for (const match of logo.svg.matchAll(/<path\b([^>]*?)\/?>/gi)) {
    const attributes = match[1] ?? ''
    const d = attr(attributes, 'd')
    if (d === null || d === '' || !isSafePathData(d) || pathBounds(d) === null) {
      continue
    }
    raw.push({
      type: 'path',
      d,
      fill: attr(attributes, 'fill') ?? undefined,
      name: `Path ${raw.length + 1}`,
    })
  }

  if (raw.length === 0) {
    throw new SceneError('the generated concept has no drawable paths')
  }

  return normaliseScene({
    version: 1,
    title,
    size,
    palette: logo.palette.id,
    font: logo.font.id,
    background,
    elements: raw,
  })
}

/**
 * Copies an element with a fresh id, offset slightly so it is visible against the original.
 *
 * @param element - The element to copy.
 * @param id - The id for the copy.
 * @returns A new element.
 */
export function duplicateSceneElement(element: SceneElement, id: string): SceneElement {
  const copy: SceneElement = { ...element, id }
  const [x, y] = element.translate ?? [0, 0]
  copy.translate = [round(x + 12), round(y + 12)]
  return copy
}

/**
 * The CSS colour a role resolves to in a scene, for swatches and previews.
 *
 * @param value - A colour role or literal.
 * @param scene - The scene supplying the palette.
 * @returns The resolved colour, or `none` for transparent.
 */
export function resolveSceneColour(value: SceneColour, scene: LogoScene): string {
  const palette = scene.palette === null ? null : (findPalette(scene.palette) ?? null)
  return resolvePaint(value, palette, 'none')
}

/** Severity of a lint finding. */
export type SceneLintSeverity = 'error' | 'warning' | 'info'

/** One geometry or tidiness finding in a scene. */
export interface SceneLintIssue {
  /** Stable machine-readable code, such as `outside-canvas` or `low-contrast`. */
  code: string
  /** How strongly the finding matters. */
  severity: SceneLintSeverity
  /** Human-readable explanation. */
  message: string
  /** Element id the finding belongs to, when it is element-specific. */
  elementId?: string
  /** Field path the finding belongs to, such as `elements[2]`. */
  path?: string
}

/** Result of {@link lintScene}. */
export interface SceneLintReport {
  /** `true` when no error-severity issues were found. */
  ok: boolean
  /** Deterministic score from 0 to 100. */
  score: number
  /** Findings in deterministic order. */
  issues: SceneLintIssue[]
  /** Counts by severity. */
  summary: { errors: number; warnings: number; infos: number }
}

/** Design critique of a scene: lint plus measured balance and design notes. */
export interface SceneCritique {
  /** Lint findings. */
  lint: SceneLintReport
  /** Measured ink and text metrics. */
  measure: SceneMeasure
  /** Visible ink area divided by canvas area, rounded to four decimals. */
  coverage: number
  /** `true` when the ink centre is within 3% of the canvas centre on both axes. */
  balanced: boolean
  /** Deterministic human-readable notes. */
  notes: string[]
}

/** Parses a six-digit or three-digit hex colour into linearisable sRGB channels. */
function parseHexColour(value: string): [number, number, number] | null {
  const trimmed = value.trim()
  if (!/^#[0-9a-f]{3}(?:[0-9a-f]{3})?(?:[0-9a-f]{2})?$/i.test(trimmed)) {
    return null
  }
  const hex = trimmed.slice(1)
  if (hex.length === 3) {
    return [
      parseInt(`${hex[0]}${hex[0]}`, 16) / 255,
      parseInt(`${hex[1]}${hex[1]}`, 16) / 255,
      parseInt(`${hex[2]}${hex[2]}`, 16) / 255,
    ]
  }
  return [
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255,
  ]
}

/** Converts an sRGB channel to linear light for luminance. */
function linearChannel(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

/** Relative luminance of an sRGB triple per WCAG. */
function relativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b)
}

/** WCAG contrast ratio between two hex colours, or `null` when either is not a hex colour. */
function contrastRatio(foreground: string, background: string): number | null {
  const front = parseHexColour(foreground)
  const back = parseHexColour(background)
  if (front === null || back === null) {
    return null
  }
  const a = relativeLuminance(front)
  const b = relativeLuminance(back)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Geometry key used to spot exact duplicate elements. */
function geometryKey(element: SceneElement): string {
  const copy: Record<string, unknown> = { ...element }
  delete copy['id']
  delete copy['name']
  return JSON.stringify(copy)
}

/**
 * Checks a scene for geometry and tidiness problems.
 *
 * The linter never modifies the scene. It validates it like {@link renderScene}, compiles every
 * element, and reports deterministic findings for shapes that fall outside the canvas, paint nothing,
 * stack exactly on top of another shape, have very low contrast against the background, or leave the
 * overall ink off centre.
 *
 * @param input - A scene from storage, a model or the studio.
 * @returns Lint findings and a score.
 * @throws {SceneError} When the scene is structurally invalid.
 */
export function lintScene(input: unknown): SceneLintReport {
  const scene = normaliseScene(input)
  const issues: SceneLintIssue[] = []
  const palette = scene.palette === null ? null : (findPalette(scene.palette) ?? null)
  const background =
    scene.background === null ? null : resolvePaint(scene.background, palette, 'none')
  const seen = new Map<string, string>()
  let visibleCount = 0

  scene.elements.forEach((element, index) => {
    if (element.hidden === true) {
      return
    }
    visibleCount += 1
    const path = `elements[${index}]`
    const key = geometryKey(element)
    const previous = seen.get(key)
    if (previous === undefined) {
      seen.set(key, element.name ?? element.id)
    } else {
      issues.push({
        code: 'duplicate-element',
        severity: 'info',
        message: `element "${element.name ?? element.id}" duplicates "${previous}" exactly`,
        elementId: element.id,
        path,
      })
    }
    if ((element.opacity ?? 1) === 0) {
      issues.push({
        code: 'invisible-element',
        severity: 'info',
        message: `element "${element.name ?? element.id}" is fully transparent`,
        elementId: element.id,
        path,
      })
      return
    }
    if (
      element.stroke !== undefined &&
      element.stroke !== 'none' &&
      (element.strokeWidth ?? 2) === 0
    ) {
      issues.push({
        code: 'zero-stroke',
        severity: 'info',
        message: `element "${element.name ?? element.id}" has a stroke colour with zero width`,
        elementId: element.id,
        path,
      })
    }
    let bounds: SceneBounds | null = null
    try {
      bounds = sceneElementInkBounds(element, scene)
    } catch (error) {
      issues.push({
        code: 'render-error',
        severity: 'error',
        message: error instanceof Error ? error.message : String(error),
        elementId: element.id,
        path,
      })
      return
    }
    if (bounds === null) {
      issues.push({
        code: 'degenerate-element',
        severity: 'warning',
        message: `element "${element.name ?? element.id}" paints no area`,
        elementId: element.id,
        path,
      })
      return
    }
    if (
      bounds.x < -0.5 ||
      bounds.y < -0.5 ||
      bounds.x + bounds.width > scene.width + 0.5 ||
      bounds.y + bounds.height > scene.height + 0.5
    ) {
      issues.push({
        code: 'outside-canvas',
        severity: 'warning',
        message: `element "${element.name ?? element.id}" extends outside the ${scene.width}×${scene.height} canvas`,
        elementId: element.id,
        path,
      })
    }
    if (bounds.width > 0 && bounds.height > 0 && (bounds.width < 1 || bounds.height < 1)) {
      issues.push({
        code: 'tiny-element',
        severity: 'info',
        message: `element "${element.name ?? element.id}" is smaller than 1 unit`,
        elementId: element.id,
        path,
      })
    }
    if (element.type === 'text') {
      const capSize =
        element.size ??
        (() => {
          if (element.width === undefined || element.height === undefined) {
            return undefined
          }
          const font = findFont(element.font ?? scene.font ?? 'inter-regular')
          return font === undefined ? undefined : element.height * 0.9
        })()
      if (capSize !== undefined && capSize < 8) {
        issues.push({
          code: 'small-text',
          severity: 'warning',
          message: `text "${element.text}" has a cap height below 8 units and may be illegible`,
          elementId: element.id,
          path,
        })
      }
    }
    if (background !== null && background !== 'none') {
      let fill: string
      if (element.fill === undefined) {
        fill = palette === null ? '#111111' : palette.primary
      } else {
        fill = resolvePaint(element.fill, palette, 'none')
      }
      if (fill !== 'none') {
        const ratio = contrastRatio(fill, background)
        if (ratio !== null && ratio < 1.5) {
          issues.push({
            code: 'low-contrast',
            severity: 'warning',
            message: `element "${element.name ?? element.id}" has contrast ${ratio.toFixed(2)} against the background`,
            elementId: element.id,
            path,
          })
        }
      }
    }
  })

  if (visibleCount === 0) {
    issues.push({
      code: 'empty-scene',
      severity: 'warning',
      message: 'scene has no visible elements',
      path: 'elements',
    })
  }
  if (visibleCount > 64) {
    issues.push({
      code: 'busy-scene',
      severity: 'info',
      message: `scene has ${visibleCount} visible elements; consider grouping related shapes`,
      path: 'elements',
    })
  }

  let measure: SceneMeasure | null = null
  try {
    measure = measureScene(scene)
  } catch (error) {
    if (error instanceof SceneError) {
      issues.push({
        code: 'render-error',
        severity: 'error',
        message: error.message,
        path: error.path,
      })
    } else {
      throw error
    }
  }
  if (measure !== null && measure.ink !== null) {
    const { ink } = measure
    if (
      ink.x < -0.5 ||
      ink.y < -0.5 ||
      ink.x + ink.width > scene.width + 0.5 ||
      ink.y + ink.height > scene.height + 0.5
    ) {
      issues.push({
        code: 'ink-outside-canvas',
        severity: 'warning',
        message: `painted ink extends outside the ${scene.width}×${scene.height} canvas`,
        path: 'elements',
      })
    }
    if (
      Math.abs(measure.offset.x) > scene.width * 0.05 ||
      Math.abs(measure.offset.y) > scene.height * 0.05
    ) {
      issues.push({
        code: 'off-centre',
        severity: 'info',
        message: `ink centre is offset (${measure.offset.x}, ${measure.offset.y}) from the canvas centre`,
        path: 'elements',
      })
    }
  }

  const errors = issues.filter(issue => issue.severity === 'error').length
  const warnings = issues.filter(issue => issue.severity === 'warning').length
  const infos = issues.filter(issue => issue.severity === 'info').length
  return {
    ok: errors === 0,
    score: Math.round(clamp(100 - errors * 30 - warnings * 8 - infos * 2, 0, 100)),
    issues,
    summary: { errors, warnings, infos },
  }
}

/**
 * Reviews a scene's geometry, tidiness and visual balance.
 *
 * Runs {@link lintScene} and {@link measureScene} and condenses the result into design notes that a
 * model or a designer can act on: ink coverage, centring offset, text inventory and any warnings.
 *
 * @param input - A scene from storage, a model or the studio.
 * @returns Lint findings, measurements and deterministic critique notes.
 * @throws {SceneError} When the scene is structurally invalid.
 */
export function critiqueScene(input: unknown): SceneCritique {
  const scene = normaliseScene(input)
  const lint = lintScene(scene)
  const measure = measureScene(scene)
  const coverage =
    measure.ink === null
      ? 0
      : round((measure.ink.width * measure.ink.height) / (scene.width * scene.height))
  const balanced =
    Math.abs(measure.offset.x) <= scene.width * 0.03 &&
    Math.abs(measure.offset.y) <= scene.height * 0.03
  const notes: string[] = []
  if (measure.ink === null) {
    notes.push('No visible elements paint on the canvas.')
  } else {
    const percent = Math.round(coverage * 1000) / 10
    notes.push(
      `Ink occupies ${percent}% of the ${scene.width}×${scene.height} canvas and sits offset (${measure.offset.x}, ${measure.offset.y}) from centre.`
    )
    if (!balanced) {
      notes.push(
        `Shift the visible artwork by (${round(-measure.offset.x)}, ${round(-measure.offset.y)}) to centre its ink.`
      )
    }
  }
  if (measure.texts.length > 0) {
    const sizes = measure.texts
      .map(text => `${text.id} cap ${round(text.metrics.capHeight)} at baseline ${text.baselineY}`)
      .join('; ')
    notes.push(`${measure.texts.length} text run(s): ${sizes}.`)
  }
  if (lint.issues.length === 0) {
    notes.push('No geometry or tidiness issues found.')
  } else {
    const codes = [...new Set(lint.issues.map(issue => issue.code))].join(', ')
    notes.push(
      `${lint.summary.errors} error(s), ${lint.summary.warnings} warning(s), ${lint.summary.infos} info: ${codes}.`
    )
  }
  return { lint, measure, coverage, balanced, notes }
}
