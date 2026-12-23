/**
 * Turning a failed check into something the sender can act on: the path, what
 * was expected there, and what was found. Errors go straight back to the model
 * that sent the change, so "Invalid input" is never enough.
 */
import { ShellError } from "./types"

export const isPlainObject = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === "object" && !Array.isArray(v)

/** A deep copy that is plain JSON (drops `undefined`, functions, prototypes). */
export function cloneJson<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

export function joinPath(base: string, path: ReadonlyArray<PropertyKey>): string {
  let out = base
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`
    else out += out ? `.${String(part)}` : String(part)
  }
  return out
}

export function valueAt(root: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  let cur: any = root
  for (const part of path) {
    if (cur === null || cur === undefined) return undefined
    cur = cur[part as any]
  }
  return cur
}

/** A short, safe rendering of a value for an error message. */
export function preview(value: unknown): string {
  if (value === undefined) return "nothing"
  let out: string
  try {
    out = JSON.stringify(value) ?? String(value)
  } catch {
    out = String(value)
  }
  return out.length > 80 ? `${out.slice(0, 77)}...` : out
}

export const oneOf = (values: ReadonlyArray<string>): string =>
  values.length ? `one of: ${values.join(" | ")}` : "nothing (this takes no value)"

const UNIT: Record<string, string> = {
  string: " characters",
  array: " items",
  set: " items",
}

function expectedOf(issue: any): string {
  switch (issue.code) {
    case "invalid_type":
      return String(issue.expected)
    case "invalid_value":
      return oneOf((issue.values ?? []).map((v: unknown) => String(v)))
    case "too_big":
      return `at most ${issue.maximum}${UNIT[issue.origin] ?? ""}`
    case "too_small":
      return `at least ${issue.minimum}${UNIT[issue.origin] ?? ""}`
    case "invalid_union":
      return issue.discriminator
        ? `an object with a valid "${issue.discriminator}"`
        : "one of the allowed shapes"
    default:
      return String(issue.message)
  }
}

/**
 * Convert zod issues to shell errors.
 *
 * @param root   the value that was parsed (to quote what was found)
 * @param locate maps an issue path to the path shown to the sender
 * @param knownKeys what to list when a key is not recognised
 */
export function fromZodIssues(
  issues: ReadonlyArray<any>,
  root: unknown,
  locate: (path: ReadonlyArray<PropertyKey>) => string,
  opts: {
    op_index?: number
    knownKeys?: (path: ReadonlyArray<PropertyKey>) => string[] | undefined
    /** What to say was expected where "one of several shapes" failed. */
    shapeHint?: (path: ReadonlyArray<PropertyKey>) => string | undefined
  } = {}
): ShellError[] {
  const out: ShellError[] = []
  const push = (e: ShellError) => {
    if (opts.op_index !== undefined) e.op_index = opts.op_index
    out.push(e)
  }
  for (const issue of issues) {
    const path: PropertyKey[] = issue.path ?? []
    if (issue.code === "unrecognized_keys") {
      const known = opts.knownKeys?.(path)
      for (const key of issue.keys ?? []) {
        push({
          path: locate([...path, key]),
          code: "unknown_key",
          expected: known ? oneOf(known) : "a key this object accepts",
          got: String(key),
          message: `"${key}" is not a key this accepts`,
        })
      }
      continue
    }
    const expected =
      (issue.code === "invalid_union" ? opts.shapeHint?.(path) : undefined) ?? expectedOf(issue)
    const got = preview(valueAt(root, path))
    push({
      path: locate(path),
      code: issue.code === "custom" || issue.code === "invalid_format" ? "invalid_value" : issue.code,
      expected,
      got,
      message: `expected ${expected}, got ${got}`,
    })
  }
  return out
}
