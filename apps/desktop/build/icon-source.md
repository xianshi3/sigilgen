# App icon source

`icon-source.svg` is the exact output of the Sigilgen MCP server's `render_scene` tool. The mark is
drawn as an explicit scene rather than routed through `generate_logo`, because the requirements are
stricter than any engine guarantees: no type at all, two literal colours, and a transparent tile.

```json
{
  "scene": {
    "version": 1,
    "title": "sigilgen-mark",
    "size": 1024,
    "palette": null,
    "background": null,
    "elements": [
      {
        "type": "polygon",
        "name": "Sheet 1 halo",
        "points": [
          [235.09, 84],
          [644.91, 84],
          [796, 235.09],
          [796, 644.91],
          [644.91, 796],
          [235.09, 796],
          [84, 644.91],
          [84, 235.09]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 2 halo",
        "points": [
          [307.09, 156],
          [716.91, 156],
          [868, 307.09],
          [868, 716.91],
          [716.91, 868],
          [307.09, 868],
          [156, 716.91],
          [156, 307.09]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 3 halo",
        "points": [
          [497.09, 228],
          [788.91, 228],
          [940, 379.09],
          [940, 644.91],
          [644.91, 940],
          [379.09, 940],
          [228, 788.91],
          [228, 497.09]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 1 edge",
        "points": [
          [240.06, 96],
          [639.94, 96],
          [784, 240.06],
          [784, 639.94],
          [639.94, 784],
          [240.06, 784],
          [96, 639.94],
          [96, 240.06]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 1",
        "points": [
          [250, 120],
          [630, 120],
          [760, 250],
          [760, 630],
          [630, 760],
          [250, 760],
          [120, 630],
          [120, 250]
        ],
        "fill": "#000000"
      },
      {
        "type": "polygon",
        "name": "Sheet 2 edge",
        "points": [
          [312.06, 168],
          [711.94, 168],
          [856, 312.06],
          [856, 711.94],
          [711.94, 856],
          [312.06, 856],
          [168, 711.94],
          [168, 312.06]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 2",
        "points": [
          [322, 192],
          [702, 192],
          [832, 322],
          [832, 702],
          [702, 832],
          [322, 832],
          [192, 702],
          [192, 322]
        ],
        "fill": "#000000"
      },
      {
        "type": "polygon",
        "name": "Sheet 3 edge",
        "points": [
          [502.06, 240],
          [783.94, 240],
          [928, 384.06],
          [928, 639.94],
          [639.94, 928],
          [384.06, 928],
          [240, 783.94],
          [240, 502.06]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 3",
        "points": [
          [512, 264],
          [774, 264],
          [904, 394],
          [904, 630],
          [630, 904],
          [394, 904],
          [264, 774],
          [264, 512]
        ],
        "fill": "#000000"
      }
    ]
  },
  "format": "svg"
}
```

Three chamfered sheets, 640 units square and stepped 72 units up and left: one drawing, stacked into
a fan of versions. Only the front sheet carries the two long 45° facets — a deep cut at the top left
and a longer one at the bottom right — so the plate reads as cut rather than as a rounded square, and
the sheets behind it stay whole where the facets open. That asymmetry is the mark: an octagon with
two equal cuts is just a softer hexagon, which is what it was before. The front sheet's bottom-right
cut is `130 + 2 × 72 = 274`, aligning its diagonal with the sheet behind so the back halo cannot
protrude past it as a small tab on a dark surface.

Every sheet is drawn twice, a white copy inflated by 24 units under the black one. That composite
replaces a stroke because the scene renderer always joins strokes with a round join (`src/scene.ts`),
which would blunt every facet in the mark; a polygon offset with mitered corners keeps them sharp. The
white shows as the seam between stacked sheets and disappears against a pale page. `background: null`
is what makes the tile transparent — an earlier mark painted a black square behind the artwork, which
is what showed as a black block on the desktop.

The three `halo` polygons come first and are the same sheets inflated by 36 units, all white. They are
invisible on a pale page and paint the mark's outer contour where the desktop is dark, so the icon
keeps a clean edge there while its inner seams stay at 24. Without them a dark wallpaper leaves only
hairlines and the mark reads as a smudge below 32 px.

The artwork is centred on its measured ink, not on the front sheet: the two sheets behind pull the
bounding box up and left, and the whole mark is nudged back so that the ink, not the drawing origin,
sits in the middle of the square.

## MCP optimization pass

The mark was refined with the MCP server's scene tools while keeping the same three-sheet idea:

- `measure_scene`: `1024 × 1024`, ink `856 × 856` at `(84, 84)`, offset `{ x: 0, y: 0 }` — the
  artwork now fills **83.6%** of the canvas (was 764 × 764, 74.6%), while staying clear of the
  desktop's 22.37% rounded-tile mask (checked at 1024 px: zero clipped ink pixels).
- `lint_scene` / `critique_scene`: score **100**, no errors, warnings or infos; balanced and centred.
- `render_scene`: reviewed `previewBackground: "both"` (light/dark) and `previewSizes` at
  16, 24, 32, 48, 64 and 128 px; the 12% larger mark and widened 24-unit seams hold together at
  favicon sizes, and the tightened 36-unit halo reads evenly on dark.
- The front sheet's 274-unit bottom-right facet aligns with the sheet behind, removing the small
  white halo tab that appeared beyond the front diagonal on dark backgrounds in the previous mark.

`pnpm --dir apps/desktop run icons` rounds the square and writes `icon.png` and `icon.ico`.
`apps/web/public/favicon.svg` is the same mark for the browser tab.

Replacing the app icon means replacing this SVG, not editing the generator script.
