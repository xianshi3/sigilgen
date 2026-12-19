/**
 * Single source of truth for the scene document grammar.
 *
 * The library validates scenes in `scene.ts`, the MCP server derives its zod input schema from the JSON
 * Schema below, and clients read {@link SCENE_GUIDE} as the human/model-facing reference. Keeping all
 * three together means a new primitive or field cannot drift between documentation, validation and the
 * tool surface.
 */

import { SCENE_MAX_ELEMENTS, SCENE_MAX_POINTS, SCENE_MAX_SIZE, SCENE_MIN_SIZE } from './scene'

/** A JSON Schema node, kept deliberately loose so this file has no dependency on a schema library. */
export type JsonSchemaNode = Record<string, unknown>

/** Shared element properties, reused by every element schema. */
const COMMON_PROPERTIES: Record<string, JsonSchemaNode> = {
  id: { type: 'string', description: 'Stable id for editing. Omit it and one is assigned.' },
  name: { type: 'string', description: 'Human-readable layer name.' },
  hidden: { type: 'boolean', description: 'Keep in the document but skip when drawing.' },
  translate: {
    type: 'array',
    prefixItems: [{ type: 'number' }, { type: 'number' }],
    minItems: 2,
    maxItems: 2,
    description: 'Translation [x, y] applied after the element geometry.',
  },
  rotate: {
    type: 'number',
    description: 'Clockwise rotation in degrees about the element centre.',
  },
  scale: {
    type: 'number',
    minimum: 0.05,
    maximum: 20,
    description: 'Uniform scale about the element centre.',
  },
  opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity from 0 to 1.' },
  fill: {
    type: 'string',
    description: 'Hex or named colour, a palette role, or "none". Defaults to primary.',
  },
  stroke: { type: 'string', description: 'Hex or named colour, a palette role, or "none".' },
  strokeWidth: {
    type: 'number',
    minimum: 0,
    description: 'Stroke width in user units. Default 2.',
  },
  strokeLinecap: {
    enum: ['butt', 'round', 'square'],
    description: 'Stroke end caps. Default "round".',
  },
  strokeLinejoin: {
    enum: ['miter', 'round', 'bevel'],
    description: 'Stroke corner joins. Default "round".',
  },
  strokeMiterlimit: {
    type: 'number',
    minimum: 1,
    maximum: 20,
    description: 'Miter join limit when strokeLinejoin is "miter". Default 4.',
  },
  dash: {
    type: 'array',
    items: { type: 'number', exclusiveMinimum: 0 },
    minItems: 1,
    maxItems: 8,
    description: 'Stroke dash pattern in user units, e.g. [8, 6].',
  },
  fillRule: { enum: ['nonzero', 'evenodd'], description: 'Fill rule for paths with sub-paths.' },
}

/** A `[x, y]` point. */
const POINT_SCHEMA: JsonSchemaNode = {
  type: 'array',
  prefixItems: [{ type: 'number' }, { type: 'number' }],
  minItems: 2,
  maxItems: 2,
}

/** A point list with 3..SCENE_MAX_POINTS vertices, used by polygons and boolean operands. */
function pointListSchema(minItems: number): JsonSchemaNode {
  return {
    type: 'array',
    items: POINT_SCHEMA,
    minItems,
    maxItems: SCENE_MAX_POINTS,
  }
}

/** Builds one element schema that includes the shared properties. */
function elementSchema(
  properties: Record<string, JsonSchemaNode>,
  required: readonly string[]
): JsonSchemaNode {
  return {
    type: 'object',
    properties: { ...COMMON_PROPERTIES, ...properties },
    required: ['type', ...required],
    additionalProperties: false,
  }
}

/** Element type literal helper. */
function typeConst(name: string): JsonSchemaNode {
  return { const: name, description: `Element type "${name}".` }
}

/** Cut-corner spec: one distance or four per-corner distances. */
const CUT_SCHEMA: JsonSchemaNode = {
  oneOf: [
    { type: 'number', minimum: 0, description: 'Uniform chamfer distance.' },
    {
      type: 'array',
      prefixItems: [
        { type: 'number', minimum: 0 },
        { type: 'number', minimum: 0 },
        { type: 'number', minimum: 0 },
        { type: 'number', minimum: 0 },
      ],
      minItems: 4,
      maxItems: 4,
      description: 'Cut distances [topLeft, topRight, bottomRight, bottomLeft].',
    },
  ],
}

