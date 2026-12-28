/**
 * Between today's theme document and the shell.
 *
 *   fromLegacyTheme(theme) -> ShellDoc   read an old theme as a shell
 *   toLegacyTheme(doc)     -> theme      write a shell as an old theme
 *
 * `toLegacyTheme` is what lets the storefront stay exactly as it is while the
 * store of record becomes the shell: the backend keeps handing the storefront
 * the old shape, produced from the shell.
 *
 * Both directions are driven by the `legacy` binding on each catalogue entry
 * and brand token, so there is one table to keep right, not two functions.
 *
 * What comes back different after theme -> shell -> theme (tested one by one
 * in `legacy.unit.spec.ts`; what the shop SHOWS is the same in every case
 * except values the new safety rules refuse):
 *   - defaults become explicit: a missing `sections_order` comes back as the
 *     order the storefront already used, and the on/off switches
 *     (`show_featured_collections`, `show_categories`, `show_tabs`,
 *     `show_related_products`, `detail_band.enabled`,
 *     `show_free_shipping_bar`) come back as true/false;
 *   - a switched-off or unlisted collections/categories section comes back
 *     listed in the order with its switch off;
 *   - an empty settings object (`faq: {}`) is dropped, and a newsletter listed
 *     in the order with no settings (which shows nothing today) is unlisted;
 *   - a section listed twice is listed once; an unknown section name is dropped;
 *   - a value the shell refuses (`javascript:` link, non-hex colour, unknown
 *     key inside a list entry, a list over its limit) is dropped; a
 *     `/cdn-cgi/image/` photo URL is unwrapped; HTML tags are stripped from
 *     text. Each of these is reported in `notes`.
 */
import { ColorRole, Drawing, resolvePalette } from "./styles"
import { BRAND_TOKENS, emptyBrand, splitTokenPath } from "./brand"
import {
  DEFAULT_HOME_SECTIONS_ORDER,
  ELEMENT_CATALOGUE,
  ElementDefinition,
  HOME_SECTION_NAMES,
  settingKeys,
} from "./catalogue"
import { cloneJson, isPlainObject, joinPath, preview, valueAt } from "./errors"
import { collectRefs } from "./refs"
import { isCdnCgiWrapped, isPlainText, pageIdOfLink, stripTags, unwrapCdnCgi } from "./safe-values"
import {
  MAX_LEGACY_EXTRAS_CHARS,
  SHELL_REGIONS,
  SHELL_SCHEMA_VERSION,
  ShellDoc,
  ShellElement,
  ShellPage,
} from "./types"

export type LegacyTheme = Record<string, any>

export type LegacyNote = {
  /** Where in the OLD theme (or, for refused values, in the new element). */
  path: string
  action: "dropped" | "rewritten"
  reason: string
}

const HOME = ["home_sections"]
const ORDER_KEY = "sections_order"
/** The theme key under which the backend may ship `toStorefrontShell(doc)`. */
export const STOREFRONT_SHELL_KEY = "shell"
/** Where the storefront serves a custom page. */
export const pagePath = (slug: string): string => `/pages/${slug}`

/**
 * A copy of the document in which every `page:<id>` link is the page's real
 * address. A link to a hidden or missing page becomes "/" rather than a 404.
 */
export function resolvePageLinks(doc: ShellDoc): ShellDoc {
  const out = cloneJson(doc)
  const pages = new Map((out.pages ?? []).map((page) => [page.id, page]))
  for (const ref of collectRefs(out)) {
    if (ref.kind !== "link") continue
    const pageId = pageIdOfLink(ref.value)
    if (pageId === null) continue
    const page = pages.get(pageId)
    const holder = valueAt(out, ref.segments.slice(0, -1)) as any
    holder[ref.segments[ref.segments.length - 1] as any] =
      page && !page.hidden ? pagePath(page.slug) : "/"
  }
  return out
}

const pathKey = (path: string[]) => path.join(".")

/* ── theme -> shell ──────────────────────────────────────────────────────── */

