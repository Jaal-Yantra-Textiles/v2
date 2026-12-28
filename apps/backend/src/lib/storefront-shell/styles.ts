/**
 * Store styles (#3033, deep styling): the second layer of a brand, beside the
 * brand tokens. Two kinds of setting, both addressed `scope.key`:
 *
 * - store-wide TOKENS (palette, type, space, shape, shadow, buttons, links,
 *   images), e.g. `palette.surface`, `type.h1_size`, `button_primary.fill`;
 * - per-COMPONENT overrides (header, logo, nav, footer, cart, product parts,
 *   listing pages, account, checkout, pages, empty and loading states), e.g.
 *   `header.background`, `cart.heading`, `product_gallery.layout`.
 *
 * Every value is data from a closed vocabulary: a hex colour or a colour ROLE
 * name, a bounded length, or one word from a short list. Nothing here is CSS:
 * the storefront maps each value to its own variables, so a value can never
 * carry `url()`, `@import` or a selector.
 *
 * `drawing` is the per-store switch (founder 2026-12-24): `classic` (or absent)
 * keeps today's look; `shell` lets the new drawing engine read these styles.
 * Until that engine ships NOTHING here is drawn, and the description says so.
 *
 * Text colours are checked against what they sit on: body, button, header,
 * footer, cart, checkout and empty-state text below 4.5:1 is refused, with the
 * ratio and the nearest colour that passes.
 */
import { z } from "zod"

import { hexColor, text } from "./safe-values"
import type { ShellBrand, ShellError } from "./types"

/* ── value kinds ─────────────────────────────────────────────────────────── */

/** Colour roles a style may name instead of a hex: resolved from `palette`. */
export const COLOR_ROLES = [
  "background",
  "surface",
  "text",
  "text_muted",
  "primary",
  "on_primary",
  "secondary",
  "on_secondary",
  "accent",
  "border",
  "link",
  "sale",
  "success",
  "error",
] as const
export type ColorRole = (typeof COLOR_ROLES)[number]

const COLOR_RULE = `a 6-digit hex colour such as #5b3462, or a colour role: ${COLOR_ROLES.join(", ")}`

/** A hex colour or a role name. */
const colorRef = () =>
  z.union([hexColor(), z.enum(COLOR_ROLES)], { message: COLOR_RULE }).describe("colour")

/** A length in px or rem, between `min` and `max` px (1rem = 16px). */
const length = (minPx: number, maxPx: number) =>
  z
    .string()
    .regex(/^(0|\d{1,3}(\.\d{1,3})?(px|rem))$/, {
      message: `a length in px or rem between ${minPx}px and ${maxPx}px, e.g. 16px or 1.5rem`,
    })
    .refine(
      (v) => {
        const px = toPx(v)
        return px !== null && px >= minPx && px <= maxPx
      },
      { message: `between ${minPx}px and ${maxPx}px (1rem = 16px)` }
    )
    .describe(`length ${minPx}-${maxPx}px`)

export function toPx(v: string): number | null {
  if (v === "0") return 0
  const m = /^(\d{1,3}(?:\.\d{1,3})?)(px|rem)$/.exec(v)
  if (!m) return null
  const n = Number(m[1])
  return m[2] === "rem" ? n * 16 : n
}

const oneOf = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values)

const SCALE = ["none", "xs", "sm", "md", "lg", "xl"] as const
const CASE = ["normal", "uppercase", "capitalize"] as const
const SHADOW = ["none", "soft", "medium", "strong"] as const
const ALIGN = ["left", "center", "right"] as const
const FONT_ROLE = ["body", "heading"] as const
const WEIGHT = ["300", "400", "500", "600", "700", "800"] as const
const SPACING = ["tight", "normal", "wide", "wider"] as const
const LEADING = ["tight", "normal", "relaxed", "loose"] as const

export type StyleSetting = {
  schema: z.ZodType
  description: string
  /** A colour that text is drawn in, and what it sits on: checked for contrast. */
  kind?: "color"
}

const color = (description: string): StyleSetting => ({ schema: colorRef(), description, kind: "color" })
const hex = (description: string): StyleSetting => ({ schema: hexColor().describe("hex"), description, kind: "color" })
const set = (schema: z.ZodType, description: string): StyleSetting => ({ schema, description })

/**
 * A gradient of two to four colours, as plain settings (never CSS): the two
 * ends, up to two colours between them, a direction word and, for two colours,
 * where they meet. Drawn in place of the flat colour only when BOTH ends are
 * set. Text on it is checked along the whole gradient.
 */