/** Boolean operand shape schema. */
const BOOLEAN_SHAPE_SCHEMA: JsonSchemaNode = {
  oneOf: [
    {
      type: 'object',
      properties: {
        type: { const: 'rect' },
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number', exclusiveMinimum: 0 },
        height: { type: 'number', exclusiveMinimum: 0 },
        rx: { type: 'number', minimum: 0 },
      },
      required: ['type', 'x', 'y', 'width', 'height'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        type: { const: 'circle' },
        cx: { type: 'number' },
        cy: { type: 'number' },
        r: { type: 'number', exclusiveMinimum: 0 },
      },
      required: ['type', 'cx', 'cy', 'r'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        type: { const: 'ellipse' },
        cx: { type: 'number' },
        cy: { type: 'number' },
        rx: { type: 'number', exclusiveMinimum: 0 },
        ry: { type: 'number', exclusiveMinimum: 0 },
      },
      required: ['type', 'cx', 'cy', 'rx', 'ry'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        type: { const: 'polygon' },
        points: pointListSchema(3),
      },
      required: ['type', 'points'],
      additionalProperties: false,
    },
  ],
}

/** One type-specific element schema. */
const ELEMENT_SCHEMAS: Record<string, JsonSchemaNode> = {
  rect: elementSchema(
    {
      type: typeConst('rect'),
      x: { type: 'number' },
      y: { type: 'number' },
      width: { type: 'number', exclusiveMinimum: 0 },
      height: { type: 'number', exclusiveMinimum: 0 },
      rx: { type: 'number', minimum: 0, description: 'Rounded corner radius.' },
      cut: CUT_SCHEMA,
    },
    ['x', 'y', 'width', 'height']
  ),
  circle: elementSchema(
    {
      type: typeConst('circle'),
      cx: { type: 'number' },
      cy: { type: 'number' },
      r: { type: 'number', exclusiveMinimum: 0 },
    },
    ['cx', 'cy', 'r']
  ),
  ellipse: elementSchema(
    {
      type: typeConst('ellipse'),
      cx: { type: 'number' },
      cy: { type: 'number' },
      rx: { type: 'number', exclusiveMinimum: 0 },
      ry: { type: 'number', exclusiveMinimum: 0 },
    },
    ['cx', 'cy', 'rx', 'ry']
  ),
  polygon: elementSchema(
    {
      type: typeConst('polygon'),
      points: pointListSchema(3),
      holes: {
        type: 'array',
        items: pointListSchema(3),
        maxItems: 8,
        description: 'Inner rings cut out of the polygon; winding is corrected automatically.',
      },
    },
    ['points']
  ),
  star: elementSchema(
    {
      type: typeConst('star'),
      cx: { type: 'number' },
      cy: { type: 'number' },
      outer: { type: 'number', exclusiveMinimum: 0 },
      inner: { type: 'number', exclusiveMinimum: 0 },
      points: { type: 'integer', minimum: 3, maximum: 24 },
      rotation: { type: 'number', description: 'Rotation of the first point; -90 points up.' },
    },
    ['cx', 'cy', 'outer', 'inner', 'points']
  ),
  ring: elementSchema(
    {
      type: typeConst('ring'),
      cx: { type: 'number' },
      cy: { type: 'number' },
      rx: { type: 'number', exclusiveMinimum: 0 },
      ry: { type: 'number', exclusiveMinimum: 0 },
      weight: { type: 'number', exclusiveMinimum: 0 },
    },
    ['cx', 'cy', 'rx', 'ry', 'weight']
  ),
  line: elementSchema(
    {
      type: typeConst('line'),
      x1: { type: 'number' },
      y1: { type: 'number' },
      x2: { type: 'number' },
      y2: { type: 'number' },
    },
    ['x1', 'y1', 'x2', 'y2']
  ),
  polyline: elementSchema(
    {
      type: typeConst('polyline'),
      points: pointListSchema(2),
      closed: { type: 'boolean', description: 'Join the last point back to the first.' },
    },
    ['points']
  ),
  arc: elementSchema(
    {
      type: typeConst('arc'),
      cx: { type: 'number' },
      cy: { type: 'number' },
      rx: { type: 'number', exclusiveMinimum: 0 },
      ry: { type: 'number', exclusiveMinimum: 0 },
      from: {
        type: 'number',
        description: 'Start angle in degrees, clockwise on screen. Default 0.',
      },
      to: {
        type: 'number',
        description: 'End angle in degrees, clockwise on screen. Default 180.',
      },
    },
    ['cx', 'cy', 'rx']
  ),
  sector: elementSchema(
    {
      type: typeConst('sector'),
      cx: { type: 'number' },
      cy: { type: 'number' },
      rx: { type: 'number', exclusiveMinimum: 0 },
      ry: { type: 'number', exclusiveMinimum: 0 },
      inner: { type: 'number', minimum: 0, description: 'Inner radius; 0 gives a solid wedge.' },
      from: { type: 'number', description: 'Start angle in degrees. Default 0.' },
      to: { type: 'number', description: 'End angle in degrees. Default 90.' },
    },
    ['cx', 'cy', 'rx']
  ),
  dots: elementSchema(
    {
      type: typeConst('dots'),
      x: { type: 'number' },
      y: { type: 'number' },
      width: { type: 'number', exclusiveMinimum: 0 },
      height: { type: 'number', exclusiveMinimum: 0 },
      columns: { type: 'integer', minimum: 1, maximum: 64 },
      rows: { type: 'integer', minimum: 1, maximum: 64 },
      radius: {
        type: 'number',
        exclusiveMinimum: 0,
        description: 'Dot radius; derived when omitted.',
      },
    },
    ['x', 'y', 'width', 'height', 'columns', 'rows']
  ),
  grid: elementSchema(
    {
      type: typeConst('grid'),
      x: { type: 'number' },
      y: { type: 'number' },
      width: { type: 'number', exclusiveMinimum: 0 },
      height: { type: 'number', exclusiveMinimum: 0 },
      columns: { type: 'integer', minimum: 1, maximum: 64 },
      rows: { type: 'integer', minimum: 1, maximum: 64 },
      inset: { type: 'number', minimum: 0, description: 'Inset of each rule from the box edge.' },
    },
    ['x', 'y', 'width', 'height', 'columns', 'rows']
  ),
  boolean: elementSchema(
    {
      type: typeConst('boolean'),
      operation: { enum: ['union', 'subtract', 'intersect'] },
      shapes: {
        type: 'array',
        items: { $ref: '#/$defs/booleanShape' },
        minItems: 2,
        maxItems: 8,
        description: 'Operands combined left to right; subtract keeps shapes[0] minus the rest.',
      },
    },
    ['operation', 'shapes']
  ),
  group: elementSchema(
    {
      type: typeConst('group'),
      children: {
        type: 'array',
        items: { $ref: '#/$defs/element' },
        maxItems: SCENE_MAX_ELEMENTS,
        description: 'Child elements in paint order, transformed and opacity-grouped as one unit.',
      },
    },
    ['children']
  ),
  path: elementSchema(
    {
      type: typeConst('path'),
      d: {
        type: 'string',
        minLength: 1,
        description: 'Safe SVG path data (M/L/H/V/C/S/Q/T/A/Z, absolute or relative).',
      },
    },
    ['d']
  ),
  text: elementSchema(
    {
      type: typeConst('text'),
      text: {
        type: 'string',
        minLength: 1,
        maxLength: 200,
        description:
          'Text run: letters (lowercase preserved when textCase is preserve), digits, punctuation . , : - / + & % # ( ), and curated Chinese characters.',
      },
      font: { type: 'string', description: 'Brain font id. Defaults to the scene font.' },
      x: { type: 'number', description: 'Box left, or anchor x when size is set.' },
      y: {
        type: 'number',
        description: 'Box top, or anchor y (cap top or baseline) when size is set.',
      },
      width: { type: 'number', exclusiveMinimum: 0, description: 'Box mode width.' },
      height: { type: 'number', exclusiveMinimum: 0, description: 'Box mode height.' },
      size: {
        type: 'number',
        exclusiveMinimum: 0,
        description: 'Anchor mode cap height in user units; switches off box fitting.',
      },
      anchor: {
        enum: ['left', 'center', 'right'],
        description: 'Which horizontal ink edge sits at x in anchor mode. Default "left".',
      },
      baseline: {
        enum: ['cap-top', 'baseline'],
        description: 'Whether y is the cap top or the baseline in anchor mode. Default "cap-top".',
      },
      textCase: {
        enum: ['upper', 'preserve'],
        description: 'Uppercase the run or preserve its original case. Defaults to scene textCase.',
      },
      tracking: {
        type: 'number',
        minimum: -0.2,
        maximum: 0.5,
        description: 'Tracking as a fraction of cap height; positive opens the letters.',
      },
    },
    ['text', 'x', 'y']
  ),
  icon: elementSchema(
    {
      type: typeConst('icon'),
      key: { type: 'string', minLength: 1, description: 'Brain pictogram key.' },
      x: { type: 'number' },
      y: { type: 'number' },
      size: { type: 'number', exclusiveMinimum: 0 },
    },
    ['key', 'x', 'y', 'size']
  ),
}

