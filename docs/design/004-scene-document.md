# 004 — The scene document

## Why a second document type

The generator engines answer one question: given a brand and a mood, what mark should this be? Every answer
comes from the curated brain, and every answer is reproducible from the request. That is the product's
contract, and it is the right contract for a generator.

A drawing is a different kind of thing. The reader — or a language model through MCP — has already
decided where the shapes go. The document has to hold those decisions explicitly, survive a reload, be
editable one element at a time, and round-trip through JSON. Mutating the generator's SVG would lose the
element boundaries and make the editor depend on whatever the routing table happened to produce.

So a **scene** is a separate, explicit document. It is not a tenth engine: it does not read the brain's
mood rules, it does not consume a seed, and it does not appear in `ENGINE_NAMES`.

## Shape of a scene

```ts
interface LogoScene {
  version: 1
  title?: string
  size: number // legacy square side; equals width
  width: number // max(width, height) is bounded 16..4096
  height: number
  palette: string | null
  font: string | null
  background: string | null
  textCase?: 'upper' | 'preserve' // default 'upper' for legacy compatibility
  elements: SceneElement[] // paint order, first at the bottom
}
```

A document may give `width`/`height` directly, a square `size`, or an `aspect` ratio (`width / height`)
when only one dimension is supplied. Missing dimensions fall back to `512` and are clamped to
`16..4096`. The normalised document exposes `size` as `width` for older callers while rendering uses
`width × height`.

Every element shares:

| Field              | Meaning                                                        |
| ------------------ | -------------------------------------------------------------- |
| `id`               | Stable identity for selection and layer operations             |
| `name`             | Optional layer label                                           |
| `hidden`           | Kept in the document, skipped when drawing                     |
| `translate`        | `[x, y]` applied after the element's own geometry              |
| `rotate`           | Degrees, clockwise around the element's own centre             |
| `scale`            | Uniform, around the element's own centre                       |
| `opacity`          | `0..1`                                                         |
| `fill`             | Colour, palette role, or `none`                                |
| `stroke`           | Colour, palette role, or `none`                                |
| `strokeWidth`      | User units, default `2`                                        |
| `strokeLinecap`    | `butt`, `round` (default) or `square`                          |
| `strokeLinejoin`   | `miter`, `round` (default) or `bevel`                          |
| `strokeMiterlimit` | `1..20` when joining with `miter`                              |
| `dash`             | Stroke dash pattern, 1–8 positive lengths in user units        |
| `fillRule`         | `nonzero` or `evenodd` for paths that cut holes with sub-paths |

The element types are:

| Type       | Geometry                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| `rect`     | `x`, `y`, `width`, `height`, optional `rx`, optional `cut` (number or `[tl, tr, br, bl]`)                  |
| `circle`   | `cx`, `cy`, `r`                                                                                            |
| `ellipse`  | `cx`, `cy`, `rx`, `ry`                                                                                     |
| `polygon`  | `points: [x, y][]`, 3–256 vertices, optional `holes: [x, y][][]` (up to 8, winding corrected)              |
| `star`     | `cx`, `cy`, `outer`, `inner`, `points` (3–24), `rotation`                                                  |
| `ring`     | `cx`, `cy`, `rx`, `ry`, `weight`                                                                           |
| `line`     | `x1`, `y1`, `x2`, `y2` (stroke defaults to `primary`, fill to `none`)                                      |
| `polyline` | `points: [x, y][]` (2–256), optional `closed`, stroke defaults to `primary`                                |
| `arc`      | `cx`, `cy`, `rx`, optional `ry`, `from`, `to` in degrees clockwise; open stroke                            |
| `sector`   | `cx`, `cy`, `rx`, optional `ry`, optional `inner`, `from`, `to`; filled pie or annular wedge               |
| `dots`     | `x`, `y`, `width`, `height`, `columns` (1–64), `rows` (1–64), optional `radius` (derived when omitted)     |
| `grid`     | `x`, `y`, `width`, `height`, `columns`, `rows`, optional `inset`                                           |
| `boolean`  | `operation: union                                                                                          | subtract | intersect`, `shapes`: 2–8 rect/circle/ellipse/polygon operands |
| `group`    | `children`: elements recursively nested up to 4 group levels; inherits translate/rotate/scale/opacity      |
| `path`     | Safe `M`/`L`/`H`/`V`/`C`/`S`/`Q`/`T`/`A`/`Z` path data, absolute or relative                               |
| `text`     | Box mode: `text`, `x`, `y`, `width`, `height`; anchor mode: `text`, `x`, `y`, `size`, `anchor`, `baseline` |
| `icon`     | A brain pictogram key, `x`, `y`, `size`                                                                    |