export const GRADIENT_DIRECTIONS = ["to_bottom", "to_right", "diagonal"] as const
const GRADIENT: Record<string, StyleSetting> = {
  gradient_from: color("Gradient start colour. Needs gradient_to."),
  gradient_via: color("Gradient: a colour between the ends (3 colours)."),
  gradient_via_2: color("Gradient: a second colour between, after gradient_via (4 colours)."),
  gradient_to: color("Gradient end colour. Needs gradient_from."),
  gradient_direction: set(oneOf(GRADIENT_DIRECTIONS), "Gradient runs top to bottom (default), left to right, or corner to corner."),
  gradient_midpoint: set(z.number().int().min(20).max(80), "Two-colour gradient only: percent along it where the colours meet evenly (default 50)."),
}
/** Scopes that take a gradient: both buttons (the box) and the hero (its background). */
export const GRADIENT_SCOPES = ["button_primary", "button_secondary", "hero"] as const

/* ── store-wide tokens ───────────────────────────────────────────────────── */

const BUTTON: Record<string, StyleSetting> = {
  style: set(oneOf(["filled", "outline", "underline"]), "Filled box, outline, or underlined words."),
  fill: color("Box colour."),
  text: color("Label colour."),
  border: color("Edge colour."),
  hover_fill: color("Box colour on hover."),
  hover_text: color("Label colour on hover."),
  case: set(oneOf(CASE), "Letter case of the label."),
  weight: set(oneOf(WEIGHT), "Label boldness."),
  size: set(oneOf(["sm", "md", "lg"]), "Padding and label size."),
  letter_spacing: set(oneOf(SPACING), "Space between label letters."),
  ...GRADIENT,
}

export const STYLE_TOKENS: Record<string, Record<string, StyleSetting>> = {
  palette: {
    background: hex("Page background."),
    surface: hex("Cards, drawers, panels."),
    text: hex("Body text."),
    text_muted: hex("Secondary text: captions, notes."),
    primary: hex("Main brand colour."),
    on_primary: hex("Text on the main colour."),
    secondary: hex("Second brand colour."),
    on_secondary: hex("Text on the second colour."),
    accent: hex("Highlights and badges."),
    border: hex("Lines and edges."),
    link: hex("Text links."),
    sale: hex("Sale prices and tags."),
    success: hex("Success messages."),
    error: hex("Error messages."),
  },
  type: {
    body_size: set(length(12, 22), "Body text size."),
    body_line_height: set(oneOf(LEADING), "Line spacing of body text."),
    body_letter_spacing: set(oneOf(SPACING), "Letter spacing of body text."),
    h1_size: set(length(20, 160), "Largest heading."),
    h2_size: set(length(18, 120), "Section heading."),
    h3_size: set(length(16, 80), "Sub-heading."),
    h4_size: set(length(14, 60), "Small heading."),
    h5_size: set(length(12, 40), "Smaller heading."),
    h6_size: set(length(12, 32), "Smallest heading."),
    heading_color: color("Colour of every heading (default: the text colour). Checked at 3:1, the rule for large text."),
    heading_line_height: set(oneOf(LEADING), "Line spacing of headings."),
    heading_letter_spacing: set(oneOf(SPACING), "Letter spacing of headings."),
    heading_case: set(oneOf(CASE), "Letter case of headings."),
    label_case: set(oneOf(CASE), "Letter case of menu links, labels and tags."),
  },
  space: {
    section_gap: set(oneOf(SCALE), "Space between home sections."),
    container_width: set(oneOf(["narrow", "normal", "wide", "full"]), "Width of the content column."),
    density: set(oneOf(["compact", "comfortable", "airy"]), "Overall breathing room."),
    gutter: set(oneOf(SCALE), "Space between grid items."),
  },
  shape: {
    radius_button: set(length(0, 999), "Button corners; 999px is a pill."),
    radius_card: set(length(0, 64), "Card and panel corners."),
    radius_image: set(length(0, 64), "Picture corners."),
    radius_input: set(length(0, 999), "Form field corners."),
    border_width: set(length(0, 8), "Width of lines and edges."),
  },
  shadow: {
    card: set(oneOf(SHADOW), "Shadow under cards."),
    button: set(oneOf(SHADOW), "Shadow under buttons."),
    header: set(oneOf(SHADOW), "Shadow under the header when scrolled."),
    drawer: set(oneOf(SHADOW), "Shadow of drawers and pop-ups."),
  },
  button_primary: BUTTON,
  button_secondary: BUTTON,
  link: {
    color: color("Link colour."),
    hover_color: color("Link colour on hover."),
    underline: set(oneOf(["none", "always", "hover"]), "When links are underlined."),
    weight: set(oneOf(WEIGHT), "Link boldness."),
  },
  image: {
    aspect: set(oneOf(["auto", "square", "portrait", "landscape"]), "Shape of product pictures."),
    hover: set(oneOf(["none", "zoom", "fade", "second_image"]), "What a picture does on hover."),
    filter: set(oneOf(["none", "grayscale", "sepia", "warm", "cool"]), "Colour treatment of pictures."),
  },
}

/* ── per-component overrides ─────────────────────────────────────────────── */

