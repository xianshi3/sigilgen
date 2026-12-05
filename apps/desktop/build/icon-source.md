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
          [268.26, 130],
          [639.74, 130],
          [778, 268.26],
          [778, 639.74],
          [639.74, 778],
          [268.26, 778],
          [130, 639.74],
          [130, 268.26]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 2 halo",
        "points": [
          [326.26, 188],
          [697.74, 188],
          [836, 326.26],
          [836, 697.74],
          [697.74, 836],
          [326.26, 836],
          [188, 697.74],
          [188, 326.26]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 3 halo",
        "points": [
          [490.26, 246],
          [755.74, 246],
          [894, 384.26],
          [894, 621.74],
          [621.74, 894],
          [384.26, 894],
          [246, 755.74],
          [246, 490.26]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 1 edge",
        "points": [
          [274.89, 146],
          [633.11, 146],
          [762, 274.89],
          [762, 633.11],
          [633.11, 762],
          [274.89, 762],
          [146, 633.11],
          [146, 274.89]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 1",
        "points": [
          [284, 168],
          [624, 168],
          [740, 284],
          [740, 624],
          [624, 740],
          [284, 740],
          [168, 624],
          [168, 284]
        ],
        "fill": "#000000"
      },
      {
        "type": "polygon",
        "name": "Sheet 2 edge",
        "points": [
          [332.89, 204],
          [691.11, 204],
          [820, 332.89],
          [820, 691.11],
          [691.11, 820],
          [332.89, 820],
          [204, 691.11],
          [204, 332.89]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 2",
        "points": [
          [342, 226],
          [682, 226],
          [798, 342],
          [798, 682],
          [682, 798],
          [342, 798],
          [226, 682],
          [226, 342]
        ],
        "fill": "#000000"
      },
      {
        "type": "polygon",
        "name": "Sheet 3 edge",
        "points": [
          [496.89, 262],
          [749.11, 262],
          [878, 390.89],
          [878, 615.11],
          [615.11, 878],
          [390.89, 878],
          [262, 749.11],
          [262, 496.89]
        ],
        "fill": "#ffffff"
      },
      {
        "type": "polygon",
        "name": "Sheet 3",
        "points": [
          [506, 284],
          [740, 284],
          [856, 400],
          [856, 606],
          [606, 856],
          [400, 856],
          [284, 740],
          [284, 506]
        ],
        "fill": "#000000"
      }
    ]
  },
  "format": "svg"
}
```

Three chamfered sheets, stepped 58 units up and left: one drawing, stacked into a fan of versions.
Only the front sheet carries the two long 45° facets — a deep cut at the top left and a longer one at
the bottom right — so the plate reads as cut rather than as a rounded square, and the sheets behind it
stay whole where the facets open. That asymmetry is the mark: an octagon with two equal cuts is just a
softer hexagon, which is what it was before.

Every sheet is drawn twice, a white copy inflated by 22 units under the black one. That composite
replaces a stroke because the scene renderer always joins strokes with a round join (`src/scene.ts`),
which would blunt every facet in the mark; a polygon offset with mitered corners keeps them sharp. The
white shows as the seam between stacked sheets and disappears against a pale page. `background: null`
is what makes the tile transparent — an earlier mark painted a black square behind the artwork, which
is what showed as a black block on the desktop.

The three `halo` polygons come first and are the same sheets inflated by 38 units, all white. They are
invisible on a pale page and paint the mark's outer contour where the desktop is dark, so the icon
keeps a 38-unit edge there while its inner seams stay at 22. Without them a dark wallpaper leaves only
hairlines and the mark reads as a smudge below 32 px.

The artwork is centred on its measured ink, not on the front sheet: the two sheets behind pull the
bounding box up and left, and the whole mark is nudged 58 units back so that the ink, not the drawing
origin, sits in the middle of the square.

`pnpm --dir apps/desktop run icons` rounds the square and writes `icon.png` and `icon.ico`.
`apps/web/public/favicon.svg` is the same mark for the browser tab.

Replacing the app icon means replacing this SVG, not editing the generator script.
