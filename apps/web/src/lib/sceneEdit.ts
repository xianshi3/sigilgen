import { ALL_ICONS, ALL_PALETTES } from './resources'
import {
  normaliseScene,
  sceneElementBounds,
  type LogoScene,
  type SceneBooleanShape,
  type SceneElement,
  type SceneElementBase,
} from '@sigilgen/scene'
import { transformPath } from '@sigilgen/path'

/** The tools the draw workspace offers. `select` is the pointer; the rest create an element. */
export type SceneTool =
  | 'select'
  | 'rect'
  | 'circle'
  | 'ellipse'
  | 'polygon'
  | 'star'
  | 'ring'
  | 'line'
  | 'polyline'
  | 'arc'
  | 'sector'
  | 'dots'
  | 'grid'
  | 'boolean'
  | 'group'
  | 'text'
  | 'icon'

/** Every tool, in the order the toolbar lists them. */
export const SCENE_TOOLS: readonly SceneTool[] = [
  'select',
  'rect',
  'circle',
  'ellipse',
  'polygon',
  'star',
  'ring',
  'line',
  'polyline',
  'arc',
  'sector',
  'dots',
  'grid',
  'boolean',
  'group',
  'text',
  'icon',
]

/** A patch to one scene element, as the inspector and the canvas send it. */
export interface SceneElementPatch {
  name?: string
  hidden?: boolean
  translate?: [number, number]
  rotate?: number
  scale?: number
  opacity?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
  strokeLinecap?: 'butt' | 'round' | 'square'
  strokeLinejoin?: 'miter' | 'round' | 'bevel'
  strokeMiterlimit?: number
  dash?: number[] | null
  fillRule?: 'nonzero' | 'evenodd'
  x?: number
  y?: number
  width?: number
  height?: number
  rx?: number
  ry?: number
  cx?: number
  cy?: number
  r?: number
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  points?: number | [number, number][] | [number, number][][]
  holes?: [number, number][][] | null
  outer?: number
  inner?: number
  weight?: number
  d?: string
  text?: string
  font?: string
  tracking?: number
  textCase?: 'upper' | 'preserve'
  anchor?: 'left' | 'center' | 'right'
  baseline?: 'cap-top' | 'baseline'
  size?: number
  key?: string
  cut?: number | [number, number, number, number] | null
  closed?: boolean
  from?: number
  to?: number
  columns?: number
  rows?: number
  radius?: number
  inset?: number
  operation?: 'union' | 'subtract' | 'intersect'
  shapes?: SceneBooleanShape[]
  children?: SceneElement[]
}

/**
 * Applies a patch without changing an element's identity.
 *
 * The patch type deliberately has no `type` or `id`, so a control cannot turn a circle into a path or
 * make two elements share a selection id by accident. Null removes an optional field such as a dash
 * pattern or rounded corners.
 *
 * @param element - The element to update.
 * @param patch - Fields to replace.
 * @returns A new element.
 */
export function applyScenePatch(element: SceneElement, patch: SceneElementPatch): SceneElement {
  const next: Record<string, unknown> = { ...element }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) {
      delete next[key]
    } else {
      next[key] = value
    }
  }
  return next as unknown as SceneElement
}

/**
 * Finds an element by id at any nesting depth.
 *
 * @param elements - Top-level elements.
 * @param id - Element id to find.
 * @returns The element, or `undefined`.
 */
export function findSceneElement(
  elements: readonly SceneElement[],
  id: string
): SceneElement | undefined {
  for (const element of elements) {
    if (element.id === id) {
      return element
    }
    if (element.type === 'group') {
      const nested = findSceneElement(element.children, id)
      if (nested !== undefined) {
        return nested
      }
    }
  }
  return undefined
}

/**
 * Replaces one element anywhere in a tree, preserving all other references.
 *
 * @param elements - Elements to traverse.
 * @param id - Target id.
 * @param update - Replacement producer.
 * @returns The updated array.
 */
