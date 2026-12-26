/**
 * #3062 — the STORE's side of JYT referral codes (see jyt-link-referrals.ts).
 *
 * When an order here carries a `ref` that could be a JYT code, tell JYT which
 * payment it belongs to. JYT decides whether the code is real; this only
 * carries it. Runs when the order is placed (paid online) and again when the
 * maker's part is sent (cash on delivery: the maker order exists only then).
 * Both are safe to repeat.
 *
 * 🔴 If JYT cannot be reached the sale stays unmarked and staff mark it by
 * hand; the next send for the order tries again.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { isLinkConfigured, linkRequest } from "./jyt-link"

/** Every JYT referral code starts with this, so a store only asks JYT about a `ref` that could be one. */
export const JYT_REF_PREFIX = "jyt-"

/** PURE — the `ref` on an order if it could be a JYT code. Checkout copies it from the cart; `acquisition.ref` is the same value folded in. */
export function jytRefOf(order: any): string | null {
  const md = order?.metadata || {}
  for (const v of [md.ref, md.acquisition?.ref]) {
    if (typeof v !== "string") continue
    const code = v.trim().toLowerCase()
    if (code.startsWith(JYT_REF_PREFIX) && code.length > JYT_REF_PREFIX.length) return code
  }
  return null
}

/** PURE — every JYT-link PayU txnid on the order. */
export function linkPayuTxnidsOf(order: any): string[] {
  const out = new Set<string>()
  for (const pc of order?.payment_collections || []) {
    for (const p of pc?.payments || []) {
      if (String(p?.provider_id || "").includes("jyt-link-payu") && p?.data?.txnid) out.add(String(p.data.txnid))
    }
  }
  return Array.from(out)
}

/** PURE — what to send JYT for this order, or null when there is nothing to say. */
export function referralClaimOf(order: any): { ref: string; reference_id: string; txnids?: string[] } | null {
  const ref = jytRefOf(order)
  if (!ref || !order?.id) return null
  const txnids = linkPayuTxnidsOf(order)
  return { ref, reference_id: String(order.id), ...(txnids.length ? { txnids } : {}) }
}

/** Tell JYT about the order's referral code. Never throws: a sale must not fail on it. */
export async function reportOrderReferral(
  container: MedusaContainer,
  orderOrId: any,
  request: typeof linkRequest = linkRequest
): Promise<{ jyt_brought: boolean; marked: string[] } | null> {
  if (!isLinkConfigured()) return null
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    let order = orderOrId
    if (typeof orderOrId === "string") {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["id", "metadata", "payment_collections.payments.provider_id", "payment_collections.payments.data"],
        filters: { id: orderOrId },
      })
      order = data?.[0]
    }
    const claim = referralClaimOf(order)
    if (!claim) return null
    return await request("/link/referrals/claim", { body: claim })
  } catch (e: any) {
    logger?.warn?.(`[jyt-link] referral not reported for order ${orderOrId?.id ?? orderOrId}: ${e?.message || e}`)
    return null
  }
}
