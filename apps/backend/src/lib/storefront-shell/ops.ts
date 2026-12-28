/**
 * `applyOps(doc, ops)`: the only way a shell document changes.
 *
 * A change is a list of NAMED operations, each naming the element it touches
 * by id. This replaces "send part of the document and merge it", whose failure
 * was silent: a list sent with one entry missing deleted that entry.
 *
 * Three promises, each held by a test:
 *   1. ATOMIC: if any operation is wrong, nothing is applied and the caller
 *      gets the original document back with the reasons.
 *   2. NAMED ONLY: an operation never changes an element it did not name.
 *   3. ALWAYS VALID: the document that comes out passes `validateShell`.
 *
 * Pure: the input is never modified.
 */
import { z } from "zod"

import { BRAND_TOKENS, BRAND_TOKEN_PATHS, splitTokenPath } from "./brand"
import {
  DRAWINGS,
  STYLE_SCOPES,
  knownKeys,
  splitStylePath,
  styleSetting,
} from "./styles"
import {
  ELEMENT_TYPES,
  ElementDefinition,
  PAGE_ELEMENT_TYPES,
  allowedOnPages,
  getElementDefinition,
  listSettingKeys,
  settingKeys,
} from "./catalogue"
import { cloneJson, fromZodIssues, isPlainObject, joinPath, oneOf, preview } from "./errors"
import {
  ELEMENT_ID_PATTERN,
  ELEMENT_ID_RULE,
  MAX_ELEMENTS_PER_REGION,
  MAX_OPS_PER_CALL,
  MAX_PAGES,
  SHELL_REGIONS,
  ShellDoc,
  ShellElement,
  ShellError,
  ShellPage,
  ShellRegion,
} from "./types"
import { validatePageFields, validateSettings, validateShell } from "./validate"

/* ── operation shapes ────────────────────────────────────────────────────── */

const id = z.string().regex(ELEMENT_ID_PATTERN, { message: ELEMENT_ID_RULE })
const index = z.number().int().min(0)
const values = z.record(z.string(), z.unknown())

const position = z.union([
  z.strictObject({ index }),
  z.strictObject({ after: id }),
  z.strictObject({ before: id }),
])

export const OP_SCHEMAS = {
  add_element: z.strictObject({
    op: z.literal("add_element"),
    region: z.enum(SHELL_REGIONS).optional(),
    page: id.optional(),
    type: z.string(),
    id: id.optional(),
    variant: z.string().optional(),
    hidden: z.boolean().optional(),
    settings: values.optional(),
    at: position.optional(),
  }),
  update_settings: z.strictObject({
    op: z.literal("update_settings"),
    id,
    set: values.optional(),
    unset: z.array(z.string()).optional(),
  }),
  set_variant: z.strictObject({
    op: z.literal("set_variant"),
    id,
    variant: z.string().nullable(),
  }),
  set_hidden: z.strictObject({
    op: z.literal("set_hidden"),
    id,
    hidden: z.boolean(),
  }),
  move_element: z.strictObject({
    op: z.literal("move_element"),
    id,
    at: position,
  }),
  remove_element: z.strictObject({
    op: z.literal("remove_element"),
    id,
  }),
  insert_item: z.strictObject({
    op: z.literal("insert_item"),
    id,
    key: z.string(),
    item: z.unknown(),
    index: index.optional(),
  }),
  update_item: z.strictObject({
    op: z.literal("update_item"),
    id,
    key: z.string(),
    index,
    set: values.optional(),
    unset: z.array(z.string()).optional(),
  }),
  remove_item: z.strictObject({
    op: z.literal("remove_item"),
    id,
    key: z.string(),
    index,
  }),
  move_item: z.strictObject({
    op: z.literal("move_item"),
    id,
    key: z.string(),
    from: index,
    to: index,
  }),
  set_nav_links: z.strictObject({
    op: z.literal("set_nav_links"),
    id: id.optional(),
    links: z.array(z.unknown()),
  }),
  set_brand: z.strictObject({
    op: z.literal("set_brand"),
    set: values.optional(),
    unset: z.array(z.string()).optional(),
  }),
  set_style: z.strictObject({
    op: z.literal("set_style"),
    set: values.optional(),
    unset: z.array(z.string()).optional(),
  }),
  set_drawing: z.strictObject({
    op: z.literal("set_drawing"),
    drawing: z.enum(DRAWINGS),
  }),
  add_page: z.strictObject({
    op: z.literal("add_page"),
    id: id.optional(),
    slug: z.string(),
    title: z.string(),
    seo: values.optional(),
    hidden: z.boolean().optional(),
    index: index.optional(),
  }),
  update_page: z.strictObject({
    op: z.literal("update_page"),
    id,
    set: values.optional(),
    unset: z.array(z.string()).optional(),
  }),
  move_page: z.strictObject({
    op: z.literal("move_page"),
    id,
    index,
  }),
  remove_page: z.strictObject({
    op: z.literal("remove_page"),
    id,
  }),
} as const