/** Unwrap resizer URLs and strip tags, everywhere, before anything is read. */
function rewriteStrings(value: any, path: string, notes: LegacyNote[]): any {
  if (typeof value === "string") {
    let out = value
    if (isCdnCgiWrapped(out) && unwrapCdnCgi(out) !== out) {
      out = unwrapCdnCgi(out)
      notes.push({ path, action: "rewritten", reason: "photo URL taken out of its /cdn-cgi/image/ wrapper" })
    }
    if (!isPlainText(out)) {
      out = stripTags(out)
      notes.push({ path, action: "rewritten", reason: "HTML tags removed from text" })
    }
    return out
  }
  if (Array.isArray(value)) {
    return value.map((v, i) => rewriteStrings(v, `${path}[${i}]`, notes))
  }
  if (isPlainObject(value)) {
    const out: Record<string, any> = {}
    for (const key of Object.keys(value)) {
      out[key] = rewriteStrings(value[key], path ? `${path}.${key}` : key, notes)
    }
    return out
  }
  return value
}

/**
 * Make `value` pass `schema` by removing what does not: the smallest piece
 * each time (a field, a list entry, a list's overflow), noting every removal.
 * Returns undefined when nothing valid is left.
 */
function sanitize(schema: any, value: any, base: string, notes: LegacyNote[]): any {
  let current = cloneJson(value)
  for (let round = 0; round < 200; round++) {
    const parsed = schema.safeParse(current)
    if (parsed.success) return current
    const issue: any = parsed.error.issues[0]
    const path: PropertyKey[] = issue.path ?? []

    if (issue.code === "unrecognized_keys") {
      const holder = valueAt(current, path) as any
      for (const key of issue.keys ?? []) {
        delete holder[key]
        notes.push({
          path: joinPath(base, [...path, key]),
          action: "dropped",
          reason: "a key the shell has no place for",
        })
      }
      continue
    }
    if (issue.code === "too_big" && Array.isArray(valueAt(current, path))) {
      const list = valueAt(current, path) as any[]
      notes.push({
        path: joinPath(base, path),
        action: "dropped",
        reason: `list cut from ${list.length} to ${issue.maximum} entries`,
      })
      list.length = issue.maximum
      continue
    }

    // Remove the failing value. A missing required field cannot be removed,
    // so its holder goes instead (a menu link with no href is not a link).
    let target = [...path]
    if (valueAt(current, target) === undefined) target = target.slice(0, -1)
    if (target.length === 0) {
      notes.push({ path: base, action: "dropped", reason: `not valid: ${issue.message}` })
      return undefined
    }
    const holder = valueAt(current, target.slice(0, -1)) as any
    const last = target[target.length - 1]
    notes.push({
      path: joinPath(base, target),
      action: "dropped",
      reason: `${issue.message} (was ${preview(valueAt(current, target))})`,
    })
    if (Array.isArray(holder)) holder.splice(last as number, 1)
    else delete holder[last as string]
  }
  notes.push({ path: base, action: "dropped", reason: "could not be made valid" })
  return undefined
}

