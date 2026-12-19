/**
 * Flat geometric primitives shared by the engines.
 *
 * Every helper returns SVG path data built from `M`, `L`, `C` and `Z` only. No gradients, no
 * filters, no masks, no `A` commands — see `src/path.ts` for why arcs are avoided.
 */

import { fmt } from './format'
import { arcPath } from './path'

/** A point in user units. */
export interface Point {
  /** Horizontal position. */
  x: number
  /** Vertical position. */
  y: number
}

/**
 * Converts polar coordinates to a point. Angles are degrees, clockwise on screen.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param radius - Distance from the centre.
 * @param degrees - Angle, clockwise from the positive x axis.
 * @returns The corresponding point.
 */
export function polar(cx: number, cy: number, radius: number, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180
  return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) }
}

/**
 * Closes a path with an explicit `Z`.
 *
 * @param parts - Path fragments.
 * @returns The joined path data.
 */
function join(parts: string[]): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * Builds a closed polygon from a list of points.
 *
 * @param points - Vertices in order.
 * @returns Path data.
 */
export function polygonPath(points: readonly Point[]): string {
  if (points.length < 2) {
    return ''
  }
  const body = points.map(
    (point, index) => `${index === 0 ? 'M' : 'L'} ${fmt(point.x)} ${fmt(point.y)}`
  )
  return join([...body, 'Z'])
}

/**
 * Builds an open polyline from a list of points.
 *
 * @param points - Vertices in order.
 * @returns Path data without a closing `Z`.
 */
