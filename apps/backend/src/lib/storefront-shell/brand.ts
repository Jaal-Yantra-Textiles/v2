/**
 * Brand tokens: the store-wide choices that make one shop look unlike the
 * next. Each token is addressed as `group.key` (e.g. `colors.primary`).
 *
 * Every token here exists in today's theme; `legacy` says where. The
 * `spacing` group is reserved and empty: today's theme has no spacing setting,
 * and a token the storefront cannot draw would be a promise nobody keeps.
 */
import { z } from "zod"

import {
  ANIMATION_TYPES,
  cssLength,
  fontFamily,
  hexColor,
  imageUrl,
  text,
} from "./safe-values"
import { BRAND_GROUPS, BrandGroup, ShellBrand } from "./types"

export type BrandToken = {
  schema: z.ZodType
  /** Where the value lives in the old theme document: [section, key] or [key]. */
  legacy: string[]
  description: string
  /**
   * false = saved, but today's storefront does not draw it (#3033). Listed by
   * `brandGaps`, the publish answer and the `report-undrawn-brand` job, so
   * nobody is told a setting shows when it does not. Absent = drawn.
   */
  drawn?: false
}

// Colours: drawn on a store whose drawing is "shell" (they seed its palette),
// not on a classic store.
const NOT_DRAWN = "Drawn only when the store's drawing is shell."

const color = (key: string, description: string, drawn = true): BrandToken => ({
  schema: hexColor(),
  legacy: ["colors", key],
  description: drawn ? description : `${description} ${NOT_DRAWN}`,
  ...(drawn ? {} : { drawn: false as const }),
})

export const BRAND_TOKENS: Record<string, BrandToken> = {
  "identity.store_name": {
    schema: text(120),
    legacy: ["branding", "store_name"],
    description: "The shop's name, shown in the header and browser tab.",
  },
  "identity.tagline": {
    schema: text(200),
    legacy: ["branding", "tagline"],
    description: "One line under the name; also used in search previews.",
  },
  "identity.logo_url": {
    schema: imageUrl(),
    legacy: ["branding", "logo_url"],
    description: "Logo image.",
  },
  "identity.favicon_url": {
    schema: imageUrl(),
    legacy: ["branding", "favicon_url"],
    description: "Small icon for the browser tab.",
  },
  "identity.kit": {
    schema: text(64),
    legacy: ["kit"],
    description: "Name of the style kit last applied. Informational.",
  },
  "colors.primary": color("primary", "Main brand colour: buttons, links."),
  // Only `primary` is drawn today: the storefront sets the other colours as CSS
  // variables but no page reads them (theme-styles, tailwind.config.js).
  "colors.secondary": color("secondary", "Second colour.", false),
  "colors.background": color("background", "Page background.", false),
  "colors.text": color("text", "Body text.", false),
  "colors.accent": color("accent", "Highlights, badges.", false),
  "colors.muted": color("muted", "Card backgrounds.", false),
  "colors.border": color("border", "Lines, borders.", false),
  "typography.font_family": {
    schema: fontFamily(),
    legacy: ["typography", "font_family"],
    description: "Body font (a Google Fonts or web-safe name).",
  },
  "typography.heading_font_family": {
    schema: fontFamily(),
    legacy: ["typography", "heading_font_family"],
    description: "Heading font (a Google Fonts or web-safe name).",
  },
  "typography.base_font_size": {
    schema: cssLength(),
    legacy: ["typography", "base_font_size"],
    description: "Body text size, e.g. 16px.",
  },
  "typography.heading_weight": {
    schema: z.enum(["100", "200", "300", "400", "500", "600", "700", "800", "900"]),
    legacy: ["typography", "heading_weight"],
    description: "How bold headings are.",
  },
  "buttons.primary_style": {
    schema: z.enum(["filled", "outline", "underline"]),
    legacy: ["buttons", "primary_style"],
    description:
      "Main buttons: filled, outline or underline (underlined words, no box). Not drawn yet.",
    drawn: false,
  },
  "radius.image": {
    schema: cssLength(),
    legacy: ["buttons", "image_radius"],
    description:
      "Corner rounding of pictures and cards: 0px is square. Not drawn yet.",
    drawn: false,
  },
  "typography.letter_case": {
    schema: z.enum(["normal", "uppercase"]),
    legacy: ["typography", "letter_case"],
    description:
      "uppercase sets menu links, labels and buttons in capitals. Not drawn yet.",
    drawn: false,
  },
  "typography.heading_scale": {
    schema: z.enum(["display", "text"]),
    legacy: ["typography", "heading_scale"],
    description:
      "display is the usual large headings; text sets every heading at body size, for a quiet typewritten page. Not drawn yet.",
    drawn: false,
  },
  "typography.link_style": {
    schema: z.enum(["plain", "underline"]),
    legacy: ["typography", "link_style"],
    description: "underline draws every text link underlined. Not drawn yet.",
    drawn: false,
  },
  "radius.button": {
    schema: cssLength(),
    legacy: ["buttons", "border_radius"],
    description: "Button corner rounding: 0px is square, 999px is a pill.",
  },
  "motion.enabled": {
    schema: z.boolean(),
    legacy: ["animations", "enabled"],
    description: "Turn all entrance animations on or off.",
  },
  "motion.duration": {
    schema: z.enum(["fast", "normal", "slow"]),
    legacy: ["animations", "global_duration"],
    description: "Speed of animations.",
  },
  "motion.hero_entrance": {
    schema: z.enum(ANIMATION_TYPES),
    legacy: ["animations", "hero_entrance"],
    description: "How the hero text arrives.",
  },
  "motion.section_entrance": {
    schema: z.enum(["none", "fade-up", "stagger"]),
    legacy: ["animations", "section_entrance"],
    description: "How home sections arrive while scrolling.",
  },
  "motion.stagger_delay": {
    schema: z.number().min(50).max(500),
    legacy: ["animations", "stagger_delay"],
    description: "Milliseconds between sections when section_entrance is stagger.",
  },
}