export function mapSceneElements(
  elements: readonly SceneElement[],
  id: string,
  update: (element: SceneElement) => SceneElement
): SceneElement[] {
  return elements.map(element => {
    if (element.id === id) {
      return update(element)
    }
    if (element.type === 'group') {
      return { ...element, children: mapSceneElements(element.children, id, update) }
    }
    return element
  })
}

/**
 * Removes an element anywhere in a tree.
 *
 * @param elements - Elements to traverse.
 * @param id - Target id.
 * @returns The updated array.
 */
export function removeSceneElementIn(
  elements: readonly SceneElement[],
  id: string
): SceneElement[] {
  const next: SceneElement[] = []
  for (const element of elements) {
    if (element.id === id) {
      continue
    }
    if (element.type === 'group') {
      next.push({ ...element, children: removeSceneElementIn(element.children, id) })
    } else {
      next.push(element)
    }
  }
  return next
}

/**
 * Moves an element one sibling position up or down, at any depth.
 *
 * @param elements - Elements to traverse.
 * @param id - Target id.
 * @param direction - `1` towards the front, `-1` towards the back.
 * @returns Updated elements, or `null` when the move is out of range.
 */
export function moveSceneElementIn(
  elements: readonly SceneElement[],
  id: string,
  direction: -1 | 1
): SceneElement[] | null {
  const index = elements.findIndex(element => element.id === id)
  if (index !== -1) {
    const target = index + direction
    if (target < 0 || target >= elements.length) {
      return null
    }
    const next = [...elements]
    const [element] = next.splice(index, 1)
    if (element === undefined) {
      return null
    }
    next.splice(target, 0, element)
    return next
  }
  for (const [elementIndex, element] of elements.entries()) {
    if (element.type !== 'group') {
      continue
    }
    const children = moveSceneElementIn(element.children, id, direction)
    if (children !== null) {
      const next = [...elements]
      next[elementIndex] = { ...element, children }
      return next
    }
  }
  return null
}

/**
 * Duplicates an element anywhere in a tree, inserting the copy after it.
 *
 * @param elements - Elements to traverse.
 * @param id - Source id.
 * @param copy - Prepared copy with a unique id.
 * @returns Updated elements, or `null` when the source was not found.
 */
export function duplicateSceneElementIn(
  elements: readonly SceneElement[],
  id: string,
  copy: SceneElement
): SceneElement[] | null {
  const index = elements.findIndex(element => element.id === id)
  if (index !== -1) {
    return [...elements.slice(0, index + 1), copy, ...elements.slice(index + 1)]
  }
  for (const [elementIndex, element] of elements.entries()) {
    if (element.type !== 'group') {
      continue
    }
    const children = duplicateSceneElementIn(element.children, id, copy)
    if (children !== null) {
      const next = [...elements]
      next[elementIndex] = { ...element, children }
      return next
    }
  }
  return null
}

/**
 * Applies absolute translations to several elements at any depth.
 *
 * @param elements - Elements to traverse.
 * @param translations - New translate pair by element id.
 * @returns The updated array.
 */
export function translateSceneElements(
  elements: readonly SceneElement[],
  translations: ReadonlyMap<string, [number, number]>
): SceneElement[] {
  return elements.map(element => {
    if (element.type === 'group') {
      const translated = translations.get(element.id)
      const group =
        translated === undefined ? element : ({ ...element, translate: translated } as SceneElement)
      return {
        ...group,
        type: 'group',
        children: translateSceneElements(element.children, translations),
      } as SceneElement
    }
    const translated = translations.get(element.id)
    return translated === undefined
      ? element
      : ({ ...element, translate: translated } as SceneElement)
  })
}

/**
 * Wraps the selected top-level elements in a group at the position of the frontmost one.
 *
 * @param scene - Scene to edit.
 * @param ids - Top-level element ids to group; fewer than two leaves the scene unchanged.
 * @returns A new scene with one group, or the same scene.
 */
