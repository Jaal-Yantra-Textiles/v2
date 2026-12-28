/**
 * `validateShell(doc)`: is this a document the storefront can trust?
 *
 * Checks everything, every time: the shape, each brand token, each element
 * against its catalogue entry, ids, limits and required elements. Pure: no
 * clock, no I/O, never throws, never changes its input.
 */
import { BRAND_TOKENS } from "./brand"
import {
  ELEMENT_CATALOGUE,
  ElementDefinition,
  PAGE_ELEMENT_TYPES,
  allowedOnPages,
  getElementDefinition,
  settingKeys,
} from "./catalogue"
import { fromZodIssues, isPlainObject, joinPath, oneOf, preview } from "./errors"
import {
  FREE_LAYOUT_KINDS,
  FREE_LAYOUT_MAX_DEPTH,
  FREE_LAYOUT_MAX_NODES,
  measureFreeLayout,
} from "./free-layout"
import { collectPageLinks } from "./refs"
import { validateStyles } from "./styles"
import { isPlainText } from "./safe-values"
import {
  BRAND_GROUPS,
  ELEMENT_ID_PATTERN,
  ELEMENT_ID_RULE,
  MAX_DOC_CHARS,
  MAX_ELEMENTS_PER_REGION,
  MAX_LEGACY_EXTRAS_CHARS,
  MAX_PAGES,
  MAX_PAGE_SLUG_CHARS,
  PAGE_SLUG_PATTERN,
  PAGE_SLUG_RULE,
  RESERVED_PAGE_SLUGS,
  SHELL_REGIONS,
  SHELL_SCHEMA_VERSION,
  ShellError,
  ShellRegion,
} from "./types"

export type ShellValidation = { ok: boolean; errors: ShellError[] }

const DOC_KEYS = ["schema_version", "brand", "regions", "pages", "styles", "legacy_extras"]
const ELEMENT_KEYS = ["id", "type", "variant", "hidden", "settings"]
const PAGE_KEYS = ["id", "slug", "title", "seo", "hidden", "elements"]
const SEO_KEYS = ["title", "description"]

export const MAX_PAGE_TITLE_CHARS = 120
export const MAX_SEO_TITLE_CHARS = 120
export const MAX_SEO_DESCRIPTION_CHARS = 300

/** Where an element sits: a region of the shell, or a custom page. */
export type ElementPlace = ShellRegion | "page"

/** Check a page's own fields (not its elements, not uniqueness). */
export function validatePageFields(
  page: Record<string, unknown>,
  locate: (key: string) => string
): ShellError[] {
  const errors: ShellError[] = []
  if (
    typeof page.slug !== "string" ||
    page.slug.length > MAX_PAGE_SLUG_CHARS ||
    !PAGE_SLUG_PATTERN.test(page.slug)
  ) {
    errors.push(err(locate("slug"), "invalid_slug", PAGE_SLUG_RULE, page.slug))
  } else if ((RESERVED_PAGE_SLUGS as readonly string[]).includes(page.slug)) {
    errors.push(
      err(
        locate("slug"),
        "reserved_slug",
        `an address the shop does not already use (not ${oneOf(RESERVED_PAGE_SLUGS)})`,
        page.slug,
        `"${page.slug}" is an address the shop itself uses; choose another`
      )
    )
  }
  const textField = (key: string, value: unknown, max: number, min: number, where: string) => {
    if (typeof value !== "string" || value.length < min || value.length > max || !isPlainText(value)) {
      errors.push(
        err(where, "invalid_text", `plain text, ${min} to ${max} characters, no HTML tags`, value)
      )
    }
  }
  textField("title", page.title, MAX_PAGE_TITLE_CHARS, 1, locate("title"))
  if (page.seo !== undefined) {
    if (!isPlainObject(page.seo)) {
      errors.push(err(locate("seo"), "invalid_type", "object", page.seo))
    } else {
      for (const key of Object.keys(page.seo)) {
        if (!SEO_KEYS.includes(key)) {
          errors.push(err(`${locate("seo")}.${key}`, "unknown_key", oneOf(SEO_KEYS), key))
        }
      }
      if (page.seo.title !== undefined) {
        textField("title", page.seo.title, MAX_SEO_TITLE_CHARS, 0, `${locate("seo")}.title`)
      }
      if (page.seo.description !== undefined) {
        textField("description", page.seo.description, MAX_SEO_DESCRIPTION_CHARS, 0, `${locate("seo")}.description`)
      }
    }
  }
  if (page.hidden !== undefined && typeof page.hidden !== "boolean") {
    errors.push(err(locate("hidden"), "invalid_type", "boolean", page.hidden))
  }
  return errors
}

