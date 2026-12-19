# 005 — Optional AI concept synthesis

- **Status:** implemented (MVP)
- **Date:** 2026-12-19

## 1. Why this layer exists

The curated brain and bilingual concept index cover the common cases deterministically, but a brand
may still ask for an object that is not in the 76 built-in concepts (`owl`, `snow leopard`, a named
mascot or a bespoke product shape). The optional synthesis pipeline lets an operator use an
OpenAI-compatible LLM (optionally watched by a vision model) to author new flat geometry once, then
store the accepted result as an ordinary `SymbolRecipe` in a local cache.

The runtime contract is unchanged:

- **No model or network in the generator.** `src/generate.ts`, the engines and the brain renderer
  never import a network client and never call a model. The root package still has zero runtime
  dependencies.
- **Deterministic after acceptance.** A recipe accepted once becomes data. The same request plus the
  same cache produces byte-identical SVG on every render afterwards.
- **Validated before it can enter the cache.** Candidate output is untrusted JSON: it is parsed,
  field-validated with field paths, rendered into a `LogoScene`, and checked with the same
  `critiqueScene`/`lintScene`/`measureScene` tooling used by the scene editor. Only accepted recipes
  are written.
- **Optional, not required.** Missing environment variables produce an actionable error from
  `synthesize_concept`; every other tool and the whole generator keep working offline.

## 2. Pipeline

```text
synthesize_concept(input)
  → prompt (system schema + concept request)
  → OpenAI-compatible /chat/completions (SIGILGEN_AI_MODEL)
  → parseRecipeCandidateResponse()        strip fences/prose, JSON.parse
  → normaliseRecipeCandidate()            validate ids, roles, shapes, bounds, palettes
  → reviewRecipeCandidate()               recipe variant → 512 scene → critiqueScene()
  → optional rasterise(preview) + vision review (SIGILGEN_AI_VISION_MODEL)
  → retry with concrete feedback (max 3 attempts)
  → writeRecipeCache()                    ~/.sigilgen/recipes.json (or SIGILGEN_RECIPE_CACHE)
  → generateLogo / generateLogos(extraRecipes: cache) draws the recipe deterministically
```

The pure half lives in `src/synthesis.ts` and is exported from `sigilgen`. The network/cache client
lives in `apps/mcp/src/ai-synthesis.ts`; the CLI only reads the cache file and never calls a model.
The optional `sharp` dependency is used solely to rasterise the preview for visual review and the
returned PNG preview; if it is missing the visual review is skipped with a warning.

## 3. Candidate schema and validation

A model returns one JSON object:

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
- caller-supplied defaults for `id`, `title`, `aliases`, `tags` and `paletteIds` when the model omits
  identity fields, with aliases deduplicated.

Every failure throws `SynthesisError` with a field `path` (for example
`variants[0].shapes[0].points[2][0]`) so the synthesis loop can return concrete feedback to the
model on the next attempt.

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
(0..100) but do not by themselves reject a shape that is otherwise placed correctly. The feedback
list contains concrete instructions (for example the shift needed to centre the ink), which is fed
back to the model for up to three attempts.

## 5. Optional visual review

When `visualReview: true` and `SIGILGEN_AI_VISION_MODEL` is set, the accepted deterministic candidate
is rendered to an SVG preview, rasterised to PNG, and sent to the vision model with a strict JSON
question (`{ pass, score, issues }`). A pass records `visualReview` with the model name; a reject
feeds the issues back to the recipe model for another attempt. If the vision call fails or `sharp` is
unavailable, the warning is returned and the deterministic gate remains the acceptance authority.
The API key is only sent in the `Authorization` header and is never written to the cache or logs.

## 6. Cache format and use

Default path: `~/.sigilgen/recipes.json`; override with `SIGILGEN_RECIPE_CACHE`.

```json
{
  "version": 1,
  "recipes": [/* SymbolRecipe objects */]
}
```

- `normaliseRecipeLibrary(input)` validates the whole file on read (version, bounded recipe count,
  duplicate ids, every recipe field) and the CLI/MCP report a corrupt cache by path.
- Curated brain ids remain reserved; `overwrite: true` can replace a cached recipe with the same id.
- MCP `generate_logo`, `import_logo`, `export_brand_kit` load the cache and pass it as
  `extraRecipes` to the generator; the CLI loads the same cache for `generate`/`--brand-kit`.
  `list_options` kinds `recipes` and `concepts` and their resources include cached entries.
- `extraRecipes` is validated again by `normaliseConfig`, cloned, and participates in the same
  matching/palette/engine path as built-in recipes (`findConceptCue(words, extraRecipes)`). There is
  no second rendering path: cached recipes draw through the normal `recipe` engine.

## 7. Environment variables

| Variable                   | Required            | Meaning                                                                  |
| -------------------------- | ------------------- | ------------------------------------------------------------------------ |
| `SIGILGEN_AI_MODEL`        | yes for synthesis   | Chat model name sent to the endpoint.                                    |
| `SIGILGEN_AI_API_KEY`      | non-local endpoints | Bearer token; optional for localhost/127.0.0.1 endpoints such as Ollama. |
| `SIGILGEN_AI_BASE_URL`     | no                  | OpenAI-compatible base URL; defaults to `https://api.openai.com/v1`.     |
| `SIGILGEN_AI_VISION_MODEL` | no                  | Vision-capable model used when `visualReview` is requested.              |
| `SIGILGEN_RECIPE_CACHE`    | no                  | Cache file path; defaults to `~/.sigilgen/recipes.json`.                 |

The complete MCP tool contract and examples live in `apps/mcp/README.md`.

## 8. Limitations and next steps

- Synthesis runs only when the MCP tool is called; it is not part of `generate_logo` or the browser
  Studio's automatic path yet. Studio/Desktop can consume the same cache through `extraRecipes` in
  a later stage.
- The generated mark is still constrained to flat recipe shapes; it is a geometric logo toolkit, not
  a raster illustration model.
- Results depend on the configured model, but caching makes accepted output reproducible and
  reviewable. Removing an entry from the cache restores the built-in behaviour.