export function groupSceneElements(scene: LogoScene, ids: readonly string[]): LogoScene {
  const unique = [...new Set(ids)]
  if (unique.length < 2) {
    return scene
  }
  const selected = scene.elements.filter(element => unique.includes(element.id))
  if (selected.length < 2) {
    return scene
  }
  const lastIndex = scene.elements.findLastIndex(element => unique.includes(element.id))
  const insertIndex = scene.elements
    .slice(0, lastIndex + 1)
    .filter(element => !unique.includes(element.id)).length
  const remaining = scene.elements.filter(element => !unique.includes(element.id))
  const group: SceneElement = {
    id: nextSceneElementId(scene, 'group'),
    type: 'group',
    name: 'Group',
    children: selected,
  }
  return {
    ...scene,
    elements: [...remaining.slice(0, insertIndex), group, ...remaining.slice(insertIndex)],
  }
}

/**
 * The smallest id of the form `<prefix>-<n>` not already used by the scene.
 *
 * @param scene - The scene to search.
 * @param prefix - A type or short noun, e.g. `rect`.
 * @returns A stable, unique id.
 */
export function nextSceneElementId(scene: LogoScene, prefix: string): string {
  const used = new Set<string>()
  const collect = (elements: readonly SceneElement[]): void => {
    for (const element of elements) {
      used.add(element.id)
      if (element.type === 'group') {
        collect(element.children)
      }
    }
  }
  collect(scene.elements)
  let counter = 1
  while (used.has(`${prefix}-${counter}`)) {
    counter += 1
  }
  return `${prefix}-${counter}`
}

/**
 * A blank drawing document.
 *
 * The palette is validated rather than trusted: a persisted or imported id may have been removed from
 * the brain, and a scene carrying a dangling palette would fail on its first role-coloured element.
 *
 * @param paletteId - Preferred palette id.
 * @returns A normalised empty scene, or one with no palette when the preference is unknown.
 */
export function blankScene(paletteId: string): LogoScene {
  const palette = ALL_PALETTES.find(entry => entry.id === paletteId)?.id ?? null
  return normaliseScene({
    version: 1,
    // No title rather than a hardcoded English one: an unnamed document is named by whatever the
    // reader calls it, and the interface supplies its own word for "untitled" until they do.
    size: 512,
    palette,
    font: 'inter-bold',
    background: null,
    elements: [],
  })
}

/** Rounds a scaled coordinate to the emitted precision. */
function scaleValue(value: number, ratio: number): number {
  return Math.round(value * ratio * 100) / 100
}

/** Scales a point list. */
function scalePoints(
  points: readonly (readonly [number, number])[],
  ratio: number
): [number, number][] {
  return points.map(([x, y]) => [scaleValue(x, ratio), scaleValue(y, ratio)] as [number, number])
}

/** Scales one boolean operand shape. */
function scaleBooleanShape(shape: SceneBooleanShape, ratio: number): SceneBooleanShape {
  switch (shape.type) {
    case 'rect':
      return {
        ...shape,
        x: scaleValue(shape.x, ratio),
        y: scaleValue(shape.y, ratio),
        width: scaleValue(shape.width, ratio),
        height: scaleValue(shape.height, ratio),
        ...(shape.rx === undefined ? {} : { rx: scaleValue(shape.rx, ratio) }),
      }
    case 'circle':
      return {
        ...shape,
        cx: scaleValue(shape.cx, ratio),
        cy: scaleValue(shape.cy, ratio),
        r: scaleValue(shape.r, ratio),
      }
    case 'ellipse':
      return {
        ...shape,
        cx: scaleValue(shape.cx, ratio),
        cy: scaleValue(shape.cy, ratio),
        rx: scaleValue(shape.rx, ratio),
        ry: scaleValue(shape.ry, ratio),
      }
    case 'polygon':
      return { ...shape, points: scalePoints(shape.points, ratio) }
  }
}

