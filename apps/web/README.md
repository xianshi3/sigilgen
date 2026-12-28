# Sigilgen Studio

A browser interface for the [Sigilgen](../../README.md) generator. Type a brand name, get one to six
deterministic flat-SVG marks, and see the reasoning behind each one. Inputs that name a curated
semantic concept (`咖啡`/`coffee`, `火箭`/`rocket`, `狐狸`/`fox`, `猫`/`cat`, `鲸`/`whale`) route to the
literal `recipe` engine automatically, the concept inspector shows what was recognised, and the engine
picker exposes the `literal`, `hybrid` and `abstract` presentation modes. The **Brand directions**
section turns one or more reader-authored meaning hypotheses into labelled, algorithmically generated
concepts with their grounding basis and QA visible.

This app is a **first-party client**, not a third-party integration: it imports the generator's source
directly, so there is no published package to install and no API to keep in sync.

The same source is the renderer for [`apps/desktop`](../desktop), the Electron client. A change here is
a change there with no copy to keep in step; the shell only adds the desktop-only `WindowChrome` strip
and the bridge in `src/lib/desktop.ts`.

## Running it

This is a **separate package**: its own `package.json`, its own lockfile, its own gate. The root
`pnpm run check` does not build it, so a change that touches the studio also needs this gate.

```bash
pnpm install
pnpm dev        # http://localhost:5173
```

Other scripts:

| Command                  | Purpose                                     |
| ------------------------ | ------------------------------------------- |
| `pnpm build`             | Type-check, then bundle to `dist/`          |
| `pnpm preview`           | Serve the built bundle                      |
| `pnpm test`              | Run the Vitest suite once                   |
| `pnpm run test:watch`    | Run Vitest in watch mode                    |
| `pnpm run test:coverage` | Run Vitest with V8 coverage                 |
| `pnpm check`             | Lint, format-check, type-check, test, build |

## Tests

`tests/` runs in `jsdom`, which is the only way the browser-only surface is testable at all: persistence
and its rehydration, the clipboard fallbacks, locale detection and switching.

| File                       | What it holds                                                                  |
| -------------------------- | ------------------------------------------------------------------------------ |
| `dimensions.test.ts`       | the dictionaries agree, and every offered value is real                        |
| `studio.test.ts`           | the store, persistence, generation and file naming                             |
| `directions.test.ts`       | draft completion, direction generation, shared controls, QA context, store     |
| `directionsPanel.test.tsx` | the panel controls, workspace exploration and direction captions               |
| `sceneStore.test.ts`       | the draw document, its history and persistence                                 |
| `sceneStage.test.tsx`      | placing and dragging scene elements with guides                                |
| `scenePanel.test.tsx`      | draw tools, history controls and layer selection                               |
| `sceneInspector.test.tsx`  | draw inspector order, check panel, stroke controls, groups and export controls |
| `sceneExport.test.ts`      | browser-side ICO container encoding                                            |
| `inspectorPanel.test.tsx`  | generated export actions and brand-kit download panel                          |
| `snapping.test.ts`         | alignment capture distances, targets and thresholds                            |
| `i18n.test.tsx`            | the provider, rendered rather than merely imported                             |
| `desktop.test.tsx`         | the shell bridge, native open/save and the window strip                        |
| `layout.test.tsx`          | wide/narrow branches, panel symmetry and drawer rules                          |
| `tokens.test.ts`           | contrast contract and scrollbar-gutter placement                               |

Three assertions are worth keeping an eye on, because each catches a way this app can quietly break:

- **Placeholders must match across languages.** A `{count}` present in one language and not the other
  leaves the reader staring at the literal placeholder. The types do not catch this — both dictionaries
  are hand-written.
- **`app.title` is not a language probe.** It is the product name and reads the same in both
  dictionaries, so a test asserting that switching changes it would assert a difference that is
  correctly absent.
- **Storage holding rubbish must not stop the app opening.** Hand-edited state, or state from an older
  build, has to survive rehydration.

`vitest.config.ts` declares the `@sigilgen/*` aliases a second time, because the test runner resolves
modules separately from `tsc`. Keep the two in step with `tsconfig.json` when an entry point is added.

## How it is put together

```
src/
├── components/
│   ├── chrome/Titlebar.tsx      the in-app island: language, theme, reroll
│   ├── chrome/WindowChrome.tsx  desktop-only strip behind the native caption buttons
│   ├── panels/                  left: inputs, engine, resources, options; right: inspector
│   ├── primitives/              Button, ChoiceGrid, Disclosure, RangeField, Section, Segmented,
│   │                            TextField, Toggle
│   └── stage/                   the canvas, its control bar, and the concept strip
├── i18n/
│   ├── locales/zh.ts            source of truth for the dictionary's shape
│   ├── locales/en.ts            typed as Record<MessageKey, string>
│   └── I18nProvider.tsx         lookup, interpolation and persistence
├── lib/                         generation, export, engine names, brain views, type specimens
├── store/useStudio.ts           all application state, persisted to localStorage
└── styles/tokens.css            every colour, radius, shadow and type step
```