/** The same small vocabulary on every component. */
const COMMON: Record<string, StyleSetting> = {
  background: color("Background."),
  text: color("Text colour."),
  muted_text: color("Secondary text colour."),
  border_color: color("Edge colour."),
  border_width: set(length(0, 8), "Edge width."),
  padding: set(oneOf(SCALE), "Inner space."),
  font: set(oneOf(FONT_ROLE), "Font: the body or the heading font."),
  case: set(oneOf(CASE), "Letter case."),
  align: set(oneOf(ALIGN), "Text alignment."),
  radius: set(length(0, 64), "Corner rounding."),
  shadow: set(oneOf(SHADOW), "Shadow."),
}

const withCommon = (own: Record<string, StyleSetting>) => ({ ...COMMON, ...own })

export const STYLE_COMPONENTS: Record<string, { description: string; settings: Record<string, StyleSetting> }> = {
  header: {
    description: "The bar at the top of every page.",
    settings: withCommon({
      sticky: set(z.boolean(), "Stays at the top while scrolling."),
      height: set(oneOf(["compact", "normal", "tall"]), "Bar height."),
      transparent_on_hero: set(z.boolean(), "See-through over the home hero (mega and drawer headers)."),
      divider: set(z.boolean(), "A line under the bar."),
      shrink_on_scroll: set(z.boolean(), "Gets slimmer once the page scrolls (with sticky)."),
    }),
  },
  announcement: {
    description: "The thin message strip above the header.",
    settings: withCommon({}),
  },
  logo: {
    description: "The shop's logo or name in the header.",
    settings: {
      size: set(oneOf(["small", "medium", "large"]), "Logo size."),
      max_height: set(length(16, 160), "Tallest the logo may be."),
      position: set(oneOf(["left", "center"]), "Where it sits in the bar."),
      text: color("Colour of the name when there is no logo image."),
      font: set(oneOf(FONT_ROLE), "Font of the name."),
      case: set(oneOf(CASE), "Letter case of the name."),
    },
  },
  nav: {
    description: "The menu links and drop-downs.",
    settings: withCommon({
      link_style: set(oneOf(["plain", "underline", "marker"]), "How menu links look."),
      link_gap: set(oneOf(SCALE), "Space between links."),
      hover_text: color("Link colour on hover."),
      dropdown_background: color("Drop-down background."),
      weight: set(oneOf(WEIGHT), "Link boldness."),
    }),
  },
  mobile_menu: {
    description: "The menu that slides in on phones.",
    settings: withCommon({ side: set(oneOf(["left", "right"]), "Side it slides from (mega and drawer headers).") }),
  },
  footer: {
    description: "The foot of every page.",
    settings: withCommon({
      columns: set(z.number().int().min(1).max(4), "Number of link columns."),
      divider: set(z.boolean(), "A line above the footer."),
      link_color: color("Footer link colour."),
    }),
  },
  cart: {
    description: "The cart page.",
    settings: withCommon({
      heading: set(text(80), "Heading of the cart page (today hard-coded)."),
      summary_background: color("Background of the order summary."),
    }),
  },
  cart_drawer: {
    description: "The cart that slides in after adding a piece.",
    settings: withCommon({
      side: set(oneOf(["left", "right"]), "Side it slides from."),
      width: set(oneOf(["narrow", "normal", "wide"]), "Drawer width."),
      heading: set(text(80), "Heading of the drawer."),
    }),
  },
  product_card: {
    description: "A product in any grid or row.",
    settings: withCommon({
      title_size: set(length(12, 32), "Product name size."),
      price_size: set(length(12, 32), "Price size."),
      show_quick_add: set(z.boolean(), "Show an add-to-cart button on the card."),
      variant: set(oneOf(["standard", "minimal", "bordered", "overlay"]), "Look: standard, minimal (name over price), bordered (a framed card), overlay (name and price over the picture)."),
    }),
  },
  collection_card: {
    description: "A collection shown as a card (collection_feature blocks).",
    settings: withCommon({
      variant: set(oneOf(["tile", "overlay", "caption"]), "Look: tile (picture over a panel), overlay (title over the picture), caption (a ruled caption under it)."),
    }),
  },
  story_card: {
    description: "A picture with a short caption (chapter_strip blocks).",
    settings: withCommon({
      variant: set(oneOf(["plain", "card", "overlay"]), "Look: plain (caption under), card (framed with text), overlay (text over the picture)."),
    }),
  },
  hero: {
    description: "The home page's opening banner.",
    settings: withCommon({
      height: set(oneOf(["short", "medium", "tall", "screen"]), "Smallest height of the banner (editorial, minimal and framed heroes)."),
      ...GRADIENT,
    }),
  },
  product_gallery: {
    description: "The pictures on a product page.",
    settings: withCommon({
      layout: set(oneOf(["carousel", "grid", "stack"]), "How the pictures are laid out."),
      thumbnails: set(oneOf(["bottom", "left", "none"]), "Where the small pictures sit."),
    }),
  },
  product_info: {
    description: "Name, price, options and the add button on a product page.",
    settings: withCommon({
      title_size: set(length(16, 72), "Product name size."),
      price_size: set(length(12, 48), "Price size."),
      sticky: set(z.boolean(), "Stays in view while the pictures scroll."),
      option_style: set(oneOf(["buttons", "dropdown", "swatches"]), "How options are chosen."),
    }),
  },
  detail_band: {
    description: "The band below the product pictures.",
    settings: withCommon({}),
  },
  related_products: {
    description: "The row of other pieces on a product page.",
    settings: withCommon({ columns: set(z.number().int().min(2).max(5), "Pieces per row.") }),
  },
  collection_page: {
    description: "A collection's page.",
    settings: withCommon({
      columns: set(z.number().int().min(2).max(5), "Pieces per row on a computer."),
      header_style: set(oneOf(["plain", "banner", "split"]), "How the collection's title is shown."),
    }),
  },
  category_page: {
    description: "A category's page.",
    settings: withCommon({
      columns: set(z.number().int().min(2).max(5), "Pieces per row on a computer."),
      header_style: set(oneOf(["plain", "banner", "split"]), "How the category's title is shown."),
    }),
  },
  search: {
    description: "The search box and results.",
    settings: withCommon({ columns: set(z.number().int().min(2).max(5), "Results per row.") }),
  },
  account: {
    description: "Sign-in and account pages.",
    settings: withCommon({}),
  },
  checkout: {
    description: "The frame of checkout: header, background, summary. Payment fields keep the gateway's own look.",
    settings: withCommon({ summary_background: color("Background of the order summary.") }),
  },
  page: {
    description: "Custom pages (About, Our story) and other text pages.",
    settings: withCommon({ max_width: set(oneOf(["narrow", "normal", "wide"]), "Width of the text column.") }),
  },
  form: {
    description: "Form fields everywhere: newsletter, account, checkout address.",
    settings: withCommon({ focus_color: color("Edge colour of the field being typed in.") }),
  },
  badge: {
    description: "Small tags: sale, new, sold out.",
    settings: withCommon({}),
  },
  empty_state: {
    description: "What shows when a list is empty (no products, empty cart, no results).",
    settings: withCommon({
      title: set(text(120), "Heading."),
      body: set(text(300), "One or two lines under it."),
    }),
  },
  loading: {
    description: "What shows while a page loads.",
    settings: {
      style: set(oneOf(["skeleton", "spinner", "bar"]), "Placeholder shapes, a spinner, or a thin bar."),
      color: color("Colour of the placeholder or spinner."),
    },
  },
}