export type ShellOpName = keyof typeof OP_SCHEMAS
export const OP_NAMES = Object.keys(OP_SCHEMAS) as ShellOpName[]

export type ShellOp = { [K in ShellOpName]: z.infer<(typeof OP_SCHEMAS)[K]> }[ShellOpName]
export type ShellPosition = z.infer<typeof position>

export const OP_DESCRIPTIONS: Record<ShellOpName, string> = {
  add_element:
    "Add a new element to a region, or to a custom page: give exactly one of `region` or `page` (a page id). `at` places it by index, or after/before another element's id in the same list; without `at` it goes last. Omit `id` to have one made.",
  update_settings:
    "Change settings of ONE element. `set` replaces the keys it lists and leaves every other key alone; `unset` removes keys. A list setting given in `set` is replaced whole: use the item operations to change one entry.",
  set_variant: "Choose an element's variant. null goes back to the default look.",
  set_hidden: "Hide an element without losing its settings, or show it again.",
  move_element: "Move an element within its region or page.",
  remove_element: "Delete an element and its settings. Page-frame elements cannot be removed.",
  insert_item:
    "Add one entry to a list setting of an element (e.g. key `items` of faq, `links` of site_header). Without `index` it goes last.",
  update_item:
    "Change one entry of a list setting: `set` replaces the fields it lists, `unset` removes fields.",
  remove_item: "Remove one entry of a list setting by its index.",
  move_item: "Move one entry of a list setting from one index to another.",
  set_nav_links:
    "Replace the whole menu of the site header. Each link is { label, href, children? }; children make a one-level drop-down.",
  set_brand:
    "Set or unset brand tokens, addressed as group.key (e.g. colors.primary, typography.font_family).",
  set_style:
    "Set or unset STYLES (deep styling), addressed scope.key: store-wide tokens (palette.surface, type.h1_size, button_primary.fill) or component overrides (header.background, cart.heading, product_gallery.layout). Read describe_storefront_styles first. Text below 4.5:1 contrast is refused with the nearest colour that passes. Not drawn yet.",
  set_drawing:
    "Choose how the store is drawn: 'classic' (today's look) or 'shell' (draws styles and the newer blocks). Only when the partner asks; nothing changes for visitors until publish.",
  add_page:
    "Add a custom page (About, Our story, Size guide), served at /pages/<slug>. It starts empty: fill it with add_element using `page`. To link to it from the menu or a button, use the link `page:<page id>`. Omit `id` to have one made from the slug.",
  update_page:
    "Change a page's own fields: `set` may hold slug, title, seo ({ title?, description? }) and hidden; `unset` may list seo and hidden. Its elements are changed with the element operations.",
  move_page: "Move a page to another place in the list of pages.",
  remove_page:
    "Delete a page and every element on it. Refused while any link still points at it: change or remove those links in the same call.",
}

export type ApplyOpsResult = {
  /** The new document, or the ORIGINAL one (same object) when refused. */
  doc: ShellDoc
  errors: ShellError[]
  /** Ids added, changed, moved or removed. Empty when refused. */
  changed_ids: string[]
  brand_changed: boolean
}

const STYLE_PATH_RULE = `scope.key, with scope one of: ${STYLE_SCOPES.join(", ")}`

/* ── helpers ─────────────────────────────────────────────────────────────── */

/** Where an element sits: a region, or the custom page at index `page`. */
type Place = { region: ShellRegion } | { page: number }
type Found = { place: Place; index: number; element: ShellElement }

const pagesOf = (doc: ShellDoc): ShellPage[] => doc.pages ?? []

const listAt = (doc: ShellDoc, place: Place): ShellElement[] =>
  "region" in place ? doc.regions[place.region] : pagesOf(doc)[place.page].elements

const setListAt = (doc: ShellDoc, place: Place, list: ShellElement[]): void => {
  if ("region" in place) doc.regions[place.region] = list
  else pagesOf(doc)[place.page].elements = list
}

/** The document path of a place's list, e.g. `regions.home` or `pages[1].elements`. */
const pathAt = (place: Place): string =>
  "region" in place ? `regions.${place.region}` : `pages[${place.page}].elements`

/** A place in words, for messages: `"home"` or `page "about"`. */
const nameAt = (doc: ShellDoc, place: Place): string =>
  "region" in place ? `"${place.region}"` : `page "${pagesOf(doc)[place.page].id}"`