## Responsive layout

The three columns are built from one panel width:

- Both side panels are **300px** (`PANEL_WIDTH` in `src/lib/layout.ts`). Equal widths keep the stage,
  the titlebar island and the sheet centred on the window.
- The narrow breakpoint is **derived**: `300 + 300 + 420 = 1020px`. Below it the panels become drawers
  over the stage, one at a time. At exactly 1020px all three columns still fit.
- Scrollbar gutters are reserved by the panel scrollers (`.scroll-gutter`), never by `html`: a gutter on
  the document reserves ~10px on the right even when nothing scrolls, which makes the side margins
  asymmetric.
- The desktop client adds a 38px drag strip above this layout; it does not change the panel widths or
  the breakpoint.

## What the panels do

The left sidebar answers, in order: _what is it called_, _what shape_, _what colours_, _what details_.

| Panel             | Control                                                             |
| ----------------- | ------------------------------------------------------------------- |
| `InputPanel`      | Brand name, keywords, brief                                         |
| `DirectionsPanel` | Meaning hypotheses and the Explore directions switch                |
| `DesignPanel`     | Engine, concept count, canvas size, opaque background               |
| `ResourcePanel`   | Palette swatches and a custom colour list, typefaces, pictograms    |
| `OptionPanel`     | Tri-state pins for the dimensions the active engine actually reads  |
| `InspectorPanel`  | What was chosen, and how to export it                               |
| `ScenePanel`      | File open/save and recents, draw tools, layer list (Draw workspace) |
| `SceneInspector`  | Canvas, palette, selected element and SVG export (Draw workspace)   |

A few details are worth knowing before changing them.

