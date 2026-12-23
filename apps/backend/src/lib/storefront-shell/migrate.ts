/**
 * `migrate(doc)`: bring a stored document up to the current schema version.
 *
 * Each entry in MIGRATIONS takes a document AT that version to the next one.
 * There is only version 1 today, so the table is empty; the loop, the refusal
 * of unknown versions and the tests are in place so the first real migration
 * is one function added here.
 *
 * Rules for a migration: pure, no I/O, never loses an element id.
 */
import { cloneJson, isPlainObject, preview } from "./errors"
import { SHELL_SCHEMA_VERSION, ShellDoc, ShellError } from "./types"

export type ShellMigration = (doc: Record<string, any>) => Record<string, any>

/** from-version -> step to from-version + 1 */
export const MIGRATIONS: Record<number, ShellMigration> = {}

export type MigrateResult = {
  ok: boolean
  /** The migrated document; the input itself when nothing had to change or on refusal. */
  doc: ShellDoc
  from: number | null
  to: number | null
  errors: ShellError[]
}

export function migrate(
  doc: unknown,
  migrations: Record<number, ShellMigration> = MIGRATIONS,
  target: number = SHELL_SCHEMA_VERSION
): MigrateResult {
  const refuse = (expected: string, got: unknown, message: string): MigrateResult => ({
    ok: false,
    doc: doc as ShellDoc,
    from: null,
    to: null,
    errors: [{ path: "schema_version", code: "cannot_migrate", expected, got: preview(got), message }],
  })

  if (!isPlainObject(doc)) {
    return refuse("a shell document object", doc, "not a shell document")
  }
  const from = doc.schema_version
  if (typeof from !== "number" || !Number.isInteger(from) || from < 1) {
    return refuse("a whole number, 1 or more", from, "the document has no usable schema_version")
  }
  if (from > target) {
    return refuse(
      `${target} or lower`,
      from,
      `the document is schema version ${from}, newer than this code (${target}); deploy the newer code before reading it`
    )
  }
  if (from === target) {
    return { ok: true, doc: doc as ShellDoc, from, to: target, errors: [] }
  }

  let current: Record<string, any> = cloneJson(doc)
  for (let version = from; version < target; version++) {
    const step = migrations[version]
    if (!step) {
      return refuse(
        `a migration from version ${version}`,
        "none",
        `no migration from schema version ${version} to ${version + 1}`
      )
    }
    current = step(current)
    current.schema_version = version + 1
  }
  return { ok: true, doc: current as ShellDoc, from, to: target, errors: [] }
}