/**
 * Settings the shell drawing does not draw yet (whole components, or one
 * `scope.key`). Described as such, so nobody is told they show.
 */
export const NOT_DRAWN_STYLES = new Set([
  "announcement",
  "badge",
  "detail_band",
  "product_card.show_quick_add",
  "product_gallery.layout",
  "product_gallery.thumbnails",
  "product_info.sticky",
  "product_info.option_style",
  "loading.style",
  // Gradients (founder 2026-12-29): saved and checked here; taken off this list
  // when the storefront draws them.
  ...GRADIENT_SCOPES.flatMap((scope) => Object.keys(GRADIENT).map((key) => `${scope}.${key}`)),
  "type.heading_color",
])

/** Every scope (token group or component) a style path may start with. */
export const STYLE_SCOPES = [...Object.keys(STYLE_TOKENS), ...Object.keys(STYLE_COMPONENTS)]

export const DRAWINGS = ["classic", "shell"] as const
export type Drawing = (typeof DRAWINGS)[number]

export type ShellStyles = {
  /** Absent = classic: today's look. */
  drawing?: Drawing
  /** scope -> key -> value. Scopes from STYLE_SCOPES only. */
  values?: Record<string, Record<string, unknown>>
}

export const MAX_STYLE_VALUES = 600

export function styleSetting(path: string): StyleSetting | null {
  if (typeof path !== "string") return null
  const dot = path.indexOf(".")
  if (dot < 1) return null
  const scope = path.slice(0, dot)
  const key = path.slice(dot + 1)
  const own = STYLE_TOKENS[scope] ?? STYLE_COMPONENTS[scope]?.settings
  if (!own || !Object.prototype.hasOwnProperty.call(own, key)) return null
  return own[key]
}

export function splitStylePath(path: string): [string, string] | null {
  if (!styleSetting(path)) return null
  const dot = path.indexOf(".")
  return [path.slice(0, dot), path.slice(dot + 1)]
}

export function knownKeys(scope: string): string[] {
  const own = STYLE_TOKENS[scope] ?? STYLE_COMPONENTS[scope]?.settings
  return own ? Object.keys(own) : []
}

