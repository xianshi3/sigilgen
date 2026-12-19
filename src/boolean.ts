/**
 * Planar polygon booleans.
 *
 * The scene document and the studio need real boolean construction — union, subtraction and
 * intersection of simple polygons — without pulling in a geometry dependency. The implementation splits
 * every edge at each crossing, keeps only the boundary segments that belong to the requested operation
 * and chains those segments back into closed loops. It is deliberately deterministic: edges are
 * visited in input order, intersections are ordered by their edge parameter, and loops are assembled
 * from the first unused segment, so the same polygons always produce the same path data.
 */

import { polygonPath, type Point } from './geometry'

/** A closed simple polygon, without a repeated closing vertex. */
export type Polygon = Point[]

/** Supported boolean operations. */
export type BooleanOperation = 'union' | 'subtract' | 'intersect'

/** Classification of a point relative to a polygon. */
type PointLocation = 'inside' | 'outside' | 'boundary'

/** Coordinates closer than this are the same point. */
const EPSILON = 1e-7

/** Quantisation used to key points when chaining segments. */
const GRID = 1e5

/** Two distinct points closer than this are merged. */
function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON
}

/** Key used to join segments that share an endpoint. */
function pointKey(point: Point): string {
  return `${Math.round(point.x * GRID)},${Math.round(point.y * GRID)}`
}

/**
 * Signed area of a polygon under the y-down convention (positive clockwise on screen).
 *
 * @param points - Polygon vertices in order.
 * @returns The signed area.
 */
export function polygonArea(points: readonly Point[]): number {
  let sum = 0
  const count = points.length
  for (let index = 0; index < count; index++) {
    const current = points[index] as Point
    const next = points[(index + 1) % count] as Point
    sum += current.x * next.y - next.x * current.y
  }
  return sum / 2
}

/**
 * Returns a copy of a polygon wound to the requested sign.
 *
 * @param points - Polygon vertices.
 * @param positive - `true` for positive area, `false` for negative.
 * @returns The oriented polygon.
 */
export function orientPolygon(points: readonly Point[], positive: boolean): Polygon {
  const area = polygonArea(points)
  if (area >= 0 === positive) {
    return points.map(point => ({ x: point.x, y: point.y }))
  }
  return points.map(point => ({ x: point.x, y: point.y })).toReversed()
}

/**
 * Removes consecutive duplicate and collinear vertices.
 *
 * @param input - Raw vertices.
 * @returns A clean polygon, or an empty array when it encloses no area.
 */
function cleanPolygon(input: readonly Point[]): Polygon {
  const points: Point[] = []
  for (const point of input) {
    if (points.length === 0 || !samePoint(points[points.length - 1] as Point, point)) {
      points.push({ x: point.x, y: point.y })
    }
  }
  if (points.length > 1 && samePoint(points[0] as Point, points[points.length - 1] as Point)) {
    points.pop()
  }
  if (points.length < 3) {
    return []
  }
  const deduped: Point[] = []
  const count = points.length
  for (let index = 0; index < count; index++) {
    const previous = points[(index - 1 + count) % count] as Point
    const current = points[index] as Point
    const next = points[(index + 1) % count] as Point
    const turn =
      (current.x - previous.x) * (next.y - current.y) -
      (current.y - previous.y) * (next.x - current.x)
    if (Math.abs(turn) > EPSILON && !samePoint(current, next)) {
      deduped.push(current)
    }
  }
  if (deduped.length < 3 || Math.abs(polygonArea(deduped)) <= EPSILON) {
    return []
  }
  return deduped
}

/** Cross product of two vectors. */
function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx
}

/**
 * Reports whether a point lies on a segment.
 *
 * @param point - Query point.
 * @param a - Segment start.
 * @param b - Segment end.
 * @returns `true` when the point is on the segment within tolerance.
 */
function onSegment(point: Point, a: Point, b: Point): boolean {
  const minX = Math.min(a.x, b.x) - EPSILON
  const maxX = Math.max(a.x, b.x) + EPSILON
  const minY = Math.min(a.y, b.y) - EPSILON
  const maxY = Math.max(a.y, b.y) + EPSILON
  if (point.x < minX || point.x > maxX || point.y < minY || point.y > maxY) {
    return false
  }
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (length <= EPSILON) {
    return samePoint(point, a)
  }
  return Math.abs(cross(point.x - a.x, point.y - a.y, dx, dy) / length) <= 1e-5
}

/**
 * Classifies a point against a polygon using ray casting, with a boundary check.
 *
 * @param point - Query point.
 * @param polygon - Closed polygon.
 * @returns Inside, outside or on the boundary.
 */
