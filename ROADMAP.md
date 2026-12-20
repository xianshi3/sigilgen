# Sigilgen Roadmap

Sigilgen is built around a small set of promises: **deterministic output**, **flat SVG only**,
**zero runtime dependencies**, **offline operation** and **inspectable design decisions**. The
roadmap below only includes work that keeps those promises intact.

- [v1.2 — Studio polish](https://github.com/xianshi3/sigilgen/milestone/1)
- [v1.3 — Distribution & ecosystem](https://github.com/xianshi3/sigilgen/milestone/2)
- [Good first issues](https://github.com/xianshi3/sigilgen/labels/good%20first%20issue)
- [All open issues](https://github.com/xianshi3/sigilgen/issues)

## Now · v1.2 — Studio polish

The generator core is complete; this milestone makes the Studio and desktop client as thorough as
the library.

- [ ] **Studio: per-direction design overrides** — [#8](https://github.com/xianshi3/sigilgen/issues/8)
      Let each brand direction carry its own engine, palette, font or icon while other directions keep
      the shared workspace defaults.
- [ ] **Studio: import and export the local recipe cache** —
      [#9](https://github.com/xianshi3/sigilgen/issues/9) Load validated MCP-authored recipes from the
      local cache into the Studio's generator, directions and brand kit, with explicit validation
      feedback.

## Next · v1.3 — Distribution & ecosystem

Make installation and integration as simple as the generation contract.

- [ ] **Distribution: publish packages to npm with provenance** —
      [#10](https://github.com/xianshi3/sigilgen/issues/10) Publish `sigilgen`, `@sigilgen/mcp` and
      `@sigilgen/opencode-plugin` from a reproducible release workflow and verify installs from packed
      tarballs.
- [ ] **CI: add an OpenCode plugin gate** — run `pnpm --dir apps/opencode-plugin run check` in CI
      alongside the library, Studio, MCP and desktop gates.
- [ ] **Desktop: native recent documents and export menu** — connect the File menu to OS recent
      documents and the existing SVG/PNG exports.

## Later · Exploring

These are directions we want to explore once the milestones above are stable. They are not yet
scheduled; open an issue to discuss one before starting work.

- Custom icon and font import that still compiles to flat SVG data (no runtime font parsing).
- Optional brand-board export for presenting a direction set beside its QA report.
- More generated documentation examples and community showcases built from `generateLogo` outputs.
- A small compatibility matrix for the Studio, desktop client and MCP server across Node versions.

## Good first issues

These issues are scoped for a first contribution and include the files, acceptance criteria and
constraints in the issue body:

| Issue                                               | Area    | Summary                                          |
| --------------------------------------------------- | ------- | ------------------------------------------------ |
| [#4](https://github.com/xianshi3/sigilgen/issues/4) | Docs    | Add a Simplified Chinese quick-start guide       |
| [#5](https://github.com/xianshi3/sigilgen/issues/5) | Studio  | Show measured ink bounds in the Draw check panel |
| [#6](https://github.com/xianshi3/sigilgen/issues/6) | CLI     | Add `--list-engines` for discoverability         |
| [#7](https://github.com/xianshi3/sigilgen/issues/7) | Desktop | Add File → New Scene to the native menu          |

Browse the [good first issue label](https://github.com/xianshi3/sigilgen/labels/good%20first%20issue)
for the live list. New contributors should read [CONTRIBUTING.md](CONTRIBUTING.md) and
[AGENTS.md](AGENTS.md) first; every change must keep output deterministic and the flat-SVG contract
intact.

## Suggesting a roadmap item

Open a feature request using the repository template. Describe the problem first, name the area of
the pipeline it touches, and include a concrete example input. We prioritise work that strengthens
the guarantees above or removes a sharp edge in an existing client.