/* ── colour and contrast ─────────────────────────────────────────────────── */

const DEFAULT_PALETTE: Record<ColorRole, string> = {
  background: "#ffffff",
  surface: "#ffffff",
  text: "#111827",
  text_muted: "#6b7280",
  primary: "#7c3aed",
  on_primary: "#ffffff",
  secondary: "#111827",
  on_secondary: "#ffffff",
  accent: "#f59e0b",
  border: "#e5e7eb",
  link: "#111827",
  sale: "#b91c1c",
  success: "#15803d",
  error: "#b91c1c",
}

/** Brand colour tokens that stand in for a palette role nobody set. */
const BRAND_FALLBACK: Partial<Record<ColorRole, string>> = {
  background: "background",
  surface: "muted",
  text: "text",
  primary: "primary",
  secondary: "secondary",
  accent: "accent",
  border: "border",
}

/** The palette a store would draw: styles first, then the brand colours, then the storefront's own defaults. */
export function resolvePalette(styles: ShellStyles | undefined, brand?: Partial<ShellBrand>): Record<ColorRole, string> {
  const out = { ...DEFAULT_PALETTE }
  const brandColors = (brand?.colors ?? {}) as Record<string, unknown>
  for (const role of COLOR_ROLES) {
    const fromBrand = BRAND_FALLBACK[role]
    if (fromBrand && isHex(brandColors[fromBrand])) out[role] = brandColors[fromBrand] as string
  }
  if (out.link === DEFAULT_PALETTE.link && isHex(brandColors.text)) out.link = brandColors.text as string
  const palette = styles?.values?.palette ?? {}
  for (const role of COLOR_ROLES) {
    if (isHex(palette[role])) out[role] = palette[role] as string
  }
  return out
}

function isHex(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)
}

function resolveColor(value: unknown, palette: Record<ColorRole, string>): string | null {
  if (isHex(value)) return value
  if (typeof value === "string" && (COLOR_ROLES as readonly string[]).includes(value)) {
    return palette[value as ColorRole]
  }
  return null
}

function luminance(hexValue: string): number {
  const n = parseInt(hexValue.slice(1), 16)
  const channel = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

export const MIN_CONTRAST = 4.5
/** Large text (headings): the lower bar. */
export const LARGE_TEXT_CONTRAST = 3

/** The nearest colour to `fg` (darker or lighter, keeping its hue) that passes on `bg`. */
export function nearestPassing(fg: string, bg: string, min = MIN_CONTRAST): string {
  const n = parseInt(fg.slice(1), 16)
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  const toward = (target: number) => {
    for (let step = 1; step <= 20; step++) {
      const t = step / 20
      const mixed = rgb.map((c) => Math.round(c + (target - c) * t))
      const candidate = "#" + mixed.map((c) => c.toString(16).padStart(2, "0")).join("")
      if (contrastRatio(candidate, bg) >= min) return { candidate, t }
    }
    return null
  }
  const darker = toward(0)
  const lighter = toward(255)
  const best = [darker, lighter].filter(Boolean).sort((a, b) => a!.t - b!.t)[0]
  return best ? best.candidate : luminance(bg) > 0.18 ? "#000000" : "#ffffff"
}

/** A colour near `fg` that passes on EVERY background given (a gradient's ends and its worst point), or null. */
export function nearestPassingAll(fg: string, backgrounds: string[]): string | null {
  const passes = (c: string) => backgrounds.every((bg) => contrastRatio(c, bg) >= MIN_CONTRAST)
  const candidates = [...backgrounds.map((bg) => nearestPassing(fg, bg)), "#000000", "#ffffff"]
  return candidates.find(passes) ?? null
}

/** Text drawn on a background: [label, text colour path or value, background path or value]. */
type Pair = {
  where: string
  text: unknown
  on: unknown
  textPath: string
  /** The rest of a gradient's colours, in order after `on`. */
  gradient?: unknown[]
  /** Lowest ratio allowed; MIN_CONTRAST unless this is large text. */
  min?: number
}

/** A scope's gradient colours in order (2-4), or null when it has none (or half of one). */
function gradientOf(v: Record<string, Record<string, unknown>>, scope: string): unknown[] | null {
  const own = v[scope] ?? {}
  if (own.gradient_from === undefined || own.gradient_to === undefined) return null
  return [own.gradient_from, own.gradient_via, own.gradient_via_2, own.gradient_to].filter((c) => c !== undefined)
}

/** Colour `t` (0-1) of the way from `a` to `b`, mixed the way a browser draws a gradient. */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16)
  const pb = parseInt(b.slice(1), 16)
  const ch = (shift: number) => {
    const ca = (pa >> shift) & 255
    const cb = (pb >> shift) & 255
    return Math.round(ca + (cb - ca) * t).toString(16).padStart(2, "0")
  }
  return `#${ch(16)}${ch(8)}${ch(0)}`
}

