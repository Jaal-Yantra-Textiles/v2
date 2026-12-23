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
import {
  BRAND_GROUPS,
  ELEMENT_ID_PATTERN,
  ELEMENT_ID_RULE,
  MAX_DOC_CHARS,
  MAX_ELEMENTS_PER_REGION,
  MAX_LEGACY_EXTRAS_CHARS,
  SHELL_REGIONS,
  SHELL_SCHEMA_VERSION,
  ShellError,
  ShellRegion,
} from "./types"

export type ShellValidation = { ok: boolean; errors: ShellError[] }

const DOC_KEYS = ["schema_version", "brand", "regions", "legacy_extras"]
const ELEMENT_KEYS = ["id", "type", "variant", "hidden", "settings"]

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
  region: ShellRegion,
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
  if (!def.regions.includes(region)) {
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
  for (const region of SHELL_REGIONS) {
    const list = doc.regions[region]
    const base = `regions.${region}`
    if (!Array.isArray(list)) {
      errors.push(err(base, "invalid_type", "array", list))
      continue
    }
    if (list.length > MAX_ELEMENTS_PER_REGION) {
      errors.push(
        err(base, "too_big", `at most ${MAX_ELEMENTS_PER_REGION} elements`, `${list.length} elements`)
      )
      continue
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
              `at most ${def.max_per_region} "${def.type}" in "${region}"`,
              `${count}`,
              `"${region}" may hold at most ${def.max_per_region} "${def.type}"`
            )
          )
        }
      }
    })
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

  /* legacy extras */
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