function locatePoint(point: Point, polygon: readonly Point[]): PointLocation {
  const count = polygon.length
  for (let index = 0; index < count; index++) {
    if (onSegment(point, polygon[index] as Point, polygon[(index + 1) % count] as Point)) {
      return 'boundary'
    }
  }
  let inside = false
  for (let index = 0, previous = count - 1; index < count; previous = index++) {
    const a = polygon[index] as Point
    const b = polygon[previous] as Point
    if (a.y > point.y !== b.y > point.y) {
      const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
      if (point.x < x) {
        inside = !inside
      }
    }
  }
  return inside ? 'inside' : 'outside'
}

/** A split edge of a polygon. */
interface SplitEdge {
  polygon: 'a' | 'b'
  start: Point
  end: Point
  startKey: string
}

/**
 * Adds intersection parameters to two segment parameter lists.
 *
 * @param a - First segment start.
 * @param b - First segment end.
 * @param c - Second segment start.
 * @param d - Second segment end.
 * @param splitA - Parameter list for the first segment.
 * @param splitB - Parameter list for the second segment.
 */
function intersectEdges(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  splitA: number[],
  splitB: number[]
): void {
  const rX = b.x - a.x
  const rY = b.y - a.y
  const sX = d.x - c.x
  const sY = d.y - c.y
  const denominator = cross(rX, rY, sX, sY)
  const qpX = c.x - a.x
  const qpY = c.y - a.y
  if (Math.abs(denominator) > EPSILON) {
    const t = cross(qpX, qpY, sX, sY) / denominator
    const u = cross(qpX, qpY, rX, rY) / denominator
    if (t >= -EPSILON && t <= 1 + EPSILON && u >= -EPSILON && u <= 1 + EPSILON) {
      const tc = Math.min(1, Math.max(0, t))
      const uc = Math.min(1, Math.max(0, u))
      splitA.push(tc)
      splitB.push(uc)
    }
    return
  }
  // Parallel. Collinear segments can overlap, so add the endpoints that project into the other
  // segment's span; splitting there keeps collinear edges aligned without inventing intersections.
  if (Math.abs(cross(qpX, qpY, rX, rY)) > EPSILON) {
    return
  }
  const rLengthSq = rX * rX + rY * rY
  const sLengthSq = sX * sX + sY * sY
  if (rLengthSq <= EPSILON || sLengthSq <= EPSILON) {
    return
  }
  for (const point of [c, d]) {
    const t = ((point.x - a.x) * rX + (point.y - a.y) * rY) / rLengthSq
    if (t > EPSILON && t < 1 - EPSILON) {
      splitA.push(t)
    }
  }
  for (const point of [a, b]) {
    const u = ((point.x - c.x) * sX + (point.y - c.y) * sY) / sLengthSq
    if (u > EPSILON && u < 1 - EPSILON) {
      splitB.push(u)
    }
  }
}

/**
 * Splits both polygons at every crossing and returns the resulting segments.
 *
 * @param polygonA - First polygon.
 * @param polygonB - Second polygon.
 * @returns Segments tagged with the polygon they came from.
 */
function splitPolygons(polygonA: Polygon, polygonB: Polygon): SplitEdge[] {
  const splitsA: number[][] = polygonA.map(() => [0, 1])
  const splitsB: number[][] = polygonB.map(() => [0, 1])

  for (let indexA = 0; indexA < polygonA.length; indexA++) {
    const a0 = polygonA[indexA] as Point
    const a1 = polygonA[(indexA + 1) % polygonA.length] as Point
    const listA = splitsA[indexA] as number[]
    for (let indexB = 0; indexB < polygonB.length; indexB++) {
      const b0 = polygonB[indexB] as Point
      const b1 = polygonB[(indexB + 1) % polygonB.length] as Point
      const listB = splitsB[indexB] as number[]
      intersectEdges(a0, a1, b0, b1, listA, listB)
    }
  }

  const segments: SplitEdge[] = []
  const emit = (polygon: 'a' | 'b', points: readonly Point[], splits: number[][]): void => {
    const count = points.length
    for (let index = 0; index < count; index++) {
      const start = points[index] as Point
      const end = points[(index + 1) % count] as Point
      const list = splits[index] as number[]
      const sorted = list
        .map(value => Math.min(1, Math.max(0, value)))
        .toSorted((left, right) => left - right)
      const unique: number[] = []
      for (const value of sorted) {
        const previous = unique[unique.length - 1]
        if (previous === undefined || Math.abs(value - previous) > 1e-7) {
          unique.push(value)
        }
      }
      for (let slot = 0; slot < unique.length - 1; slot++) {
        const t0 = unique[slot] as number
        const t1 = unique[slot + 1] as number
        if (t1 - t0 <= 1e-7) {
          continue
        }
        const p0 = { x: start.x + (end.x - start.x) * t0, y: start.y + (end.y - start.y) * t0 }
        const p1 = { x: start.x + (end.x - start.x) * t1, y: start.y + (end.y - start.y) * t1 }
        if (samePoint(p0, p1)) {
          continue
        }
        segments.push({ polygon, start: p0, end: p1, startKey: pointKey(p0) })
      }
    }
  }

  emit('a', polygonA, splitsA)
  emit('b', polygonB, splitsB)
  return segments
}