/**
 * The hardest-to-read colour along a gradient (its colours in order) for text
 * `fg`. Every colour can pass while the run between two of them does not
 * (mid-grey text on black-to-white), so the whole run is sampled.
 */
export function worstOnGradient(fg: string, stops: string[]): { color: string; ratio: number } {
  let worst = { color: stops[0], ratio: contrastRatio(fg, stops[0]) }
  for (let s = 0; s + 1 < stops.length; s++) {
    for (let i = 1; i <= 16; i++) {
      const c = mixHex(stops[s], stops[s + 1], i / 16)
      const ratio = contrastRatio(fg, c)
      if (ratio < worst.ratio) worst = { color: c, ratio }
    }
  }
  return worst
}

function pairs(styles: ShellStyles): Pair[] {
  const v = styles.values ?? {}
  const get = (scope: string, key: string) => v[scope]?.[key]
  const out: Pair[] = [
    { where: "body text", text: get("palette", "text") ?? "text", on: get("palette", "background") ?? "background", textPath: "palette.text" },
    { where: "text on the main colour", text: get("palette", "on_primary") ?? "on_primary", on: get("palette", "primary") ?? "primary", textPath: "palette.on_primary" },
    { where: "text on the second colour", text: get("palette", "on_secondary") ?? "on_secondary", on: get("palette", "secondary") ?? "secondary", textPath: "palette.on_secondary" },
  ]
  for (const button of ["button_primary", "button_secondary"]) {
    const style = get(button, "style") ?? "filled"
    const onPrimary = button === "button_primary"
    const fill = get(button, "fill") ?? (onPrimary ? "primary" : "secondary")
    const label = get(button, "text") ?? (style === "filled" ? (onPrimary ? "on_primary" : "on_secondary") : fill)
    out.push({
      where: `${button.replace("_", " ")} label`,
      text: label,
      on: style === "filled" ? fill : get("palette", "background") ?? "background",
      textPath: `${button}.text`,
    })
    // A gradient replaces the box of a filled button: the label sits on all of it.
    const g = gradientOf(v, button)
    if (g && style === "filled") {
      out.push({
        where: `${button.replace("_", " ")} label on its gradient`,
        text: get(button, "text") ?? (onPrimary ? "on_primary" : "on_secondary"),
        on: g[0],
        gradient: g.slice(1),
        textPath: `${button}.text`,
      })
    }
  }
  const heroGradient = gradientOf(v, "hero")
  if (heroGradient) {
    out.push({ where: "hero text on its gradient", text: get("hero", "text") ?? "text", on: heroGradient[0], gradient: heroGradient.slice(1), textPath: "hero.text" })
  }
  // Headings are large text: 3:1 is the rule, which lets a brand colour through.
  if (get("type", "heading_color") !== undefined) {
    out.push({ where: "headings", text: get("type", "heading_color"), on: get("palette", "background") ?? "background", textPath: "type.heading_color", min: LARGE_TEXT_CONTRAST })
  }
  for (const component of ["header", "announcement", "nav", "footer", "cart", "cart_drawer", "checkout", "empty_state", "page", "account"]) {
    if (get(component, "text") === undefined && get(component, "background") === undefined) continue
    out.push({
      where: `${component.replace("_", " ")} text`,
      text: get(component, "text") ?? "text",
      on: get(component, "background") ?? (component === "cart_drawer" ? "surface" : "background"),
      textPath: `${component}.text`,
    })
  }
  return out
}

/**
 * Text colours below 4.5:1 on what they sit on. Only pairs with at least one
 * side set in `styles` are judged: a store is never refused for brand colours
 * it already had before styles existed.
 */