function findElement(doc: ShellDoc, elementId: string): Found | null {
  for (const region of SHELL_REGIONS) {
    const list = doc.regions[region]
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === elementId) return { place: { region }, index: i, element: list[i] }
    }
  }
  const pages = pagesOf(doc)
  for (let p = 0; p < pages.length; p++) {
    const list = pages[p].elements
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === elementId) return { place: { page: p }, index: i, element: list[i] }
    }
  }
  return null
}

const findPage = (doc: ShellDoc, pageId: string): number =>
  pagesOf(doc).findIndex((page) => page.id === pageId)

/** Ids of elements only. */
function elementIds(doc: ShellDoc): Set<string> {
  const ids = new Set<string>()
  for (const region of SHELL_REGIONS) for (const el of doc.regions[region]) ids.add(el.id)
  for (const page of pagesOf(doc)) for (const el of page.elements) ids.add(el.id)
  return ids
}

/** Every id in use: elements and pages share one namespace. */
function allIds(doc: ShellDoc): Set<string> {
  const ids = elementIds(doc)
  for (const page of pagesOf(doc)) ids.add(page.id)
  return ids
}

/** The type itself when free, else type-2, type-3, … Deterministic. */
export function generateElementId(doc: ShellDoc, type: string): string {
  const ids = allIds(doc)
  const base = type.slice(0, 40)
  if (!ids.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!ids.has(candidate)) return candidate
  }
}

const fail = (
  op_index: number,
  path: string,
  code: string,
  expected: string,
  got: unknown,
  message?: string
): ShellError[] => {
  const shown = preview(got)
  return [
    {
      op_index,
      path: `ops[${op_index}]${path ? `.${path}` : ""}`,
      code,
      expected,
      got: shown,
      message: message ?? `expected ${expected}, got ${shown}`,
    },
  ]
}

const unknownId = (i: number, doc: ShellDoc, field: string, got: string) =>
  fail(
    i,
    field,
    "unknown_id",
    oneOf([...elementIds(doc)]),
    got,
    findPage(doc, got) !== -1
      ? `"${got}" is a page, not an element; use update_page, move_page or remove_page for it`
      : `no element has id "${got}"`
  )

const unknownPage = (i: number, doc: ShellDoc, field: string, got: string) => {
  const ids = pagesOf(doc).map((page) => page.id)
  return fail(
    i,
    field,
    "unknown_page",
    ids.length ? oneOf(ids) : "nothing: this store has no custom pages yet (add_page first)",
    got,
    `no page has id "${got}"`
  )
}

const PAGE_SET_KEYS = ["slug", "title", "seo", "hidden"]
const PAGE_UNSET_KEYS = ["seo", "hidden"]

/** A page id made from its slug; the slug itself when free. Deterministic. */
function generatePageId(doc: ShellDoc, slug: string): string {
  const ids = allIds(doc)
  let base = slug.replace(/[^a-z0-9_-]/g, "").slice(0, 40)
  if (!/^[a-z]/.test(base)) base = `page-${base}`.slice(0, 40)
  if (!ids.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!ids.has(candidate)) return candidate
  }
}

/** Where `at` lands in `list`. Returns an index, or errors. */
function resolvePosition(
  i: number,
  list: ShellElement[],
  where: string,
  at: ShellPosition | undefined,
  selfId: string | null
): number | ShellError[] {
  if (at === undefined) return list.length
  if ("index" in at) {
    if (at.index > list.length) {
      return fail(i, "at.index", "out_of_range", `0 to ${list.length}`, at.index)
    }
    return at.index
  }
  const anchor = "after" in at ? at.after : at.before
  const field = "after" in at ? "at.after" : "at.before"
  if (anchor === selfId) {
    return fail(i, field, "invalid_anchor", "the id of another element", anchor)
  }
  const found = list.findIndex((el) => el.id === anchor)
  if (found === -1) {
    return fail(
      i,
      field,
      "unknown_id",
      oneOf(list.map((el) => el.id)),
      anchor,
      `no element in ${where} has id "${anchor}"`
    )
  }
  return "after" in at ? found + 1 : found
}

/** Validate the element's settings, pointing errors at what the op sent. */
function checkSettings(
  i: number,
  def: ElementDefinition,
  found: Found,
  sent: (path: ReadonlyArray<PropertyKey>) => string | null
): ShellError[] {
  const stored = `${pathAt(found.place)}[${found.index}].settings`
  return validateSettings(
    def,
    found.element.settings,
    (path) => {
      const fromOp = sent(path)
      return fromOp !== null ? `ops[${i}].${fromOp}` : joinPath(stored, path)
    },
    i
  )
}

