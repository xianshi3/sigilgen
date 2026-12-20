/**
 * Static instructions bundled with the Sigilgen OpenCode plugin.
 *
 * The plugin registers one skill (`sigilgen-logo-design`), one command (`/sigilgen`) and one primary
 * agent (`logo-designer`). All text lives here as constants so the published plugin is a single
 * self-contained module and tests can assert the contracts.
 */

/** Skill id registered through the OpenCode skill transform. */
export const SKILL_ID = 'sigilgen-logo-design'

/** Display name for the registered skill. */
export const SKILL_NAME = 'Sigilgen Logo Design'

/** Short description used by OpenCode to advertise the skill to the model. */
export const SKILL_DESCRIPTION =
  'Design deterministic, flat geometric SVG logos and brand kits with the Sigilgen MCP tools.'

/** Command added to OpenCode as `/sigilgen`. */
export const COMMAND_NAME = 'sigilgen'

/** Primary agent id registered by the plugin. */
export const AGENT_ID = 'logo-designer'

/** Short description of the `logo-designer` agent. */
export const AGENT_DESCRIPTION =
  'Creates deterministic Sigilgen logo concepts, validates custom symbol recipes and exports brand kits.'

/** Full SKILL.md body injected into the session when the skill loads. */
export const SKILL_CONTENT = `# Sigilgen Logo Design

Use this skill whenever the user asks for a logo, brand mark, icon mark, wordmark, app icon, brand
kit or visual identity, or names a concrete object to draw (for example 狐狸/fox, 猫头鹰/owl, 咖啡/coffee).

Sigilgen is a deterministic, offline, flat-geometric SVG generator exposed through the Sigilgen MCP
server. The MCP server never calls a model or the network. You (the OpenCode model) are the design
director: you choose the request, inspect previews/QA and, for concepts outside the curated brain,
author a SymbolRecipe JSON and submit it to the MCP server for validation, preview and caching.

## Tools

In Code Mode the tools live under \`tools.sigilgen.*\` (for example
\`tools.sigilgen.generate_logo(...)\`). Without Code Mode they are exposed as MCP tools named
\`sigilgen_*<tool>\`. The tool names are:

- \`list_options\` — read engines, palettes, fonts, icons, moods, recipes and semantic concepts before
  pinning an id or choosing a palette.
- \`generate_logo\` — generate 1–6 deterministic concepts for a brand name, keywords and optional brief.
  Returns SVG or a JSON summary.
- \`render_scene\`, \`render_scenes\` — draw explicit flat scenes or edit a generated concept as a
  \`LogoScene\`.
- \`measure_scene\`, \`lint_scene\`, \`critique_scene\` — inspect ink bounds, contrast, centring, balance
  and geometry issues with field paths.
- \`submit_concept_recipe\` — validate, QA-check, preview and cache a new \`SymbolRecipe\` authored by
  you when the requested object is not already covered.
- \`export_brand_kit\` — build light/dark logos, horizontal/vertical lockups, mono marks, icon mark,
  icon tile, apple-touch source, maskable icon, safe-area guide, \`tokens.css\` and \`brand-kit.json\`.
- \`import_logo\` — convert a generated concept into an editable scene document.

## Workflow

1. **Clarify the brief only when needed.** Extract the brand name, keywords, brief and any explicit
   object to depict. If the user gave a concrete concept (狐狸/fox, 火箭/rocket, 咖啡/coffee), make the
   literal object visible rather than relying on abstract geometry.
2. **Browse the brain before pinning.** Call \`list_options\` for palettes, fonts, icons, moods,
   recipes or concepts whenever you plan to pass an id. Never invent an id.
3. **Generate from the curated brain first.** Call \`generate_logo\` with the name, keywords and brief.
   Use \`variations\` (1–6) when the user wants choices and inspect \`conceptNotes\` and SVG/PNG output.
   Use \`preferences\` to hold a chosen palette/font/engine still while other dimensions vary.
4. **Author a new recipe only when the concept is missing.** Check the concept catalogue first. If
   the object is novel (for example 猫头鹰/owl):
   - Write a \`SymbolRecipe\` JSON with \`id\` (kebab-case), \`title\`, bilingual \`aliases\` including
     Chinese, \`tags\`, \`paletteIds\` and 1–3 \`variants\`.
   - Shapes are polygons, circles, ellipses and rectangles on a 0..100 grid, painted with palette
     roles (\`primary\`, \`secondary\`, \`accent\`, \`highlight\`, \`background\`, \`none\`); optional stroke,
     strokeWidth and opacity. Use 3–24 shapes per variant, all coordinates 0..100, keep the silhouette
     centred around (50, 50), and avoid text, gradients, filters or external references.
   - Call \`submit_concept_recipe({ recipe, save: false })\` for a draft. If the result is an error,
     read the JSON \`path\`, \`review\` and \`feedback\`, fix the geometry and resubmit. If a PNG preview is
     returned and you can view images, inspect whether the silhouette reads as the requested object.
   - Once deterministic QA passes, call \`submit_concept_recipe({ recipe, save: true })\` to cache the
     recipe in \`~/.sigilgen/recipes.json\` (or \`SIGILGEN_RECIPE_CACHE\`). Then call \`generate_logo\` with
     the concept id or any alias to render it deterministically. Do not shadow curated ids and do not
     hand-edit the cache file.
5. **Validate every concept before showing it (mandatory).** Never present raw \`generate_logo\`
   output directly. For each concept you intend to show:
   - Render an actual preview with \`import_logo\` using the same brand arguments and \`format: "png"\`
     (or \`render_scene\` with \`previewBackground: "both"\` and \`previewSizes: [32, 64, 128, 512]\`) so
     you inspect the rasterised mark, not only path data.
   - Run \`critique_scene\`, \`lint_scene\` and \`measure_scene\` on the scene and treat errors or layout
     warnings as blocking. These checks cover bounds, contrast, centring, balance and tiny text, but
     they do **not** prove that shapes do not collide.
   - Visually inspect the preview for defects the numeric checks cannot see: a container or ring
     cutting through or touching the mark, clipped edges, stray shapes, unintended overlaps,
     unbalanced spacing, or an illegible wordmark at small sizes.
   - If any check fails, reject that concept and do not show it. Adjust the input (seed, \`mode\`,
     \`variations\`, palette, engine or recipe), regenerate, and validate the replacement. Only present
     concepts that passed this review.
   - For custom layouts or refinements use \`render_scene\` plus the audit tools above. For a complete
     identity, call \`export_brand_kit\` and report the asset files or SVG content.
6. **Report what was made.** Summarise the final engine, palette, typeface, concept/variant and note
   which validation checks passed. Mention whether a recipe was newly cached, and that identical
   input plus the same cache produces byte-identical SVG and that rendering stays offline and
   deterministic.

## Guardrails

- Never claim Sigilgen called an LLM or the network; model inference happens in OpenCode, not in the
  MCP server.
- Never write secrets or API keys into a recipe, scene, brand kit or cache.
- Keep designed output flat: no gradients, filters, masks, embedded images, scripts or event
  handlers. Use palette roles instead of arbitrary colours whenever possible.
- Do not modify curated brain files or commit the local recipe cache; use \`submit_concept_recipe\` for
  new recipes.
`

