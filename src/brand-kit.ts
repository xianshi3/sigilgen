/**
 * Brand kit export: a deterministic bundle of logo variants, lockups, icon assets, tokens and notes.
 *
 * A kit is built from one generated concept, so every asset shares the same palette, typeface and
 * mark. Light and dark variants recolour the same geometry with contrast-aware role swaps; horizontal
 * and vertical lockups pair a monogram mark with the brand name set from the brain's own outlines.
 * Nothing here performs I/O: the result is a plain object of SVG strings and metadata that callers such
 * as the MCP server or CLI can write to disk or rasterise with the optional sharp dependency.
 */

import { findCjkFont, findFont } from './brain/index'
import { round } from './format'
import { generateLogo } from './generate'
import {
  SCENE_MAX_TEXT,
  measureScene,
  normaliseScene,
  renderScene,
  resolveSceneColour,
  sceneFromLogo,
  type LogoScene,
  type SceneElement,
  type SceneElementSpec,
} from './scene'
import { hasCjk, measureTextInk, normaliseText } from './text'
import type { DesignPreferences, EngineName, LogoResult, PaletteEntry, SymbolRecipe } from './types'

/** Input for {@link buildBrandKit}. Mirrors the generator options plus kit switches. */
export interface BrandKitInput {
  /** Brand name; kept in original case in lockup wordmarks. */
  name: string
  /** Comma or space separated keywords. */
  keywords?: string
  /** Free-text brief. */
  brief?: string
  /** Numeric seed. Defaults to `0`. */
  seed?: number
  /** Canvas size for square assets. Defaults to `512`. */
  size?: number
  /** Force a generator engine. */
  engine?: EngineName
  /** Force a palette id or colour list. */
  palette?: string
  /** Force a font id. */
  font?: string
  /** Force an icon key. */
  icon?: string
  /** Emit an opaque background on the base concept. Defaults to `false`. */
  background?: boolean
  /** Design decisions held fixed while generating the base concept. */
  preferences?: DesignPreferences
  /** Optional extra symbol recipes, e.g. cached synthesized concepts. */
  extraRecipes?: readonly SymbolRecipe[]
}

/** One palette token in the kit. */
export interface BrandKitColour {
  /** Token role or semantic name. */
  name: string
  /** Hex colour value. */
  value: string
}

/** Visual role of an exported asset. */
export type BrandKitAssetKind =
  | 'primary'
  | 'dark'
  | 'lockup'
  | 'mono'
  | 'icon'
  | 'apple'
  | 'maskable'
  | 'guide'

/** One SVG asset in the kit. */
export interface BrandKitAsset {
  /** Stable lowercase id used for file names. */
  id: string
  /** Human-readable title. */
  title: string
  /** Short description of when to use the asset. */
  description: string
  /** Suggested file name including `.svg`. */
  filename: string
  /** Kind of asset. */
  kind: BrandKitAssetKind
  /** Complete flat SVG document. */
  svg: string
  /** Canvas width in user units. */
  width: number
  /** Canvas height in user units. */
  height: number
  /** Background colour, or `null` for transparent. */
  background: string | null
}

/** Safe-area geometry for maskable icons and clear space. */
export interface BrandKitSafeArea {
  /** Share of the icon edge that stays inside the maskable safe circle. */
  maskableRatio: number
  /** Safe circle on a 512-unit icon canvas. */
  circle: { cx: number; cy: number; r: number }
  /** Recommended clear space around the mark, as a fraction of its cap height. */
  clearSpace: string
}