/** Scales one common base, including transforms, stroke and dash. */
function scaleBase(element: SceneElement, ratio: number): SceneElementBase {
  const base: SceneElementBase = { id: element.id }
  if (element.name !== undefined) {
    base.name = element.name
  }
  if (element.hidden !== undefined) {
    base.hidden = element.hidden
  }
  if (element.translate !== undefined) {
    base.translate = [
      scaleValue(element.translate[0], ratio),
      scaleValue(element.translate[1], ratio),
    ]
  }
  if (element.rotate !== undefined) {
    base.rotate = element.rotate
  }
  if (element.scale !== undefined) {
    base.scale = element.scale
  }
  if (element.opacity !== undefined) {
    base.opacity = element.opacity
  }
  if (element.fill !== undefined) {
    base.fill = element.fill
  }
  if (element.stroke !== undefined) {
    base.stroke = element.stroke
  }
  if (element.strokeWidth !== undefined) {
    base.strokeWidth = scaleValue(element.strokeWidth, ratio)
  }
  if (element.strokeLinecap !== undefined) {
    base.strokeLinecap = element.strokeLinecap
  }
  if (element.strokeLinejoin !== undefined) {
    base.strokeLinejoin = element.strokeLinejoin
  }
  if (element.strokeMiterlimit !== undefined) {
    base.strokeMiterlimit = element.strokeMiterlimit
  }
  if (element.dash !== undefined) {
    base.dash = element.dash.map(value => scaleValue(value, ratio))
  }
  if (element.fillRule !== undefined) {
    base.fillRule = element.fillRule
  }
  return base
}