export function convertLegacyTheme(theme: unknown): { doc: ShellDoc; notes: LegacyNote[] } {
  const notes: LegacyNote[] = []
  const t: LegacyTheme = isPlainObject(theme) ? rewriteStrings(cloneJson(theme), "", notes) : {}

  /** Keys the shell understands, per old-theme object. */
  const known = new Map<string, Set<string>>()
  const mark = (path: string[], key: string) => {
    const k = pathKey(path)
    if (!known.has(k)) known.set(k, new Set())
    known.get(k)!.add(key)
    // An object the shell reads is itself a known key of its parent.
    if (path.length) mark(path.slice(0, -1), path[path.length - 1])
  }
  const objectAt = (path: string[]): Record<string, any> | undefined => {
    const v = path.length ? valueAt(t, path) : t
    return isPlainObject(v) ? v : undefined
  }

  const doc: ShellDoc = {
    schema_version: SHELL_SCHEMA_VERSION,
    brand: emptyBrand(),
    regions: { header: [], footer: [], home: [], product: [], cart: [] },
  }

  /* brand */
  for (const tokenPath of Object.keys(BRAND_TOKENS)) {
    const token = BRAND_TOKENS[tokenPath]
    const holderPath = token.legacy.slice(0, -1)
    const key = token.legacy[token.legacy.length - 1]
    mark(holderPath, key)
    const value = objectAt(holderPath)?.[key]
    if (value === undefined || value === null) continue
    const clean = sanitize(token.schema, value, [...holderPath, key].join("."), notes)
    if (clean === undefined) continue
    const [group, name] = splitTokenPath(tokenPath)!
    doc.brand[group][name] = clean
  }

  /* home order */
  mark(HOME, ORDER_KEY)
  const rawOrder = objectAt(HOME)?.[ORDER_KEY]
  let order: string[]
  if (Array.isArray(rawOrder)) {
    order = []
    rawOrder.forEach((name, i) => {
      const at = `home_sections.sections_order[${i}]`
      if (!HOME_SECTION_NAMES.includes(name)) {
        notes.push({ path: at, action: "dropped", reason: `unknown section ${preview(name)}` })
      } else if (order.includes(name)) {
        notes.push({ path: at, action: "dropped", reason: `section "${name}" listed twice` })
      } else {
        order.push(name)
      }
    })
  } else {
    order = [...DEFAULT_HOME_SECTIONS_ORDER]
  }

  /* elements */
  const unlistedHome: ShellElement[] = []
  const listedHome = new Map<string, ShellElement>()

  for (const def of Object.values(ELEMENT_CATALOGUE)) {
    const binding = def.legacy
    if (!binding) continue
    const holder = objectAt(binding.path)
    if (binding.path.length) mark(binding.path.slice(0, -1), binding.path[binding.path.length - 1])

    const raw: Record<string, unknown> = {}
    for (const key of settingKeys(def)) {
      const oldKey = binding.rename?.[key] ?? key
      mark(binding.path, oldKey)
      const value = holder?.[oldKey]
      if (value !== undefined && value !== null) raw[key] = value
    }

    let variant: string | undefined
    if (binding.variant) {
      mark(binding.variant.path, binding.variant.key)
      const value = objectAt(binding.variant.path)?.[binding.variant.key]
      if (typeof value === "string" && def.variants.includes(value)) variant = value
      else if (value !== undefined && value !== null) {
        notes.push({
          path: [...binding.variant.path, binding.variant.key].join("."),
          action: "dropped",
          reason: `not a variant of ${def.type}: ${preview(value)}`,
        })
      }
    }

    let flag: boolean | undefined
    if (binding.flag) {
      mark(binding.flag.path, binding.flag.key)
      const value = objectAt(binding.flag.path)?.[binding.flag.key]
      if (typeof value === "boolean") flag = value
      else if (value !== undefined && value !== null) {
        notes.push({
          path: [...binding.flag.path, binding.flag.key].join("."),
          action: "dropped",
          reason: `not true/false: ${preview(value)}`,
        })
      }
    }

    const settings = (sanitize(def.settings, raw, `${def.type}.settings`, notes) ?? {}) as Record<
      string,
      unknown
    >
    const hasData = Object.keys(settings).length > 0 || variant !== undefined || flag !== undefined
    // Only meaningful when the element owns its object (hero, banner, …).
    const ownObject = binding.section !== undefined && binding.path.join(".") !== "home_sections"
    const objectExists = ownObject && holder !== undefined

    const flagSaysShow = binding.flag ? flag ?? binding.flag.default_visible : true

    let exists: boolean
    let visible: boolean
    const listed = binding.section !== undefined && order.includes(binding.section)
    if (binding.section !== undefined) {
      const objectOk = binding.needs_object_to_show ? objectExists : true
      visible = listed && flagSaysShow && objectOk
      exists = listed || hasData || objectExists || binding.flag?.default_visible === true
    } else if (def.required) {
      exists = true
      visible = true
    } else {
      // Switch-backed parts of the product page and cart.
      visible = flagSaysShow
      exists = binding.flag?.default_visible === true || hasData
    }
    if (!exists) continue

    const element: ShellElement = { id: def.type, type: def.type, settings }
    if (variant !== undefined) element.variant = variant
    if (!visible) element.hidden = true

    if (binding.section !== undefined) {
      if (listed) listedHome.set(binding.section, element)
      else unlistedHome.push(element)
    } else {
      doc.regions[def.regions[0]].push(element)
    }
  }

  for (const name of order) {
    const element = listedHome.get(name)
    if (element) doc.regions.home.push(element)
  }
  doc.regions.home.push(...unlistedHome)

  /* whatever the shell has no place for */
  const extras: Record<string, any> = {}
  for (const [k, keys] of known) {
    const path = k ? k.split(".") : []
    const holder = path.length ? valueAt(t, path) : t
    if (holder === undefined || holder === null) continue
    if (!isPlainObject(holder)) {
      notes.push({ path: k, action: "dropped", reason: `expected an object, found ${preview(holder)}` })
      continue
    }
    for (const key of Object.keys(holder)) {
      if (key === "__proto__") continue
      // The shell-aware storefront's own view (see toStorefrontShell): written
      // beside the old theme by the backend, never part of the old theme.
      if (path.length === 0 && key === STOREFRONT_SHELL_KEY) continue
      if (keys.has(key) || holder[key] === undefined || holder[key] === null) continue
      let target = extras
      for (const part of path) target = target[part] ??= {}
      target[key] = holder[key]
    }
  }
  if (Object.keys(extras).length) {
    if (JSON.stringify(extras).length > MAX_LEGACY_EXTRAS_CHARS) {
      notes.push({ path: "", action: "dropped", reason: "unknown keys too large to carry" })
    } else {
      doc.legacy_extras = extras
    }
  }

  return { doc, notes }
}