/** JSON Schema for a complete Sigilgen scene document. */
export const SCENE_JSON_SCHEMA: JsonSchemaNode = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://sigilgen.dev/schema/scene-v1.json',
  title: 'Sigilgen scene document',
  type: 'object',
  properties: {
    version: { const: 1, description: 'Schema version; only 1 is understood.' },
    title: { type: 'string', description: 'Document name used for file names.' },
    size: {
      type: 'integer',
      minimum: SCENE_MIN_SIZE,
      maximum: SCENE_MAX_SIZE,
      description: 'Square canvas size; used when width/height/aspect are omitted. Default 512.',
    },
    width: {
      type: 'integer',
      minimum: SCENE_MIN_SIZE,
      maximum: SCENE_MAX_SIZE,
      description: 'Canvas width in user units.',
    },
    height: {
      type: 'integer',
      minimum: SCENE_MIN_SIZE,
      maximum: SCENE_MAX_SIZE,
      description: 'Canvas height in user units.',
    },
    aspect: {
      type: 'number',
      exclusiveMinimum: 0,
      description: 'Width divided by height when width and height are not both supplied.',
    },
    palette: {
      type: ['string', 'null'],
      description: 'Palette id used to resolve colour roles, or null for literal colours.',
    },
    font: { type: ['string', 'null'], description: 'Default font id for text runs, or null.' },
    background: {
      type: ['string', 'null'],
      description: 'Background colour, palette role, or null for transparency.',
    },
    textCase: {
      enum: ['upper', 'preserve'],
      description: 'Default text case for runs that do not set textCase. Default "upper".',
    },
    elements: {
      type: 'array',
      items: { $ref: '#/$defs/element' },
      maxItems: SCENE_MAX_ELEMENTS,
      description: 'Elements in paint order, first at the bottom.',
    },
  },
  $defs: {
    element: {
      oneOf: Object.keys(ELEMENT_SCHEMAS).map(name => ({ $ref: `#/$defs/${name}` })),
    },
    booleanShape: BOOLEAN_SHAPE_SCHEMA,
    ...ELEMENT_SCHEMAS,
  },
}

