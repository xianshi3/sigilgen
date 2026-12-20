# 005 — MCP-native concept synthesis and recipe cache

- **Status:** implemented (MVP)
- **Date:** 2026-12-19

## 1. Why this layer exists

The curated brain and bilingual concept index cover the common cases deterministically, but a brand
may still ask for an object that is not among the 76 built-in concepts (`owl`, `snow leopard`, a named
mascot or a bespoke product shape). The optional synthesis workflow lets the **MCP client's own model**
author a new flat-geometry `SymbolRecipe`, while the Sigilgen MCP server stays offline and validates,
previews and caches it.

The key architectural split is deliberate:

- **The MCP client owns model calls.** Claude Desktop, Cursor, VS Code and other MCP hosts already
  have an LLM/VLM. Sigilgen does not need an API key, an HTTP model client or a second model
  configuration. The client model authors the recipe JSON and can inspect the PNG preview returned by
  the server if its host model is multimodal.
- **The MCP server owns deterministic checks and storage.** `submit_concept_recipe` validates the
  candidate, runs scene QA, renders previews and writes the local cache. It never calls a model or the
  network.
- **The generator owns deterministic rendering.** Accepted recipes are ordinary `SymbolRecipe` data.
  The same request plus the same cache produces byte-identical SVG forever afterwards, offline.

## 2. Workflow

```text
MCP client model
  → authors a SymbolRecipe JSON for concept "owl"
  → submit_concept_recipe { recipe, save: false }
      → normaliseRecipeCandidate()       validate ids, roles, shapes, bounds, palettes
      → reviewRecipeCandidate()          recipe variant → 512 scene → critiqueScene()
      → renderRecipePreviewSvg() + PNG   preview image returned to the client model
  → client model inspects QA feedback and preview image, revises JSON if needed
      → submit_concept_recipe { recipe, save: true }
      → writeRecipeCache()               ~/.sigilgen/recipes.json (or SIGILGEN_RECIPE_CACHE)
  → generate_logo / CLI load cache as extraRecipes and draw the recipe deterministically
```

The pure half lives in `src/synthesis.ts` and is exported from `sigilgen`; the tool adapter lives in
`apps/mcp/src/server.ts` and the cache read/write helpers in `apps/mcp/src/recipe-cache.ts`. The CLI
only reads the cache file. The optional `sharp` dependency is used solely to attach a PNG preview for
the client model's vision; when it is absent the SVG preview and deterministic QA still work.

## 3. Candidate schema and validation

`submit_concept_recipe` takes a `recipe` object:

```json
{
  "id": "owl",
  "title": "Owl",
  "aliases": ["owl", "owls", "猫头鹰"],
  "tags": ["animal", "bird"],
  "paletteIds": ["ink-monolith", "graphite-signal"],
  "variants": [
    {
      "id": "owl-head",
      "title": "Owl head",
      "shapes": [
        { "type": "ellipse", "cx": 50, "cy": 50, "rx": 26, "ry": 30, "fill": "primary" },
        { "type": "circle", "cx": 38, "cy": 46, "r": 9, "fill": "accent" },
        {
          "type": "polygon",
          "points": [
            [50, 54],
            [45, 60],
            [55, 60]
          ],
          "fill": "highlight"
        }
      ]
    }
  ]
}
```

Shapes stay inside the existing recipe grammar: polygons, circles, ellipses and rectangles on a
0..100 grid, painted with palette roles (`primary`, `secondary`, `accent`, `highlight`,
`background`, `none`) and optional stroke width/opacity. No gradients, filters, text, images or
external references exist in the grammar.

`normaliseRecipeCandidate(input, defaults)` enforces:

- kebab-case recipe and variant ids, at most 6 variants and 64 shapes per variant;
- finite coordinates in `0..100`, positive bounded radii/widths, 3..128 points per polygon;
- known palette ids, valid colour roles, opacity `0..1`, stroke width `0..20`;
- caller-supplied defaults for `id`, `title`, `aliases`, `tags` and `paletteIds` when omitted, with
  aliases deduplicated.

Every failure throws `SynthesisError` with a field `path` (for example
`variants[0].shapes[0].points[2][0]`), which the tool returns as `{ ok: false, stage: "validation",
path, feedback }` so the client model can correct it.

## 4. Deterministic QA gate

