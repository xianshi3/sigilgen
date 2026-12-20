---
name: Sigilgen Logo Design
description: Design deterministic, flat geometric SVG logos and brand kits with the Sigilgen MCP tools.
---

# Sigilgen Logo Design

Use this skill whenever the user asks for a logo, brand mark, icon mark, wordmark, app icon, brand
kit or visual identity, or names a concrete object to draw (for example 狐狸/fox, 猫头鹰/owl, 咖啡/coffee).

Sigilgen is a deterministic, offline, flat-geometric SVG generator exposed through the Sigilgen MCP
server. The MCP server never calls a model or the network. You (the OpenCode model) are the design
director: you establish what the brand name means, translate that into concrete visual direction and
inspect previews/QA. The generator's algorithms synthesise fresh marks from the brand name, seed,
engine grammar, palette and typeface — never require a hand-authored asset for each logo. A
`SymbolRecipe` is optional, only when a literal custom pictogram cannot be achieved with the
algorithmic engines. Never treat a bare name as permission to draw generic initials.

## Tools

In Code Mode the tools live under `tools.sigilgen.*` (for example
`tools.sigilgen.generate_logo(...)`). Without Code Mode they are exposed as MCP tools named
`sigilgen_*<tool>`. The tool names are:

- `list_options` — read engines, palettes, fonts, icons, moods, recipes and semantic concepts before
  pinning an id or choosing a palette.
- `generate_logo` — generate 1–6 deterministic concepts for a brand name, keywords and optional brief.
  Returns SVG or a JSON summary. Check its `basis`: `neutral` means nothing in the request matched
  the brain and the result must not be presented as finished branding.
- `explore_brand` — algorithmically synthesise labelled brand-meaning directions, each with `id`,
  `title`, `meaning` and optional keywords/brief/engine/palette/font/preferences. It uses matched
  brain concepts/moods when the words reach them, honours explicit controls, and otherwise selects a
  deterministic procedural engine fallback so every direction yields generated marks without a
  pre-authored recipe. Results are QA-checked and grouped.
- `render_scene`, `render_scenes` — draw explicit flat scenes or edit a generated concept as a
  `LogoScene`.
- `measure_scene`, `lint_scene`, `critique_scene` — inspect ink bounds, contrast, centring, balance
  and geometry issues with field paths.
- `submit_concept_recipe` — optional: validate, QA-check, preview and cache a custom `SymbolRecipe`
  only when a specific literal pictogram cannot be produced by the algorithmic engines.
- `export_brand_kit` — build light/dark logos, horizontal/vertical lockups, mono marks, icon mark,
  icon tile, apple-touch source, maskable icon, safe-area guide, `tokens.css` and `brand-kit.json`.
- `import_logo` — convert a generated concept into an editable scene document.

## Workflow

1. **Understand the brand before designing (mandatory).** Never jump from a bare name to generic
   initials or a random motif.
   - Extract the brand's real meaning, name origin, industry, audience and personality from the
     user's brief. Ask concise questions when those are missing.
   - When the name is ambiguous or the user wants options, write down 2–6 grounded meaning
     hypotheses: actual dictionary/cultural meaning, name etymology, homophones and sound
     associations, or plausible positioning ideas. Label each as a hypothesis and say why it fits.
     Never present an invented motif as if it were the brand's true meaning.
   - Translate each hypothesis into algorithmic direction controls rather than searching for a
     pre-made symbol: call `list_options` to inspect engines, modes, palettes and fonts, then choose
     keywords/brief and optional `engine`, `palette`, `font`, `preferences` that express the idea
     (for example sharp → prism/symbol, flowing → waves/meridian, connection → lattice/interlock,
     quiet → minimal/editorial). The engines generate fresh geometry from the name and seed for any
     brand; no per-logo engineering is needed.
2. **Generate algorithmically.** For a multi-hypothesis exploration call `explore_brand` with one
   direction per hypothesis (`id`, `title`, `meaning`, plus keywords/brief and optional design
   controls). It runs the generator: brain concepts/moods are used when the words match, explicit
   controls are honoured, and otherwise a deterministic procedural engine fallback synthesises the
   mark; results are QA-checked and labelled. For one confirmed meaning use `generate_logo`. Treat
   `basis: neutral` on a direct `generate_logo` call (or "neutral baseline was used" in concept
   notes) as a stop signal that no meaning or visual direction reached the algorithms — clarify,
   add direction controls or use `explore_brand`; never present generic lettermarks as finished
   branding. Use `submit_concept_recipe` optionally, only when a literal pictogram is essential and
   the curated brain has no suitable symbol; validate with `save: false` first, then `save: true`,
   and use its alias as a direction keyword. Shapes are polygons, circles, ellipses and rectangles
   on a 0..100 grid painted with palette roles (`primary`, `secondary`, `accent`, `highlight`,
   `background`, `none`); keep 3–24 shapes per variant, coordinates in 0..100 and the silhouette
   centred around (50, 50), with no text, gradients, filters or external references.
3. **Validate every concept before showing it (mandatory).** Never present raw `generate_logo` or
   `explore_brand` output directly. For each concept you intend to show:
   - Render an actual preview with `import_logo` using the same brand arguments and `format: "png"`
     (or `render_scene` with `previewBackground: "both"` and `previewSizes: [32, 64, 128, 512]`) so
     you inspect the rasterised mark, not only path data.
   - Run `critique_scene`, `lint_scene` and `measure_scene` on the scene and treat errors or layout
     warnings as blocking. These checks cover bounds, contrast, centring, balance and tiny text, but
     they do **not** prove that shapes do not collide.
   - Visually inspect the preview for defects the numeric checks cannot see: a container or ring
     cutting through or touching the mark, clipped edges, stray shapes, unintended overlaps,
     unbalanced spacing, or an illegible wordmark at small sizes.
   - If any check fails, reject that concept and do not show it. Adjust the seed, `mode`,
     `variations`, palette, engine, wording or recipe, regenerate, and validate the replacement. Only
     present concepts that passed this review.
   - For custom layouts or refinements use `render_scene` plus the audit tools above. For a complete
     identity, call `export_brand_kit` and report the asset files or SVG content.
4. **Report what was made.** For each presented direction state its `id`, `title` and the `meaning`
   it tests, then summarise the final engine, palette, typeface, concept/variant, whether it matched
   a brain concept/mood or used the procedural fallback, and which validation checks passed. Mention
   whether a literal recipe was newly cached, and that identical input plus the same cache produces
   byte-identical SVG and that rendering stays offline and deterministic.

## Guardrails

- Every presented direction must have a stated meaning and deliberate visual direction. Never
  present neutral-fallback lettermarks or unexplained decorative motifs as brand strategy, and do
  not assume every logo needs a hand-authored `SymbolRecipe` — algorithmic engines come first.
- Never claim Sigilgen called an LLM or the network; model inference happens in OpenCode, not in the
  MCP server.
- Never write secrets or API keys into a recipe, scene, brand kit or cache.
- Keep designed output flat: no gradients, filters, masks, embedded images, scripts or event
  handlers. Use palette roles instead of arbitrary colours whenever possible.
- Do not modify curated brain files or commit the local recipe cache; use `submit_concept_recipe` for
  new recipes.