/** Complete brand kit returned by {@link buildBrandKit}. */
export interface BrandKit {
  /** Brand name exactly as requested. */
  name: string
  /** Seed used to select the concept. */
  seed: number
  /** Palette id and colours. */
  palette: {
    id: string
    primary: string
    secondary: string
    accent: string
    highlight: string
    background: string
  }
  /** Font family, weight and id used across the kit. */
  font: { id: string; family: string; weight: number }
  /** Engine and notes of the concept the kit is based on. */
  concept: { engine: EngineName; notes: string[] }
  /** Flat palette tokens in semantic order. */
  tokens: BrandKitColour[]
  /** CSS custom properties for the tokens. */
  cssVariables: string
  /** SVG assets in deterministic order. */
  assets: BrandKitAsset[]
  /** Maskable safe-area guidance. */
  safeArea: BrandKitSafeArea
  /** Deterministic usage notes. */
  notes: string[]
  /** Icon raster sizes recommended for favicon and touch icon output. */
  iconSizes: number[]
}

/** Parses a hex colour into 0..1 sRGB channels. */
function parseHex(value: string): [number, number, number] | null {
  const trimmed = value.trim()
  if (!/^#[0-9a-f]{3}(?:[0-9a-f]{3})?(?:[0-9a-f]{2})?$/i.test(trimmed)) {
    return null
  }
  const hex = trimmed.slice(1)
  if (hex.length === 3) {
    return [
      parseInt(`${hex[0]}${hex[0]}`, 16) / 255,
      parseInt(`${hex[1]}${hex[1]}`, 16) / 255,
      parseInt(`${hex[2]}${hex[2]}`, 16) / 255,
    ]
  }
  return [
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255,
  ]
}