export function contrastErrors(styles: ShellStyles | undefined, brand?: Partial<ShellBrand>, basePath = "styles"): ShellError[] {
  if (!styles?.values) return []
  const palette = resolvePalette(styles, brand)
  const errors: ShellError[] = []
  for (const pair of pairs(styles)) {
    const involvesStyles = typeof pair.text === "string" || typeof pair.on === "string"
    if (!involvesStyles) continue
    const fg = resolveColor(pair.text, palette)
    const bg = resolveColor(pair.on, palette)
    if (!fg || !bg) continue
    if (pair.gradient) {
      // A gradient is always something the store set: judged along its whole run.
      const rest = pair.gradient.map((c) => resolveColor(c, palette))
      if (rest.some((c) => !c)) continue
      const stops = [bg, ...(rest as string[])]
      const worst = worstOnGradient(fg, stops)
      if (worst.ratio < MIN_CONTRAST) {
        const suggestion = nearestPassingAll(fg, [...stops, worst.color])
        const run = stops.join(" to ")
        errors.push({
          path: `${basePath}.${pair.textPath}`,
          code: "low_contrast",
          expected: `contrast of at least ${MIN_CONTRAST}:1 for ${pair.where}, along the whole gradient`,
          got: `${fg} on ${worst.color} (gradient ${run}) = ${worst.ratio.toFixed(2)}:1`,
          message: `${pair.where} is hard to read: ${fg} on ${worst.color}, a colour along the gradient ${run}, is ${worst.ratio.toFixed(2)}:1, below ${MIN_CONTRAST}:1. ${
            suggestion ? `A text colour that passes on the whole gradient is ${suggestion}.` : "No text colour passes on the whole gradient: bring its colours closer together."
          }`,
        })
      }
      continue
    }
    // Pairs made only of untouched defaults (role names nobody set) are not judged.
    if (!touches(styles, pair)) continue
    const ratio = contrastRatio(fg, bg)
    const min = pair.min ?? MIN_CONTRAST
    if (ratio < min) {
      const suggestion = nearestPassing(fg, bg, min)
      errors.push({
        path: `${basePath}.${pair.textPath}`,
        code: "low_contrast",
        expected: `contrast of at least ${min}:1 for ${pair.where}`,
        got: `${fg} on ${bg} = ${ratio.toFixed(2)}:1`,
        message: `${pair.where} is hard to read: ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${min}:1. The nearest colour that passes is ${suggestion}.`,
      })
    }
  }
  return errors
}

function touches(styles: ShellStyles, pair: Pair): boolean {
  const v = styles.values ?? {}
  const roleSet = (x: unknown) =>
    typeof x === "string" && !isHex(x) ? v.palette?.[x] !== undefined : isHex(x)
  return roleSet(pair.text) || roleSet(pair.on)
}

/* ── validation ──────────────────────────────────────────────────────────── */

const isPlainObject = (v: unknown): v is Record<string, any> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

const describeGot = (v: unknown) => {
  try {
    const s = JSON.stringify(v)
    return s === undefined ? String(v) : s.length > 80 ? s.slice(0, 77) + "..." : s
  } catch {
    return String(v)
  }
}

/** Checks a whole `styles` object as stored in a shell document. */
export function validateStyles(styles: unknown, brand?: Partial<ShellBrand>): ShellError[] {
  const errors: ShellError[] = []
  const e = (path: string, code: string, expected: string, got: unknown, message?: string) =>
    errors.push({ path, code, expected, got: describeGot(got), message: message ?? `${path}: expected ${expected}` })

  if (!isPlainObject(styles)) {
    e("styles", "invalid_type", "an object { drawing?, values? }", styles)
    return errors
  }
  for (const key of Object.keys(styles)) {
    if (key !== "drawing" && key !== "values") e(`styles.${key}`, "unknown_key", "drawing or values", key)
  }
  if (styles.drawing !== undefined && !(DRAWINGS as readonly string[]).includes(styles.drawing)) {
    e("styles.drawing", "invalid_value", DRAWINGS.join(" or "), styles.drawing)
  }
  if (styles.values !== undefined) {
    if (!isPlainObject(styles.values)) {
      e("styles.values", "invalid_type", "an object of scope -> settings", styles.values)
      return errors
    }
    let count = 0
    for (const scope of Object.keys(styles.values)) {
      const path = `styles.values.${scope}`
      if (!STYLE_SCOPES.includes(scope)) {
        e(path, "unknown_scope", `one of: ${STYLE_SCOPES.join(", ")}`, scope)
        continue
      }
      const values = styles.values[scope]
      if (!isPlainObject(values)) {
        e(path, "invalid_type", "an object", values)
        continue
      }
      for (const key of Object.keys(values)) {
        count++
        const setting = styleSetting(`${scope}.${key}`)
        if (!setting) {
          e(`${path}.${key}`, "unknown_style", `one of: ${knownKeys(scope).join(", ")}`, key)
          continue
        }
        const parsed = setting.schema.safeParse(values[key])
        if (!parsed.success) {
          e(`${path}.${key}`, "invalid_value", parsed.error.issues[0]?.message ?? "a valid value", values[key])
        }
      }
    }
    if (count > MAX_STYLE_VALUES) {
      e("styles.values", "too_many", `at most ${MAX_STYLE_VALUES} style values`, `${count}`)
    }
  }
  if (errors.length === 0 && isPlainObject(styles.values)) {
    // A gradient is both ends or nothing: half of one would silently draw flat.
    for (const scope of GRADIENT_SCOPES) {
      const own = styles.values[scope]
      if (!isPlainObject(own)) continue
      const has = (key: string) => own[key] !== undefined
      const path = `styles.values.${scope}`
      if (has("gradient_from") !== has("gradient_to")) {
        const missing = has("gradient_from") ? "gradient_to" : "gradient_from"
        e(`${path}.${missing}`, "incomplete_gradient", "both gradient_from and gradient_to", undefined, `${scope}: a gradient needs both ends. Set ${scope}.${missing} too, or unset the other end.`)
      } else if (!has("gradient_from")) {
        for (const key of ["gradient_via", "gradient_via_2", "gradient_direction", "gradient_midpoint"]) {
          if (has(key)) e(`${path}.${key}`, "incomplete_gradient", "gradient_from and gradient_to set first", own[key], `${scope}.${key} does nothing without ${scope}.gradient_from and ${scope}.gradient_to.`)
        }
      } else {
        if (has("gradient_via_2") && !has("gradient_via"))
          e(`${path}.gradient_via`, "incomplete_gradient", "gradient_via before gradient_via_2", undefined, `${scope}: a third colour goes in gradient_via; gradient_via_2 is only for a fourth.`)
        if (has("gradient_midpoint") && has("gradient_via"))
          e(`${path}.gradient_midpoint`, "incomplete_gradient", "no midpoint on a gradient of three or four colours", own.gradient_midpoint, `${scope}.gradient_midpoint only moves a two-colour gradient. Unset it, or unset ${scope}.gradient_via.`)
      }
    }
  }
  if (errors.length === 0) errors.push(...contrastErrors(styles as ShellStyles, brand))
  return errors
}

