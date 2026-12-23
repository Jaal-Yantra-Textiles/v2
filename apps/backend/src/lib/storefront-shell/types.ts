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

export type ShellDoc = {
  schema_version: number
  brand: ShellBrand
  regions: Record<ShellRegion, ShellElement[]>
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

export const ELEMENT_ID_PATTERN = /^[a-z][a-z0-9_-]{0,47}$/
export const ELEMENT_ID_RULE =
  "an id: lowercase letter first, then lowercase letters, digits, _ or -, at most 48 characters"
