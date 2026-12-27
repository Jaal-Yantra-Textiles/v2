/**
 * #3090 — the JYT network switches on a DEDICATED store (store side).
 *
 * One row (`jyt_network_setting`) holds the seller's choices:
 *   - share_products: show my products on JYT's pages (off until allowed)
 *   - report_sales:   report sales that came from JYT links (on by default)
 * The store tells JYT what they are whenever they change, and every
 * `STATUS_REFRESH_HOURS` as a sign of life. JYT sends buyers only to a store
 * whose last word was "reporting on" (founder, 2026-12-27).
 */
import { createHash } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"

import { JYT_NETWORK_MODULE } from "../modules/jyt_network"
import { isLinkConfigured, linkRequest } from "./jyt-link"

export const STATUS_REFRESH_HOURS = 12

export type NetworkSwitches = { share_products: boolean; report_sales: boolean }

const svcOf = (container: MedusaContainer): any => container.resolve(JYT_NETWORK_MODULE)

/** The store's settings row; made with the defaults the first time. */
export async function networkSettings(container: MedusaContainer): Promise<any> {
  const svc = svcOf(container)
  const [row] = await svc.listJytNetworkSettings({}, { take: 1, order: { created_at: "ASC" } })
  if (row) return row
  return svc.createJytNetworkSettings({ share_products: false, report_sales: true })
}

export async function saveNetworkSettings(container: MedusaContainer, id: string, data: Record<string, unknown>) {
  return svcOf(container).updateJytNetworkSettings({ id, ...data })
}

/** PURE — what the seller sees. */
export function networkView(row: any, linked: boolean) {
  return {
    /** False on a store that is not joined to JYT: the switches do nothing yet. */
    linked,
    share_products: row?.share_products === true,
    report_sales: row?.report_sales !== false,
    shared_at: row?.shared_at ?? null,
    shared_count: row?.shared_count ?? null,
    status_sent_at: row?.status_sent_at ?? null,
    last_error: row?.last_error ?? null,
  }
}

/** PURE — the switches as sent to JYT. */
export function switchesOf(row: any): NetworkSwitches {
  return { share_products: row?.share_products === true, report_sales: row?.report_sales !== false }
}

const hashOf = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32)

/** PURE — should the store tell JYT its switches now? */
export function statusDue(row: any, now = new Date()): boolean {
  if (!row?.status_sent_at || row.status_sent_hash !== hashOf(switchesOf(row))) return true
  const at = new Date(row.status_sent_at).getTime()
  return !Number.isFinite(at) || now.getTime() - at >= STATUS_REFRESH_HOURS * 3_600_000
}

/**
 * Tell JYT the switches when they changed or the last word is old. Records
 * the error for the seller instead of throwing.
 */
export async function sendNetworkStatus(
  container: MedusaContainer,
  opts: { force?: boolean; request?: typeof linkRequest; now?: Date } = {}
) {
  if (!isLinkConfigured()) return { sent: false, reason: "no link" }
  const now = opts.now ?? new Date()
  const row = await networkSettings(container)
  if (!opts.force && !statusDue(row, now)) return { sent: false, reason: "up to date" }
  const switches = switchesOf(row)
  try {
    await (opts.request ?? linkRequest)("/link/network", { body: switches })
    await saveNetworkSettings(container, row.id, {
      status_sent_at: now,
      status_sent_hash: hashOf(switches),
      last_error: null,
    })
    return { sent: true, ...switches }
  } catch (e: any) {
    await saveNetworkSettings(container, row.id, { last_error: String(e?.message || e).slice(0, 500) }).catch(() => undefined)
    return { sent: false, reason: "error" }
  }
}
