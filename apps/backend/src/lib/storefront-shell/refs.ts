/**
 * What a shell document POINTS AT outside itself: images, products,
 * collections, and its own custom pages.
 *
 * `validateShell` can only say a value is shaped like an image URL or a
 * handle. Whether that image or product really belongs to the store is a
 * question for the store, so it is answered here, by a pure function the
 * backend calls with the store's real lists:
 *
 *   validateRefs(doc, { media, products, collections })
 *
 * A model must never invent an image URL or a product: it reads the store's
 * media and catalogue first (see `read_tools` in `describeCatalogue()`) and
 * picks from them. Anything else is refused here with the exact place.
 *
 * Which settings are references is not a second list to keep right: every
 * such value is made by `imageUrl()`, `link()`, `productHandle()` or
 * `collectionHandle()`, which tag their schema, and this file walks the
 * tagged schemas.
 */
import { z } from "zod"

import { BRAND_TOKENS } from "./brand"
import { getElementDefinition } from "./catalogue"
import { isPlainObject, joinPath, preview } from "./errors"
import { pageIdOfLink } from "./safe-values"
import { BRAND_GROUPS, SHELL_REGIONS, ShellDoc, ShellElement, ShellError } from "./types"

export type ShellRefKind = "media" | "product" | "collection" | "link"

export type ShellRef = {
  kind: ShellRefKind
  /** Where in the document, e.g. `regions.home[0].settings.background_image_url`. */
  path: string
  /** The same place as keys from the document root. */
  segments: PropertyKey[]
  value: string
}

const schemaCache = new Map<z.ZodType, any>()

const jsonSchemaOf = (schema: z.ZodType): any => {
  let cached = schemaCache.get(schema)
  if (!cached) {
    cached = z.toJSONSchema(schema, { unrepresentable: "any" })
    schemaCache.set(schema, cached)
  }
  return cached
}

const REF_KINDS: ShellRefKind[] = ["media", "product", "collection", "link"]