function listTarget(
  i: number,
  doc: ShellDoc,
  op: { id: string; key: string }
): { found: Found; def: ElementDefinition; list: unknown[] } | ShellError[] {
  const found = findElement(doc, op.id)
  if (!found) return unknownId(i, doc, "id", op.id)
  const def = getElementDefinition(found.element.type)!
  const lists = listSettingKeys(def)
  if (!lists.includes(op.key)) {
    return fail(
      i,
      "key",
      "not_a_list",
      oneOf(lists),
      op.key,
      lists.length
        ? `"${op.key}" is not a list setting of "${def.type}"`
        : `"${def.type}" has no list settings`
    )
  }
  const current = found.element.settings[op.key]
  const list = Array.isArray(current) ? current : []
  return { found, def, list }
}

/** Key names that would reach an object's prototype instead of its data. */
const FORBIDDEN_KEYS = ["__proto__", "constructor", "prototype"]

function applySetUnset(
  i: number,
  target: Record<string, unknown>,
  op: { set?: Record<string, unknown>; unset?: string[] },
  allowed: string[] | null
): ShellError[] {
  const set = op.set ?? {}
  const unset = op.unset ?? []
  if (Object.keys(set).length === 0 && unset.length === 0) {
    return fail(i, "", "empty_change", "`set` and/or `unset` with at least one key", "neither")
  }
  for (const key of [...unset, ...Object.keys(set)]) {
    if (FORBIDDEN_KEYS.includes(key)) {
      return fail(i, "", "forbidden_key", "an ordinary key name", key)
    }
  }
  for (let u = 0; u < unset.length; u++) {
    const key = unset[u]
    if (allowed && !allowed.includes(key)) {
      return fail(i, `unset[${u}]`, "unknown_key", oneOf(allowed), key)
    }
    if (Object.prototype.hasOwnProperty.call(set, key)) {
      return fail(i, `unset[${u}]`, "set_and_unset", "a key that is not also in `set`", key)
    }
  }
  for (const key of Object.keys(set)) {
    if (allowed && !allowed.includes(key)) {
      return fail(i, `set.${key}`, "unknown_key", oneOf(allowed), key)
    }
    if (set[key] === null || set[key] === undefined) {
      return fail(
        i,
        `set.${key}`,
        "null_value",
        "a value (to remove a key, list it in `unset`)",
        set[key]
      )
    }
  }
  for (const key of unset) delete target[key]
  for (const key of Object.keys(set)) target[key] = set[key]
  return []
}

/* ── one operation ───────────────────────────────────────────────────────── */

type Work = { doc: ShellDoc; changed: Set<string>; brand_changed: boolean }

