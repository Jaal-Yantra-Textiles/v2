/**
 * Product create: turn react-hook-form's error tree into a list a partner can
 * act on, each one naming the FIELD and the STEP it lives on.
 *
 * The wizard validates the WHOLE form on every Continue, tab click and save,
 * but a step only draws the errors of its own fields. A field that is invalid
 * on another step (or one that has no visible error at all) made Continue and
 * Publish dead buttons with no message. This list is what the form now shows.
 *
 * PURE: no React, no i18n. Field names are plain English, like the rest of
 * the step this feeds.
 */

export type ProblemStep =
  | "details"
  | "organize"
  | "options"
  | "variants"
  | "inventory"

export type FormProblem = {
  /** Dot path in the form, e.g. `variants.0.stock_quantity`. */
  path: string
  step: ProblemStep
  /** What the partner calls the field, e.g. "Stock". */
  field: string
  /** 1-based row for a variant or option field. */
  row?: number
  message?: string
}

type Leaf = { path: string; message?: string }

const isFieldError = (v: unknown): v is { type?: unknown; message?: unknown } =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  (typeof (v as any).type === "string" || typeof (v as any).message === "string")

/** PURE: every leaf error in the tree, with its dot path. */
export const flattenFormErrors = (errors: unknown, prefix = ""): Leaf[] => {
  if (!errors || typeof errors !== "object") {
    return []
  }
  if (isFieldError(errors)) {
    const message = (errors as any).message
    return [
      {
        // `root` is where react-hook-form puts an error on an array itself.
        path: prefix.replace(/\.root$/, ""),
        message: typeof message === "string" && message ? message : undefined,
      },
    ]
  }
  const out: Leaf[] = []
  for (const [key, value] of Object.entries(errors as Record<string, unknown>)) {
    // `ref` is the DOM node react-hook-form keeps on an error. Never walk it.
    if (key === "ref" || value == null) {
      continue
    }
    out.push(...flattenFormErrors(value, prefix ? `${prefix}.${key}` : key))
  }
  return out
}

const DETAILS = new Set(["title", "subtitle", "handle", "description", "media"])

/** PURE: the wizard step a field is filled in on. */
export const stepForPath = (path: string): ProblemStep => {
  const [head, , third] = path.split(".")
  if (head === "variants") {
    return third === "inventory" ? "inventory" : "variants"
  }
  if (head === "options" || head === "enable_variants") {
    return "options"
  }
  return DETAILS.has(head) ? "details" : "organize"
}

const VARIANT_FIELDS: Record<string, string> = {
  title: "Variant title",
  sku: "SKU",
  stock_quantity: "Stock",
  manage_inventory: "Managed inventory",
  allow_backorder: "Allow backorder",
  inventory_kit: "Has inventory kit",
  options: "Option values",
}

const TOP_FIELDS: Record<string, string> = {
  title: "Title",
  subtitle: "Subtitle",
  handle: "Handle",
  description: "Description",
  media: "Photos",
  type_id: "Type",
  collection_id: "Collection",
  shipping_profile_id: "Shipping profile",
  categories: "Categories",
  tags: "Tags",
  sales_channels: "Sales channels",
  options: "Options",
  variants: "Variants",
}

const humanize = (key: string) => {
  const s = key.replace(/_id$/, "").replace(/_/g, " ").trim()
  return s ? s[0].toUpperCase() + s.slice(1) : "This field"
}

const describePath = (path: string): { field: string; row?: number } => {
  const parts = path.split(".")
  const [head, index, key, ...rest] = parts
  const row = /^\d+$/.test(index ?? "") ? Number(index) + 1 : undefined

  if (head === "variants" && key) {
    if (key === "prices") {
      const code = rest[0] ?? ""
      return {
        field: code && !code.startsWith("reg_") ? `Price ${code.toUpperCase()}` : "Price",
        row,
      }
    }
    if (key === "inventory") {
      const leaf = rest[rest.length - 1]
      return {
        field: leaf === "required_quantity" ? "Kit item quantity" : "Kit item",
        row,
      }
    }
    return { field: VARIANT_FIELDS[key] ?? humanize(key), row }
  }
  if (head === "options" && key) {
    return { field: key === "values" ? "Option values" : "Option title", row }
  }
  return { field: TOP_FIELDS[head] ?? humanize(head), row }
}

/** Messages that are codes, not sentences, get a sentence. */
const MESSAGES: Record<string, string> = {
  invalid_length: "Pick at least one variant to create.",
}

/** PURE: the problems to show, in step order, one per field. */
export const listFormProblems = (errors: unknown): FormProblem[] => {
  const order: ProblemStep[] = [
    "details",
    "organize",
    "options",
    "variants",
    "inventory",
  ]
  const seen = new Set<string>()
  const out: FormProblem[] = []
  for (const leaf of flattenFormErrors(errors)) {
    if (!leaf.path || seen.has(leaf.path)) {
      continue
    }
    seen.add(leaf.path)
    out.push({
      path: leaf.path,
      step: stepForPath(leaf.path),
      ...describePath(leaf.path),
      message: leaf.message ? MESSAGES[leaf.message] ?? leaf.message : undefined,
    })
  }
  return out.sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step))
}

/** PURE: one line for a problem, e.g. `Stock (row 2): must be a whole number`. */
export const problemLine = (p: FormProblem): string =>
  `${p.field}${p.row && p.step !== "details" && p.step !== "organize" ? ` (row ${p.row})` : ""}${
    p.message ? `: ${p.message}` : " is not filled in correctly."
  }`