function walk(
  node: any,
  value: unknown,
  path: PropertyKey[],
  root: any,
  base: PropertyKey[],
  out: ShellRef[],
  depth: number
): void {
  if (!node || typeof node !== "object" || depth > 24) return
  if (typeof node.$ref === "string") {
    const name = node.$ref.replace(/^#\/\$defs\//, "")
    walk(root.$defs?.[name], value, path, root, base, out, depth + 1)
    return
  }
  if (typeof value === "string") {
    if (REF_KINDS.includes(node.ref)) {
      const segments = [...base, ...path]
      out.push({ kind: node.ref, path: joinPath("", segments), segments, value })
    }
    return
  }
  const branches: any[] | undefined = node.oneOf ?? node.anyOf
  if (Array.isArray(branches)) {
    for (const branch of branches) {
      const target = typeof branch?.$ref === "string"
        ? root.$defs?.[branch.$ref.replace(/^#\/\$defs\//, "")]
        : branch
      // A branch that names a different `kind` is not this value's shape.
      const kind = target?.properties?.kind?.const
      if (kind !== undefined && (!isPlainObject(value) || value.kind !== kind)) continue
      walk(target, value, path, root, base, out, depth + 1)
    }
    return
  }
  if (Array.isArray(value)) {
    if (node.items) value.forEach((v, i) => walk(node.items, v, [...path, i], root, base, out, depth + 1))
    return
  }
  if (isPlainObject(value) && isPlainObject(node.properties)) {
    for (const key of Object.keys(node.properties)) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        walk(node.properties[key], value[key], [...path, key], root, base, out, depth + 1)
      }
    }
  }
}

function elementRefs(element: unknown, base: PropertyKey[], out: ShellRef[]): void {
  if (!isPlainObject(element)) return
  const def = getElementDefinition((element as ShellElement).type)
  if (!def || !isPlainObject(element.settings)) return
  const schema = jsonSchemaOf(def.settings)
  walk(schema, element.settings, [], schema, [...base, "settings"], out, 0)
}

/**
 * Every outside reference in the document, in document order. Tolerant of a
 * malformed document (it reports what it can find and never throws).
 */
export function collectRefs(doc: unknown): ShellRef[] {
  const out: ShellRef[] = []
  if (!isPlainObject(doc)) return out
  if (isPlainObject(doc.brand)) {
    for (const group of BRAND_GROUPS) {
      const values = doc.brand[group]
      if (!isPlainObject(values)) continue
      for (const key of Object.keys(values)) {
        const token = BRAND_TOKENS[`${group}.${key}`]
        if (!token) continue
        const schema = jsonSchemaOf(token.schema)
        walk(schema, values[key], [], schema, ["brand", group, key], out, 0)
      }
    }
  }
  if (isPlainObject(doc.regions)) {
    for (const region of SHELL_REGIONS) {
      const list = doc.regions[region]
      if (!Array.isArray(list)) continue
      list.forEach((el, i) => elementRefs(el, ["regions", region, i], out))
    }
  }
  if (Array.isArray(doc.pages)) {
    doc.pages.forEach((page, p) => {
      if (!isPlainObject(page) || !Array.isArray(page.elements)) return
      page.elements.forEach((el: unknown, i: number) => elementRefs(el, ["pages", p, "elements", i], out))
    })
  }
  return out
}

/** The ids of custom pages the document's links point at, with where. */
export function collectPageLinks(doc: unknown): Array<{ path: string; page_id: string }> {
  const out: Array<{ path: string; page_id: string }> = []
  for (const ref of collectRefs(doc)) {
    if (ref.kind !== "link") continue
    const page_id = pageIdOfLink(ref.value)
    if (page_id !== null) out.push({ path: ref.path, page_id })
  }
  return out
}

/**
 * What the store really has. Leave a list out and that kind is not checked:
 * the backend passes all three; a unit test may pass one.
 */
export type KnownStoreRefs = {
  /** Image URLs exactly as the store's media library and catalogue give them. */
  media?: ReadonlyArray<string>
  /** Product handles of the store's own catalogue. */
  products?: ReadonlyArray<string>
  /** Collection handles the store may show. */
  collections?: ReadonlyArray<string>
}

const READ_TOOL: Record<Exclude<ShellRefKind, "link">, { list: keyof KnownStoreRefs; tool: string; noun: string; code: string }> = {
  media: { list: "media", tool: "list_storefront_media", noun: "image", code: "unknown_media" },
  product: { list: "products", tool: "list_storefront_products", noun: "product", code: "unknown_product" },
  collection: { list: "collections", tool: "list_storefront_collections", noun: "collection", code: "unknown_collection" },
}

/**
 * Refuse every image, product or collection the store does not have.
 * Pure: the caller supplies the store's lists.
 *
 * `already_in` is the document as it stood before the change. A value that was
 * already there is not judged again, so a store whose old theme points at an
 * image hosted elsewhere can still be edited; only what a change ADDS must
 * come from the store.
 */
export function validateRefs(
  doc: ShellDoc,
  known: KnownStoreRefs,
  options: { already_in?: ShellDoc } = {}
): ShellError[] {
  const errors: ShellError[] = []
  const kept = new Set<string>()
  if (options.already_in) {
    for (const ref of collectRefs(options.already_in)) kept.add(`${ref.kind}\u0000${ref.value}`)
  }
  const sets: Partial<Record<keyof KnownStoreRefs, Set<string>>> = {}
  for (const key of ["media", "products", "collections"] as const) {
    if (known[key] !== undefined) sets[key] = new Set(known[key])
  }
  for (const ref of collectRefs(doc)) {
    if (ref.kind === "link") continue
    const rule = READ_TOOL[ref.kind]
    const have = sets[rule.list]
    if (!have || have.has(ref.value)) continue
    if (kept.has(`${ref.kind}\u0000${ref.value}`)) continue
    const shown = preview(ref.value)
    errors.push({
      path: ref.path,
      code: rule.code,
      expected: `a ${rule.noun} of this store, exactly as ${rule.tool} returns it (${have.size} available)`,
      got: shown,
      message: `${shown} is not one of this store's ${rule.noun}s. Call ${rule.tool} and use a value from its answer; never make one up.`,
    })
  }
  return errors
}