function applyOne(work: Work, op: ShellOp, i: number): ShellError[] {
  const { doc } = work

  switch (op.op) {
    case "add_element": {
      const def = getElementDefinition(op.type)
      if (!def) return fail(i, "type", "unknown_type", oneOf(ELEMENT_TYPES), op.type)
      if ((op.region === undefined) === (op.page === undefined)) {
        return fail(
          i,
          "",
          "invalid_place",
          "exactly one of `region` (header, footer, home, product, cart) or `page` (a page id)",
          op.region === undefined ? "neither" : "both"
        )
      }
      let place: Place
      if (op.region !== undefined) {
        if (!def.regions.includes(op.region)) {
          return fail(
            i,
            "region",
            "wrong_region",
            oneOf(def.regions),
            op.region,
            `"${def.type}" may only sit in: ${def.regions.join(", ")}`
          )
        }
        place = { region: op.region }
      } else {
        const p = findPage(doc, op.page!)
        if (p === -1) return unknownPage(i, doc, "page", op.page!)
        if (!allowedOnPages(def)) {
          return fail(
            i,
            "type",
            "wrong_region",
            oneOf(PAGE_ELEMENT_TYPES),
            op.type,
            `"${def.type}" cannot sit on a custom page; it may only sit in: ${def.regions.join(", ")}`
          )
        }
        place = { page: p }
      }
      const field = op.region !== undefined ? "region" : "page"
      const where = nameAt(doc, place)
      const list = listAt(doc, place)
      if (list.length >= MAX_ELEMENTS_PER_REGION) {
        return fail(i, field, "too_many", `at most ${MAX_ELEMENTS_PER_REGION} elements in a region or page`, list.length)
      }
      const existing = list.filter((el) => el.type === def.type)
      if (existing.length >= def.max_per_region) {
        return fail(
          i,
          "type",
          "too_many",
          `at most ${def.max_per_region} "${def.type}" in ${where}`,
          `${existing.length} already there (${existing.map((el) => el.id).join(", ")})`,
          `${where} already holds ${existing.length} "${def.type}" (id ${existing
            .map((el) => el.id)
            .join(", ")}); change that one instead of adding another`
        )
      }
      if (op.id !== undefined && allIds(doc).has(op.id)) {
        return fail(i, "id", "duplicate_id", "an id no element or page uses", op.id)
      }
      if (op.variant !== undefined && !def.variants.includes(op.variant)) {
        return fail(i, "variant", "invalid_variant", oneOf(def.variants), op.variant)
      }
      if (def.required && op.hidden === true) {
        return fail(i, "hidden", "required_element", "false or absent", true)
      }
      const at = resolvePosition(i, list, where, op.at, null)
      if (typeof at !== "number") return at
      const element: ShellElement = {
        id: op.id ?? generateElementId(doc, def.type),
        type: def.type,
        settings: op.settings ?? {},
      }
      if (op.variant !== undefined) element.variant = op.variant
      if (op.hidden !== undefined) element.hidden = op.hidden
      list.splice(at, 0, element)
      work.changed.add(element.id)
      return checkSettings(i, def, { place, index: at, element }, (path) =>
        joinPath("settings", path)
      )
    }

    case "update_settings": {
      const found = findElement(doc, op.id)
      if (!found) return unknownId(i, doc, "id", op.id)
      const def = getElementDefinition(found.element.type)!
      const errors = applySetUnset(i, found.element.settings, op, settingKeys(def))
      if (errors.length) return errors
      work.changed.add(op.id)
      const set = op.set ?? {}
      return checkSettings(i, def, found, (path) =>
        path.length && Object.prototype.hasOwnProperty.call(set, path[0] as string)
          ? joinPath("set", path)
          : null
      )
    }

    case "set_variant": {
      const found = findElement(doc, op.id)
      if (!found) return unknownId(i, doc, "id", op.id)
      const def = getElementDefinition(found.element.type)!
      if (op.variant === null) {
        delete found.element.variant
      } else {
        if (!def.variants.includes(op.variant)) {
          return fail(i, "variant", "invalid_variant", oneOf(def.variants), op.variant)
        }
        found.element.variant = op.variant
      }
      work.changed.add(op.id)
      return []
    }

    case "set_hidden": {
      const found = findElement(doc, op.id)
      if (!found) return unknownId(i, doc, "id", op.id)
      const def = getElementDefinition(found.element.type)!
      if (def.required && op.hidden) {
        return fail(
          i,
          "hidden",
          "required_element",
          "false",
          true,
          `"${def.type}" is part of the page frame and cannot be hidden`
        )
      }
      if (op.hidden) found.element.hidden = true
      else delete found.element.hidden
      work.changed.add(op.id)
      return []
    }

    case "move_element": {
      const found = findElement(doc, op.id)
      if (!found) return unknownId(i, doc, "id", op.id)
      const list = listAt(doc, found.place)
      const without = list.filter((el) => el.id !== op.id)
      const at = resolvePosition(i, without, nameAt(doc, found.place), op.at, op.id)
      if (typeof at !== "number") return at
      without.splice(at, 0, found.element)
      setListAt(doc, found.place, without)
      work.changed.add(op.id)
      return []
    }

    case "remove_element": {
      const found = findElement(doc, op.id)
      if (!found) return unknownId(i, doc, "id", op.id)
      const def = getElementDefinition(found.element.type)!
      if (def.required) {
        return fail(
          i,
          "id",
          "required_element",
          "an element that is not part of the page frame",
          op.id,
          `"${def.type}" is part of the page frame and cannot be removed`
        )
      }
      listAt(doc, found.place).splice(found.index, 1)
      work.changed.add(op.id)
      return []
    }

    case "insert_item": {
      const target = listTarget(i, doc, op)
      if (Array.isArray(target)) return target
      const { found, def, list } = target
      if (op.item === undefined || op.item === null) {
        return fail(i, "item", "invalid_type", "an item", op.item)
      }
      const at = op.index ?? list.length
      if (at > list.length) {
        return fail(i, "index", "out_of_range", `0 to ${list.length}`, at)
      }
      const next = [...list]
      next.splice(at, 0, op.item)
      found.element.settings[op.key] = next
      work.changed.add(op.id)
      return checkSettings(i, def, found, (path) =>
        path[0] === op.key && path[1] === at ? joinPath("item", path.slice(2)) : null
      )
    }

    case "update_item": {
      const target = listTarget(i, doc, op)
      if (Array.isArray(target)) return target
      const { found, def, list } = target
      if (op.index >= list.length) {
        return fail(i, "index", "out_of_range", list.length ? `0 to ${list.length - 1}` : "nothing: the list is empty", op.index)
      }
      const item = list[op.index]
      if (!isPlainObject(item)) {
        return fail(i, "index", "invalid_type", "an entry that is an object", item)
      }
      const errors = applySetUnset(i, item, op, null)
      if (errors.length) return errors
      work.changed.add(op.id)
      const set = op.set ?? {}
      return checkSettings(i, def, found, (path) =>
        path[0] === op.key &&
        path[1] === op.index &&
        path.length > 2 &&
        Object.prototype.hasOwnProperty.call(set, path[2] as string)
          ? joinPath("set", path.slice(2))
          : null
      )
    }

    case "remove_item": {
      const target = listTarget(i, doc, op)
      if (Array.isArray(target)) return target
      const { found, def, list } = target
      if (op.index >= list.length) {
        return fail(i, "index", "out_of_range", list.length ? `0 to ${list.length - 1}` : "nothing: the list is empty", op.index)
      }
      const next = [...list]
      next.splice(op.index, 1)
      found.element.settings[op.key] = next
      work.changed.add(op.id)
      return checkSettings(i, def, found, () => null)
    }

    case "move_item": {
      const target = listTarget(i, doc, op)
      if (Array.isArray(target)) return target
      const { found, def, list } = target
      const range = list.length ? `0 to ${list.length - 1}` : "nothing: the list is empty"
      if (op.from >= list.length) return fail(i, "from", "out_of_range", range, op.from)
      if (op.to >= list.length) return fail(i, "to", "out_of_range", range, op.to)
      const next = [...list]
      const [moved] = next.splice(op.from, 1)
      next.splice(op.to, 0, moved)
      found.element.settings[op.key] = next
      work.changed.add(op.id)
      return checkSettings(i, def, found, () => null)
    }

    case "set_nav_links": {
      let found: Found | null
      if (op.id !== undefined) {
        found = findElement(doc, op.id)
        if (!found) return unknownId(i, doc, "id", op.id)
        if (found.element.type !== "site_header") {
          return fail(i, "id", "wrong_type", `the id of a "site_header" element`, op.id)
        }
      } else {
        const header = doc.regions.header.find((el) => el.type === "site_header")
        found = header ? findElement(doc, header.id) : null
        if (!found) {
          return fail(i, "", "missing_element", `a "site_header" element in "header"`, "none")
        }
      }
      const def = getElementDefinition("site_header")!
      found.element.settings.links = op.links
      work.changed.add(found.element.id)
      return checkSettings(i, def, found, (path) =>
        path[0] === "links" ? joinPath("links", path.slice(1)) : null
      )
    }

    case "set_brand": {
      const set = op.set ?? {}
      const unset = op.unset ?? []
      if (Object.keys(set).length === 0 && unset.length === 0) {
        return fail(i, "", "empty_change", "`set` and/or `unset` with at least one token", "neither")
      }
      for (let u = 0; u < unset.length; u++) {
        if (!splitTokenPath(unset[u])) {
          return fail(i, `unset[${u}]`, "unknown_token", oneOf(BRAND_TOKEN_PATHS), unset[u])
        }
        if (Object.prototype.hasOwnProperty.call(set, unset[u])) {
          return fail(i, `unset[${u}]`, "set_and_unset", "a token that is not also in `set`", unset[u])
        }
      }
      const errors: ShellError[] = []
      for (const path of Object.keys(set)) {
        if (!splitTokenPath(path)) {
          errors.push(...fail(i, `set.${path}`, "unknown_token", oneOf(BRAND_TOKEN_PATHS), path))
          continue
        }
        const parsed = BRAND_TOKENS[path].schema.safeParse(set[path])
        if (!parsed.success) {
          errors.push(
            ...fromZodIssues(
              parsed.error.issues,
              set[path],
              (p) => joinPath(`ops[${i}].set.${path}`, p),
              { op_index: i }
            )
          )
        }
      }
      if (errors.length) return errors
      for (const path of unset) {
        const [group, key] = splitTokenPath(path)!
        delete doc.brand[group][key]
      }
      for (const path of Object.keys(set)) {
        const [group, key] = splitTokenPath(path)!
        doc.brand[group][key] = set[path]
      }
      work.brand_changed = true
      return []
    }

    case "set_style": {
      const set = op.set ?? {}
      const unset = op.unset ?? []
      if (Object.keys(set).length === 0 && unset.length === 0) {
        return fail(i, "", "empty_change", "`set` and/or `unset` with at least one style", "neither")
      }
      for (let u = 0; u < unset.length; u++) {
        if (!splitStylePath(unset[u])) {
          return fail(i, `unset[${u}]`, "unknown_style", STYLE_PATH_RULE, unset[u])
        }
        if (Object.prototype.hasOwnProperty.call(set, unset[u])) {
          return fail(i, `unset[${u}]`, "set_and_unset", "a style that is not also in `set`", unset[u])
        }
      }
      const errors: ShellError[] = []
      for (const path of Object.keys(set)) {
        const setting = styleSetting(path)
        if (!setting) {
          const scope = path.split(".")[0]
          const expected = STYLE_SCOPES.includes(scope)
            ? oneOf(knownKeys(scope).map((k) => `${scope}.${k}`))
            : STYLE_PATH_RULE
          errors.push(...fail(i, `set.${path}`, "unknown_style", expected, path))
          continue
        }
        const parsed = setting.schema.safeParse(set[path])
        if (!parsed.success) {
          errors.push(
            ...fromZodIssues(parsed.error.issues, set[path], (p) => joinPath(`ops[${i}].set.${path}`, p), {
              op_index: i,
            })
          )
        }
      }
      if (errors.length) return errors
      const styles = (doc.styles ??= {})
      const values = (styles.values ??= {})
      for (const path of unset) {
        const [scope, key] = splitStylePath(path)!
        if (values[scope]) {
          delete values[scope][key]
          if (Object.keys(values[scope]).length === 0) delete values[scope]
        }
      }
      for (const path of Object.keys(set)) {
        const [scope, key] = splitStylePath(path)!
        ;(values[scope] ??= {})[key] = set[path]
      }
      if (Object.keys(values).length === 0) delete styles.values
      if (Object.keys(styles).length === 0) delete doc.styles
      // Contrast is judged once, on the result of the whole call (validateShell
      // in applyOps), so a fix spread over two operations still passes.
      work.brand_changed = true
      return []
    }

    case "set_drawing": {
      const styles = (doc.styles ??= {})
      if (op.drawing === "classic") delete styles.drawing
      else styles.drawing = op.drawing
      if (Object.keys(styles).length === 0) delete doc.styles
      work.brand_changed = true
      return []
    }

    case "add_page": {
      const pages = pagesOf(doc)
      if (pages.length >= MAX_PAGES) {
        return fail(i, "", "too_many", `at most ${MAX_PAGES} pages`, `${pages.length} already there`)
      }
      if (op.id !== undefined && allIds(doc).has(op.id)) {
        return fail(i, "id", "duplicate_id", "an id no element or page uses", op.id)
      }
      const page: ShellPage = { id: op.id ?? "", slug: op.slug, title: op.title, elements: [] }
      if (op.seo !== undefined) page.seo = op.seo as ShellPage["seo"]
      if (op.hidden !== undefined) page.hidden = op.hidden
      const errors = validatePageFields(page, (key) => `ops[${i}].${key}`)
      if (errors.length) return errors.map((e) => ({ ...e, op_index: i }))
      const taken = pages.find((other) => other.slug === op.slug)
      if (taken) {
        return fail(
          i,
          "slug",
          "duplicate_slug",
          "an address no other page uses",
          op.slug,
          `page "${taken.id}" already has the address "${op.slug}"`
        )
      }
      const at = op.index ?? pages.length
      if (at > pages.length) return fail(i, "index", "out_of_range", `0 to ${pages.length}`, at)
      if (op.id === undefined) page.id = generatePageId(doc, op.slug)
      const next = [...pages]
      next.splice(at, 0, page)
      doc.pages = next
      work.changed.add(page.id)
      return []
    }

    case "update_page": {
      const p = findPage(doc, op.id)
      if (p === -1) return unknownPage(i, doc, "id", op.id)
      const page = pagesOf(doc)[p] as unknown as Record<string, unknown>
      const unset = op.unset ?? []
      for (let u = 0; u < unset.length; u++) {
        if (!PAGE_UNSET_KEYS.includes(unset[u])) {
          return fail(i, `unset[${u}]`, "unknown_key", oneOf(PAGE_UNSET_KEYS), unset[u])
        }
      }
      const errors = applySetUnset(i, page, op, PAGE_SET_KEYS)
      if (errors.length) return errors
      const set = op.set ?? {}
      const fieldErrors = validatePageFields(page, (key) =>
        Object.prototype.hasOwnProperty.call(set, key) ? `ops[${i}].set.${key}` : `pages[${p}].${key}`
      )
      if (fieldErrors.length) return fieldErrors.map((e) => ({ ...e, op_index: i }))
      const taken = pagesOf(doc).find((other, at) => at !== p && other.slug === page.slug)
      if (taken) {
        return fail(
          i,
          "set.slug",
          "duplicate_slug",
          "an address no other page uses",
          page.slug,
          `page "${taken.id}" already has the address "${String(page.slug)}"`
        )
      }
      work.changed.add(op.id)
      return []
    }

    case "move_page": {
      const p = findPage(doc, op.id)
      if (p === -1) return unknownPage(i, doc, "id", op.id)
      const pages = [...pagesOf(doc)]
      if (op.index >= pages.length) {
        return fail(i, "index", "out_of_range", `0 to ${pages.length - 1}`, op.index)
      }
      const [moved] = pages.splice(p, 1)
      pages.splice(op.index, 0, moved)
      doc.pages = pages
      work.changed.add(op.id)
      return []
    }

    case "remove_page": {
      const p = findPage(doc, op.id)
      if (p === -1) return unknownPage(i, doc, "id", op.id)
      const pages = [...pagesOf(doc)]
      const [removed] = pages.splice(p, 1)
      doc.pages = pages
      work.changed.add(op.id)
      for (const element of removed.elements) work.changed.add(element.id)
      return []
    }
  }
}