const err = (
  path: string,
  code: string,
  expected: string,
  got: unknown,
  message?: string
): ShellError => {
  const shown = preview(got)
  return {
    path,
    code,
    expected,
    got: shown,
    message: message ?? `expected ${expected}, got ${shown}`,
  }
}

/**
 * Check one element's settings against its catalogue entry.
 * `locate` turns a path inside the settings into the path shown to the sender.
 */
export function validateSettings(
  def: ElementDefinition,
  settings: unknown,
  locate: (path: ReadonlyArray<PropertyKey>) => string,
  op_index?: number
): ShellError[] {
  if (!isPlainObject(settings)) {
    const e = err(locate([]), "invalid_type", "object", settings)
    if (op_index !== undefined) e.op_index = op_index
    return [e]
  }
  if (def.type === "free_layout") {
    // Measured before the schema runs, so an over-deep tree is refused cheaply.
    const { depth, nodes } = measureFreeLayout(settings.root)
    const errors: ShellError[] = []
    if (depth > FREE_LAYOUT_MAX_DEPTH) {
      errors.push(
        err(locate(["root"]), "too_deep", `at most ${FREE_LAYOUT_MAX_DEPTH} levels`, `${depth} levels`)
      )
    }
    if (nodes > FREE_LAYOUT_MAX_NODES) {
      errors.push(
        err(locate(["root"]), "too_many_nodes", `at most ${FREE_LAYOUT_MAX_NODES} pieces`, `${nodes} pieces`)
      )
    }
    if (errors.length) {
      if (op_index !== undefined) errors.forEach((e) => (e.op_index = op_index))
      return errors
    }
  }
  const parsed = def.settings.safeParse(settings)
  if (parsed.success) return []
  return fromZodIssues(parsed.error.issues, settings, locate, {
    op_index,
    knownKeys: (path) => (path.length === 0 ? settingKeys(def) : undefined),
    shapeHint: () =>
      def.type === "free_layout" ? `a piece whose "kind" is ${oneOf(FREE_LAYOUT_KINDS)}` : undefined,
  })
}

/** Check one element on its own (not ids' uniqueness or region limits). */
export function validateElement(
  element: unknown,
  region: ElementPlace,
  base: string
): ShellError[] {
  if (!isPlainObject(element)) {
    return [err(base, "invalid_type", "an element object", element)]
  }
  const errors: ShellError[] = []
  for (const key of Object.keys(element)) {
    if (!ELEMENT_KEYS.includes(key)) {
      errors.push(err(`${base}.${key}`, "unknown_key", oneOf(ELEMENT_KEYS), key))
    }
  }
  if (typeof element.id !== "string" || !ELEMENT_ID_PATTERN.test(element.id)) {
    errors.push(err(`${base}.id`, "invalid_id", ELEMENT_ID_RULE, element.id))
  }
  const def = getElementDefinition(element.type)
  if (!def) {
    errors.push(
      err(`${base}.type`, "unknown_type", oneOf(Object.keys(ELEMENT_CATALOGUE)), element.type)
    )
    return errors
  }
  if (region === "page") {
    if (!allowedOnPages(def)) {
      errors.push(
        err(
          `${base}.type`,
          "wrong_region",
          oneOf(PAGE_ELEMENT_TYPES),
          element.type,
          `"${def.type}" cannot sit on a custom page; it may only sit in: ${def.regions.join(", ")}`
        )
      )
    }
  } else if (!def.regions.includes(region)) {
    errors.push(
      err(
        `${base}.type`,
        "wrong_region",
        `a type allowed in "${region}"`,
        element.type,
        `"${def.type}" may only sit in: ${def.regions.join(", ")}`
      )
    )
  }
  if (element.variant !== undefined && !def.variants.includes(element.variant)) {
    errors.push(err(`${base}.variant`, "invalid_variant", oneOf(def.variants), element.variant))
  }
  if (element.hidden !== undefined && typeof element.hidden !== "boolean") {
    errors.push(err(`${base}.hidden`, "invalid_type", "boolean", element.hidden))
  }
  if (def.required && element.hidden === true) {
    errors.push(
      err(
        `${base}.hidden`,
        "required_element",
        "false or absent",
        true,
        `"${def.type}" is part of the page frame and cannot be hidden`
      )
    )
  }
  errors.push(
    ...validateSettings(def, element.settings, (path) => joinPath(`${base}.settings`, path))
  )
  return errors
}

