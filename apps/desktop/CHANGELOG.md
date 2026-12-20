# Changelog

All notable changes to the Sigilgen desktop client are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **New Scene menu action.** File → New Scene (`Cmd/Ctrl+N`) switches to the Draw workspace and
  creates a blank scene using the current palette, matching the panel's New button.

## [0.1.1] — 2026-12-20

### Added

- **Native Open Scene.** File → Open Scene… (`Cmd/Ctrl+O`) opens a `.scene.json` through a native
  Open dialog, size- and shape-checked in the main process before crossing IPC, switches the studio to
  the Draw workspace and adds the document to the recent list. The File section's Open button uses
  the same validated bridge in the shell and keeps the browser file picker in a browser. A refused
  file lands as an error in the Draw workspace's File section.

### Changed

- **A new application mark, with a transparent tile.** The orange single-letter tile is replaced by
  three chamfered sheets stepped up and to the left — one drawing, stacked into a fan of versions,
  which is what the app does. The front sheet takes the two long 45° facets; every layer is separated
  by a white seam. The mark is drawn through the MCP server's `render_scene` tool with a null
  background, so the tile no longer paints the black square that showed on the desktop, and the outer
  edge is widened to stay legible on a dark wallpaper without showing on a pale page. A second MCP
  pass enlarged the ink to 83.6% of the canvas, balanced 24-unit seams with a 36-unit halo and aligned
  the front sheet's long bottom-right facet with the sheet behind so the dark outline has no protruding
  tab, so the dark outline has no protruding tab; the desktop strip uses the same stacked silhouette.
  The exact source SVG and scene are in `build/icon-source.svg` and `build/icon-source.md`; the
  browser favicon uses the same artwork. Adds the matching set of refreshed README screenshots.

- **The Draw workspace.** The shell inherits the studio's scene editor, including import of the
  generated concept, shapes, text, pictograms, layers, the scene inspector, SVG/scene-JSON export and
  the scene-aware undo stack. The native Save item writes the scene SVG when Draw is active.

### Fixed

- **Launching with an old part-edit array no longer shows a white window.** The studio now repairs the
  null holes left by the sparse array before rendering; see the root changelog.

## [0.1.0] — 2026-11-05

First release of the desktop client.

### Added

- **A native shell around the studio.** `apps/desktop` builds the same React source as the browser app,
  so there is one interface, one set of tests and no copy to keep in step.
- **Native window chrome.** Windows keeps its caption buttons through `titleBarStyle: hidden` and
  `titleBarOverlay`, preserving Snap Layouts and double-click-to-maximize. macOS keeps its traffic
  lights. Linux keeps its ordinary window frame. The page paints only the 38px drag strip behind them.
- **Window geometry that survives a restart.** Bounds, position and the maximized flag are written on
  close; a window saved on a disconnected monitor is recentred and one smaller than the studio's
  minimum is clamped.
- **Native integration.** A menu localized from the OS locale, a real Save dialog for the edited SVG,
  Electron's clipboard, http(s)-only external links, a single-instance lock and full-screen support
  (F11 or the menu; the strip hides while full screen).
- **A narrow, validated bridge.** `window.sigilgenDesktop` exposes six named members. Main-process
  handlers check the sender, the file name, the SVG size and the contents. The renderer never sees
  `ipcRenderer`, Node or a filesystem path.
- **Packaging for three platforms.** NSIS and portable on Windows, DMG and ZIP on macOS (x64 and
  arm64), AppImage and DEB on Linux, with an icon drawn by Sigilgen itself.

### Fixed

- **The side margins are the same width.** A root-level `scrollbar-gutter` reserved ~10px on the right
  of the window even when nothing scrolled, and the 288/300 panel widths pushed the stage 6px left of
  the window's centre. The gutter now lives on the panel scrollers and both panels are 300px wide.

### Known limitations

- Builds are unsigned. Windows shows SmartScreen; macOS needs the usual unsigned-app confirmation;
  Linux AppImage needs `chmod +x`.
- macOS is built for both x64 and arm64; Windows and Linux are x64 in this release.
- The client has no auto-update channel yet.
