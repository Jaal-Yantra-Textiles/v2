/**
 * #3090 — what each DEDICATED store says about its JYT network switches (JYT side).
 *
 * The store reports `{ share_products, report_sales }` over the signed link
 * whenever they change and every 12 hours. JYT keeps the last word on the
 * seller's `link_account` row and sends buyers only to a store that is
 * reporting sales and has been heard from in the last `NETWORK_SILENT_DAYS`
 * (founder, 2026-12-27: if they switch it off, JYT sends them no referrals).
 */
import type { MedusaContainer } from "@medusajs/framework/types"

import { JYT_LINK_MODULE } from "../modules/jyt_link"

export const NETWORK_SILENT_DAYS = 3

export type NetworkStatusInput = { share_products: boolean; report_sales: boolean }

export async function recordNetworkStatus(
  container: MedusaContainer,
  partnerId: string,
  input: NetworkStatusInput,
  now = new Date()
) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const fields = {
    network_share_products: input.share_products === true,
    network_report_sales: input.report_sales === true,
    network_reported_at: now,
  }
  const [row] = await svc.listLinkAccounts({ partner_id: partnerId }, { take: 1 })
  if (row) await svc.updateLinkAccounts({ id: row.id, ...fields })
  // A first word from a store with no account yet: pay-first, like no row.
  else await svc.createLinkAccounts({ partner_id: partnerId, credit_limit: 0, ...fields })
  return { recorded: true, ...input }
}

/** PURE — does JYT send buyers to this store? */
export function sendsBuyers(
  row: { network_report_sales?: boolean | null; network_reported_at?: Date | string | null } | null,
  now = new Date()
): boolean {
  if (row?.network_report_sales !== true || !row.network_reported_at) return false
  const at = new Date(row.network_reported_at).getTime()
  return Number.isFinite(at) && now.getTime() - at <= NETWORK_SILENT_DAYS * 86_400_000
}

/** Does JYT send buyers to this seller's dedicated store right now? */
export async function jytSendsBuyersTo(container: MedusaContainer, partnerId: string, now = new Date()) {
  try {
    const svc: any = container.resolve(JYT_LINK_MODULE)
    const [row] = await svc.listLinkAccounts({ partner_id: partnerId }, { take: 1 })
    return sendsBuyers(row ?? null, now)
  } catch {
    return false
  }
}