/** Converts an sRGB channel to linear light for luminance. */
function linearChannel(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

/** Relative luminance of a hex colour, or `null` for names and `none`. */
function luminance(value: string): number | null {
  const channels = parseHex(value)
  if (channels === null) {
    return null
  }
  return (
    0.2126 * linearChannel(channels[0]) +
    0.7152 * linearChannel(channels[1]) +
    0.0722 * linearChannel(channels[2])
  )
}

/** WCAG contrast ratio, or `0` when a colour is not a hex literal. */
function contrast(foreground: string, background: string): number {
  const a = luminance(foreground)
  const b = luminance(background)
  if (a === null || b === null) {
    return 0
  }
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** Picks whichever of light or dark ink reads better on a surface. */
function readableInk(background: string, light = '#F4F1EA', dark = '#111318'): string {
  return contrast(light, background) >= contrast(dark, background) ? light : dark
}

/** Resolves palette roles for a palette entry. */
function paletteRoleMap(palette: PaletteEntry): Map<string, string> {
  const map = new Map<string, string>()
  const highlight = palette.highlight ?? palette.accent
  const background = palette.background ?? '#FFFFFF'
  map.set('primary', palette.primary)
  map.set('secondary', palette.secondary)
  map.set('accent', palette.accent)
  map.set('highlight', highlight)
  map.set('background', background)
  return map
}

/** Maps a literal or role colour through a variant. */
type ColourMap = (colour: string) => string

/** Builds the recolouring function for a variant. */
function colourMapFor(
  variant: 'light' | 'dark' | 'mono' | 'mono-inverse',
  palette: PaletteEntry
): ColourMap {
  const roles = paletteRoleMap(palette)
  const background = palette.background ?? '#FFFFFF'
  const darkBackground =
    luminance(background) !== null && (luminance(background) ?? 1) < 0.3 ? background : '#111318'
  if (variant === 'mono') {
    return colour => (colour === 'none' || colour === 'transparent' ? 'none' : '#111111')
  }
  if (variant === 'mono-inverse') {
    return colour => (colour === 'none' || colour === 'transparent' ? 'none' : '#F4F1EA')
  }
  if (variant === 'dark') {
    return colour => {
      if (colour === 'none' || colour === 'transparent') {
        return colour
      }
      const resolved = roles.get(colour.toLowerCase()) ?? colour
      if (resolved.toLowerCase() === background.toLowerCase()) {
        return '#F4F1EA'
      }
      if (contrast(resolved, darkBackground) >= 2.2) {
        return resolved
      }
      const candidates = [
        roles.get('highlight') ?? palette.accent,
        roles.get('accent') ?? palette.accent,
        roles.get('secondary') ?? palette.secondary,
        '#F4F1EA',
      ]
      for (const candidate of candidates) {
        if (contrast(candidate, darkBackground) >= 3) {
          return candidate
        }
      }
      return '#F4F1EA'
    }
  }
  return colour =>
    colour === 'none' || colour === 'transparent'
      ? colour
      : (roles.get(colour.toLowerCase()) ?? colour)
}

/** Recolours an element tree without changing geometry. */
function recolourElements(
  elements: readonly SceneElement[],
  map: ColourMap,
  defaultInk: string
): SceneElement[] {
  return elements.map((element): SceneElement => {
    if (element.type === 'group') {
      const next = { ...element, children: recolourElements(element.children, map, defaultInk) }
      if (element.fill !== undefined) {
        next.fill = map(element.fill)
      }
      if (element.stroke !== undefined) {
        next.stroke = map(element.stroke)
      }
      return next
    }
    const next = { ...element }
    if (element.fill !== undefined) {
      next.fill = map(element.fill)
    } else if (element.stroke === undefined) {
      next.fill = map(defaultInk)
    }
    if (element.stroke !== undefined) {
      next.stroke = map(element.stroke)
    }
    return next
  })
}

/** Picks the typeface used for lockup wordmarks. */
function lockupFont(base: LogoResult, text: string) {
  if (hasCjk(text)) {
    const cjk = findCjkFont(700)
    if (cjk !== undefined) {
      return cjk
    }
  }
  return (
    findFont('space-grotesk-bold') ?? findFont(base.font.id) ?? findFont('inter-bold') ?? base.font
  )
}

/** Cleans the brand name for lockup text. */
function lockupText(name: string): string {
  const cleaned = normaliseText(name).slice(0, SCENE_MAX_TEXT)
  if (cleaned.trim() !== '') {
    return cleaned
  }
  const fallback = normaliseText(name, { cjk: false }).toUpperCase().slice(0, SCENE_MAX_TEXT)
  return fallback.trim() === '' ? 'BRAND' : fallback
}

/** Computes a cap size that fits a run into an available width. */
function fitCapSize(
  font: ReturnType<typeof lockupFont>,
  text: string,
  maxWidth: number,
  maxCap: number
): number {
  const metrics = measureTextInk(font, text, { scale: 1 })
  const natural = metrics.advance
  const capUnits = font.metrics.capHeight > 0 ? font.metrics.capHeight : 1
  const capSize = natural > 0 ? (maxWidth * capUnits) / natural : maxCap
  return round(Math.max(18, Math.min(maxCap, capSize)))
}

/** Places the mark scene into a target box as a transformed group. */
function markGroupSpec(
  markScene: LogoScene,
  target: { cx: number; cy: number; size: number },
  inkColour: string | null
): SceneElementSpec | null {
  const measured = measureScene(markScene)
  if (measured.ink === null) {
    return null
  }
  const { ink } = measured
  const scale = Math.min(
    target.size / Math.max(ink.width, 0.01),
    target.size / Math.max(ink.height, 0.01)
  )
  let children = markScene.elements
  if (inkColour !== null) {
    const map: ColourMap = colour =>
      colour === 'none' || colour === 'transparent' ? 'none' : inkColour
    children = recolourElements(children, map, inkColour)
  }
  const centreX = ink.x + ink.width / 2
  const centreY = ink.y + ink.height / 2
  return {
    type: 'group',
    name: 'Mark',
    scale: round(scale),
    translate: [round(target.cx - centreX), round(target.cy - centreY)],
    children: children.map(child => child as SceneElementSpec),
  }
}

/** Builds an icon-only mark scene from the base logo's pictogram or a generated monogram. */
function iconMarkScene(base: LogoResult, input: BrandKitInput, size: number): LogoScene {
  if (base.icon !== null) {
    const { palette } = base
    const box = size * 0.7
    return normaliseScene({
      width: size,
      height: size,
      palette: palette.id,
      elements: [
        {
          type: 'icon',
          name: 'Icon',
          key: base.icon.key,
          x: (size - box) / 2,
          y: (size - box) / 2,
          size: box,
          fill: palette.primary,
        },
      ],
    })
  }
  void input
  const markLogo = generateLogo({
    name: input.name,
    keywords: input.keywords ?? '',
    brief: input.brief ?? '',
    seed: input.seed ?? 0,
    size,
    engine: 'monogram',
    palette: base.palette.id,
    font: base.font.id,
    background: false,
    ...(input.preferences === undefined ? {} : { preferences: input.preferences }),
    ...(input.extraRecipes === undefined ? {} : { extraRecipes: input.extraRecipes }),
  })
  return sceneFromLogo(markLogo, input.name)
}

/** Builds a lockup scene (mark plus wordmark) on a chosen surface. */
function lockupScene(options: {
  orientation: 'horizontal' | 'vertical'
  surface: 'light' | 'dark'
  name: string
  fontId: string
  palette: PaletteEntry
  markScene: LogoScene
}): LogoScene {
  const { orientation, surface, palette, markScene } = options
  const lightBackground = palette.background ?? '#FFFFFF'
  const paletteBackgroundDark = (luminance(lightBackground) ?? 1) < 0.3
  const isDarkSurface = surface === 'dark'
  let background: string
  if (isDarkSurface) {
    background = paletteBackgroundDark ? lightBackground : '#111318'
  } else {
    background = paletteBackgroundDark ? '#FFFFFF' : lightBackground
  }
  const ink = contrast(palette.primary, background) >= 2 ? palette.primary : readableInk(background)
  const text = lockupText(options.name)
  const font = findFont(options.fontId) ?? findCjkFont(700)
  if (font === undefined) {
    throw new Error(`unknown lockup font "${options.fontId}"`)
  }
  if (orientation === 'horizontal') {
    const width = 1200
    const height = 400
    const mark = markGroupSpec(
      markScene,
      { cx: 230, cy: 200, size: 220 },
      isDarkSurface ? ink : null
    )
    const capSize = fitCapSize(font, text, 640, 128)
    const elements: SceneElementSpec[] = []
    if (mark !== null) {
      elements.push(mark)
    }
    elements.push({
      type: 'text',
      name: 'Wordmark',
      text,
      font: font.id,
      x: 440,
      y: round(200 - capSize / 2),
      size: capSize,
      anchor: 'left',
      baseline: 'cap-top',
      textCase: 'preserve',
      tracking: -0.01,
      fill: ink,
    })
    return normaliseScene({
      width,
      height,
      palette: palette.id,
      font: font.id,
      background,
      textCase: 'preserve',
      elements,
    })
  }
  const width = 640
  const height = 720
  const mark = markGroupSpec(markScene, { cx: 320, cy: 230, size: 260 }, isDarkSurface ? ink : null)
  const capSize = fitCapSize(font, text, 520, 96)
  const elements: SceneElementSpec[] = []
  if (mark !== null) {
    elements.push(mark)
  }
  elements.push({
    type: 'text',
    name: 'Wordmark',
    text,
    font: font.id,
    x: 320,
    y: 500,
    size: capSize,
    anchor: 'center',
    baseline: 'cap-top',
    textCase: 'preserve',
    tracking: -0.01,
    fill: ink,
  })
  return normaliseScene({
    width,
    height,
    palette: palette.id,
    font: font.id,
    background,
    textCase: 'preserve',
    elements,
  })
}

/**
 * Renders one kit asset with its resolved background and dimensions.
 *
 * @param id - Stable asset id.
 * @param title - Human-readable title.
 * @param description - Usage description.
 * @param kind - Visual role.
 * @param scene - Normalised scene to render.
 * @returns The asset record.
 */
function kitAsset(
  id: string,
  title: string,
  description: string,
  kind: BrandKitAssetKind,
  scene: LogoScene
): BrandKitAsset {
  const svg = renderScene(scene)
  const resolvedBackground =
    scene.background === null ? null : resolveSceneColour(scene.background, scene)
  return {
    id,
    title,
    description,
    filename: `${id}.svg`,
    kind,
    svg,
    width: scene.width,
    height: scene.height,
    background: resolvedBackground === 'none' ? null : resolvedBackground,
  }
}

/**
 * Builds a complete brand kit from a brand name and the same inputs as the generator.
 *
 * The kit contains light and dark primary logos, horizontal and vertical lockups, mono variants, an
 * icon tile, a maskable icon, a safe-area guide, palette tokens with CSS custom properties, and
 * deterministic brand notes. The call is synchronous and performs no I/O; rasterise individual
 * assets with {@link rasterise} or {@link rasteriseSizes} when PNG/ICO output is needed.
 *
 * @param input - Brand name, generator inputs and optional size.
 * @returns The kit, with SVG assets in deterministic order.
 * @throws {Error} When the brand name cannot be normalised into a logo.
 */
export function buildBrandKit(input: BrandKitInput): BrandKit {
  const size = Math.round(input.size ?? 512)
  const seed = input.seed ?? 0
  const base = generateLogo({
    name: input.name,
    keywords: input.keywords ?? '',
    brief: input.brief ?? '',
    seed,
    size,
    ...(input.engine === undefined ? {} : { engine: input.engine }),
    ...(input.palette === undefined ? {} : { palette: input.palette }),
    ...(input.font === undefined ? {} : { font: input.font }),
    ...(input.icon === undefined ? {} : { icon: input.icon }),
    background: input.background ?? false,
    ...(input.preferences === undefined ? {} : { preferences: input.preferences }),
    ...(input.extraRecipes === undefined ? {} : { extraRecipes: input.extraRecipes }),
  })
  const { palette } = base
  const highlight = palette.highlight ?? palette.accent
  const background = palette.background ?? '#FFFFFF'
  const baseScene = sceneFromLogo(base, input.name)
  const font = lockupFont(base, lockupText(input.name))
  const markScene = sceneFromLogo(
    generateLogo({
      name: input.name,
      keywords: input.keywords ?? '',
      brief: input.brief ?? '',
      seed,
      size,
      engine: 'monogram',
      palette: palette.id,
      font: base.font.id,
      background: false,
      ...(input.preferences === undefined ? {} : { preferences: input.preferences }),
      ...(input.extraRecipes === undefined ? {} : { extraRecipes: input.extraRecipes }),
    }),
    input.name
  )
  const darkBackground =
    luminance(background) !== null && (luminance(background) ?? 1) < 0.3 ? background : '#111318'

  const variantScene = (
    variant: 'light' | 'dark' | 'mono' | 'mono-inverse',
    surface: string | null
  ): LogoScene => {
    const map = colourMapFor(variant, palette)
    const elements = recolourElements(baseScene.elements, map, palette.primary)
    return normaliseScene({
      ...baseScene,
      palette: palette.id,
      background: surface,
      elements: elements.map(element => element as SceneElementSpec),
    })
  }

  const lightScene = variantScene('light', background)
  const darkScene = variantScene('dark', darkBackground)
  const monoScene = variantScene('mono', null)
  const monoInverseScene = variantScene('mono-inverse', darkBackground)
  const horizontalLight = lockupScene({
    orientation: 'horizontal',
    surface: 'light',
    name: input.name,
    fontId: font.id,
    palette,
    markScene,
  })
  const horizontalDark = lockupScene({
    orientation: 'horizontal',
    surface: 'dark',
    name: input.name,
    fontId: font.id,
    palette,
    markScene,
  })
  const verticalLight = lockupScene({
    orientation: 'vertical',
    surface: 'light',
    name: input.name,
    fontId: font.id,
    palette,
    markScene,
  })
  const verticalDark = lockupScene({
    orientation: 'vertical',
    surface: 'dark',
    name: input.name,
    fontId: font.id,
    palette,
    markScene,
  })

  const iconMark = iconMarkScene(base, input, 512)
  const iconInk = readableInk(palette.primary, '#F4F1EA', '#111318')
  const iconMarkMono = normaliseScene({
    ...iconMark,
    elements: recolourElements(
      iconMark.elements,
      colour => (colour === 'none' ? 'none' : iconInk),
      iconInk
    ).map(element => element as SceneElementSpec),
  })
  const tileBackground = palette.primary
  const tileInk = readableInk(tileBackground)
  const tileMark = normaliseScene({
    ...iconMark,
    elements: recolourElements(
      iconMark.elements,
      colour => (colour === 'none' ? 'none' : tileInk),
      tileInk
    ).map(element => element as SceneElementSpec),
  })
  const tileScene = normaliseScene({
    ...tileMark,
    background: tileBackground,
  })
  const appleSize = 180
  const appleSource = iconMarkScene(base, input, appleSize)
  const appleScene = normaliseScene({
    ...appleSource,
    width: appleSize,
    height: appleSize,
    palette: palette.id,
    background: tileBackground,
    elements: recolourElements(
      appleSource.elements,
      colour => (colour === 'none' ? 'none' : tileInk),
      tileInk
    ).map(element => element as SceneElementSpec),
  })
  const maskableMark = (() => {
    const measured = measureScene(iconMark)
    if (measured.ink === null) {
      return iconMark.elements
    }
    const { ink } = measured
    const target = 512 * 0.6
    const scale = Math.min(target / Math.max(ink.width, 0.01), target / Math.max(ink.height, 0.01))
    return [
      {
        type: 'group' as const,
        name: 'Maskable mark',
        scale: round(scale),
        translate: [round(256 - (ink.x + ink.width / 2)), round(256 - (ink.y + ink.height / 2))],
        children: recolourElements(
          iconMark.elements,
          colour => (colour === 'none' ? 'none' : tileInk),
          tileInk
        ).map(element => element as SceneElementSpec),
      },
    ]
  })()
  const maskableScene = normaliseScene({
    width: 512,
    height: 512,
    palette: palette.id,
    background: tileBackground,
    elements: maskableMark,
  })
  const safeAreaScene = normaliseScene({
    width: 512,
    height: 512,
    palette: palette.id,
    background: tileBackground,
    elements: [
      ...maskableMark,
      {
        type: 'circle',
        name: 'Safe circle',
        cx: 256,
        cy: 256,
        r: 204.8,
        fill: 'none',
        stroke: '#FFFFFF',
        strokeWidth: 3,
        dash: [8, 8],
      },
      {
        type: 'line',
        name: 'Vertical guide',
        x1: 256,
        y1: 16,
        x2: 256,
        y2: 496,
        stroke: '#FFFFFF',
        strokeWidth: 1,
        opacity: 0.55,
      },
      {
        type: 'line',
        name: 'Horizontal guide',
        x1: 16,
        y1: 256,
        x2: 496,
        y2: 256,
        stroke: '#FFFFFF',
        strokeWidth: 1,
        opacity: 0.55,
      },
    ],
  })

  const assets: BrandKitAsset[] = [
    kitAsset(
      'logo-light',
      'Primary logo on light',
      'The generated mark on the palette background for light surfaces.',
      'primary',
      lightScene
    ),
    kitAsset(
      'logo-dark',
      'Primary logo on dark',
      'The generated mark recoloured for dark surfaces.',
      'dark',
      darkScene
    ),
    kitAsset(
      'lockup-horizontal-light',
      'Horizontal lockup on light',
      'Mark and wordmark side by side for headers and signatures.',
      'lockup',
      horizontalLight
    ),
    kitAsset(
      'lockup-horizontal-dark',
      'Horizontal lockup on dark',
      'Horizontal lockup recoloured for dark surfaces.',
      'lockup',
      horizontalDark
    ),
    kitAsset(
      'lockup-vertical-light',
      'Vertical lockup on light',
      'Mark stacked over the wordmark for narrow spaces.',
      'lockup',
      verticalLight
    ),
    kitAsset(
      'lockup-vertical-dark',
      'Vertical lockup on dark',
      'Vertical lockup recoloured for dark surfaces.',
      'lockup',
      verticalDark
    ),
    kitAsset(
      'logo-mono',
      'Monochrome logo',
      'Single-ink mark for stamps, embossing and one-colour print.',
      'mono',
      monoScene
    ),
    kitAsset(
      'logo-mono-inverse',
      'Inverse monochrome logo',
      'Light single-ink mark on a dark surface.',
      'mono',
      monoInverseScene
    ),
    kitAsset(
      'icon-mark',
      'Icon mark',
      'Transparent icon-only mark for toolbars and avatars.',
      'icon',
      normaliseScene({ ...iconMarkMono, background: null })
    ),
    kitAsset(
      'icon-tile',
      'Icon tile',
      'App tile with the mark reversed out of the primary colour.',
      'icon',
      tileScene
    ),
    kitAsset(
      'icon-apple',
      'Apple touch icon',
      '180-unit full-bleed tile source for apple-touch-icon.png.',
      'apple',
      appleScene
    ),
    kitAsset(
      'icon-maskable',
      'Maskable icon',
      'Full-bleed 512 icon with the mark inside the 60% maskable safe area.',
      'maskable',
      maskableScene
    ),
    kitAsset(
      'icon-safe-area',
      'Safe-area guide',
      'Maskable icon overlaid with the 80% safe circle and guide axes.',
      'guide',
      safeAreaScene
    ),
  ]

  const tokens: BrandKitColour[] = [
    { name: 'primary', value: palette.primary },
    { name: 'secondary', value: palette.secondary },
    { name: 'accent', value: palette.accent },
    { name: 'highlight', value: highlight },
    { name: 'background', value: background },
    { name: 'surface-dark', value: darkBackground },
    { name: 'ink-on-primary', value: iconInk },
  ]
  const cssVariables = `:root {\n${tokens
    .map(token => `  --brand-${token.name}: ${token.value};`)
    .join('\n')}\n}`

  const safeArea: BrandKitSafeArea = {
    maskableRatio: 0.8,
    circle: { cx: 256, cy: 256, r: 204.8 },
    clearSpace: '1 cap height of the wordmark on all sides',
  }

  const notes: string[] = [
    `${input.name} uses the ${base.engine} concept with the ${palette.id} palette and ${font.family} (${font.weight}).`,
    `Use logo-light on ${background} and logo-dark on ${darkBackground}; keep at least ${safeArea.clearSpace}.`,
    `When space is tight, use icon-tile; for platform avatars that crop, use icon-maskable inside the ${Math.round(safeArea.maskableRatio * 100)}% safe circle; for iOS home screens use icon-apple (apple-touch-icon.png at 180px).`,
    `Palette tokens: ${tokens.map(token => `${token.name} ${token.value}`).join(', ')}.`,
    ...(hasCjk(lockupText(input.name))
      ? [
          'Chinese text uses the curated 512-character Noto Sans SC subset; characters outside the subset are omitted from lockups.',
        ]
      : []),
    ...base.conceptNotes.map(note => `Concept: ${note}`),
  ]

  return {
    name: input.name,
    seed,
    palette: {
      id: palette.id,
      primary: palette.primary,
      secondary: palette.secondary,
      accent: palette.accent,
      highlight,
      background,
    },
    font: { id: font.id, family: font.family, weight: font.weight },
    concept: { engine: base.engine, notes: [...base.conceptNotes] },
    tokens,
    cssVariables,
    assets,
    safeArea,
    notes,
    iconSizes: [16, 32, 48, 64, 180, 192, 512],
  }
}

/** Re-exported role map helper used by tests and callers building custom variants. */
export function brandKitTokenMap(kit: BrandKit): Record<string, string> {
  const map: Record<string, string> = {}
  for (const token of kit.tokens) {
    map[token.name] = token.value
  }
  return map
}