/** Scales one element tree recursively. */
function scaleElement(element: SceneElement, ratio: number): SceneElement {
  const base = scaleBase(element, ratio)
  switch (element.type) {
    case 'rect':
      return {
        ...base,
        type: 'rect',
        x: scaleValue(element.x, ratio),
        y: scaleValue(element.y, ratio),
        width: scaleValue(element.width, ratio),
        height: scaleValue(element.height, ratio),
        ...(element.rx === undefined ? {} : { rx: scaleValue(element.rx, ratio) }),
        ...(element.cut === undefined
          ? {}
          : {
              cut: Array.isArray(element.cut)
                ? (element.cut.map(value => scaleValue(value, ratio)) as [
                    number,
                    number,
                    number,
                    number,
                  ])
                : scaleValue(element.cut, ratio),
            }),
      }
    case 'circle':
      return {
        ...base,
        type: 'circle',
        cx: scaleValue(element.cx, ratio),
        cy: scaleValue(element.cy, ratio),
        r: scaleValue(element.r, ratio),
      }
    case 'ellipse':
      return {
        ...base,
        type: 'ellipse',
        cx: scaleValue(element.cx, ratio),
        cy: scaleValue(element.cy, ratio),
        rx: scaleValue(element.rx, ratio),
        ry: scaleValue(element.ry, ratio),
      }
    case 'polygon':
      return {
        ...base,
        type: 'polygon',
        points: scalePoints(element.points, ratio),
        ...(element.holes === undefined
          ? {}
          : { holes: element.holes.map(hole => scalePoints(hole, ratio)) }),
      }
    case 'line':
      return {
        ...base,
        type: 'line',
        x1: scaleValue(element.x1, ratio),
        y1: scaleValue(element.y1, ratio),
        x2: scaleValue(element.x2, ratio),
        y2: scaleValue(element.y2, ratio),
      }
    case 'polyline':
      return {
        ...base,
        type: 'polyline',
        points: scalePoints(element.points, ratio),
        closed: element.closed,
      }
    case 'arc':
      return {
        ...base,
        type: 'arc',
        cx: scaleValue(element.cx, ratio),
        cy: scaleValue(element.cy, ratio),
        rx: scaleValue(element.rx, ratio),
        ry: scaleValue(element.ry, ratio),
        from: element.from,
        to: element.to,
      }
    case 'sector':
      return {
        ...base,
        type: 'sector',
        cx: scaleValue(element.cx, ratio),
        cy: scaleValue(element.cy, ratio),
        rx: scaleValue(element.rx, ratio),
        ry: scaleValue(element.ry, ratio),
        inner: element.inner === undefined ? undefined : scaleValue(element.inner, ratio),
        from: element.from,
        to: element.to,
      }
    case 'dots':
      return {
        ...base,
        type: 'dots',
        x: scaleValue(element.x, ratio),
        y: scaleValue(element.y, ratio),
        width: scaleValue(element.width, ratio),
        height: scaleValue(element.height, ratio),
        columns: element.columns,
        rows: element.rows,
        ...(element.radius === undefined ? {} : { radius: scaleValue(element.radius, ratio) }),
      }
    case 'grid':
      return {
        ...base,
        type: 'grid',
        x: scaleValue(element.x, ratio),
        y: scaleValue(element.y, ratio),
        width: scaleValue(element.width, ratio),
        height: scaleValue(element.height, ratio),
        columns: element.columns,
        rows: element.rows,
        ...(element.inset === undefined ? {} : { inset: scaleValue(element.inset, ratio) }),
      }
    case 'star':
      return {
        ...base,
        type: 'star',
        cx: scaleValue(element.cx, ratio),
        cy: scaleValue(element.cy, ratio),
        outer: scaleValue(element.outer, ratio),
        inner: scaleValue(element.inner, ratio),
        points: element.points,
        rotation: element.rotation,
      }
    case 'ring':
      return {
        ...base,
        type: 'ring',
        cx: scaleValue(element.cx, ratio),
        cy: scaleValue(element.cy, ratio),
        rx: scaleValue(element.rx, ratio),
        ry: scaleValue(element.ry, ratio),
        weight: scaleValue(element.weight, ratio),
      }
    case 'boolean':
      return {
        ...base,
        type: 'boolean',
        operation: element.operation,
        shapes: element.shapes.map(shape => scaleBooleanShape(shape, ratio)),
      }
    case 'group':
      return {
        ...base,
        type: 'group',
        children: element.children.map(child => scaleElement(child, ratio)),
      }
    case 'path':
      return { ...base, type: 'path', d: transformPath(element.d, ratio, 0, 0) }
    case 'text':
      return {
        ...base,
        type: 'text',
        text: element.text,
        font: element.font,
        textCase: element.textCase,
        anchor: element.anchor,
        baseline: element.baseline,
        tracking: element.tracking,
        x: scaleValue(element.x, ratio),
        y: scaleValue(element.y, ratio),
        ...(element.size === undefined ? {} : { size: scaleValue(element.size, ratio) }),
        ...(element.width === undefined ? {} : { width: scaleValue(element.width, ratio) }),
        ...(element.height === undefined ? {} : { height: scaleValue(element.height, ratio) }),
      }
    case 'icon':
      return {
        ...base,
        type: 'icon',
        key: element.key,
        x: scaleValue(element.x, ratio),
        y: scaleValue(element.y, ratio),
        size: scaleValue(element.size, ratio),
      }
  }
}

/**
 * Scales a scene to a new canvas size.
 *
 * For a square scene the new side is `size`. A rectangular scene keeps its aspect ratio and is scaled
 * so its longest edge becomes `size`. Every coordinate, radius, text size, icon box, translation,
 * stroke width and dash length is multiplied by the ratio; path data is rewritten by the path toolkit.
 * The composition stays centred because the old canvas and the artwork scale together.
 *
 * @param scene - The current scene.
 * @param size - The new longest-edge canvas size in user units.
 * @returns A new scene at the requested size.
 */
export function resizeScene(scene: LogoScene, size: number): LogoScene {
  if (size <= 0) {
    return scene
  }
  const longest = Math.max(scene.width, scene.height)
  if (longest === 0 || size === longest) {
    return scene
  }
  const ratio = size / longest
  const width = Math.round(scene.width * ratio)
  const height = Math.round(scene.height * ratio)
  const elements = scene.elements.map(element => scaleElement(element, ratio))
  return { ...scene, size: width, width, height, elements }
}

