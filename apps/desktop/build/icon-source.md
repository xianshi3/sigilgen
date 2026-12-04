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
        "name": "Seal",
        "points": [
          [512, 112],
          [858.4, 312],
          [858.4, 712],
          [512, 912],
          [165.6, 712],
          [165.6, 312]
        ],
        "fill": "#000000",
        "stroke": "#ffffff",
        "strokeWidth": 26
      },
      {
        "type": "star",
        "name": "Spark",
        "cx": 512,
        "cy": 512,
        "outer": 215,
        "inner": 72,
        "points": 4,
        "fill": "#ffffff"
      }
    ]
  },
  "format": "svg"
}
```

A hexagon — the geometric form the studio already uses — with a four-point spark cut out of it. No
type, two colours, one silhouette: black ink on a pale page, a white edge and spark on a dark one.
`background: null` is what makes the tile transparent; the previous mark painted a black square behind
the seal, which is what showed as a black block on the desktop.

The hexagon carries a white hairline edge as well as its black fill. Most desktop wallpapers are dark,
and this one is deliberately near-black under the icon column (measured luminance 39/255), so a mark
that relied on black alone would vanish there and leave a floating star. The edge is invisible against
a pale page and turns the silhouette back on over a dark one — the same two colours, read on either
surface. The spark is large enough to survive a 16 px icon, which the four-size ICO is checked at.

`pnpm --dir apps/desktop run icons` rounds the square and writes `icon.png` and `icon.ico`.
`apps/web/public/favicon.svg` is the same mark for the browser tab.

Replacing the app icon means replacing this SVG, not editing the generator script.
