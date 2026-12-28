/**
 * Store shell storage: the pure rules (#3033).
 *
 * Nothing here touches the database. These are the decisions the storage
 * layer makes, written as plain functions so each one has a test:
 *
 *  - what is written to `website.theme` when a version is published;
 *  - how to tell that the theme was changed by the OLD editor afterwards;
 *  - how an old-editor edit is taken into the shell WITHOUT losing what the
 *    old theme cannot say (custom pages, shell-only blocks);
 *  - which page addresses are already taken by the website's own CMS pages.
 *
 * The shell document is the source of truth. A shell is never rebuilt from a
 * theme the shell itself wrote: `mergeLegacyEdit` is the single exception, it
 * runs only when the old theme route has just written a different theme, and
 * it starts from the published document.
 */
import {
  convertLegacyTheme,
  ELEMENT_CATALOGUE,
  fromLegacyTheme,
  SHELL_REGIONS,
  ShellDoc,
  ShellError,
  ShellOp,
  STOREFRONT_SHELL_KEY,
  toLegacyTheme,
  toStorefrontShell,
  validateShell,
} from "../storefront-shell"

export type Theme = Record<string, any>

/** JSON with keys in a fixed order: Postgres jsonb gives them back reordered. */
export function canonicalJson(value: unknown): string {
  const sort = (v: any): any => {
    if (Array.isArray(v)) return v.map(sort)
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {}
      for (const key of Object.keys(v).sort()) {
        if (v[key] !== undefined) out[key] = sort(v[key])
      }
      return out
    }
    return v
  }
  return JSON.stringify(sort(value))
}

/** The stored theme without the part only the shell writes. */
export function themeWithoutShell(theme: unknown): Theme {
  if (!theme || typeof theme !== "object" || Array.isArray(theme)) return {}
  const { [STOREFRONT_SHELL_KEY]: _shell, ...rest } = theme as Theme
  return rest
}

/**
 * What a published version puts in `website.theme`: the old-theme view, which
 * today's storefront reads, plus the `shell` key for a shell-aware one.
 */
export function publishedTheme(doc: ShellDoc): Theme {
  return { ...toLegacyTheme(doc), [STOREFRONT_SHELL_KEY]: toStorefrontShell(doc) }
}

/**
 * Take an edit made through the OLD theme editor into the shell.
 *
 * The old theme is converted, then everything it has no words for is carried
 * over from the published document: custom pages, and blocks the old theme
 * cannot describe, back at the place they had, and the styles. Returns null when the result
 * is not a valid shell (the caller then records nothing).
 */
export function mergeLegacyEdit(published: ShellDoc, theme: unknown): ShellDoc | null {
  const doc = fromLegacyTheme(themeWithoutShell(theme))
  const taken = new Set<string>()
  for (const region of SHELL_REGIONS) for (const el of doc.regions[region]) taken.add(el.id)

  for (const region of SHELL_REGIONS) {
    const before = published.regions[region] ?? []
    before.forEach((el, index) => {
      if (ELEMENT_CATALOGUE[el.type]?.legacy) return
      if (taken.has(el.id)) return
      const list = doc.regions[region]
      list.splice(Math.min(index, list.length), 0, JSON.parse(JSON.stringify(el)))
      taken.add(el.id)
    })
  }
  if (published.pages?.length) {
    const pages = published.pages.filter((page) => !taken.has(page.id))
    if (pages.length) doc.pages = JSON.parse(JSON.stringify(pages))
  }
  // The old theme has no words for styles or the drawing switch: carry them.
  if (published.styles) doc.styles = JSON.parse(JSON.stringify(published.styles))
  return validateShell(doc).ok ? doc : null
}

export type CmsPageRef = { id: string; slug: string; title?: string | null }

/**
 * A custom page may not take the address of one of the website's own CMS
 * pages: both are served at /pages/<slug>. Refused when the page is written,
 * so nothing has to decide between them when the shop is drawn.
 *
 * Only addresses this change INTRODUCES are judged (`before` = the document
 * the change was made from), so a clash that already existed does not block
 * unrelated edits.
 */