/** Canvas arrangement commands the studio can apply to visible elements. */
export type ArrangeCommand =
  | 'left'
  | 'center-x'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'
  | 'distribute-x'
  | 'distribute-y'

/**
 * Arranges a scene's visible elements on the canvas.
 *
 * Alignment pins every visible element to the left, centre, right, top, middle or bottom of the
 * canvas. Distribution keeps the outermost elements where they are and spaces the ones between them
 * evenly on the chosen axis. Positions are applied as translation deltas, so geometry, rotation and
 * scale are left untouched. Returns the same scene when there is nothing to move.
 *
 * @param scene - The scene to arrange.
 * @param command - Which alignment or distribution to apply.
 * @param ids - Optional subset of top-level element ids; omitted means all visible elements.
 * @returns A new scene with adjusted translations.
 */
export function arrangeScene(
  scene: LogoScene,
  command: ArrangeCommand,
  ids?: readonly string[]
): LogoScene {
  const scope = ids === undefined ? null : new Set(ids)
  const visible = scene.elements
    .filter(element => scope === null || scope.has(element.id))
    .map(element => ({ element, bounds: sceneElementBounds(element) }))
    .filter(
      (
        entry
      ): entry is {
        element: SceneElement
        bounds: NonNullable<ReturnType<typeof sceneElementBounds>>
      } => entry.bounds !== null && entry.element.hidden !== true
    )
  if (visible.length === 0) {
    return scene
  }
  if ((command === 'distribute-x' || command === 'distribute-y') && visible.length < 2) {
    return scene
  }
  const deltas = new Map<string, { dx: number; dy: number }>()
  for (const entry of visible) {
    deltas.set(entry.element.id, { dx: 0, dy: 0 })
  }
  if (command === 'left' || command === 'center-x' || command === 'right') {
    for (const { element, bounds } of visible) {
      const targetX =
        command === 'left'
          ? 0
          : command === 'center-x'
            ? scene.width / 2 - bounds.width / 2
            : scene.width - bounds.width
      deltas.get(element.id)!.dx = Math.round((targetX - bounds.x) * 100) / 100
    }
  } else if (command === 'top' || command === 'middle' || command === 'bottom') {
    for (const { element, bounds } of visible) {
      const targetY =
        command === 'top'
          ? 0
          : command === 'middle'
            ? scene.height / 2 - bounds.height / 2
            : scene.height - bounds.height
      deltas.get(element.id)!.dy = Math.round((targetY - bounds.y) * 100) / 100
    }
  } else if (command === 'distribute-x') {
    const sorted = [...visible].toSorted((a, b) => a.bounds.x - b.bounds.x)
    const first = sorted[0]!
    const last = sorted.at(-1)!
    const span = last.bounds.x + last.bounds.width - first.bounds.x
    const total = sorted.reduce((sum, entry) => sum + entry.bounds.width, 0)
    const gap = (span - total) / (sorted.length - 1)
    let cursor = first.bounds.x
    for (const { element, bounds } of sorted) {
      deltas.get(element.id)!.dx = Math.round((cursor - bounds.x) * 100) / 100
      cursor += bounds.width + gap
    }
  } else if (command === 'distribute-y') {
    const sorted = [...visible].toSorted((a, b) => a.bounds.y - b.bounds.y)
    const first = sorted[0]!
    const last = sorted.at(-1)!
    const span = last.bounds.y + last.bounds.height - first.bounds.y
    const total = sorted.reduce((sum, entry) => sum + entry.bounds.height, 0)
    const gap = (span - total) / (sorted.length - 1)
    let cursor = first.bounds.y
    for (const { element, bounds } of sorted) {
      deltas.get(element.id)!.dy = Math.round((cursor - bounds.y) * 100) / 100
      cursor += bounds.height + gap
    }
  }
  let changed = false
  const elements = scene.elements.map(element => {
    const delta = deltas.get(element.id)
    if (delta === undefined || (delta.dx === 0 && delta.dy === 0)) {
      return element
    }
    changed = true
    const translate = element.translate ?? [0, 0]
    return {
      ...element,
      translate: [
        Math.round((translate[0] + delta.dx) * 100) / 100,
        Math.round((translate[1] + delta.dy) * 100) / 100,
      ],
    } as SceneElement
  })
  return changed ? { ...scene, elements } : scene
}

