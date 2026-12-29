import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { completePayuCart } from "../api/store/payu/lib/complete-payu-cart"
import { verifyPayuTransaction, type VerifyResult } from "../api/store/payu/lib/verify-payment"
import { isStoreInstance } from "../lib/instance-profile"
import { settleOrderSession } from "../lib/payments/order-link-refresh"
import { payuProviderOptions } from "../lib/payu-provider-config"
import { findPartnerPayuAccountByKey } from "../modules/payu-payment/lib/find-partner-account"

/**
 * PayU safety net: place the order for a checkout PayU took money for, when
 * nothing else did.
 *
 * Normally the buyer's return (/store/payu/complete) or PayU's webhook places
 * the order. Both can miss: the buyer closes the page after paying, and a
 * partner who never set /webhooks/payu/partner in their own PayU dashboard
 * gets no webhook at all. So every 10 minutes this asks PayU about each PayU
 * session still pending between 15 minutes and 48 hours old.
 *
 * It decides nothing on its own:
 *  - the account it asks with comes from the server: a partner session's key
 *    selects that partner's active row (salt from the row, never the
 *    session); any other session uses JYT's account, and on a dedicated
 *    instance there is none, so it is skipped;
 *  - only a verify_payment "success" for at least the session amount goes on;
 *  - then completePayuCart (the shared path) authorizes through the provider,
 *    which asks PayU again.
 * A cart completed meanwhile is skipped by the query, or returns its order.
 */
export const RECONCILE_MIN_AGE_MIN = Number(process.env.PAYU_RECONCILE_MIN_AGE_MIN || 15)
export const RECONCILE_MAX_AGE_HOURS = Number(process.env.PAYU_RECONCILE_MAX_AGE_HOURS || 48)
export const RECONCILE_MAX_BATCH = Number(process.env.PAYU_RECONCILE_MAX_BATCH || 50)

export type PendingPayuSession = {
  session_id: string
  /** Null for a payment link on an existing order, or a buying request deposit. */
  cart_id: string | null
  amount: string | number | null
  data: Record<string, any> | null
  created_at: string | Date
}

/** Pure: is a session this old one the sweep should ask PayU about? */
export function inReconcileWindow(
  createdAt: string | Date,
  now: Date = new Date(),
  minAgeMin = RECONCILE_MIN_AGE_MIN,
  maxAgeHours = RECONCILE_MAX_AGE_HOURS
): boolean {
  const t = new Date(createdAt).getTime()
  if (!Number.isFinite(t)) return false
  const age = now.getTime() - t
  return age >= minAgeMin * 60_000 && age <= maxAgeHours * 3_600_000
}

export type ReconcileCounts = {
  scanned: number
  outside_window: number
  no_txnid: number
  no_account: number
  not_paid: number
  verify_failed: number
  completed: number
  already_completed: number
  not_completed: number
  errors: number
}

export type ReconcileDeps = {
  verify?: (opts: {
    key: string
    salt: string
    mode?: string
    txnid: string
    minAmount?: number
  }) => Promise<VerifyResult>
  complete?: typeof completePayuCart
  env?: Record<string, string | undefined>
  now?: Date
}

/**
 * The PayU sessions still pending in the window. Most of them are abandoned
 * checkouts that will never be paid, so a fixed order could keep the same 50
 * in every batch forever: the order is random, and over the 48 h window every
 * session gets asked about many times.
 */
export async function selectPendingPayuSessions(
  container: MedusaContainer,
  limit = RECONCILE_MAX_BATCH
): Promise<PendingPayuSession[]> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // Buying request deposits (#2984) have neither cart nor order. A store
  // instance has no such table.
  const deposits = !isStoreInstance()
  const result = await pg.raw(
    `select ps.id as session_id, cpc.cart_id, ps.amount, ps.data, ps.created_at
       from payment_session ps
       left join cart_payment_collection cpc
         on cpc.payment_collection_id = ps.payment_collection_id and cpc.deleted_at is null
       left join cart c on c.id = cpc.cart_id
       left join order_payment_collection opc
         on opc.payment_collection_id = ps.payment_collection_id and opc.deleted_at is null
       ${deposits ? `left join partner_quote_enquiry_deposit qd
         on qd.payment_collection_id = ps.payment_collection_id and qd.deleted_at is null` : ""}
      where ps.provider_id like 'pp_payu%'
        and ps.deleted_at is null
        and ps.status = 'pending'
        and ((c.id is not null and c.deleted_at is null and c.completed_at is null)
             or (c.id is null and (opc.order_id is not null${deposits ? " or qd.id is not null" : ""})))
        and ps.created_at <= now() - make_interval(mins => ?)
        and ps.created_at >= now() - make_interval(hours => ?)
      order by random()
      limit ?`,
    [RECONCILE_MIN_AGE_MIN, RECONCILE_MAX_AGE_HOURS, limit]
  )
  return result?.rows ?? []
}