/* ── the public function ─────────────────────────────────────────────────── */

/** Check the SHAPE of a list of operations without a document. */
export function validateOps(ops: unknown): ShellError[] {
  if (!Array.isArray(ops)) {
    return [
      {
        path: "ops",
        code: "invalid_type",
        expected: "an array of operations",
        got: preview(ops),
        message: `expected an array of operations, got ${preview(ops)}`,
      },
    ]
  }
  if (ops.length > MAX_OPS_PER_CALL) {
    return [
      {
        path: "ops",
        code: "too_big",
        expected: `at most ${MAX_OPS_PER_CALL} operations`,
        got: `${ops.length}`,
        message: `expected at most ${MAX_OPS_PER_CALL} operations, got ${ops.length}`,
      },
    ]
  }
  const errors: ShellError[] = []
  ops.forEach((op, i) => {
    const name = isPlainObject(op) ? op.op : undefined
    if (typeof name !== "string" || !Object.prototype.hasOwnProperty.call(OP_SCHEMAS, name)) {
      errors.push(...fail(i, "op", "unknown_op", oneOf(OP_NAMES), name))
      return
    }
    const parsed = OP_SCHEMAS[name as ShellOpName].safeParse(op)
    if (!parsed.success) {
      errors.push(
        ...fromZodIssues(parsed.error.issues, op, (p) => joinPath(`ops[${i}]`, p), {
          op_index: i,
          knownKeys: (p) =>
            p.length === 0 ? Object.keys(OP_SCHEMAS[name as ShellOpName].shape) : undefined,
          shapeHint: (p) =>
            p[p.length - 1] === "at"
              ? "one of: { index: number } | { after: id } | { before: id }"
              : undefined,
        })
      )
    }
  })
  return errors
}

