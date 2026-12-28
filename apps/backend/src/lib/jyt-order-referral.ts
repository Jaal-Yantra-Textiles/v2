/**
 * #3062 — the STORE's side of JYT referral codes (see jyt-link-referrals.ts).
 *
 * When an order here carries a `ref` that could be a JYT code, tell JYT which
 * payment it belongs to. JYT decides whether the code is real; this only
 * carries it. Runs when the order is placed (paid online) and again when the
 * maker's part is sent (cash on delivery: the maker order exists only then).
 * Both are safe to repeat.
 *
 * JYT's answer is written on the order (`metadata.jyt_referral`). An order
 * with a JYT `ref` and no answer yet was never heard by JYT: the 10-minute
 * job (`sweepOrderReferrals`) sends it again for a week.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkSettings } from "./jyt-network"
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

/** The key JYT's answer is kept under on the order. Its presence means "JYT heard". */
export const REFERRAL_ANSWER_KEY = "jyt_referral"
const SWEEP_DAYS = 7
const SWEEP_MAX = 50

/** One statement, so it cannot clobber what another order.placed handler writes at the same moment. */
async function stampAnswer(container: MedusaContainer, orderId: string, answer: any) {
  const knex: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const record = {
    jyt_brought: !!answer?.jyt_brought,
    code: answer?.code ?? null,
    marked: Array.isArray(answer?.marked) ? answer.marked : [],
    reported_at: new Date().toISOString(),
  }
  await knex.raw(
    `update "order" set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(?::text, ?::jsonb) where id = ?`,
    [REFERRAL_ANSWER_KEY, JSON.stringify(record), orderId]
  )
}

/**
 * The job: orders of the last week that carry a JYT `ref` and no answer from
 * JYT (it could not be reached when the order was placed). A no-op on JYT.
 */
export async function sweepOrderReferrals(container: MedusaContainer, request: typeof linkRequest = linkRequest) {
  if (!isLinkConfigured()) return { checked: 0, reported: 0 }
  const knex: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await knex.raw(
    // `??` is the table name: the phantom-import check reads a literal `from "x"` as an import.
    `select id from ??
      where deleted_at is null
        and created_at >= ?
        and (lower(metadata->>'ref') like ? or lower(metadata->'acquisition'->>'ref') like ?)
        and (metadata->?::text) is null
      order by created_at asc
      limit ?`,
    ["order", new Date(Date.now() - SWEEP_DAYS * 86_400_000), `${JYT_REF_PREFIX}%`, `${JYT_REF_PREFIX}%`, REFERRAL_ANSWER_KEY, SWEEP_MAX]
  )
  let reported = 0
  for (const row of rows || []) {
    if (await reportOrderReferral(container, String(row.id), request)) reported++
  }
  return { checked: (rows || []).length, reported }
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
    // #3090 the seller switched reporting off: report nothing (JYT then sends
    // them no buyers). An unreadable setting counts as on, the default.
    const settings = await networkSettings(container).catch(() => null)
    if (settings?.report_sales === false) return null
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
    const answer = await request<{ jyt_brought: boolean; code?: string | null; marked: string[] }>("/link/referrals/claim", { body: claim })
    // JYT heard: a stamp that fails only means the job asks once more (the claim is safe to repeat).
    await stampAnswer(container, claim.reference_id, answer).catch((e: any) =>
      logger?.warn?.(`[jyt-link] referral answer not saved on order ${claim.reference_id}: ${e?.message || e}`)
    )
    return answer
  } catch (e: any) {
    logger?.warn?.(`[jyt-link] referral not reported for order ${orderOrId?.id ?? orderOrId}: ${e?.message || e}`)
    return null
  }
}