export const BRAND_TOKEN_PATHS = Object.keys(BRAND_TOKENS)

/** Tokens that are saved but not drawn by today's storefront. */
export const UNDRAWN_BRAND_TOKEN_PATHS = BRAND_TOKEN_PATHS.filter(
  (path) => BRAND_TOKENS[path].drawn === false
)

export type UndrawnSetting = { token: string; value: unknown }

const isSet = (value: unknown) => value !== undefined && value !== null && value !== ""

/** The brand settings this store has set that the storefront does not draw. */
export function brandGaps(brand: Partial<ShellBrand> | null | undefined): UndrawnSetting[] {
  const gaps: UndrawnSetting[] = []
  for (const token of UNDRAWN_BRAND_TOKEN_PATHS) {
    const [group, key] = splitTokenPath(token)!
    const value = (brand?.[group] as Record<string, unknown> | undefined)?.[key]
    if (isSet(value)) gaps.push({ token, value })
  }
  return gaps
}

/** Same, read from an old-style theme document (where `website.theme` keeps them). */
export function themeGaps(theme: unknown): UndrawnSetting[] {
  const gaps: UndrawnSetting[] = []
  if (!theme || typeof theme !== "object") return gaps
  for (const token of UNDRAWN_BRAND_TOKEN_PATHS) {
    let value: any = theme
    for (const step of BRAND_TOKENS[token].legacy) value = value?.[step]
    if (isSet(value)) gaps.push({ token, value })
  }
  return gaps
}

export function splitTokenPath(path: string): [BrandGroup, string] | null {
  if (typeof path !== "string" || !(path in BRAND_TOKENS)) return null
  const dot = path.indexOf(".")
  return [path.slice(0, dot) as BrandGroup, path.slice(dot + 1)]
}

export function emptyBrand(): ShellBrand {
  const brand = {} as ShellBrand
  for (const group of BRAND_GROUPS) brand[group] = {}
  return brand
}
