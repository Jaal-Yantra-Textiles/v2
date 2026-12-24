/**
 * Store shell storage: reading and writing versions (#3033).
 *
 * One website has a numbered list of shell versions. The newest is what the
 * next change is made from; one of them is the live one. `website.theme` is
 * written here in exactly two cases: a version is published, or the old theme
 * editor has just saved and its edit is taken in as a new published version.
 *
 * A store that has never used the shell has no rows. Reading it converts its
 * theme in memory and writes NOTHING; the converted document becomes version
 * 1 (already live, since it is what the shop shows) the first time a change
 * is saved.
 */
import { createHash } from "crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { WEBSITE_MODULE } from "../../modules/website"
import {
  convertLegacyTheme,
  KnownStoreRefs,
  legacyGaps,
  LegacyNote,
  nextVersion,
  restoreVersion,
  ShellAuthor,
  ShellDoc,
  ShellError,
  ShellVersion,
  validateShell,
} from "../storefront-shell"
import {
  canonicalJson,
  CmsPageRef,
  mergeLegacyEdit,
  publishedTheme,
  slugClashErrors,
  Theme,
  themeWithoutShell,
} from "./pure"

export type ShellSource = "ops" | "restore" | "converted" | "legacy_theme"

export type StoredShellVersion = ShellVersion & {
  source: ShellSource
  theme_hash: string | null
}

export type WebsiteLike = {
  id: string
  domain?: string | null
  theme?: Theme | null
  metadata?: Record<string, any> | null
  published_shell_version?: number | null
}

export type ShellState = {
  /** false = the store has no versions yet; `latest` is its theme, converted in memory. */
  stored: boolean
  latest: StoredShellVersion
  /** The live version. */
  published: StoredShellVersion
  /** What the one-time conversion dropped or rewrote. Only when `stored` is false. */
  conversion_notes: LegacyNote[]
  /** The stored theme no longer matches what the live version wrote. */
  theme_changed_outside: boolean
}

export type ShellFailure =
  | { ok: false; status: 409; type: "stale_base"; latest_version: number; errors: ShellError[] }
  | { ok: false; status: 422; type: "invalid_ops" | "slug_taken"; errors: ShellError[] }
  | { ok: false; status: 404; type: "not_found"; errors: ShellError[] }

export const themeHash = (theme: unknown): string =>
  createHash("sha256").update(canonicalJson(themeWithoutShell(theme))).digest("hex")

const storedTheme = (website: WebsiteLike): Theme =>
  (website.theme as Theme) || (website.metadata?.theme as Theme) || {}

const iso = (value: unknown): string | null =>
  value ? new Date(value as any).toISOString() : null

export function rowToVersion(row: any): StoredShellVersion {
  const version: StoredShellVersion = {
    version: Number(row.version),
    based_on: row.based_on === null || row.based_on === undefined ? null : Number(row.based_on),
    status: row.status,
    ops: Array.isArray(row.ops?.list) ? row.ops.list : [],
    author: row.author,
    doc: row.doc as ShellDoc,
    created_at: iso(row.created_at) ?? "",
    published_at: iso(row.published_at),
    source: row.source,
    theme_hash: row.theme_hash ?? null,
  }
  if (row.note) version.note = row.note
  if (row.restored_from !== null && row.restored_from !== undefined) {
    version.restored_from = Number(row.restored_from)
  }
  return version
}

const service = (container: MedusaContainer): any => container.resolve(WEBSITE_MODULE)

async function findVersion(
  container: MedusaContainer,
  websiteId: string,
  version: number
): Promise<StoredShellVersion | null> {
  const rows = await service(container).listWebsiteShellVersions(
    { website_id: websiteId, version },
    { take: 1 }
  )
  return rows?.[0] ? rowToVersion(rows[0]) : null
}