/* ── description for a model ─────────────────────────────────────────────── */

const schemaWord = (schema: z.ZodType): string => {
  const any = schema as any
  if (typeof any.description === "string" && any.description) return any.description
  const type = any.def?.type ?? any._def?.type
  if (type === "enum") return (any.options as string[]).join("|")
  if (type === "boolean") return "true|false"
  if (type === "number") return `number ${any.minValue}-${any.maxValue}`
  if (type === "string") return `text up to ${any.maxLength ?? "?"} characters`
  return "value"
}

/** Compact, model-readable description of every style path. */
export function describeStyles() {
  const tokens: Record<string, Record<string, string>> = {}
  for (const [scope, settings] of Object.entries(STYLE_TOKENS)) {
    tokens[scope] = {}
    for (const [key, s] of Object.entries(settings)) tokens[scope][key] = `${schemaWord(s.schema)}: ${s.description}${NOT_DRAWN_STYLES.has(`${scope}.${key}`) ? " Not drawn yet." : ""}`
  }
  const commonKeys = Object.keys(COMMON)
  const components: Record<string, { description: string; own: Record<string, string> }> = {}
  for (const [scope, c] of Object.entries(STYLE_COMPONENTS)) {
    const own: Record<string, string> = {}
    for (const [key, s] of Object.entries(c.settings)) {
      if (COMMON[key] && c.settings[key] === COMMON[key]) continue
      own[key] = `${schemaWord(s.schema)}: ${s.description}${NOT_DRAWN_STYLES.has(`${scope}.${key}`) ? " Not drawn yet." : ""}`
    }
    components[scope] = { description: `${c.description}${NOT_DRAWN_STYLES.has(scope) ? " Not drawn yet." : ""}`, own }
  }
  const common: Record<string, string> = {}
  for (const key of commonKeys) common[key] = `${schemaWord(COMMON[key].schema)}: ${COMMON[key].description}`
  return {
    how_it_works: [
      "Styles are addressed scope.key, e.g. palette.surface, type.h1_size, button_primary.fill, header.background, cart.heading.",
      "Change them with the set_style operation in apply_storefront_shell_ops: { op: 'set_style', set: { 'header.background': 'surface' }, unset: ['nav.case'] }.",
      `A colour is a hex such as #5b3462 or a role name (${COLOR_ROLES.join(", ")}); a role follows the palette, so changing palette.primary recolours everything that names 'primary'.`,
      "A length is px or rem within the range given; scales are none|xs|sm|md|lg|xl.",
      `Body, button, header, footer, cart, checkout and empty-state text below ${MIN_CONTRAST}:1 contrast is refused, with the nearest colour that passes.`,
      `A gradient (${GRADIENT_SCOPES.join(", ")}) is gradient_from + gradient_to (both, colours like any other), optional gradient_via and gradient_via_2 for a third and fourth colour between them, gradient_direction (${GRADIENT_DIRECTIONS.join("|")}) and, for two colours, gradient_midpoint (20-80). Text on it must pass ${MIN_CONTRAST}:1 along the whole gradient, not only at each colour.`,
      "drawing: 'classic' (default) keeps today's look; 'shell' draws these styles. Switch with the set_drawing operation, only when the partner asks; it changes the live shop only after publish.",
      "Styles are drawn ONLY on a store whose drawing is 'shell'. On a classic store they are saved and versioned but not shown. A setting marked 'Not drawn yet' is never shown. Say so; never tell a partner a style is live unless it is.",
      "Turning the shell drawing on changes the whole look of the live shop once published (colours, fonts, header, footer, home): only on the partner's clear word, after they have seen a preview.",
    ],
    color_roles: [...COLOR_ROLES],
    tokens,
    component_common_settings: common,
    components,
  }
}