export async function reconcilePendingPayuSessions(
  container: MedusaContainer,
  rows: PendingPayuSession[],
  deps: ReconcileDeps = {}
): Promise<ReconcileCounts> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const verify = deps.verify ?? ((o) => verifyPayuTransaction(o))
  const complete = deps.complete ?? completePayuCart
  const now = deps.now ?? new Date()
  const jyt = payuProviderOptions(deps.env ?? process.env)
  const jytAccount =
    jyt && !jyt.partner_credentials_only && jyt.merchant_key && jyt.merchant_salt
      ? { key: jyt.merchant_key, salt: jyt.merchant_salt, mode: jyt.mode }
      : null

  const counts: ReconcileCounts = {
    scanned: rows.length,
    outside_window: 0,
    no_txnid: 0,
    no_account: 0,
    not_paid: 0,
    verify_failed: 0,
    completed: 0,
    already_completed: 0,
    not_completed: 0,
    errors: 0,
  }

  for (const s of rows) {
    // The SQL already bounds this; checked again so a clock or param slip
    // can never sweep a checkout the buyer is still paying for.
    if (!inReconcileWindow(s.created_at, now)) {
      counts.outside_window++
      continue
    }
    const data = s.data || {}
    const txnid = String(data.txnid || "")
    if (!txnid) {
      counts.no_txnid++
      continue
    }

    let account: { key: string; salt: string; mode?: string } | null = null
    if (data.partner_merchant_key) {
      const found = await findPartnerPayuAccountByKey(container, data.partner_merchant_key).catch(
        () => ({ ok: false as const, reason: "missing" as const })
      )
      if (found.ok) {
        account = {
          key: found.account.merchant_key,
          salt: found.account.merchant_salt,
          mode: found.account.mode,
        }
      } else {
        logger.warn(`[payu-reconcile] session ${s.session_id}: partner account ${found.reason}`)
      }
    } else {
      account = jytAccount
    }
    if (!account) {
      counts.no_account++
      continue
    }

    const amount = Number(s.amount)
    let verified: VerifyResult
    try {
      verified = await verify({
        ...account,
        txnid,
        minAmount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
      })
    } catch (e: any) {
      counts.verify_failed++
      logger.warn(`[payu-reconcile] verify_payment failed for txnid=${txnid}: ${e?.message ?? e}`)
      continue
    }
    if (!verified.paid) {
      counts.not_paid++
      continue
    }

    if (!s.cart_id) {
      const out = await settleOrderSession(container, s.session_id)
      if (out.kind !== "settled") {
        counts.not_completed++
        logger.error(`[payu-reconcile] PayU says txnid=${txnid} is paid but its order was not credited (${out.kind})`)
      } else if (out.already) counts.already_completed++
      else counts.completed++
      continue
    }

    try {
      const out = await complete(container, { cart_id: s.cart_id, source: "reconcile" })
      if (out.kind === "order") {
        if (out.already_completed) counts.already_completed++
        else counts.completed++
      } else {
        counts.not_completed++
        logger.error(
          `[payu-reconcile] PayU says txnid=${txnid} is paid but cart ${s.cart_id} did not complete (${out.kind})`
        )
      }
    } catch (e: any) {
      counts.errors++
      logger.error(
        `[payu-reconcile] PayU says txnid=${txnid} is paid but cart ${s.cart_id} failed to complete: ${e?.message ?? e}`
      )
    }
  }
  return counts
}

export default async function reconcilePendingPayuPayments(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  let rows: PendingPayuSession[]
  try {
    rows = await selectPendingPayuSessions(container)
  } catch (e: any) {
    logger.error(`[payu-reconcile] query failed: ${e?.message ?? e}`)
    return
  }
  if (!rows.length) return
  if (rows.length >= RECONCILE_MAX_BATCH) {
    logger.warn(`[payu-reconcile] batch full (${rows.length}); the rest are picked in later runs`)
  }
  const c = await reconcilePendingPayuSessions(container, rows)
  logger.info(
    `[payu-reconcile] scanned=${c.scanned} completed=${c.completed} already=${c.already_completed} ` +
      `not_paid=${c.not_paid} no_account=${c.no_account} no_txnid=${c.no_txnid} verify_failed=${c.verify_failed} ` +
      `not_completed=${c.not_completed} errors=${c.errors} outside_window=${c.outside_window}`
  )
}

export const config = {
  name: "reconcile-pending-payu-payments",
  schedule: "*/10 * * * *",
}
