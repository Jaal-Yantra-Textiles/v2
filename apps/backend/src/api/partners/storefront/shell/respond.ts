import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import type { ShellAuthor } from "../../../../lib/storefront-shell"
import { legacyGaps } from "../../../../lib/storefront-shell"
import {
  renderShellErrors,
  type ShellFailure,
  type StoredShellVersion,
} from "../../../../lib/storefront-shell-store"

/** Who made the change: the assistant's tools say so; everything else is the partner. */
export const shellAuthor = (req: AuthenticatedMedusaRequest): ShellAuthor =>
  (req.query as any)?.via === "assistant" || req.headers["x-mcp-context"] ? "assistant" : "partner"

const LEAD: Record<ShellFailure["type"], string> = {
  stale_base:
    "Nothing was saved: the store has changed since it was read. Read the shell again and make the change against the newest version.",
  invalid_ops: "Nothing was saved: the change was refused. Correct these and send the whole list again.",
  slug_taken: "Nothing was saved: a page address is already in use.",
  not_found: "Nothing was saved: that version does not exist.",
}

/** A refusal, in one shape: readable from `message` alone, exact in `errors`. */
export function sendShellFailure(res: MedusaResponse, failure: ShellFailure) {
  res.status(failure.status).json({
    type: failure.type,
    message: `${LEAD[failure.type]}\n${renderShellErrors(failure.errors)}`,
    errors: failure.errors,
    ...(failure.type === "stale_base" ? { latest_version: failure.latest_version } : {}),
  })
}

/** One version as the routes return it. */
export function versionView(version: StoredShellVersion, liveVersion: number | null | undefined) {
  const { theme_hash: _hash, ...rest } = version
  return {
    ...rest,
    live: version.version === liveVersion,
    /** Visible things today's storefront cannot draw yet. */
    not_drawn_yet: legacyGaps(version.doc),
  }
}

export const pageOf = (req: AuthenticatedMedusaRequest, fallback = 100, max = 500) => {
  const q = req.query as Record<string, any>
  const limit = Math.min(Math.max(parseInt(String(q.limit ?? fallback), 10) || fallback, 1), max)
  const offset = Math.max(parseInt(String(q.offset ?? 0), 10) || 0, 0)
  const search = typeof q.q === "string" ? q.q.trim().toLowerCase() : ""
  return { limit, offset, search }
}
