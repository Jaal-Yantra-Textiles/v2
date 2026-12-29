/**
 * Instance side: a dedicated server tells JYT which build it runs and how the
 * parts of its link job went, over the signed link (`POST /link/server`).
 * Words and numbers only: no address, no key, no error text.
 *
 * Sent when something changed and at least every `REPORT_EVERY_MS`. What was
 * last sent is kept in memory: a new version is a new process, so it always
 * reports itself at once.
 */
import { createHash } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { buildInfo } from "./build-info"
import { isLinkConfigured, linkRequest } from "./jyt-link"
import type { ServerReport, SyncPart, SyncResult } from "./jyt-link-server"
import { MAKER_ITEM_KEY } from "./jyt-maker-fulfilment"

/**
 * What this server's code can do over the link. Raise it when making things on
 * JYT starts to need newer code on the server, together with
 * `LINK_VERSION_NEEDED` (dedicated-server-status.ts).
 *  1: designs, estimates, bills, checks, receiving, and this report.
 */
export const LINK_SERVER_VERSION = 1
export const REPORT_EVERY_MS = 60 * 60 * 1000

let last: { hash: string; at: number } | null = null
/** Tests only. */
export const __resetServerReport = () => {
  last = null
}

/** Products here that a JYT maker makes. Null when it could not be counted. */
async function countMakerProducts(container: MedusaContainer): Promise<number | null> {
  try {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const out = await pg.raw(
      `select count(*)::int as n from product where deleted_at is null and coalesce(metadata->>?, '') <> ''`,
      [MAKER_ITEM_KEY]
    )
    return Number(out?.rows?.[0]?.n ?? 0)
  } catch {
    return null
  }
}

export async function sendServerReport(
  container: MedusaContainer,
  sync: Partial<Record<SyncPart, SyncResult>>,
  opts: { request?: typeof linkRequest; now?: number } = {}
) {
  if (!isLinkConfigured()) return { sent: false, reason: "no link" }
  const now = opts.now ?? Date.now()
  const report: ServerReport = {
    ...buildInfo(),
    link_version: LINK_SERVER_VERSION,
    sync,
    maker_products: await countMakerProducts(container),
  }
  const hash = createHash("sha256").update(JSON.stringify(report)).digest("hex")
  if (last && last.hash === hash && now - last.at < REPORT_EVERY_MS) return { sent: false, reason: "up to date" }
  await (opts.request ?? linkRequest)("/link/server", { body: report })
  last = { hash, at: now }
  return { sent: true }
}
