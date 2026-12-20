# Sigilgen Desktop 0.1.1

The second release of the desktop client, bringing the latest Studio features, the refined brand mark
and native file workflows to Windows, macOS and Linux.

## Download

| Platform              | Asset                                                                           |
| --------------------- | ------------------------------------------------------------------------------- |
| Windows x64           | `Sigilgen-0.1.1-setup-x64.exe` (installer) or `Sigilgen-0.1.1-portable-x64.exe` |
| macOS (Apple silicon) | `Sigilgen-0.1.1-mac-arm64.dmg` or `Sigilgen-0.1.1-mac-arm64.zip`                |
| macOS (Intel)         | `Sigilgen-0.1.1-mac-x64.dmg` or `Sigilgen-0.1.1-mac-x64.zip`                    |
| Linux x64             | `Sigilgen-0.1.1-linux-x86_64.AppImage` or `Sigilgen-0.1.1-linux-amd64.deb`      |

`SHA256SUMS.txt` carries the checksums for every asset.

## Highlights

- **Brand directions in the Studio.** Draft meaning or positioning hypotheses, explore labelled
  algorithmic concepts, and inspect each concept's basis and deterministic QA.
- **Native Open Scene.** File → Open Scene… (`Cmd/Ctrl+O`) opens a validated `.scene.json` through
  the native dialog, switches to Draw and updates the recent list.
- **Refined stacked-sheet brand mark.** Three chamfered sheets with balanced seams and a clean
  dark-mode outline, used for the app icon, browser favicon and desktop strip.
- **A clearer Studio.** Updated inspector with basis/QA, direction exploration, refreshed light
  exports (PNG, WebP, ICO, icon set), brand-kit download and Draw workspace tools.
- **Sharper alignment everywhere.** Recipe lockups, symbols, glyphs and monogram initials are fitted
  to measured ink, so marks and wordmarks share one axis and containers never clip their type.
- **One interface.** The renderer is the studio source in `apps/web`; the shell adds native window
  controls, a localized menu, the native save/open dialogs, clipboard integration and window memory.

## Install notes

These builds are **unsigned**.

- **Windows:** SmartScreen may say "Windows protected your PC". Choose **More info → Run anyway**.
  The portable EXE needs no installation.
- **macOS:** Gatekeeper blocks unsigned apps. Control-click the app → **Open**, or allow it under
  **System Settings → Privacy & Security**.
- **Linux:** `chmod +x Sigilgen-0.1.1-linux-x86_64.AppImage` then run it. The DEB installs with the
  system package manager.

## Verification

- Library: 38 test files / 816 tests pass; determinism manifest matches across platforms.
- Studio: 27 test files / 297 tests pass; production bundle builds.
- Desktop: 4 test files / 33 tests pass; the Windows package is built and launched locally.
- `desktop.yml` packages Windows, macOS (x64 + arm64) and Linux (AppImage + DEB) from the release tag.

## Known limitations

- No auto-update channel yet; download a newer release manually.
- macOS is built for x64 and arm64; Windows and Linux are x64 in this release.
- Windows and macOS signing/notarization are not configured.