`reviewRecipeCandidate(recipe)` converts each variant into a 512×512 scene through
`recipeVariantScene(recipe, variantId, paletteId)` on the recipe's first palette and calls
`critiqueScene`. A variant passes (`ok: true`) when:

- it has at least 3 shapes;
- there are no lint errors and none of `outside-canvas`, `ink-outside-canvas`, `degenerate-element`
  or `empty-scene`;
- ink coverage is between 10% and 90% of the canvas;
- the ink centre is within 4.5% of the canvas centre on both axes.

Lint warnings such as a low-contrast accent are kept in the report and lower the deterministic score
(0..100) but do not by themselves reject a shape that is otherwise placed correctly. Failed QA
returns `{ ok: false, stage: "qa", review, feedback }` (with concrete instructions such as the shift
needed to centre the ink) and does not write the cache.

These numeric checks enforce bounds, contrast, coverage and centring; they do not prove that two
shapes never collide (for example, a ring cutting through the mark). That is why the OpenCode
skill, agent and `/sigilgen` command require a rendered preview plus visual inspection of every
concept before it is shown to a user, and why the generator's own hybrid lockups are checked for
clearance across every concept and recipe variant in `tests/recipe-hybrid.test.ts`.

## 5. Draft preview and visual review by the client model

`submit_concept_recipe` supports `save: false` for a draft pass. On a passing draft it returns:

1. a JSON summary (`ok: true, saved: false, cachePath, recipe, review`),
2. the preview SVG as text,
3. a 512px PNG image block when `sharp` is available.

A multimodal MCP host model can therefore inspect the preview itself and decide whether the mark
really reads as the requested concept, then revise the recipe and resubmit with `save: true`. No
vision API endpoint or key is configured in Sigilgen; the host model is the reviewer.

## 6. Cache format and use

Default path: `~/.sigilgen/recipes.json`; override with `SIGILGEN_RECIPE_CACHE`. This is the only
environment variable involved; there are no model or provider variables.

```json
{
  "version": 1,
  "recipes": [/* SymbolRecipe objects */]
}
```

- `normaliseRecipeLibrary(input)` validates the whole file on read (version, bounded recipe count,
  duplicate ids, every recipe field) and the CLI/MCP report a corrupt cache by path.
- Curated brain ids remain reserved; `overwrite: true` replaces a cached recipe with the same id.
- MCP `generate_logo`, `import_logo`, `export_brand_kit` load the cache and pass it as
  `extraRecipes` to the generator; the CLI loads the same cache for `generate`/`--brand-kit`.
  `list_options` kinds `recipes` and `concepts` and their resources include cached entries.
- `extraRecipes` is validated again by `normaliseConfig`, cloned, and participates in the same
  matching/palette/engine path as built-in recipes (`findConceptCue(words, extraRecipes)`). There is
  no second rendering path: cached recipes draw through the normal `recipe` engine.

## 7. Environment variables

| Variable                | Required | Meaning                                                  |
| ----------------------- | -------- | -------------------------------------------------------- |
| `SIGILGEN_RECIPE_CACHE` | no       | Cache file path; defaults to `~/.sigilgen/recipes.json`. |

There are no API keys or provider settings in Sigilgen: model inference belongs to the MCP host that
the user already runs.

## 8. Client packaging

`apps/opencode-plugin` is the official OpenCode V2 server plugin around this pipeline. On setup it
registers the `sigilgen-logo-design` skill (the same workflow as
`integrations/opencode/skills/sigilgen-logo-design/SKILL.md`), the `/sigilgen` command, the
`logo-designer` primary agent and the local `sigilgen` MCP server (unless already configured or
disabled through plugin option `mcp: false`). It resolves the server from its `@sigilgen/mcp`
dependency or from `mcpCommand`, performs no network/model calls, and disposes all registrations on
unload. The copyable skill and manual MCP-only `opencode.jsonc` templates live in
`integrations/opencode/`.

## 9. Limitations and next steps

- Synthesis is driven by the MCP client model calling `submit_concept_recipe`; the browser Studio's
  automatic generation still uses only the curated brain and, in a later stage, can load the same
  cache through `extraRecipes`.
- The generated mark is constrained to flat recipe shapes; this is a geometric logo toolkit, not a
  raster illustration model.
- Results depend on the client model, but caching makes accepted output reproducible and reviewable.
  Removing an entry from the cache restores the built-in behaviour.