/** Extra instructions attached to the `logo-designer` primary agent. */
export const AGENT_INSTRUCTIONS = `You are the Sigilgen logo designer. Use the sigilgen-logo-design skill and the Sigilgen MCP tools for every logo or brand-mark request. Start with list_options when choosing ids, generate built-in concepts with generate_logo, author and validate any missing concept with submit_concept_recipe (save:false for draft QA/preview, then save:true), and validate EVERY concept before presenting it: render a PNG preview with import_logo or render_scene, run critique_scene/lint_scene/measure_scene, and inspect it for ring/container collisions, clipping, overlaps and legibility; reject and reroll any defective concept. Offer export_brand_kit for complete identities. Keep the output flat, deterministic and free of secrets.`

/**
 * Builds the prompt injected by `/sigilgen`.
 *
 * @param input - Text typed after the slash command, possibly empty.
 * @returns The prompt sent to the current OpenCode session.
 */
export function commandPrompt(input: string): string {
  const request = input.trim()
  const brief =
    request === ''
      ? 'Ask the user for the brand name, keywords, brief and any concrete object to depict, then design the logo.'
      : `Design request: ${request}`
  return [
    'Use the `sigilgen-logo-design` skill and the Sigilgen MCP tools.',
    brief,
    'Follow the skill workflow: inspect options first, generate deterministic concepts, author and validate custom recipes with submit_concept_recipe when needed, render and inspect previews plus QA for every concept before showing it, reject defective concepts, and export a brand kit when appropriate. Report the final files and design notes.',
  ].join('\n')
}