export function fromLegacyTheme(theme: unknown): ShellDoc {
  return convertLegacyTheme(theme).doc
}

/** A valid starting document: what a store with no theme shows today. */
export function emptyShell(): ShellDoc {
  return fromLegacyTheme({})
}

/* ── shell -> theme ──────────────────────────────────────────────────────── */

function ensure(root: LegacyTheme, path: string[]): Record<string, any> {
  let cur = root
  for (const part of path) {
    if (!isPlainObject(cur[part])) cur[part] = {}
    cur = cur[part]
  }
  return cur
}

/** Write one element into an old-theme object, where its binding says. */
function writeElement(out: LegacyTheme, def: ElementDefinition, element: ShellElement): void {
  const binding = def.legacy
  if (!binding) return
  if (binding.needs_object_to_show && !element.hidden) ensure(out, binding.path)
  for (const key of Object.keys(element.settings)) {
    ensure(out, binding.path)[binding.rename?.[key] ?? key] = cloneJson(element.settings[key])
  }
  if (binding.variant && element.variant !== undefined) {
    ensure(out, binding.variant.path)[binding.variant.key] = element.variant
  }
  if (binding.flag) {
    ensure(out, binding.flag.path)[binding.flag.key] = !element.hidden
  }
}

/**
 * The piece of old theme ONE element stands for, on its own. A storefront
 * whose components still read the old theme can draw any element anywhere
 * (a second hero, a block on a custom page) by laying this over the theme.
 * Empty for a type the old theme has no place for.
 */
export function elementLegacyTheme(element: ShellElement): LegacyTheme {
  const out: LegacyTheme = {}
  const def = ELEMENT_CATALOGUE[element.type]
  if (def?.legacy) {
    // The settings object is always present, so the component finds its place.
    ensure(out, def.legacy.path)
    writeElement(out, def, element)
  }
  return out
}

const firstOfType = (doc: ShellDoc, def: ElementDefinition): ShellElement | undefined =>
  doc.regions[def.regions[0]].find((el) => el.type === def.type)