/**
 * Ungroups a group element by replacing it with its children in paint order.
 *
 * The children are shifted into the document as-is: a group transform (translate/rotate/scale) is
 * preserved by baking translation into each child and reporting when rotation or scale makes a full
 * flatten lossy, in which case the group is left alone rather than redrawn differently.
 *
 * @param scene - The scene.
 * @param id - Id of the group element to ungroup.
 * @returns A new scene, or the same scene when the element is not a plain group.
 */
export function ungroupSceneElement(scene: LogoScene, id: string): LogoScene {
  const group = scene.elements.find(element => element.id === id)
  if (group === undefined || group.type !== 'group') {
    return scene
  }
  if ((group.rotate ?? 0) !== 0 || (group.scale ?? 1) !== 1) {
    return scene
  }
  const [tx, ty] = group.translate ?? [0, 0]
  const children = group.children.map(child => {
    const [cx, cy] = child.translate ?? [0, 0]
    return {
      ...child,
      translate: [Math.round((cx + tx) * 100) / 100, Math.round((cy + ty) * 100) / 100],
    } as SceneElement
  })
  const elements: SceneElement[] = []
  for (const element of scene.elements) {
    if (element.id === id) {
      elements.push(...children)
    } else {
      elements.push(element)
    }
  }
  return { ...scene, elements }
}

/**
 * Builds the default element a tool creates at a point.
 *
 * Sizes are expressed against a 512-unit canvas and scaled to the scene, so a tool behaves the same on
 * a small or a large document. Text defaults to the current brand name, because that is the one letter
 * run the reader almost always wants and retyping it is busywork.
 *
 * @param tool - The armed tool; `select` creates nothing.
 * @param x - Click position in scene units.
 * @param y - Click position in scene units.
 * @param scene - The scene that supplies the canvas size, palette and default font.
 * @param brandName - The brand name used for a new text run.
 * @returns A new element, or `null` for the pointer tool.
 */