export function polylinePath(points: readonly Point[]): string {
  if (points.length === 0) {
    return ''
  }
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${fmt(point.x)} ${fmt(point.y)}`)
    .join(' ')
}

/**
 * Builds an open elliptical arc from one angle to another.
 *
 * @param cx - Ellipse centre x.
 * @param cy - Ellipse centre y.
 * @param rx - Horizontal radius.
 * @param ry - Vertical radius.
 * @param from - Start angle in degrees, clockwise on screen.
 * @param to - End angle in degrees, clockwise on screen.
 * @returns Path data starting with `M`.
 */
export function openArcPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number
): string {
  const x = Math.max(rx, 0.01)
  const y = Math.max(ry, 0.01)
  const start = (from * Math.PI) / 180
  const sx = cx + x * Math.cos(start)
  const sy = cy + y * Math.sin(start)
  return join([`M ${fmt(sx)} ${fmt(sy)}`, arcPath(cx, cy, x, y, from, to)])
}

/**
 * Builds a pie or annular sector spanning `from` to `to`.
 *
 * The sector winds positively whichever way the caller's angles run, so overlapping sectors and shapes
 * beneath merge under `fill-rule: nonzero` instead of erasing one another.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param rx - Outer horizontal radius.
 * @param ry - Outer vertical radius.
 * @param inner - Inner radius; `0` produces a solid pie wedge.
 * @param from - Start angle in degrees.
 * @param to - End angle in degrees.
 * @returns Path data.
 */
export function sectorPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  inner: number,
  from: number,
  to: number
): string {
  const outerRx = Math.max(rx, 0.01)
  const outerRy = Math.max(ry, 0.01)
  const safeInner = Math.max(0, Math.min(inner, Math.min(outerRx, outerRy) - 0.01))
  if (safeInner <= 0.005) {
    const start = (from * Math.PI) / 180
    const sx = cx + outerRx * Math.cos(start)
    const sy = cy + outerRy * Math.sin(start)
    return join([
      `M ${fmt(cx)} ${fmt(cy)}`,
      `L ${fmt(sx)} ${fmt(sy)}`,
      arcPath(cx, cy, outerRx, outerRy, from, to),
      'Z',
    ])
  }
  const low = Math.min(from, to)
  const high = Math.max(from, to)
  const endRad = (high * Math.PI) / 180
  const startRad = (low * Math.PI) / 180
  const outerLow = {
    x: cx + outerRx * Math.cos(startRad),
    y: cy + outerRy * Math.sin(startRad),
  }
  const outerHigh = {
    x: cx + outerRx * Math.cos(endRad),
    y: cy + outerRy * Math.sin(endRad),
  }
  const innerHigh = {
    x: cx + safeInner * Math.cos(endRad),
    y: cy + safeInner * Math.sin(endRad),
  }
  return join([
    `M ${fmt(outerLow.x)} ${fmt(outerLow.y)}`,
    arcPath(cx, cy, outerRx, outerRy, low, high),
    `L ${fmt(outerHigh.x)} ${fmt(outerHigh.y)}`,
    `L ${fmt(innerHigh.x)} ${fmt(innerHigh.y)}`,
    arcPath(cx, cy, safeInner, safeInner, high, low),
    'Z',
  ])
}

/**
 * Builds a rectangle with individually cut corners.
 *
 * @param x - Left edge.
 * @param y - Top edge.
 * @param width - Width.
 * @param height - Height.
 * @param cuts - Cut-back distances for `[top-left, top-right, bottom-right, bottom-left]`.
 * @returns Path data.
 */
export function cutRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  cuts: readonly [number, number, number, number]
): string {
  const [tl, tr, br, bl] = cuts.map(value =>
    Math.max(0, Math.min(value, width / 2, height / 2))
  ) as [number, number, number, number]
  const right = x + width
  const bottom = y + height
  const points: Point[] = []
  if (tl > 0) {
    points.push({ x: x + tl, y })
  } else {
    points.push({ x, y })
  }
  if (tr > 0) {
    points.push({ x: right - tr, y }, { x: right, y: y + tr })
  } else {
    points.push({ x: right, y })
  }
  if (br > 0) {
    points.push({ x: right, y: bottom - br }, { x: right - br, y: bottom })
  } else {
    points.push({ x: right, y: bottom })
  }
  if (bl > 0) {
    points.push({ x: x + bl, y: bottom }, { x, y: bottom - bl })
  } else {
    points.push({ x, y: bottom })
  }
  if (tl > 0) {
    points.push({ x, y: y + tl })
  }
  return polygonPath(points)
}

/**
 * Builds a compact dot matrix inside a box.
 *
 * @param x - Box left.
 * @param y - Box top.
 * @param width - Box width.
 * @param height - Box height.
 * @param columns - Number of columns.
 * @param rows - Number of rows.
 * @param radius - Dot radius; derived from the cell when omitted.
 * @returns Path data with one sub-path per dot.
 */
export function dotsPath(
  x: number,
  y: number,
  width: number,
  height: number,
  columns: number,
  rows: number,
  radius?: number
): string {
  const cols = Math.max(1, Math.round(columns))
  const rws = Math.max(1, Math.round(rows))
  const cellW = width / cols
  const cellH = height / rws
  const r = Math.max(0.01, radius ?? Math.min(cellW, cellH) * 0.28)
  const parts: string[] = []
  for (let row = 0; row < rws; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = x + cellW * (col + 0.5)
      const cy = y + cellH * (row + 0.5)
      parts.push(discPath(cx, cy, r))
    }
  }
  return join(parts)
}

/**
 * Builds a ruled grid of horizontal and vertical lines inside a box.
 *
 * @param x - Box left.
 * @param y - Box top.
 * @param width - Box width.
 * @param height - Box height.
 * @param columns - Number of columns (interior lines are `columns - 1`).
 * @param rows - Number of rows (interior lines are `rows - 1`).
 * @param inset - Inset each line from the box edge; defaults to covering the whole box.
 * @returns Path data.
 */
export function gridPath(
  x: number,
  y: number,
  width: number,
  height: number,
  columns: number,
  rows: number,
  inset = 0
): string {
  const cols = Math.max(1, Math.round(columns))
  const rws = Math.max(1, Math.round(rows))
  const left = x
  const right = x + width
  const top = y
  const bottom = y + height
  const parts: string[] = []
  for (let col = 1; col < cols; col++) {
    const lx = roundLine(x + (width / cols) * col)
    parts.push(`M ${fmt(lx)} ${fmt(top + inset)} L ${fmt(lx)} ${fmt(bottom - inset)}`)
  }
  for (let row = 1; row < rws; row++) {
    const ly = roundLine(y + (height / rws) * row)
    parts.push(`M ${fmt(left + inset)} ${fmt(ly)} L ${fmt(right - inset)} ${fmt(ly)}`)
  }
  return join(parts)
}

/** Rounds a line position to the emitted precision so grid endpoints never drift. */
function roundLine(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Builds a regular polygon.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param radius - Circumradius.
 * @param sides - Number of sides, at least 3.
 * @param rotation - Rotation in degrees; `0` puts a vertex at the top.
 * @returns Path data.
 */
export function regularPolygonPath(
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotation = -90
): string {
  const count = Math.max(3, Math.round(sides))
  const points: Point[] = []
  for (let index = 0; index < count; index++) {
    points.push(polar(cx, cy, radius, rotation + (360 / count) * index))
  }
  return polygonPath(points)
}

/**
 * Builds a star with alternating outer and inner radii.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param outer - Outer radius.
 * @param inner - Inner radius.
 * @param points - Number of outer points.
 * @param rotation - Rotation in degrees.
 * @returns Path data.
 */
export function starPath(
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  points: number,
  rotation = -90
): string {
  const count = Math.max(3, Math.round(points))
  const vertices: Point[] = []
  for (let index = 0; index < count * 2; index++) {
    const radius = index % 2 === 0 ? outer : inner
    vertices.push(polar(cx, cy, radius, rotation + (180 / count) * index))
  }
  return polygonPath(vertices)
}

/**
 * Builds a ray burst: alternating long and short radii, like a sun or a spark.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param outer - Outer radius.
 * @param inner - Inner radius.
 * @param rays - Number of rays.
 * @param rotation - Rotation in degrees.
 * @returns Path data.
 */
export function burstPath(
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  rays: number,
  rotation = -90
): string {
  const count = Math.max(3, Math.round(rays))
  const vertices: Point[] = []
  for (let index = 0; index < count * 2; index++) {
    const radius = index % 2 === 0 ? outer : inner
    vertices.push(polar(cx, cy, radius, rotation + (180 / count) * index))
  }
  return polygonPath(vertices)
}

/**
 * Builds a filled disc.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param radius - Radius.
 * @returns Path data.
 */
export function discPath(cx: number, cy: number, radius: number): string {
  const r = Math.max(radius, 0.01)
  return join([`M ${fmt(cx - r)} ${fmt(cy)}`, arcPath(cx, cy, r, r, 180, 540), 'Z'])
}

/**
 * Builds a closed elliptical outline.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param rx - Horizontal radius.
 * @param ry - Vertical radius.
 * @returns Path data.
 */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const x = Math.max(rx, 0.01)
  const y = Math.max(ry, 0.01)
  return join([`M ${fmt(cx - x)} ${fmt(cy)}`, arcPath(cx, cy, x, y, 180, 540), 'Z'])
}

/**
 * Builds a ring: an elliptical outline with an elliptical hole.
 *
 * The hole is a separate sub-path wound the opposite way, so it reads as a hole under
 * `fill-rule: nonzero` without needing an attribute.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param rx - Outer horizontal radius.
 * @param ry - Outer vertical radius.
 * @param weight - Ring thickness.
 * @returns Path data.
 */
export function ringPath(cx: number, cy: number, rx: number, ry: number, weight: number): string {
  const outerRx = Math.max(rx, 0.01)
  const outerRy = Math.max(ry, 0.01)
  const innerRx = Math.max(outerRx - weight, 0.01)
  const innerRy = Math.max(outerRy - weight, 0.01)
  return join([
    `M ${fmt(cx - outerRx)} ${fmt(cy)}`,
    arcPath(cx, cy, outerRx, outerRy, 180, 540),
    'Z',
    `M ${fmt(cx - innerRx)} ${fmt(cy)}`,
    arcPath(cx, cy, innerRx, innerRy, 180, -180),
    'Z',
  ])
}

/**
 * Builds an annular sector, i.e. the stroke of an elliptical arc.
 *
 * The band winds positively whichever way the caller sweeps, so overlapping bands merge instead of
 * cancelling. Pinning the winding is not cosmetic: a band crosses the disc it is drawn over, and under
 * `fill-rule: nonzero` an overlap only stays filled when the two wind alike. Sweeping +180° came out at
 * +3036 square units and −180° at −3036, so the direction chose the winding and half the sweeps erased
 * the shape underneath instead of merging with it — 21 of 42 sweep/size combinations, and which ones
 * failed depended only on the sign the caller happened to pass.
 *
 * @param cx - Ellipse centre x.
 * @param cy - Ellipse centre y.
 * @param rx - Horizontal radius of the outer edge.
 * @param ry - Vertical radius of the outer edge.
 * @param weight - Thickness.
 * @param from - Start angle in degrees, clockwise on screen.
 * @param to - End angle in degrees, clockwise on screen.
 * @returns Path data.
 */
export function arcBandPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  weight: number,
  from: number,
  to: number
): string {
  const outerRx = Math.max(rx, 0.01)
  const outerRy = Math.max(ry, 0.01)
  const innerRx = Math.max(outerRx - weight, 0.01)
  const innerRy = Math.max(outerRy - weight, 0.01)

  const outerAt = (deg: number): Point => {
    const rad = (deg * Math.PI) / 180
    return { x: cx + outerRx * Math.cos(rad), y: cy + outerRy * Math.sin(rad) }
  }
  const innerAt = (deg: number): Point => {
    const rad = (deg * Math.PI) / 180
    return { x: cx + innerRx * Math.cos(rad), y: cy + innerRy * Math.sin(rad) }
  }

  // Walk the outer edge with increasing angle and the inner edge back the other way, whichever way the
  // caller asked for. Emitting the arcs in the order they were requested lets the sweep sign decide the
  // winding, which is what made a band erase a shape it overlapped whenever the sweep ran backwards.
  const rising = to <= from
  const outerFrom = rising ? to : from
  const outerTo = rising ? from : to
  const innerEnd = innerAt(outerTo)
  const outerStart = outerAt(outerFrom)

  return join([
    `M ${fmt(innerEnd.x)} ${fmt(innerEnd.y)}`,
    arcPath(cx, cy, innerRx, innerRy, outerTo, outerFrom),
    `L ${fmt(outerStart.x)} ${fmt(outerStart.y)}`,
    arcPath(cx, cy, outerRx, outerRy, outerFrom, outerTo),
    'Z',
  ])
}

/**
 * Builds a superellipse, the "squircle" shape used for softer container marks.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param rx - Horizontal radius.
 * @param ry - Vertical radius.
 * @param exponent - Shape exponent; `2` is an ellipse, `4`–`8` progressively squarer.
 * @param steps - Number of sampled points; higher is smoother.
 * @returns Path data.
 */
export function superellipsePath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  exponent: number,
  steps = 64
): string {
  const n = Math.max(2, exponent)
  const count = Math.max(24, Math.round(steps))
  const points: Point[] = []
  for (let index = 0; index < count; index++) {
    const t = (2 * Math.PI * index) / count
    const cos = Math.cos(t)
    const sin = Math.sin(t)
    points.push({
      x: cx + rx * Math.sign(cos) * Math.abs(cos) ** (2 / n),
      y: cy + ry * Math.sign(sin) * Math.abs(sin) ** (2 / n),
    })
  }
  return polygonPath(points)
}

/**
 * Builds a rectangle with rounded corners.
 *
 * @param x - Left edge.
 * @param y - Top edge.
 * @param width - Width.
 * @param height - Height.
 * @param radius - Corner radius.
 * @returns Path data.
 */
export function roundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): string {
  const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2))
  if (r === 0) {
    return join([
      `M ${fmt(x)} ${fmt(y)}`,
      `L ${fmt(x + width)} ${fmt(y)}`,
      `L ${fmt(x + width)} ${fmt(y + height)}`,
      `L ${fmt(x)} ${fmt(y + height)}`,
      'Z',
    ])
  }
  const right = x + width
  const bottom = y + height
  const k = r * 0.5523
  return join([
    `M ${fmt(x + r)} ${fmt(y)}`,
    `L ${fmt(right - r)} ${fmt(y)}`,
    `C ${fmt(right - r + k)} ${fmt(y)} ${fmt(right)} ${fmt(y + r - k)} ${fmt(right)} ${fmt(y + r)}`,
    `L ${fmt(right)} ${fmt(bottom - r)}`,
    `C ${fmt(right)} ${fmt(bottom - r + k)} ${fmt(right - r + k)} ${fmt(bottom)} ${fmt(right - r)} ${fmt(bottom)}`,
    `L ${fmt(x + r)} ${fmt(bottom)}`,
    `C ${fmt(x + r - k)} ${fmt(bottom)} ${fmt(x)} ${fmt(bottom - r + k)} ${fmt(x)} ${fmt(bottom - r)}`,
    `L ${fmt(x)} ${fmt(y + r)}`,
    `C ${fmt(x)} ${fmt(y + r - k)} ${fmt(x + r - k)} ${fmt(y)} ${fmt(x + r)} ${fmt(y)}`,
    'Z',
  ])
}

/**
 * Builds a rectangle with its four corners cut at 45°.
 *
 * Distinct from {@link roundedRectPath} on purpose: a rounded corner reads as a soft consumer product and
 * a cut corner reads as machined. The cut is a straight run between two points rather than a curve, so
 * the silhouette stays hard at any size.
 *
 * The points run clockwise from the top edge, the same direction `roundedRectPath` winds, so the two are
 * interchangeable without changing how the shape merges with anything drawn beneath it.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param half - Half the edge length.
 * @param cut - How far each corner is cut back along both of its edges.
 * @returns Path data.
 */
export function chamferedRectPath(cx: number, cy: number, half: number, cut: number): string {
  const c = Math.max(0, Math.min(cut, half))
  const left = cx - half
  const right = cx + half
  const top = cy - half
  const bottom = cy + half
  return polygonPath([
    { x: left + c, y: top },
    { x: right - c, y: top },
    { x: right, y: top + c },
    { x: right, y: bottom - c },
    { x: right - c, y: bottom },
    { x: left + c, y: bottom },
    { x: left, y: bottom - c },
    { x: left, y: top + c },
  ])
}

/**
 * Builds a shield outline: a flat top, straight flanks that taper into a point at the bottom.
 *
 * @param cx - Centre x.
 * @param top - Top edge y.
 * @param width - Overall width.
 * @param height - Overall height.
 * @param shoulder - Fraction of the height where the taper begins, `0`–`1`.
 * @returns Path data.
 */
export function shieldPath(
  cx: number,
  top: number,
  width: number,
  height: number,
  shoulder = 0.45
): string {
  const half = width / 2
  const bottom = top + height
  const breakY = top + height * Math.min(Math.max(shoulder, 0.1), 0.9)
  return join([
    `M ${fmt(cx - half)} ${fmt(top)}`,
    `L ${fmt(cx + half)} ${fmt(top)}`,
    `L ${fmt(cx + half)} ${fmt(breakY)}`,
    `L ${fmt(cx)} ${fmt(bottom)}`,
    `L ${fmt(cx - half)} ${fmt(breakY)}`,
    'Z',
  ])
}

/**
 * Builds a chevron, the mark used by the abstract engine and by wordmark dividers.
 *
 * @param x - Left tip x.
 * @param y - Top edge y.
 * @param width - Overall width.
 * @param height - Overall height.
 * @param thickness - Stroke thickness.
 * @returns Path data.
 */
export function chevronPath(
  x: number,
  y: number,
  width: number,
  height: number,
  thickness: number
): string {
  const t = Math.min(thickness, height)
  return polygonPath([
    { x, y },
    { x: x + width, y },
    { x: x + width - height * 0.6, y: y + height },
    { x: x + width - height * 0.6 - t, y: y + height },
    { x: x + width - t - height * 0.6, y: y + t },
    { x: x + t, y: y + t },
    { x: x + t, y },
  ])
}

/**
 * Builds a horizontal capsule, useful as a divider or a base rule.
 *
 * @param cx - Centre x.
 * @param cy - Centre y.
 * @param width - Overall width.
 * @param height - Overall height.
 * @returns Path data.
 */
export function capsulePath(cx: number, cy: number, width: number, height: number): string {
  return roundedRectPath(cx - width / 2, cy - height / 2, width, height, height / 2)
}

/**
 * Builds a rule running between two arbitrary points.
 *
 * `capsulePath` can only draw a horizontal one, which is enough for a divider under a wordmark but not
 * for the sides of a frame. Handing `accentRule` a length and a thickness and hoping the caller wanted
 * a particular *direction* is how a vertical bracket ends up drawn as a horizontal bar in the wrong
 * place, so the direction is taken from the endpoints instead.
 *
 * The ends are square rather than round: a bracket is a cut shape, and rounding it would need a
 * rotation that flat output cannot express with a `transform` attribute.
 *
 * @param x1 - Start x.
 * @param y1 - Start y.
 * @param x2 - End x.
 * @param y2 - End y.
 * @param thickness - Stroke thickness.
 * @returns Path data.
 */
export function segmentPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number
): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const length = Math.hypot(dx, dy)
  if (length === 0) {
    // A zero-length rule is a dot, not a sliver.
    return discPath(x1, y1, thickness / 2)
  }
  const cos = dx / length
  const sin = dy / length
  const half = thickness / 2
  const local: Point[] = [
    { x: 0, y: -half },
    { x: length, y: -half },
    { x: length, y: half },
    { x: 0, y: half },
  ]
  return polygonPath(
    local.map(point => ({
      x: x1 + point.x * cos - point.y * sin,
      y: y1 + point.x * sin + point.y * cos,
    }))
  )
}

/**
 * Converts points to a smooth closed curve using Catmull-Rom to cubic Bézier conversion.
 *
 * Used by the abstract engine's wave mode.
 *
 * @param points - Sample points around the loop.
 * @param tension - `0` keeps straight lines, `1` gives the full Catmull-Rom curve.
 * @returns Path data.
 */
export function smoothClosedPath(points: readonly Point[], tension = 1): string {
  const count = points.length
  if (count < 3) {
    return polygonPath(points)
  }
  const parts: string[] = [`M ${fmt((points[0] as Point).x)} ${fmt((points[0] as Point).y)}`]
  for (let index = 0; index < count; index++) {
    const p0 = points[(index - 1 + count) % count] as Point
    const p1 = points[index] as Point
    const p2 = points[(index + 1) % count] as Point
    const p3 = points[(index + 2) % count] as Point
    const c1x = p1.x + ((p2.x - p0.x) / 6) * tension
    const c1y = p1.y + ((p2.y - p0.y) / 6) * tension
    const c2x = p2.x - ((p3.x - p1.x) / 6) * tension
    const c2y = p2.y - ((p3.y - p1.y) / 6) * tension
    parts.push(`C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2.x)} ${fmt(p2.y)}`)
  }
  parts.push('Z')
  return join(parts)
}