export function toLegacyTheme(source: ShellDoc): LegacyTheme {
  // The old storefront follows links as written, so page links go out resolved.
  const doc = resolvePageLinks(source)
  const out: LegacyTheme = cloneJson(doc.legacy_extras ?? {})

  for (const tokenPath of Object.keys(BRAND_TOKENS)) {
    const [group, name] = splitTokenPath(tokenPath)!
    const value = doc.brand[group]?.[name]
    if (value === undefined) continue
    const legacy = BRAND_TOKENS[tokenPath].legacy
    ensure(out, legacy.slice(0, -1))[legacy[legacy.length - 1]] = cloneJson(value)
  }

  for (const def of Object.values(ELEMENT_CATALOGUE)) {
    const binding = def.legacy
    if (!binding) continue
    const element = firstOfType(doc, def)
    if (!element) {
      // The storefront shows these unless told not to, so "not in the shell"
      // has to be written down as "off".
      if (binding.flag?.default_visible) {
        ensure(out, binding.flag.path)[binding.flag.key] = false
      }
      continue
    }
    writeElement(out, def, element)
  }

  const order: string[] = []
  for (const element of doc.regions.home) {
    const binding = ELEMENT_CATALOGUE[element.type]?.legacy
    if (!binding?.section || order.includes(binding.section)) continue
    // A switched-off section keeps its place: its switch is what hides it.
    if (!element.hidden || binding.flag) order.push(binding.section)
  }
  ensure(out, HOME)[ORDER_KEY] = order

  return out
}

/**
 * Visible elements today's storefront cannot draw from the old-theme view.
 * An assistant must not tell a partner these are live.
 */
export function legacyGaps(doc: ShellDoc): Array<{ id: string; type: string; reason: string }> {
  const gaps: Array<{ id: string; type: string; reason: string }> = []
  // A store whose drawing is "shell" is drawn from the shell itself: every
  // block type, every block in order, and custom pages.
  if (doc.styles?.drawing === "shell") return gaps
  for (const region of SHELL_REGIONS) {
    const seen = new Set<string>()
    for (const element of doc.regions[region]) {
      if (element.hidden) continue
      const def = ELEMENT_CATALOGUE[element.type]
      if (!def?.legacy) {
        gaps.push({ id: element.id, type: element.type, reason: "the storefront cannot draw this type yet" })
      } else if (seen.has(element.type)) {
        gaps.push({ id: element.id, type: element.type, reason: "the storefront draws only the first of this type" })
      }
      seen.add(element.type)
    }
  }
  for (const page of doc.pages ?? []) {
    if (page.hidden) continue
    gaps.push({
      id: page.id,
      type: "page",
      reason: "custom pages are drawn only by a shell-aware storefront",
    })
  }
  return gaps
}

/* ── shell -> what a shell-aware storefront draws ────────────────────────── */

/** An element as shipped to the storefront: itself plus its old-theme piece. */
export type StorefrontElement = ShellElement & { legacy_theme: LegacyTheme }

export type StorefrontShell = {
  schema_version: number
  /** Visible home elements, in order. */
  home: StorefrontElement[]
  /** Visible pages with their visible elements. */
  pages: Array<Omit<ShellPage, "hidden" | "elements"> & { elements: StorefrontElement[] }>
  /**
   * Deep styling, only when the store has any. `palette` is every colour role
   * resolved (styles, then brand colours, then defaults), so the storefront
   * never has to repeat that rule. Absent = classic drawing, no styles.
   */
  styles?: {
    drawing: Drawing
    values: Record<string, Record<string, unknown>>
    palette: Record<ColorRole, string>
  }
}

/**
 * The part of the shell the OLD theme cannot say: the home page as one
 * ordered list (so new block types take their real place among the old ones)
 * and the custom pages. Hidden things are left out and page links are real
 * addresses, so the storefront draws it without a second look.
 */
export function toStorefrontShell(source: ShellDoc): StorefrontShell {
  const doc = resolvePageLinks(source)
  const shown = (list: ShellElement[]): StorefrontElement[] =>
    list.filter((el) => !el.hidden).map((el) => ({ ...el, legacy_theme: elementLegacyTheme(el) }))
  return {
    schema_version: doc.schema_version,
    home: shown(doc.regions.home),
    pages: (doc.pages ?? [])
      .filter((page) => !page.hidden)
      .map(({ hidden: _hidden, ...page }) => ({ ...page, elements: shown(page.elements) })),
    ...(doc.styles
      ? {
          styles: {
            drawing: doc.styles.drawing ?? "classic",
            values: cloneJson(doc.styles.values ?? {}),
            palette: resolvePalette(doc.styles, doc.brand),
          },
        }
      : {}),
  }
}