/** The store's shell as it stands. Reads only. */
export async function loadShellState(
  container: MedusaContainer,
  website: WebsiteLike
): Promise<ShellState> {
  const rows = await service(container).listWebsiteShellVersions(
    { website_id: website.id },
    { take: 1, order: { version: "DESC" } }
  )
  const theme = storedTheme(website)

  if (!rows?.length) {
    const { doc, notes } = convertLegacyTheme(themeWithoutShell(theme))
    const check = validateShell(doc)
    if (!check.ok) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `This store's theme could not be read as a shell: ${check.errors[0]?.message ?? "unknown reason"}`
      )
    }
    const first: StoredShellVersion = {
      version: 1,
      based_on: null,
      status: "published",
      ops: [],
      author: "admin",
      note: "The store as it was before the shell",
      doc,
      created_at: new Date().toISOString(),
      published_at: null,
      source: "converted",
      theme_hash: themeHash(theme),
    }
    return {
      stored: false,
      latest: first,
      published: first,
      conversion_notes: notes,
      theme_changed_outside: false,
    }
  }

  const latest = rowToVersion(rows[0])
  const liveNumber = website.published_shell_version
  let published: StoredShellVersion | null = null
  if (typeof liveNumber === "number") {
    published = liveNumber === latest.version ? latest : await findVersion(container, website.id, liveNumber)
  }
  if (!published) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Website ${website.id} has shell versions but no live one`
    )
  }
  return {
    stored: true,
    latest,
    published,
    conversion_notes: [],
    theme_changed_outside: !!published.theme_hash && published.theme_hash !== themeHash(theme),
  }
}

async function cmsPages(container: MedusaContainer, websiteId: string): Promise<CmsPageRef[]> {
  const pages = await service(container).listPages(
    { website_id: websiteId },
    { take: 1000, select: ["id", "slug", "title"] }
  )
  return (pages ?? []).map((p: any) => ({ id: p.id, slug: p.slug, title: p.title }))
}

const toRow = (v: ShellVersion, source: ShellSource, extra: Record<string, unknown> = {}) => ({
  version: v.version,
  based_on: v.based_on,
  status: v.status,
  source,
  author: v.author,
  note: v.note ?? null,
  restored_from: v.restored_from ?? null,
  ops: v.ops as unknown[],
  doc: v.doc as unknown as Record<string, unknown>,
  published_at: v.published_at,
  ...extra,
})

/** Version 1 of a store that had none: its converted theme, already live. */
const firstRow = (state: ShellState) =>
  toRow(state.latest, "converted", {
    theme_hash: state.latest.theme_hash,
    published_at: new Date().toISOString(),
  })

const staleFailure = (latest: number, errors: ShellError[]): ShellFailure => ({
  ok: false,
  status: 409,
  type: "stale_base",
  latest_version: latest,
  errors,
})

async function save(
  container: MedusaContainer,
  website: WebsiteLike,
  state: ShellState,
  input: Record<string, unknown>
): Promise<ShellFailure | null> {
  try {
    await service(container).saveWebsiteShellVersions({ website_id: website.id, ...input })
    return null
  } catch (e: any) {
    if (e?.type === MedusaError.Types.CONFLICT) {
      return staleFailure(state.latest.version + 1, [
        {
          path: "based_on",
          code: "stale_base",
          expected: "the latest version",
          got: String(state.latest.version),
          message: "someone else saved a change to this store at the same moment; read the shell again and make the change again",
        } as ShellError,
      ])
    }
    throw e
  }
}

export type ApplyInput = {
  based_on: number | null
  ops: unknown
  author: ShellAuthor
  note?: string
  /** true = check and show the result, write nothing. */
  preview?: boolean
  /** What the store really has; a change that adds anything else is refused. */
  known: KnownStoreRefs
}

export type ApplyResult =
  | ShellFailure
  | {
      ok: true
      preview: boolean
      version: StoredShellVersion
      changed_ids: string[]
      brand_changed: boolean
    }

/** Apply a list of operations as ONE new draft version, or refuse it whole. */
export async function applyShellOps(
  container: MedusaContainer,
  website: WebsiteLike,
  input: ApplyInput
): Promise<ApplyResult> {
  const state = await loadShellState(container, website)
  const next = nextVersion(state.latest, {
    based_on: input.based_on,
    ops: input.ops,
    author: input.author,
    now: new Date().toISOString(),
    note: input.note,
    known: input.known,
  })
  if (!next.ok) {
    return next.errors.some((e) => e.code === "stale_base")
      ? staleFailure(state.latest.version, next.errors)
      : { ok: false, status: 422, type: "invalid_ops", errors: next.errors }
  }
  const clashes = slugClashErrors(next.version.doc, await cmsPages(container, website.id), {
    before: state.latest.doc,
    ops: Array.isArray(input.ops) ? (input.ops as any[]) : [],
  })
  if (clashes.length) return { ok: false, status: 422, type: "slug_taken", errors: clashes }

  const version: StoredShellVersion = { ...next.version, source: "ops", theme_hash: null }
  if (!input.preview) {
    const failed = await save(container, website, state, {
      rows: [...(state.stored ? [] : [firstRow(state)]), toRow(version, "ops")],
      ...(state.stored ? {} : { set_published_version: 1 }),
    })
    if (failed) return failed
  }
  return {
    ok: true,
    preview: !!input.preview,
    version,
    changed_ids: next.changed_ids,
    brand_changed: next.brand_changed,
  }
}

export type PublishResult =
  | ShellFailure
  | {
      ok: true
      version: number
      /** false = that version was live already; nothing was written. */
      changed: boolean
      theme: Theme
      /** Visible things today's storefront cannot draw yet. */
      not_drawn_yet: ReturnType<typeof legacyGaps>
    }

/**
 * Make the newest version the live one: the only place a shell reaches
 * `website.theme`. `version` must name the newest version, so what goes live
 * is what the caller looked at.
 */
export async function publishShell(
  container: MedusaContainer,
  website: WebsiteLike,
  input: { version: number }
): Promise<PublishResult> {
  const state = await loadShellState(container, website)
  if (input.version !== state.latest.version) {
    return staleFailure(state.latest.version, [
      {
        path: "version",
        code: "stale_base",
        expected: String(state.latest.version),
        got: String(input.version),
        message: `version ${input.version} is not the newest (${state.latest.version}); read the shell again, check it, then publish version ${state.latest.version}`,
      } as ShellError,
    ])
  }
  const doc = state.latest.doc
  const not_drawn_yet = legacyGaps(doc)
  if (state.published.version === state.latest.version && !state.theme_changed_outside) {
    return {
      ok: true,
      version: state.latest.version,
      changed: false,
      theme: storedTheme(website),
      not_drawn_yet,
    }
  }
  const clashes = slugClashErrors(doc, await cmsPages(container, website.id))
  if (clashes.length) return { ok: false, status: 422, type: "slug_taken", errors: clashes }

  const theme = publishedTheme(doc)
  const failed = await save(container, website, state, {
    rows: state.stored ? [] : [firstRow(state)],
    publish: { version: state.latest.version, theme, theme_hash: themeHash(theme) },
  })
  if (failed) return failed
  return { ok: true, version: state.latest.version, changed: true, theme, not_drawn_yet }
}

/** Undo by copying: a new DRAFT holding the document of an older version. */
export async function restoreShell(
  container: MedusaContainer,
  website: WebsiteLike,
  input: { target: number; based_on: number | null; author: ShellAuthor }
): Promise<ApplyResult> {
  const state = await loadShellState(container, website)
  const target = state.stored ? await findVersion(container, website.id, input.target) : null
  if (!target) {
    return {
      ok: false,
      status: 404,
      type: "not_found",
      errors: [
        {
          path: "version",
          code: "unknown_version",
          expected: "a version of this store",
          got: String(input.target),
          message: `this store has no version ${input.target}`,
        } as ShellError,
      ],
    }
  }
  const next = restoreVersion(state.latest, target, {
    based_on: input.based_on,
    author: input.author,
    now: new Date().toISOString(),
  })
  if (!next.ok) {
    return next.errors.some((e) => e.code === "stale_base")
      ? staleFailure(state.latest.version, next.errors)
      : { ok: false, status: 422, type: "invalid_ops", errors: next.errors }
  }
  const clashes = slugClashErrors(next.version.doc, await cmsPages(container, website.id), {
    before: state.latest.doc,
  })
  if (clashes.length) return { ok: false, status: 422, type: "slug_taken", errors: clashes }

  const version: StoredShellVersion = { ...next.version, source: "restore", theme_hash: null }
  const failed = await save(container, website, state, { rows: [toRow(version, "restore")] })
  if (failed) return failed
  return { ok: true, preview: false, version, changed_ids: [], brand_changed: false }
}

export async function listShellVersions(
  container: MedusaContainer,
  website: WebsiteLike,
  page: { limit: number; offset: number }
): Promise<{ versions: Array<Omit<StoredShellVersion, "doc" | "ops"> & { ops_count: number; live: boolean }>; count: number }> {
  const [rows, count] = await service(container).listAndCountWebsiteShellVersions(
    { website_id: website.id },
    { take: page.limit, skip: page.offset, order: { version: "DESC" } }
  )
  return {
    count,
    versions: (rows ?? []).map((row: any) => {
      const { doc: _doc, ops, ...rest } = rowToVersion(row)
      return { ...rest, ops_count: ops.length, live: rest.version === website.published_shell_version }
    }),
  }
}

export async function getShellVersion(
  container: MedusaContainer,
  website: WebsiteLike,
  version: number
): Promise<StoredShellVersion | null> {
  return findVersion(container, website.id, version)
}

/**
 * Called after ANYTHING other than a publish has written `website.theme`
 * (the old theme editor, a style kit, an admin edit).
 *
 * A store that has never used the shell: nothing to do, nothing is written.
 * Otherwise the edit is taken in as a new PUBLISHED version marked as coming
 * from the old path, keeping the pages and shell-only blocks of the live
 * version, and the theme's `shell` part is rewritten to match.
 *
 * Never throws: an old-editor save must not fail because of the shell.
 */
export async function syncShellAfterThemeWrite(
  container: MedusaContainer,
  websiteId: string,
  author: ShellAuthor = "partner"
): Promise<{ recorded: boolean; version?: number; reason?: string }> {
  try {
    const website: WebsiteLike = await service(container).retrieveWebsite(websiteId)
    const head = await service(container).listWebsiteShellVersions(
      { website_id: websiteId },
      { take: 1, order: { version: "DESC" } }
    )
    if (!head?.length) return { recorded: false, reason: "no_shell" }

    const state = await loadShellState(container, website)
    const theme = storedTheme(website)
    // The old path writes the theme without its `shell` part. When the edit is
    // not taken in as a new version, put the live version's part back.
    const keepShellPart = async () => {
      const kept = { ...themeWithoutShell(theme), shell: publishedTheme(state.published.doc).shell }
      await service(container).saveWebsiteShellVersions({
        website_id: websiteId,
        publish: {
          version: state.published.version,
          theme: kept,
          theme_hash: state.published.theme_hash ?? themeHash(kept),
        },
      })
    }
    if (!state.theme_changed_outside) {
      await keepShellPart()
      return { recorded: false, reason: "unchanged" }
    }
    const doc = mergeLegacyEdit(state.published.doc, theme)
    if (!doc) {
      await keepShellPart()
      return { recorded: false, reason: "not_a_valid_shell" }
    }

    const now = new Date().toISOString()
    const version = state.latest.version + 1
    const written = { ...themeWithoutShell(theme), ...{ shell: publishedTheme(doc).shell } }
    await service(container).saveWebsiteShellVersions({
      website_id: websiteId,
      rows: [
        {
          version,
          based_on: state.published.version,
          status: "published",
          source: "legacy_theme",
          author,
          note: "Saved with the old theme editor",
          ops: [],
          doc,
          published_at: now,
        },
      ],
      publish: { version, theme: written, theme_hash: themeHash(written) },
    })
    return { recorded: true, version }
  } catch (e: any) {
    try {
      const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.warn(`[storefront-shell] could not take an old theme edit into the shell for ${websiteId}: ${e?.message}`)
    } catch {
      /* no logger: nothing more to do */
    }
    return { recorded: false, reason: "error" }
  }
}
