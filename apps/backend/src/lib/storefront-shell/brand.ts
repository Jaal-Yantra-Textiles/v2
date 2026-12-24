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
}

const color = (key: string, description: string): BrandToken => ({
  schema: hexColor(),
  legacy: ["colors", key],
  description,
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
  "colors.secondary": color("secondary", "Second brand colour."),
  "colors.background": color("background", "Page background."),
  "colors.text": color("text", "Body text."),
  "colors.accent": color("accent", "Highlights and badges."),
  "colors.muted": color("muted", "Quiet backgrounds such as cards."),
  "colors.border": color("border", "Lines and borders."),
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
      "Main buttons: filled, outline, or underline (plain underlined words, no box). underline is NOT drawn by the storefront yet.",
  },
  "radius.image": {
    schema: cssLength(),
    legacy: ["buttons", "image_radius"],
    description:
      "Corner rounding of pictures and cards: 0px is square. NOT drawn by the storefront yet.",
  },
  "typography.letter_case": {
    schema: z.enum(["normal", "uppercase"]),
    legacy: ["typography", "letter_case"],
    description:
      "uppercase sets menu links, labels and buttons in capitals. NOT drawn by the storefront yet.",
  },
  "typography.heading_scale": {
    schema: z.enum(["display", "text"]),
    legacy: ["typography", "heading_scale"],
    description:
      "display is the usual large headings; text sets every heading at body size, for a quiet typewritten page. NOT drawn by the storefront yet.",
  },
  "typography.link_style": {
    schema: z.enum(["plain", "underline"]),
    legacy: ["typography", "link_style"],
    description: "underline draws every text link underlined. NOT drawn by the storefront yet.",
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