export function createSceneElement(
  tool: SceneTool,
  x: number,
  y: number,
  scene: LogoScene,
  brandName: string
): SceneElement | null {
  if (tool === 'select') {
    return null
  }
  const unit = Math.max(scene.width, scene.height) / 512
  const fill = scene.palette === null ? '#111111' : 'primary'
  const accent = scene.palette === null ? '#555555' : 'accent'
  const id = nextSceneElementId(scene, tool)
  switch (tool) {
    case 'rect': {
      const width = 160 * unit
      const height = 100 * unit
      return {
        id,
        type: 'rect',
        name: 'Rectangle',
        x: x - width / 2,
        y: y - height / 2,
        width,
        height,
        rx: 12 * unit,
        fill,
      }
    }
    case 'circle':
      return { id, type: 'circle', name: 'Circle', cx: x, cy: y, r: 70 * unit, fill }
    case 'ellipse':
      return {
        id,
        type: 'ellipse',
        name: 'Ellipse',
        cx: x,
        cy: y,
        rx: 90 * unit,
        ry: 60 * unit,
        fill,
      }
    case 'polygon':
      return {
        id,
        type: 'polygon',
        name: 'Polygon',
        points: [
          [x, y - 70 * unit],
          [x + 76 * unit, y + 46 * unit],
          [x - 76 * unit, y + 46 * unit],
        ],
        fill,
      }
    case 'star':
      return {
        id,
        type: 'star',
        name: 'Star',
        cx: x,
        cy: y,
        outer: 80 * unit,
        inner: 36 * unit,
        points: 5,
        rotation: -90,
        fill,
      }
    case 'ring':
      return {
        id,
        type: 'ring',
        name: 'Ring',
        cx: x,
        cy: y,
        rx: 80 * unit,
        ry: 80 * unit,
        weight: 14 * unit,
        fill,
      }
    case 'line':
      return {
        id,
        type: 'line',
        name: 'Line',
        x1: x - 70 * unit,
        y1: y,
        x2: x + 70 * unit,
        y2: y,
        fill: 'none',
        stroke: fill,
        strokeWidth: 4 * unit,
        strokeLinecap: 'butt',
        strokeLinejoin: 'miter',
      }
    case 'polyline':
      return {
        id,
        type: 'polyline',
        name: 'Polyline',
        points: [
          [x - 70 * unit, y + 30 * unit],
          [x, y - 40 * unit],
          [x + 70 * unit, y + 30 * unit],
        ],
        closed: false,
        fill: 'none',
        stroke: fill,
        strokeWidth: 6 * unit,
        strokeLinejoin: 'miter',
      }
    case 'arc':
      return {
        id,
        type: 'arc',
        name: 'Arc',
        cx: x,
        cy: y,
        rx: 70 * unit,
        ry: 70 * unit,
        from: 180,
        to: 360,
        fill: 'none',
        stroke: fill,
        strokeWidth: 8 * unit,
      }
    case 'sector':
      return {
        id,
        type: 'sector',
        name: 'Sector',
        cx: x,
        cy: y,
        rx: 76 * unit,
        ry: 76 * unit,
        inner: 0,
        from: 0,
        to: 270,
        fill,
      }
    case 'dots':
      return {
        id,
        type: 'dots',
        name: 'Dots',
        x: x - 70 * unit,
        y: y - 50 * unit,
        width: 140 * unit,
        height: 100 * unit,
        columns: 5,
        rows: 4,
        radius: 8 * unit,
        fill,
      }
    case 'grid':
      return {
        id,
        type: 'grid',
        name: 'Grid',
        x: x - 70 * unit,
        y: y - 50 * unit,
        width: 140 * unit,
        height: 100 * unit,
        columns: 4,
        rows: 4,
        inset: 6 * unit,
        fill: 'none',
        stroke: fill,
        strokeWidth: 2 * unit,
      }
    case 'boolean':
      return {
        id,
        type: 'boolean',
        name: 'Boolean',
        operation: 'subtract',
        shapes: [
          {
            type: 'rect',
            x: x - 70 * unit,
            y: y - 50 * unit,
            width: 140 * unit,
            height: 100 * unit,
          },
          { type: 'circle', cx: x, cy: y, r: 32 * unit },
        ],
        fill,
      }
    case 'group':
      return {
        id,
        type: 'group',
        name: 'Group',
        children: [
          {
            id: `${id}-a`,
            type: 'rect',
            name: 'Group plate',
            x: x - 70 * unit,
            y: y - 50 * unit,
            width: 140 * unit,
            height: 100 * unit,
            rx: 10 * unit,
            fill,
          },
          {
            id: `${id}-b`,
            type: 'circle',
            name: 'Group dot',
            cx: x,
            cy: y,
            r: 30 * unit,
            fill: accent,
          },
        ],
      }
    case 'text': {
      const width = 320 * unit
      const height = 64 * unit
      const letters =
        brandName
          .toUpperCase()
          .replace(/[^A-Z ]+/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 24) || 'BRAND'
      return {
        id,
        type: 'text',
        name: letters,
        text: letters,
        font: scene.font ?? 'inter-bold',
        x: x - width / 2,
        y: y - height / 2,
        width,
        height,
        fill,
      }
    }
    case 'icon': {
      const size = 120 * unit
      const key = ALL_ICONS.some(icon => icon.key === 'hexagon-node')
        ? 'hexagon-node'
        : (ALL_ICONS[0]?.key ?? 'star-burst')
      return {
        id,
        type: 'icon',
        name: `Icon ${key}`,
        key,
        x: x - size / 2,
        y: y - size / 2,
        size,
        fill,
      }
    }
  }
}
