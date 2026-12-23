/**
 * Versions: the shape of one stored version of a store's shell, and the pure
 * step from one version to the next.
 *
 * No database here. This file fixes the RULES the storage layer must follow:
 *   - every save is a new version; history is never rewritten;
 *   - a save names the version it was based on, and is refused when that is
 *     no longer the latest (no silent overwrite of someone else's change);
 *   - a restore is a new version whose document is an old one's.
 */
import { applyOps, ShellOp } from "./ops"
import { KnownStoreRefs, validateRefs } from "./refs"
import { ShellDoc, ShellError } from "./types"
import { validateShell } from "./validate"

export type ShellVersionStatus = "draft" | "published"
export type ShellAuthor = "partner" | "assistant" | "admin"

export type ShellVersion = {
  /** 1, 2, 3 … per store. */
  version: number
  /** The version this one was made from. null only for version 1. */
  based_on: number | null
  status: ShellVersionStatus
  /** The operations that turned `based_on` into this. Empty for a conversion or a restore. */
  ops: ShellOp[]
  author: ShellAuthor
  /** Set when this version is a copy of an older one. */
  restored_from?: number
  /** A short human line: "made the hero text bigger". */
  note?: string
  doc: ShellDoc
  /** ISO-8601, passed in by the caller: this code has no clock. */
  created_at: string
  published_at: string | null
}

export type NextVersionInput = {
  /**
   * What the store really has (its images, products, collections). When
   * given, a change that ADDS anything else is refused: see validateRefs.
   */
  known?: KnownStoreRefs
  /** The version the caller was looking at when it made the change. */
  based_on: number | null
  ops: unknown
  author: ShellAuthor
  now: string
  note?: string
}

export type NextVersionResult =
  | { ok: true; version: ShellVersion; changed_ids: string[]; brand_changed: boolean }
  | { ok: false; errors: ShellError[] }

const stale = (latest: number | null, got: number | null): ShellError => ({
  path: "based_on",
  code: "stale_base",
  expected: String(latest),
  got: String(got),
  message:
    latest === null
      ? "this store has no version yet; create version 1 first"
      : `this change was made against version ${got}, but the latest is ${latest}; read version ${latest} and make the change again`,
})

/** Version 1 of a store: its converted (or starting) document. */
export function firstVersion(
  doc: ShellDoc,
  input: { author: ShellAuthor; now: string; note?: string }
): NextVersionResult {
  const check = validateShell(doc)
  if (!check.ok) return { ok: false, errors: check.errors }
  const version: ShellVersion = {
    version: 1,
    based_on: null,
    status: "draft",
    ops: [],
    author: input.author,
    doc,
    created_at: input.now,
    published_at: null,
  }
  if (input.note !== undefined) version.note = input.note
  return { ok: true, version, changed_ids: [], brand_changed: false }
}

/**
 * The next version after `latest`, made by applying `ops`.
 * Refused when `based_on` is not the latest version, or when any op is wrong.
 * `latest` must be the newest version of the store, draft or published.
 */
export function nextVersion(latest: ShellVersion | null, input: NextVersionInput): NextVersionResult {
  const latestNumber = latest ? latest.version : null
  if (latest === null || input.based_on !== latestNumber) {
    return { ok: false, errors: [stale(latestNumber, input.based_on)] }
  }
  const applied = applyOps(latest.doc, input.ops)
  if (applied.errors.length) return { ok: false, errors: applied.errors }
  if (input.known) {
    const foreign = validateRefs(applied.doc, input.known, { already_in: latest.doc })
    if (foreign.length) return { ok: false, errors: foreign }
  }
  const version: ShellVersion = {
    version: latest.version + 1,
    based_on: latest.version,
    status: "draft",
    ops: JSON.parse(JSON.stringify(input.ops)),
    author: input.author,
    doc: applied.doc,
    created_at: input.now,
    published_at: null,
  }
  if (input.note !== undefined) version.note = input.note
  return {
    ok: true,
    version,
    changed_ids: applied.changed_ids,
    brand_changed: applied.brand_changed,
  }
}

/**
 * Undo by copying: a new version holding the document of `target`.
 * Same stale check as any other save.
 */
export function restoreVersion(
  latest: ShellVersion | null,
  target: ShellVersion,
  input: { based_on: number | null; author: ShellAuthor; now: string }
): NextVersionResult {
  const latestNumber = latest ? latest.version : null
  if (latest === null || input.based_on !== latestNumber) {
    return { ok: false, errors: [stale(latestNumber, input.based_on)] }
  }
  const check = validateShell(target.doc)
  if (!check.ok) return { ok: false, errors: check.errors }
  return {
    ok: true,
    version: {
      version: latest.version + 1,
      based_on: latest.version,
      status: "draft",
      ops: [],
      author: input.author,
      restored_from: target.version,
      doc: JSON.parse(JSON.stringify(target.doc)),
      created_at: input.now,
      published_at: null,
    },
    changed_ids: [],
    brand_changed: false,
  }
}

/** Mark a version as the one the shop shows. Returns a copy. */
export function publishVersion(version: ShellVersion, now: string): ShellVersion {
  return { ...version, status: "published", published_at: now }
}