export function applyOps(doc: ShellDoc, ops: unknown): ApplyOpsResult {
  const refuse = (errors: ShellError[]): ApplyOpsResult => ({
    doc,
    errors,
    changed_ids: [],
    brand_changed: false,
  })

  const before = validateShell(doc)
  if (!before.ok) {
    return refuse(
      before.errors.map((e) => ({
        ...e,
        code: `invalid_doc:${e.code}`,
        message: `the document to change is not valid: ${e.message}`,
      }))
    )
  }

  const shapeErrors = validateOps(ops)
  if (shapeErrors.length) return refuse(shapeErrors)

  const work: Work = { doc: cloneJson(doc), changed: new Set(), brand_changed: false }
  // The ops are copied too, so nothing the caller holds ends up inside the
  // new document by reference.
  let list: ShellOp[]
  try {
    list = cloneJson(ops) as ShellOp[]
  } catch {
    return refuse([
      {
        path: "ops",
        code: "not_json",
        expected: "plain JSON data",
        got: "a value JSON cannot hold",
        message: "expected plain JSON data, got a value JSON cannot hold",
      },
    ])
  }
  for (let i = 0; i < list.length; i++) {
    const errors = applyOne(work, list[i], i)
    if (errors.length) return refuse(errors)
  }

  // The net: whatever the operations did, the result must be a valid document.
  // Checked on a fresh JSON copy, i.e. on exactly what would be stored.
  work.doc = cloneJson(work.doc)
  const after = validateShell(work.doc)
  if (!after.ok) return refuse(after.errors)

  return {
    doc: work.doc,
    errors: [],
    changed_ids: [...work.changed],
    brand_changed: work.brand_changed,
  }
}