export function slugClashErrors(
  doc: ShellDoc,
  cmsPages: ReadonlyArray<CmsPageRef>,
  options: { before?: ShellDoc | null; ops?: ReadonlyArray<ShellOp | Record<string, any>> } = {}
): ShellError[] {
  const bySlug = new Map<string, CmsPageRef>()
  for (const page of cmsPages) if (page.slug) bySlug.set(String(page.slug).toLowerCase(), page)
  const had = new Set((options.before?.pages ?? []).map((p) => `${p.id}\u0000${p.slug}`))
  const errors: ShellError[] = []
  ;(doc.pages ?? []).forEach((page, index) => {
    if (had.has(`${page.id}\u0000${page.slug}`)) return
    const clash = bySlug.get(page.slug.toLowerCase())
    if (!clash) return
    const opIndex = (options.ops ?? []).findIndex(
      (op: any) =>
        (op?.op === "add_page" && op?.slug === page.slug) ||
        (op?.op === "update_page" && op?.set?.slug === page.slug)
    )
    errors.push({
      path: `pages[${index}].slug`,
      code: "slug_taken",
      expected: "an address no other page of this store uses",
      got: page.slug,
      message: `/pages/${page.slug} is already the address of the page "${clash.title || clash.slug}" (${clash.id}) made in the Pages section; choose another slug, or change that page instead`,
      ...(opIndex >= 0 ? { op_index: opIndex } : {}),
    } as ShellError)
  })
  return errors
}

/**
 * Errors as lines a model (or a person) can act on. The MCP proxy cuts the
 * structured `details` of a failed call short, but passes `message` whole, so
 * the refusal has to be readable from the message alone.
 */
export function renderShellErrors(errors: ReadonlyArray<ShellError>, limit = 12): string {
  const lines = errors.slice(0, limit).map((e: any) => {
    const where = [e.op_index !== undefined ? `op ${e.op_index}` : null, e.path || null].filter(Boolean).join(" at ")
    const detail = [e.expected ? `expected ${e.expected}` : null, e.got !== undefined ? `got ${e.got}` : null]
      .filter(Boolean)
      .join(", ")
    return `- [${e.code}] ${where ? `${where}: ` : ""}${e.message}${detail ? ` (${detail})` : ""}`
  })
  if (errors.length > limit) lines.push(`- … and ${errors.length - limit} more`)
  return lines.join("\n")
}

/** Every value in `stored` is still there, unchanged, in `back` (which may hold more). */
function keptWithin(stored: unknown, back: unknown): boolean {
  if (stored === undefined) return true
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    if (!back || typeof back !== "object" || Array.isArray(back)) return false
    return Object.keys(stored).every((key) => keptWithin((stored as any)[key], (back as any)[key]))
  }
  return canonicalJson(stored) === canonicalJson(back)
}

export type ShellConversionReport = {
  /** The theme reads as a valid shell. */
  valid: boolean
  errors: ShellError[]
  /** What the conversion dropped or rewrote, with the reason. */
  notes: Array<{ path: string; action: "dropped" | "rewritten"; reason: string }>
  /** Writing the shell back as a theme keeps every stored value as it is. */
  round_trip_exact: boolean
  /** Top-level theme keys under which a stored value would read back differently or be lost. */
  changed_keys: string[]
  /**
   * Top-level keys that only GAIN values: settings the theme left out, which
   * the shell writes out as the default the storefront already uses.
   */
  defaults_written: string[]
  blocks: number
}

/**
 * What converting one stored theme into a shell would do. In memory only:
 * the report-only job runs this over every website before any store is
 * moved, so nothing is dropped or rewritten without having been listed.
 */
export function shellConversionReport(theme: unknown): ShellConversionReport {
  const stored = themeWithoutShell(theme)
  const { doc, notes } = convertLegacyTheme(stored)
  const check = validateShell(doc)
  const back = check.ok ? toLegacyTheme(doc) : {}
  const keys = [...new Set([...Object.keys(stored), ...Object.keys(back)])].sort()
  const differs = keys.filter((key) => canonicalJson(stored[key]) !== canonicalJson(back[key]))
  const changed_keys = differs.filter((key) => !keptWithin(stored[key], back[key]))
  const defaults_written = differs.filter((key) => keptWithin(stored[key], back[key]))
  return {
    valid: check.ok,
    errors: check.errors,
    notes,
    round_trip_exact: check.ok && changed_keys.length === 0,
    changed_keys: check.ok ? changed_keys : [],
    defaults_written: check.ok ? defaults_written : [],
    blocks: SHELL_REGIONS.reduce((n, region) => n + doc.regions[region].length, 0),
  }
}