Boolean operations reduce their operands to one flat filled path, so a cut-out is real geometry rather
than an opaque shape sitting on top of another. Groups keep their children independently editable in
the model and compile them into a `<g>` with the group's transform and opacity. Both count towards the
256-element document limit; nesting deeper than four groups is rejected.

### Palette roles

`fill`, `stroke` and `background` accept `#rrggbb`, a CSS colour name, `none`, or one of
`primary`, `secondary`, `accent`, `highlight` and `background`. A role resolves through the scene's
`palette` id, so changing the palette recolours every role-linked element in one operation while
literal colours stay put. A role used without a palette is an error rather than a silent grey.

### Text

A text element either:

- **Box mode** (`width` and `height` supplied): fitted into its box with `fitText`, then compiled to
  outlines with `textPath`.
- **Anchor mode** (`size` supplied as cap height): positioned by painted ink via `placeTextInk`, with
  `anchor` (`left`, `center`, `right`) choosing which horizontal ink edge sits at `x` and `baseline`
  (`cap-top`, `baseline`) choosing whether `y` is the cap line or baseline. Side bearings and descenders
  are measured from real outlines, so lockups align optically rather than by advance box.

Text is uppercased by default for backwards compatibility. Set `textCase: 'preserve'` on the scene or
on a text element to keep lowercase and mixed-case runs. The brain ships uppercase + lowercase Latin
letters, digits `0`–`9`, and technical punctuation `. , : - / + & % # ( )`; the JSON brain is the only
source of glyph outlines and no font file is parsed at runtime.

The curated Noto Sans SC subset carries 512 common Han characters in three weights
(`noto-sans-sc-regular`, `noto-sans-sc-medium`, `noto-sans-sc-bold`), each in its own lazy chunk. Call
`await loadCjkFont(id)` for one weight or `await loadCjkFonts(ids?)` for all/selected weights; callers
that render synchronously must await before rendering a scene that draws Han characters or names a CJK
font id. A Latin typeface plus Han text is merged through `mergeFonts`, so Latin runs keep their chosen
face and Han falls back to Noto Sans SC. Characters outside the curated subset are removed during
normalisation rather than silently leaving a blank gap.

## Measuring ink

`sceneElementBounds` answers the editor's question — the box the selection outline should wrap — and
measures a text run by its layout box. `sceneElementInkBounds` answers the drawing question: it
compiles the element and measures what is actually painted, including strokes at half their width and
the element's translate/rotate/scale. `measureScene(scene)` returns the canvas centre, the union of
visible ink, the offset of that ink centre from the canvas centre, per-element ink bounds and detailed
per-text metrics (`capHeight`, `xHeight`, `ascender`, `descender`, `baseline`, `advance`, `ink`,
`bounds`, side bearings and `suggestedOffset`). That is what an alignment pass or a model should use to
centre and place a mark.

`lintScene(scene)` reports deterministic issues with element ids and field paths: duplicate elements,
invisible or zero-stroke elements, degenerate geometry, shapes or ink outside the canvas, tiny text,
low contrast against an opaque background, empty scenes, busy compositions, off-centre ink and render
errors, plus an `ok` flag and `0..100` score. `critiqueScene(scene)` adds ink coverage as a share of the
canvas, whether the composition is balanced, and design notes for a model or reader; the Studio shows
the same score, coverage, balance and findings live in its Check panel.