/**
 * Human- and model-facing guide to the scene grammar, served over MCP as
 * `sigilgen://scene/schema` and shared with the CLI.
 */
export const SCENE_GUIDE = {
  summary:
    'A scene is a canvas (square or rectangular) of flat shapes painted in order. Coordinates are user units with the origin at the top-left. Colours may be #rrggbb, a CSS colour name, or a palette role (primary, secondary, accent, highlight, background); roles need a palette id. Text is set from the brain’s outlines, not a system font.',
  canvas: {
    version: 1,
    size: `integer ${SCENE_MIN_SIZE}–${SCENE_MAX_SIZE}, default 512 (square when width/height are omitted)`,
    width: `integer ${SCENE_MIN_SIZE}–${SCENE_MAX_SIZE}`,
    height: `integer ${SCENE_MIN_SIZE}–${SCENE_MAX_SIZE}`,
    aspect: 'width / height when width and height are not both supplied',
    palette: 'palette id or null',
    font: 'default font id or null',
    background: 'colour, palette role, or null',
    textCase: 'upper (default, legacy) or preserve (keeps lowercase and CJK case)',
    elements: `ordered array, first at the bottom, maximum ${SCENE_MAX_ELEMENTS}`,
  },
  elementCommon: {
    id: 'optional stable id',
    name: 'optional layer name',
    hidden: 'optional boolean',
    translate: '[x, y]',
    rotate: 'degrees about the element centre',
    scale: 'uniform about the element centre',
    opacity: '0..1',
    fill: 'colour, role or none; default primary',
    stroke: 'colour, role or none',
    strokeWidth: 'user units, default 2',
    strokeLinecap: 'butt, round (default) or square',
    strokeLinejoin: 'miter, round (default) or bevel',
    strokeMiterlimit: '1..20 when strokeLinejoin is miter; default 4',
    dash: 'stroke dash pattern, 1..8 positive numbers, e.g. [8, 6]',
    fillRule: 'nonzero or evenodd',
  },
  elementTypes: {
    rect: 'x, y, width, height, rx? (rounded corners), cut? (number or [tl, tr, br, bl] chamfered corners)',
    circle: 'cx, cy, r',
    ellipse: 'cx, cy, rx, ry',
    polygon: 'points: [x, y][] with 3..256 vertices, holes?: [x, y][][] inner rings',
    star: 'cx, cy, outer, inner, points 3..24, rotation?',
    ring: 'cx, cy, rx, ry, weight',
    line: 'x1, y1, x2, y2 (stroke defaults to primary and fill to none)',
    polyline: 'points: [x, y][] with 2..256 vertices, closed?: boolean',
    arc: 'cx, cy, rx, ry?, from?, to? degrees clockwise on screen (open stroke)',
    sector: 'cx, cy, rx, ry?, inner?, from?, to? (filled pie or annular wedge)',
    dots: 'x, y, width, height, columns 1..64, rows 1..64, radius?',
    grid: 'x, y, width, height, columns 1..64, rows 1..64, inset?',
    boolean:
      'operation: union | subtract | intersect; shapes: 2..8 rect/circle/ellipse/polygon operands',
    group:
      'children: elements[], recursively nested up to 4 levels; inherits translate/rotate/scale/opacity',
    path: 'd: safe SVG path data (M/L/H/V/C/S/Q/T/A/Z)',
    text: 'text, x, y, font?, tracking?, textCase?; box mode: width, height; anchor mode: size (cap height), anchor? (left|center|right), baseline? (cap-top|baseline)',
    icon: 'key, x, y, size',
  },
  textPlacement: {
    box: 'Give width and height: the run is scaled to fit the box and centred on its painted ink.',
    anchor:
      'Give size (cap height in user units) instead of width/height: x/y anchor the painted ink, with anchor left|center|right and baseline cap-top|baseline. Use this for typographic lockups.',
    case: 'Text is uppercased by default; set textCase "preserve" on the scene or element to keep lowercase.',
    cjk: 'Curated Han characters (512-character Noto Sans SC subset: noto-sans-sc-regular/medium/bold, each in its own lazy chunk) are supported; callers rendering synchronously must await loadCjkFont(id) or loadCjkFonts() before drawing Chinese text. Characters outside the subset are removed.',
  },
  construction: {
    crisp:
      'For machined or industrial geometry set strokeLinecap "butt" and strokeLinejoin "miter" (with strokeMiterlimit). Strokes default to round caps and joins, which softens corners.',
    closed:
      'Draw letterforms, cuts and frames as filled polygons or closed paths. Keep every edge on one modular grid so repeated strokes stay parallel and equal.',
    boolean:
      'Use boolean elements for real cut-outs (holes, notched plates, merged glyph shapes) instead of stacking an opaque shape on top of another; the result is one flat path.',
    bleed:
      'For full-bleed backgrounds extend rects or panels beyond the canvas edge and export with renderScene(scene, { bleed }) to expand the viewBox and background fill; use trim and padding for a tight ink crop.',
    measure:
      'Call measure_scene before finalising: it returns the painted ink bounds per element, the offset of the overall ink centre from the canvas centre, and detailed text metrics (cap height, baseline, advance, side bearings, suggested centring offset).',
    lint: 'Call lint_scene or critique_scene to catch shapes outside the canvas, degenerate geometry, duplicate elements, low contrast, tiny text and off-centre ink.',
  },
  workflow: {
    measure: 'measure_scene(scene) returns ink bounds and per-text typographic metrics.',
    lint: 'lint_scene reports geometry/tidiness issues with field paths; critique_scene adds coverage, balance and design notes.',
    preview:
      'render_scene accepts previewBackground light|dark|both (or a hex colour) and previewSizes for multi-size PNG sheets.',
    batch: 'render_scenes renders several scenes in one call.',
    kit: 'export_brand_kit builds light/dark, horizontal/vertical lockups, mono, icon, maskable and safe-area assets plus tokens and notes.',
  },
  example: {
    version: 1,
    width: 640,
    height: 420,
    palette: 'ink-monolith',
    font: 'inter-bold',
    background: null,
    elements: [
      { type: 'circle', cx: 180, cy: 210, r: 120, fill: 'primary' },
      {
        type: 'sector',
        cx: 180,
        cy: 210,
        rx: 98,
        ry: 98,
        inner: 68,
        from: 210,
        to: 330,
        fill: 'accent',
      },
      {
        type: 'text',
        text: 'Northwind',
        x: 340,
        y: 210,
        size: 72,
        anchor: 'left',
        baseline: 'cap-top',
        textCase: 'preserve',
        fill: 'primary',
      },
    ],
  },
}

/** Convenience union of the element type names in the schema. */
export const SCENE_ELEMENT_TYPES = Object.keys(ELEMENT_SCHEMAS) as readonly string[]
