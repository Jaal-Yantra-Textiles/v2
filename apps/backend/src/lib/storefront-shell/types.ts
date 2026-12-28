/**
 * The shell document: one store's look, as data.
 *
 * A store is a SHELL of REGIONS (header, footer, home, product page, cart).
 * Each region is an ordered list of ELEMENTS. An element has a stable id, a
 * type from the fixed catalogue, an optional variant and its settings. Brand
 * tokens (colours, type, radius, motion) sit beside the regions and apply to
 * the whole store.
 *
 * Nothing in here is code: the storefront looks each `type` up in its own
 * catalogue of components and skips what it does not know.
 */

export const SHELL_SCHEMA_VERSION = 1

export const SHELL_REGIONS = ["header", "footer", "home", "product", "cart"] as const
export type ShellRegion = (typeof SHELL_REGIONS)[number]

export type ShellElement = {
  /** Stable, unique across the whole document. Never reused for another element. */
  id: string
  /** A type from the element catalogue. */
  type: string
  /** One of the type's allowed variants. Absent = the type's default look. */
  variant?: string
  /** Kept in the document but not shown. Absent or false = shown. */
  hidden?: boolean
  settings: Record<string, unknown>
}

export const BRAND_GROUPS = [
  "identity",
  "colors",
  "typography",
  "buttons",
  "radius",
  "spacing",
  "motion",
] as const
export type BrandGroup = (typeof BRAND_GROUPS)[number]

export type ShellBrand = Record<BrandGroup, Record<string, unknown>>

/**
 * A page the partner adds (About, Our story, Size guide): a title, an address
 * and its own ordered list of elements. Served at /pages/<slug>.
 */
export type ShellPage = {
  /** Stable; shares one namespace with element ids. Menu links use `page:<id>`. */
  id: string
  /** The address: /pages/<slug>. Unique among pages. */
  slug: string
  title: string
  seo?: { title?: string; description?: string }
  /** Kept but not served. */
  hidden?: boolean
  elements: ShellElement[]
}

import type { ShellStyles } from "./styles"

export type ShellDoc = {
  schema_version: number
  brand: ShellBrand
  regions: Record<ShellRegion, ShellElement[]>
  /** Custom pages. Absent = none. */
  pages?: ShellPage[]
  /**
   * Deep styling (#3033): store-wide style tokens, per-component overrides and
   * the per-store drawing switch. Absent = none, drawn the classic way.
   */
  styles?: ShellStyles
  /**
   * Keys found in an old theme that the shell has no place for. Carried only
   * so the old-theme view (`toLegacyTheme`) gives them back unchanged. No
   * operation can write here and a shell renderer must never read it.
   */
  legacy_extras?: Record<string, unknown>
}

/**
 * One problem, written so a model (or a person) can fix the input:
 * where it is, what was expected there, and what was found.
 */
export type ShellError = {
  /** Which operation failed (index in the list). Absent for document errors. */
  op_index?: number
  /** Where: e.g. `regions.home[2].settings.cta_link` or `ops[1].set.cta_link`. */
  path: string
  code: string
  expected?: string
  got?: string
  message: string
}

export const MAX_ELEMENTS_PER_REGION = 40
/** Size cap of the whole document as JSON, in characters. */
export const MAX_DOC_CHARS = 256_000
export const MAX_LEGACY_EXTRAS_CHARS = 16_000
export const MAX_OPS_PER_CALL = 50
export const MAX_PAGES = 20

export const PAGE_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const MAX_PAGE_SLUG_CHARS = 64
export const PAGE_SLUG_RULE =
  "a page address: lowercase letters and digits, words joined by single hyphens, at most 64 characters (e.g. our-story)"
/** Addresses the shop itself uses; a page may not take one. */
export const RESERVED_PAGE_SLUGS = [
  "account",
  "api",
  "cart",
  "categories",
  "checkout",
  "collections",
  "home",
  "order",
  "orders",
  "pages",
  "products",
  "search",
  "store",
] as const
/** A link to a custom page is written `page:<page id>`, never as its address. */
export const PAGE_LINK_PREFIX = "page:"

export const ELEMENT_ID_PATTERN = /^[a-z][a-z0-9_-]{0,47}$/
export const ELEMENT_ID_RULE =
  "an id: lowercase letter first, then lowercase letters, digits, _ or -, at most 48 characters"