## Pipeline

```text
LogoScene (unknown input)
  → normaliseScene       validate, assign ids, default, clamp, attach field paths
  → sceneToSvgElements   one SVGElement tree per visible element, in paint order
  → serialiseDocument    allow-listed tags/attributes, escaping, flat output
  → SVG string
```

`sceneElementToSvg` compiles one element; the studio renders that same tree through React for live
selection, so the screen and the exported file cannot drift. `sceneElementBounds` applies the element's
translate/rotate/scale to its base geometry, which is what the studio uses to draw a selection outline
without asking the DOM; `sceneElementWorldBounds(scene, id)` resolves a child id through every ancestor
group transform. `renderScene(scene, { trim, padding, bleed })` crops the exported viewBox to the
visible ink plus padding, or expands the canvas by `bleed` on every side with the background filling the
expanded window, which makes full-bleed compositions and tight asset exports deterministic.

`src/scene-schema.ts` is the single source of truth for the grammar: `SCENE_JSON_SCHEMA` (JSON Schema
Draft 2020-12), `SCENE_GUIDE` (human/model guide plus worked example) and `SCENE_ELEMENT_TYPES`. The MCP
server derives its Zod input validation from the JSON Schema and serves the guide and schema together at
`sigilgen://scene/schema`, so validation, documentation and tools cannot drift.

## Safety and limits

The scene is untrusted input in both MCP and persisted-storage paths. The normaliser rejects:

- an unknown element type, palette, font or pictogram;
- a missing or non-positive width, height, radius or size;
- unsafe or unparsable path data;
- a colour value that is not a hex literal, a CSS name, a role or `none`;
- more than 256 elements (including group children), 256 polygon vertices, 80 text characters, 8 holes
  or 20,000 path characters.

Positions and sizes are clamped to a generous band around the canvas rather than rejected, because a
model that places a shape just outside the edge has still made a usable drawing. Structural mistakes
are rejected because silently dropping them would leave a blank canvas with no explanation. `SceneError`
carries a `path` such as `width`, `elements[0].fill`, `elements[0].children[1].width` or
`elements[0].shapes[1].width` whenever a failing value can be named, including nested groups and boolean
operands.

## Studio draw mode

The studio gains a **Draw** workspace beside **Generate**. It uses the same 300px panels, derived
breakpoint, sheet, zoom, backdrops and alignment guides as the generated stage.

- **Tools**: select, rectangle, circle, ellipse, polygon, star, ring, line, polyline, arc, sector, dots,
  grid, boolean, group, text and icon. A tool is one-shot: after placing a shape the stage returns to
  the pointer.
- **Layers**: front-to-back nested list with visibility, reorder, duplicate and delete; group children
  appear indented and can be selected and edited individually. Shift/Cmd/Ctrl-click extends the
  selection; groups can be created from two or more selected top-level elements and ungrouped when they
  carry no lossy rotation/scale transform.
- **Inspector**: canvas title, width and height (including rectangular canvases), palette, default
  typeface, background, and the selected element's geometry, fill, stroke, stroke caps/joins/miter
  limit, dash pattern, fill rule, opacity, rotation and scale. Text supports box and anchor modes;
  rectangles expose four per-corner cut distances; polygons and polylines expose their point lists and
  polygon holes; boolean elements expose editable operands (type, dimensions/points, add/remove).
- **Arrange**: align left/centre/right/top/middle/bottom and distribute horizontally or vertically,
  applied to the selected subset or to all visible elements when nothing is selected, as one undoable
  edit.
- **Live check**: the inspector shows the deterministic lint score, ink coverage, balance and the
  first findings with field paths, mirroring `lint_scene`/`critique_scene`.