/** Chained result loop. */
function chainLoops(segments: SplitEdge[]): Polygon[] {
  const deduped = new Map<string, SplitEdge>()
  for (const segment of segments) {
    const key = `${pointKey(segment.start)}>${pointKey(segment.end)}`
    if (!deduped.has(key)) {
      deduped.set(key, segment)
    }
  }
  const pool = [...deduped.values()]
  const used = new Set<SplitEdge>()
  const outgoing = new Map<string, SplitEdge[]>()
  for (const segment of pool) {
    const list = outgoing.get(segment.startKey) ?? []
    list.push(segment)
    outgoing.set(segment.startKey, list)
  }

  const loops: Polygon[] = []
  for (const first of pool) {
    if (used.has(first)) {
      continue
    }
    const points: Point[] = []
    let current: SplitEdge | undefined = first
    let guard = pool.length + 2
    while (current !== undefined && !used.has(current) && guard > 0) {
      used.add(current)
      points.push(current.start)
      const targetKey = pointKey(current.end)
      if (targetKey === pointKey(first.start)) {
        break
      }
      const options = outgoing.get(targetKey) ?? []
      current = options.find(candidate => !used.has(candidate))
      guard -= 1
    }
    if (
      points.length >= 3 &&
      current !== undefined &&
      pointKey(current.end) === pointKey(first.start)
    ) {
      const cleaned = cleanPolygon(points)
      if (cleaned.length >= 3) {
        loops.push(cleaned)
      }
    }
  }
  return loops
}

/**
 * Boolean combination of two simple polygons.
 *
 * Returns the boundary loops of the result. Outers are wound positively and, for subtraction, holes are
 * wound negatively so the path fills correctly under the non-zero rule.
 *
 * @param subject - First polygon.
 * @param clip - Second polygon.
 * @param operation - Union, subtraction (`subject − clip`) or intersection.
 * @returns Closed loops, or an empty array when the result has no area.
 */
export function booleanPolygons(
  subject: readonly Point[],
  clip: readonly Point[],
  operation: BooleanOperation
): Polygon[] {
  const polygonA = cleanPolygon(orientPolygon(subject, true))
  const polygonB = cleanPolygon(orientPolygon(clip, true))
  if (polygonA.length < 3) {
    if (operation === 'intersect') {
      return []
    }
    return cleanPolygon(polygonB).length > 0 ? [polygonB] : []
  }
  if (polygonB.length < 3) {
    return operation === 'intersect' ? [] : [polygonA]
  }

  const split = splitPolygons(polygonA, polygonB)
  const kept: SplitEdge[] = []
  for (const segment of split) {
    const midpoint = {
      x: (segment.start.x + segment.end.x) / 2,
      y: (segment.start.y + segment.end.y) / 2,
    }
    if (segment.polygon === 'a') {
      const location = locatePoint(midpoint, polygonB)
      if (operation === 'union') {
        if (location === 'outside') kept.push(segment)
      } else if (operation === 'intersect') {
        if (location !== 'outside') kept.push(segment)
      } else if (location === 'outside') {
        kept.push(segment)
      }
    } else {
      const location = locatePoint(midpoint, polygonA)
      if (operation === 'union') {
        if (location === 'outside') kept.push(segment)
      } else if (operation === 'intersect') {
        if (location !== 'outside') kept.push(segment)
      } else if (location === 'inside') {
        kept.push({
          polygon: 'b',
          start: segment.end,
          end: segment.start,
          startKey: pointKey(segment.end),
        })
      }
    }
  }
  return chainLoops(kept)
}

/**
 * Builds path data from a list of result loops.
 *
 * @param loops - Closed polygons.
 * @returns Path data with one sub-path per loop.
 */
export function polygonsPath(loops: readonly Polygon[]): string {
  return loops
    .filter(loop => loop.length >= 3)
    .map(loop => polygonPath(loop))
    .join(' ')
}
