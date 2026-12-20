/**
 * Sigilgen — deterministic, flat geometric SVG logos from a brand name and a few keywords.
 *
 * ```ts
 * import { generateLogo } from 'sigilgen'
 *
 * const logo = generateLogo({ name: 'Acme', keywords: 'tech, minimal' })
 * console.log(logo.svg)
 * console.log(logo.conceptNotes)
 * ```
 *
 * The same input always produces byte-identical output. Nothing here calls a model or the network:
 * every design decision comes from the curated JSON brain in `src/brain/`.
 *
 * @packageDocumentation
 */

export { generateLogo, generateLogos, normaliseConfig } from './generate'

export { DIRECTION_FALLBACK_ENGINES, generateBrandDirections } from './directions'
export type {
  BrandDirection,
  BrandDirectionResult,
  BrandDirectionsInput,
  DirectionLogoQa,
} from './directions'

export {
  SceneError,
  SCENE_COLOUR_ROLES,
  SCENE_DEFAULT_SIZE,
  SCENE_MAX_ELEMENTS,
  SCENE_MAX_PATH,
  SCENE_MAX_POINTS,
  SCENE_MAX_SIZE,
  SCENE_MAX_TEXT,
  SCENE_MIN_SIZE,
  critiqueScene,
  duplicateSceneElement,
  lintScene,
  measureScene,
  normaliseScene,
  renderScene,
  resolveSceneColour,
  sceneElementBounds,
  sceneElementInkBounds,
  sceneElementToSvg,
  sceneElementTransform,
  sceneElementWorldBounds,
  sceneFromLogo,
  sceneToSvgElements,
} from './scene'
export type {
  LogoScene,
  LogoSceneSpec,
  SceneArc,
  SceneBoolean,
  SceneBooleanShape,
  SceneBounds,
  SceneCircle,
  SceneColour,
  SceneColourRole,
  SceneCritique,
  SceneDots,
  SceneElement,
  SceneElementBase,
  SceneElementMeasure,
  SceneElementSpec,
  SceneEllipse,
  SceneGrid,
  SceneGroup,
  SceneIcon,
  SceneLine,
  SceneLintIssue,
  SceneLintReport,
  SceneLintSeverity,
  SceneMeasure,
  ScenePath,
  ScenePolygon,
  ScenePolyline,
  SceneRect,
  SceneRenderOptions,
  SceneRing,
  SceneSector,
  SceneStar,
  SceneText,
  SceneTextMeasure,
} from './scene'

export { SCENE_ELEMENT_TYPES, SCENE_GUIDE, SCENE_JSON_SCHEMA } from './scene-schema'
export type { JsonSchemaNode } from './scene-schema'

export { brandKitTokenMap, buildBrandKit } from './brand-kit'
export type {
  BrandKit,
  BrandKitAsset,
  BrandKitAssetKind,
  BrandKitColour,
  BrandKitInput,
  BrandKitSafeArea,
} from './brand-kit'

export { SeedResolver, seeded } from './seed-resolver'

export { MoodResolver, extractWords, moodResolver, scoreMood } from './mood-resolver'

export { ENGINES, engineWeights, explainRoute, route } from './engine-router'

export { serialiseDocument, group } from './serializer'
export type { SerialiseOptions, SerialiseViewBox } from './serializer'

export {
  APPLE_TOUCH_SIZE,
  FAVICON_SIZES,
  MASKABLE_SIZE,
  RasterSupportError,
  contactSheet,
  encodeIco,
  hasRasterSupport,
  rasterise,
  rasteriseBrandKit,
  rasteriseIco,
  rasterisePreviewSheet,
  rasteriseSizeSheet,
  rasteriseSizes,
  rasteriseWebp,
} from './rasterize'
export type {
  BrandKitRasterFile,
  BrandKitRasterOptions,
  ContactSheetItem,
  ContactSheetOptions,
  ContactSheetResult,
  IcoResult,
  RasterFormat,
  RasterResult,
  RasterSizeResult,
  RasteriseOptions,
  SizeSheetOptions,
} from './rasterize'

export {
  BRAIN,
  CJK_FONT_IDS,
  CJK_FONT_INFO,
  CONCEPTS,
  FONTS,
  ICON_CONCEPTS,
  ICONS,
  MOODS,
  PALETTES,
  RECIPES,
  COLOR_NAMES,
  allFonts,
  fallbackMood,
  findCjkFont,
  findConcept,
  findFont,
  findIcon,
  findPalette,
  findRecipe,
  isCjkFontId,
  isIdLike,
  isKnownFontId,
  loadCjkFont,
  loadCjkFonts,
  normaliseColour,
} from './brain/index'

export { conceptFromRecipe, findConceptCue, searchConcepts } from './concepts'
export type { ConceptCue } from './concepts'
export {
  SynthesisError,
  normaliseRecipeCandidate,
  normaliseRecipeLibrary,
  parseRecipeCandidateResponse,
  recipeVariantScene,
  renderRecipePreviewSvg,
  reviewRecipeCandidate,
} from './synthesis'
export type {
  RecipeCandidateDefaults,
  RecipeReview,
  RecipeSearchDefaults,
  RecipeVariantReview,
} from './synthesis'
export { drawRecipeVariant, findRecipeCue, pickRecipeVariant } from './recipes'
export type { RecipeCue, RecipeDrawOptions } from './recipes'
export { RECIPE_MODES } from './engines/recipe'
export { sha256, toHex } from './sha256'
export { fmt, round, clamp } from './format'
export { parsePath, transformPath, isSafePathData, arcPath } from './path'
export { booleanPolygons, orientPolygon, polygonArea, polygonsPath } from './boolean'
export type { BooleanOperation, Polygon } from './boolean'
export { cutRectPath, dotsPath, gridPath, openArcPath, polylinePath, sectorPath } from './geometry'
export {
  hasCjk,
  isSupportedCjk,
  letterAdvance,
  measureText,
  measureTextInk,
  mergeFonts,
  normaliseBrandLetters,
  normaliseLetters,
  normaliseText,
  pairKerning,
  placeTextInk,
  runAdvance,
  textInk,
  textPath,
} from './text'
export type {
  MeasureTextOptions,
  PlacedText,
  TextInk,
  TextInkMetrics,
  TextMetrics,
  TextPlacement,
} from './text'
export {
  fitText,
  capHeightForWidth,
  fitGlyphRun,
  naturalWidth,
  opticalTracking,
} from './engines/metrics'
export type { FittedText } from './engines/metrics'

export { ENGINE_NAMES } from './types'
export type {
  Brain,
  Engine,
  EngineInput,
  EngineName,
  FontCategory,
  FontEntry,
  FontMetrics,
  GenerateOptions,
  GenerateLogoOptions,
  IconEntry,
  LogoBasis,
  LogoConfig,
  LogoResult,
  MoodMatch,
  MoodRule,
  PaletteEntry,
  RecipeCircleShape,
  RecipeColourRole,
  RecipeEllipseShape,
  RecipePolygonShape,
  RecipeRectShape,
  RecipeShape,
  RecipeShapeBase,
  RecipeVariant,
  ResolvedRequest,
  SVGElement,
  SymbolConcept,
  SymbolRecipe,
} from './types'