- **Import current logo**: `sceneFromLogo` turns the generated concept into editable paths, so a reader
  can start from the curated mark rather than a blank page.
- **Open**: the File section opens the same `.scene.json` the MCP tools accept (bare or wrapped under a
  `scene` key) and keeps the last five titles. In the desktop shell both the panel's Open button and
  File → Open Scene… (`Cmd/Ctrl+O`) use the native Open dialog; the main process checks the sender,
  file size and scene shape before the renderer parses the text, and a refused file is shown as an
  error in the File section.
- **Export**: SVG, scene JSON, clipboard, PNG, WebP, multi-size favicon ICO, a batch icon set
  (favicon PNGs, apple touch 180, 192 icon, maskable 512, WebP and ICO values) and a light/dark preview
  sheet rendered in the browser; trim, export padding and bleed controls adjust the exported viewBox.
  The SVG goes through the native Save dialog in the desktop shell. The generated workspace also
  exports PNG/WebP/ICO/icon sets. CJK outlines load lazily per weight when a Chinese name or scene needs
  them.
- **History**: the existing undo stack stores the edits map and the scene together. A drag is one step;
  a snap that leaves the part where it was records no step at all.

The scene and the workspace are persisted with the rest of the studio state. On load, an invalid scene
becomes absence rather than a white screen; the workspace then opens a blank canvas.

## MCP

Tools exposing the same document:

- `import_logo` runs the generator once and returns the resulting scene, so a model can start from a
  curated concept.
- `render_scene` validates and renders a complete scene, returning SVG and/or PNG previews (when
  `sharp` is available), with optional trim/padding, light/dark/both preview backgrounds and multi-size
  preview sheets.
- `render_scenes` renders up to 16 scenes in one batch call.
- `measure_scene` validates a scene and returns its painted ink bounds, per-element ink and detailed
  text metrics.
- `lint_scene` and `critique_scene` report geometry, contrast, balance and design notes with field paths.
- `export_brand_kit` builds the light/dark, lockup, mono, icon, apple-touch source, maskable,
  safe-area, token and CSS assets, and optionally rasterises the full icon set (favicon PNGs, ICO,
  apple touch, maskable PNG and WebP previews) into `outputDir`.
- `sigilgen://scene/schema` carries the guide, worked example and `SCENE_JSON_SCHEMA`.

A stateless full-scene call was chosen over server-side sessions: the model already holds the document
in context, the call is deterministic, and there is no hidden state to expire or corrupt. Large scenes
may be resent, but the model can also write the scene to disk with `outputDir`.

The preview is the other half of the loop. SVG is text, and a model cannot see it; a PNG image block lets
it check the composition before answering.

## Non-goals

- Freehand Bézier drawing with a pen tool.
- Gradients, filters, masks, clip paths, embedded images or external references. The flat-SVG contract
  still applies to scenes.
- Editing a generated concept in place; importing it snapshots its paths.
- Parsing arbitrary font files at runtime; only the curated JSON brain outlines (Latin plus the 512-char
  CJK subset) are drawable.

## Testing

`tests/scene.test.ts` covers determinism, flatness, palette roles, unsafe input, text/icon compilation,
bounds and generated-to-scene conversion. `tests/scene-extensions.test.ts` covers non-square canvases,
construction primitives, polygon holes, booleans, groups and nesting limits, ink-anchor text, CJK lazy
loading, trim/padding/bleed, lint/critique and the schema single source. `tests/scene-measure.test.ts` pins ink
measurement and stroke inclusion; `tests/brand-kit.test.ts`, `tests/raster-extensions.test.ts`,
`tests/cjk-loading.test.ts` and `tests/glyph-symbol.test.ts` cover the kit/raster icons, per-weight lazy
CJK loading and new engines. The studio suite covers the
draw store, inspector controls, snapping, browser ICO encoding and multi-size export; the MCP suite
covers every tool, the derived schema, PNG blocks, file output and the schema resource.