**Brand directions are meaning hypotheses, not per-logo assets.** `DirectionsPanel` keeps up to 12
reader-authored drafts; only rows with both a title and a meaning reach `generateDirections` (and from
there the library's `generateBrandDirections`). The shared design controls apply to every direction,
incomplete drafts never trigger generation, and drafts plus the Explore switch persist with the design.
Each resulting concept carries its direction title in the strip, its grounding **Basis** row in the
inspector, and a **Direction** section with the meaning, QA pass/fail, coverage, balance, issues and a
procedural-fallback note. Edits and React keys are scoped by `directionId:seed` (`conceptKey`) because
the generator's seed fingerprint does not contain the direction, so two directions sharing keywords can
otherwise collide. When exploration is off, generation is the ordinary single request.

**Resources fold away; their value stays in the heading.** Palette, typeface and pictogram hold 116
items between them. Rendered at once they push the brand name out of the sidebar, so each group is a
`Disclosure` whose summary line keeps the current choice readable while it is closed.

**Typeface specimens are drawn from the brain's outlines.** Every family name in the brain is invented,
so asking the browser to render `Didone Serif` in `Didone Serif` would fall back to the UI face and
produce thirteen identical rows. `fontSample` lays the run out with the generator's own `textPath` and
metrics instead, set in the reader's own brand name.

**A pinned value the engine cannot use is offered nothing.** `OptionPanel` lists only the dimensions
`DIMENSIONS[engine]` declares, and `ENGINE_USES_ICON` disables the pictogram group for the eight
engines that draw no pictogram. A control that silently does nothing is worse than no control.

**Alignment guides are a preference, not a mode.** In edit mode a drag snaps a part's left/centre/right
and top/middle/bottom to the sheet's own three lines and to every other visible part's, within six
screen pixels, and draws a dashed guide on each captured axis. The edit-time guides and the undo
snapshot share one boundary: the snapshot is taken when the drag engages, so a click still records
nothing. The toggle lives in the Edit section, and the store persists it beside the design because a
reader who turned snapping off did so for a reason.

### Draw workspace

The titlebar's **Generate / Draw** switch swaps the panels and the stage, not the layout: both side
panels stay 300px, the narrow breakpoint is unchanged, and the draw canvas uses the same sheet, zoom,
backdrops and snapping as the generated stage.

- **Tools are one-shot.** Select, rectangle, circle, ellipse, polygon, star, ring, line, polyline, arc,
  sector, dots, grid, boolean, group, text and icon. Placing a shape returns to the pointer, because the
  next thing a reader wants is usually to position it. The canvas shows a crosshair and the stage names
  what the next click will do while a tool is armed, so the reset is visible instead of being discovered
  by placing two shapes.
- **Undo, redo and snapping sit with the tools.** The draw panel carries the same history controls as the
  generated edit section, and the snapping toggle lives beside them because it applies to the drag the
  reader is about to make. Both are pointer-reachable; the chords still work.
- **Layers, selection and groups.** The layer list shows nested group children; shift/Cmd/Ctrl-click
  extends the selection, dragging moves every selected element together, and two or more selected
  top-level elements can be grouped (`Group selected`). Groups can be ungrouped when they have no lossy
  rotation/scale transform; children are selectable and editable individually.
- **Arrange** applies align left/centre/right/top/middle/bottom and distribute horizontally/vertically
  to the selected subset (or all visible elements when nothing is selected) as one undoable edit.
- **Selection comes before Canvas in the inspector.** A shape is placed and then adjusted, while the
  canvas size, palette and background are set once. On a 300px panel the old order pushed every element
  control below the fold. Canvas width and height can be set independently for rectangular documents,
  and the stage preserves the canvas aspect ratio.
- **Crisp geometry controls.** The inspector edits stroke width, line cap, line join, miter limit, dash
  pattern and fill rule alongside fill, stroke, opacity, rotation and scale. Rectangles expose four
  per-corner cut distances; polygons expose points and holes; polylines expose points; boolean elements
  expose editable operands (type, dimensions/points, add/remove). Groups show child counts and a
  transform. Text supports box fit and ink-anchor modes, case preservation and curated Han characters
  (whose lazy per-weight CJK chunks load on demand in the browser).
- **Import current logo** runs `sceneFromLogo` on the generated concept. It is a snapshot of paths, not
  a live link; editing the scene cannot change the generator's output and vice versa. An empty sheet
  offers the same action on the sheet itself, so the first move is where the reader is already looking.
- **The scene is a document.** It holds ids, layer names, visibility, geometry, translation, rotation,
  scale, opacity, fill, stroke, stroke caps/joins/miter/dash, fill rule and groups. Colours may be
  palette roles, so changing the palette recolours the drawing without breaking literal colours.
- **Text and pictograms come from the brain.** A text run is compiled to outlines through `fitText`,
  `placeTextInk` and `textPath`; a pictogram is a brain key, not an uploaded file. No font is parsed in
  the browser.
- **The same undo stack covers both workspaces.** The history entry stores the generated edits map and
  the scene together. A drag is one step, and a snap that leaves the element where it was records none.
- **A drawing is a file.** The File section opens and saves `.scene.json` — the same document the MCP
  server's `render_scene` accepts — and keeps the last five by title in local storage, so a document can
  be reopened without finding the download. Opening a file is an undoable edit, and the draft
  autosaves with the design.
- **Live scene check.** The right panel shows the same `lintScene`/`critiqueScene` result the MCP
  server reports: readiness score, ink coverage, balance and the first findings with field paths.
- **Brand kit panel.** In the generated workspace, Build brand kit prepares the light/dark logos,
  lockups, apple/maskable/icon assets, tokens and notes from the current inputs; individual assets,
  `tokens.css` and `brand-kit.json` are downloadable from a disclosure.
- **Export is more than SVG.** The draw inspector copies or saves SVG, renders PNG (~1024px), WebP and a
  16/32/48/64 favicon ICO, and also runs a batch icon set (favicon PNGs, apple-touch 180, 192 icon,
  maskable 512, WebP and ICO values) and a light/dark preview sheet in the browser through
  `src/lib/sceneExport.ts` without the Node-only `sharp` dependency. Trim, export padding and bleed
  controls adjust the exported viewBox. The generated workspace's inspector exports PNG, WebP, ICO and
  the icon set too. ICO containers wrap the PNG encodes with the same header layout as the library's
  `encodeIco`.
- **Save has one meaning, whichever surface triggers it.** The File section's button, the `Cmd/Ctrl+S`
  chord and the desktop shell's File menu all go through `saveCurrentDocument`: the drawing document in
  the draw workspace, the edited concept's SVG in the generator. In the shell both ask through the
  native Save dialog (`bridge.saveDocument` writes `.scene.json`, `bridge.saveSvg` writes SVG); in a
  browser the download is the file. **Open has the same shared route**: the File section's Open button
  and the desktop File → Open Scene… item (`Cmd/Ctrl+O`) both use `openSceneDocument`; in the shell the
  main process reads and validates the file through the native Open dialog before the renderer parses
  it and switches to Draw with the document in the recent list. A refused file is stored as the draw
  workspace's scene-file error so both routes show the same message. A cancelled dialog is not an error
  or a save — the recent list is not touched and the button does not flash "saved". The scene and the
  active workspace persist with the design, and an invalid stored scene is dropped rather than crashing
  the first render.

The document schema and the MCP tools are in
[docs/design/004-scene-document.md](../../docs/design/004-scene-document.md).

### Decisions worth knowing

**The core is imported as source, not as a package.** `vite.config.ts` aliases `@sigilgen` to `../../src`,
so editing an engine hot-reloads here. `cli.ts` and `rasterize.ts` are the only modules that reach for
Node built-ins; the browser app never imports them, and `tsconfig.json` excludes them from type-checking
for the same reason.

**The token sheet is the design system.** Components reference `text-ink`, `type-title`, `rounded-card`
and never a literal colour or duration.

**Native controls follow the chosen theme, not the system's.** `color-scheme` is declared per
`data-theme` (`light` on `:root`, `dark` on `:root[data-theme='dark']`), and every `<select>`'s option
rows are painted on `--surface-raised` with `--ink` in `tokens.css`. `light dark` would hand the picker
to the operating system and paint the dark theme's ink on a white list; `tests/tokens.test.ts` fails if
either declaration goes away.

**Typography is locale-aware, not just translated.** Latin and Han script need different font stacks,
leading and tracking at the same nominal size, so those live on `:root[lang='zh']` and every component
picks them up without branching on the language. Components say `type-title`, not "18px semibold".

**The stage's paper is deliberately not themed.** A palette picks its colours against a light or dark page
of its own accord, so tying the paper to the interface's theme would put dark ink on a dark stage and hide
the mark. `--paper-light` and friends are fixed.

**Dark values are applied by attribute, not by media query.** A reader must be able to choose light on a
dark system, which a media query cannot express. `useThemeEffect` resolves the preference and writes
`data-theme`, which keeps the token sheet to one dark block instead of two copies that must stay in step.

**Candidate lists are imported, never copied.** `lib/dimensions.ts` imports `CONTAINERS`, `FRAMES`,
`MODES` and the rest from the engine modules themselves, and `lib/resources.ts` reads `PALETTES`,
`FONTS`, `ICONS` straight from the brain. A second copy in the app would be free to drift and would
eventually offer a choice that does nothing.

**A released control is stored as absence.** The generator's contract is that an unpinned dimension is
simply not in `preferences`, so `setPreference('container', 'random')` deletes the key rather than
writing the string `random`. The store holds plain strings; `'random'` exists only so the control has
something to mark as chosen.

**Translations are compile-time checked.** `en.ts` is typed as `Record<MessageKey, string>` against
`zh.ts`, so a key that exists in only one language is a build failure rather than a hole found in review.
Placeholder _sets_ are not covered by that type, which is why `tests/dimensions.test.ts` compares them
between the two dictionaries.

**File names fold diacritics rather than dropping them.** `fileStem` normalises to ASCII before slugging,
so "Café Über" downloads as `cafe-uber` and not `caf-ber`. Replacing every non-ASCII character outright
removed the accent _and_ the letter carrying it, which both mangled the name and let two different brands
collapse onto one file. Folding still converges "Café" and "Cafe", which is correct — they are the same
brand to a reader.

**The panels become drawers below 1020px.** They are 300 each and do not shrink, so between them they
need 600 before the stage gets the 420 pixels it needs to be judgeable. At a 390px phone the three-column
layout rendered un-reflowed: the stage was squeezed to zero width and the right panel's text was cut off
mid-word. Past that width the panels overlay the stage and only one opens at a time — two open at once
would cover the mark, which is the one thing the app exists to show. Narrowing records which panels were
open and closes them; widening puts them back. Forgetting them instead would mean a reader who briefly
shrank the window lost both panels until they reloaded.

**The panel toggles sit above the drawers in the stacking order.** A toggle underneath an open drawer is
unreachable, and the reader has no way to close it at all.

**The title bar wraps rather than clipping.** The brand, two segmented controls and the primary button
need about 420px between them. Below `sm` the controls take a full row, which costs 24px of height only
where there is height to spare — the alternative was the brand clipped mid-word.

**A `radiogroup` is a contract, not a label.** `Segmented` is one tab stop, with arrow keys moving between
the options and selection following focus, wrapping at both ends. Without it every segment was its own
tab stop, so a reader crossing the studio passed through eight stops to get from the language control to
the theme control, and the arrow keys a screen reader announces as available did nothing.

## Not in this package

The published CLI and library live in the repository root. The browser app is additive: nothing in the core
depends on it, and `pnpm run check` at the root does not build it.

## Import a local recipe library

In Generate, open **Session recipe library**, paste the contents of your MCP
recipe cache (normally `~/.sigilgen/recipes.json`), and select **Import**.
The panel lists the accepted recipe IDs. Matching keywords can use them in
concepts, directions and brand kits. A failed import preserves the previous
library. Export saves a versioned JSON file you can import after reloading
the Studio. Import an empty array (`[]`) to clear the current session.