export function validateShell(doc: unknown): ShellValidation {
  const errors: ShellError[] = []
  const done = (): ShellValidation => ({ ok: errors.length === 0, errors })

  if (!isPlainObject(doc)) {
    errors.push(err("", "invalid_type", "a shell document object", doc))
    return done()
  }

  // Size first: it bounds the work every later check does.
  let serialized: string
  try {
    serialized = JSON.stringify(doc)
  } catch {
    errors.push(err("", "not_json", "plain JSON data", "a value JSON cannot hold"))
    return done()
  }
  if (serialized.length > MAX_DOC_CHARS) {
    errors.push(
      err("", "too_big", `at most ${MAX_DOC_CHARS} characters of JSON`, `${serialized.length} characters`)
    )
    return done()
  }

  for (const key of Object.keys(doc)) {
    if (!DOC_KEYS.includes(key)) {
      errors.push(err(key, "unknown_key", oneOf(DOC_KEYS), key))
    }
  }

  if (doc.schema_version !== SHELL_SCHEMA_VERSION) {
    errors.push(
      err(
        "schema_version",
        "wrong_schema_version",
        String(SHELL_SCHEMA_VERSION),
        doc.schema_version,
        `this document is not schema version ${SHELL_SCHEMA_VERSION}; run migrate() first`
      )
    )
    return done()
  }

  /* brand */
  if (!isPlainObject(doc.brand)) {
    errors.push(err("brand", "invalid_type", "object", doc.brand))
  } else {
    for (const group of Object.keys(doc.brand)) {
      if (!(BRAND_GROUPS as readonly string[]).includes(group)) {
        errors.push(err(`brand.${group}`, "unknown_key", oneOf(BRAND_GROUPS), group))
      }
    }
    for (const group of BRAND_GROUPS) {
      const values = doc.brand[group]
      if (!isPlainObject(values)) {
        errors.push(err(`brand.${group}`, "invalid_type", "object", values))
        continue
      }
      for (const key of Object.keys(values)) {
        const token = BRAND_TOKENS[`${group}.${key}`]
        const path = `brand.${group}.${key}`
        if (!token) {
          const known = Object.keys(BRAND_TOKENS)
            .filter((p) => p.startsWith(`${group}.`))
            .map((p) => p.slice(group.length + 1))
          errors.push(err(path, "unknown_token", oneOf(known), key))
          continue
        }
        const parsed = token.schema.safeParse(values[key])
        if (!parsed.success) {
          errors.push(
            ...fromZodIssues(parsed.error.issues, values[key], (p) => joinPath(path, p))
          )
        }
      }
    }
  }

  /* regions */
  if (!isPlainObject(doc.regions)) {
    errors.push(err("regions", "invalid_type", "object", doc.regions))
    return done()
  }
  for (const region of Object.keys(doc.regions)) {
    if (!(SHELL_REGIONS as readonly string[]).includes(region)) {
      errors.push(err(`regions.${region}`, "unknown_key", oneOf(SHELL_REGIONS), region))
    }
  }

  const seenIds = new Map<string, string>()
  /** One ordered list of elements: a region's, or a page's. */
  const checkList = (
    list: unknown,
    region: ElementPlace,
    base: string,
    name: string
  ): Map<string, number> | null => {
    if (!Array.isArray(list)) {
      errors.push(err(base, "invalid_type", "array", list))
      return null
    }
    if (list.length > MAX_ELEMENTS_PER_REGION) {
      errors.push(
        err(base, "too_big", `at most ${MAX_ELEMENTS_PER_REGION} elements`, `${list.length} elements`)
      )
      return null
    }
    const counts = new Map<string, number>()
    list.forEach((element, index) => {
      const at = `${base}[${index}]`
      errors.push(...validateElement(element, region, at))
      if (!isPlainObject(element)) return
      if (typeof element.id === "string") {
        const first = seenIds.get(element.id)
        if (first !== undefined) {
          errors.push(
            err(`${at}.id`, "duplicate_id", "an id no other element uses", element.id, `id "${element.id}" is already used at ${first}`)
          )
        } else {
          seenIds.set(element.id, at)
        }
      }
      const def = getElementDefinition(element.type)
      if (def) {
        const count = (counts.get(def.type) ?? 0) + 1
        counts.set(def.type, count)
        if (count === def.max_per_region + 1) {
          errors.push(
            err(
              `${at}.type`,
              "too_many",
              `at most ${def.max_per_region} "${def.type}" in ${name}`,
              `${count}`,
              `${name} may hold at most ${def.max_per_region} "${def.type}"`
            )
          )
        }
      }
    })
    return counts
  }

  for (const region of SHELL_REGIONS) {
    const base = `regions.${region}`
    const counts = checkList(doc.regions[region], region, base, `"${region}"`)
    if (!counts) continue
    for (const def of Object.values(ELEMENT_CATALOGUE)) {
      if (def.required && def.regions[0] === region && !counts.get(def.type)) {
        errors.push(
          err(
            base,
            "missing_required",
            `one "${def.type}" element`,
            "none",
            `"${region}" must hold a "${def.type}" element`
          )
        )
      }
    }
  }

  /* pages */
  const pageIds = new Set<string>()
  if (doc.pages !== undefined) {
    if (!Array.isArray(doc.pages)) {
      errors.push(err("pages", "invalid_type", "array", doc.pages))
    } else if (doc.pages.length > MAX_PAGES) {
      errors.push(err("pages", "too_big", `at most ${MAX_PAGES} pages`, `${doc.pages.length} pages`))
    } else {
      const slugs = new Map<string, string>()
      doc.pages.forEach((page: unknown, index: number) => {
        const base = `pages[${index}]`
        if (!isPlainObject(page)) {
          errors.push(err(base, "invalid_type", "a page object", page))
          return
        }
        for (const key of Object.keys(page)) {
          if (!PAGE_KEYS.includes(key)) {
            errors.push(err(`${base}.${key}`, "unknown_key", oneOf(PAGE_KEYS), key))
          }
        }
        if (typeof page.id !== "string" || !ELEMENT_ID_PATTERN.test(page.id)) {
          errors.push(err(`${base}.id`, "invalid_id", ELEMENT_ID_RULE, page.id))
        } else {
          const first = seenIds.get(page.id)
          if (first !== undefined) {
            errors.push(
              err(`${base}.id`, "duplicate_id", "an id no element or page uses", page.id, `id "${page.id}" is already used at ${first}`)
            )
          } else {
            seenIds.set(page.id, base)
            pageIds.add(page.id)
          }
        }
        errors.push(...validatePageFields(page, (key) => `${base}.${key}`))
        if (typeof page.slug === "string") {
          const first = slugs.get(page.slug)
          if (first !== undefined) {
            errors.push(
              err(`${base}.slug`, "duplicate_slug", "an address no other page uses", page.slug, `address "${page.slug}" is already used at ${first}`)
            )
          } else {
            slugs.set(page.slug, base)
          }
        }
        checkList(page.elements, "page", `${base}.elements`, `page "${String(page.id)}"`)
      })
    }
  }

  /* links to custom pages must name a page that exists */
  for (const linkTo of collectPageLinks(doc)) {
    if (!pageIds.has(linkTo.page_id)) {
      errors.push(
        err(
          linkTo.path,
          "unknown_page",
          pageIds.size ? `page:<id> of an existing page (${oneOf([...pageIds])})` : "a link that is not page:<id>: this store has no custom pages",
          `page:${linkTo.page_id}`,
          `no page has id "${linkTo.page_id}"; add the page first, or point the link somewhere else`
        )
      )
    }
  }

  /* legacy extras */
  if (doc.styles !== undefined) {
    errors.push(...validateStyles(doc.styles, isPlainObject(doc.brand) ? doc.brand : undefined))
  }

  if (doc.legacy_extras !== undefined) {
    if (!isPlainObject(doc.legacy_extras)) {
      errors.push(err("legacy_extras", "invalid_type", "object", doc.legacy_extras))
    } else if (JSON.stringify(doc.legacy_extras).length > MAX_LEGACY_EXTRAS_CHARS) {
      errors.push(
        err("legacy_extras", "too_big", `at most ${MAX_LEGACY_EXTRAS_CHARS} characters of JSON`, "more")
      )
    }
  }

  return done()
}
