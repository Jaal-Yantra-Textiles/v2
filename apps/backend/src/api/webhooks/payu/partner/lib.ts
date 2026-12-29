import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { findPartnerPayuAccountByKey } from "../../../../modules/payu-payment/lib/find-partner-account"
import { payuReverseHashMatches } from "../../../../modules/payu-payment/service"
import {
  cartIdForPaymentCollection,
  completePayuCart,
  type CompletePayuCartResult,
} from "../../../store/payu/lib/complete-payu-cart"
import { settleOrderSession } from "../../../../lib/payments/order-link-refresh"
import { verifyPayuTransaction, type VerifyResult } from "../../../store/payu/lib/verify-payment"

/**
 * PayU's server-to-server webhook for a payment made to a PARTNER'S OWN PayU
 * account (a partner store on JYT, or any store on a dedicated instance).
 *
 * JYT's own account keeps using Medusa's /hooks/payment/payu_payu, untouched.
 * That hook cannot confirm a partner-account payment: the payload carries no
 * partner credentials, so its hash is checked against JYT's salt and refused.
 * Before this, a buyer who paid and closed the page left money taken and no
 * order.
 *
 * Every gate must pass, in this order:
 *  1. status success, and a merchant `key` that is NOT JYT's own
 *  2. that key matches exactly ONE partner's active PayU row (else refuse)
 *  3. the payload hash checks out with THAT row's salt
 *  4. udf1 names a live PayU session whose own txnid and partner key match
 *     the payload (session data is written by the server; the txnid is never
 *     the buyer's)
 *  5. PayU's verify_payment, asked with that account, says success for at
 *     least the session amount
 * Then the cart completes through completePayuCart (the same path as the
 * buyer's return), which authorizes through the provider and so asks PayU a
 * second time. Safe to receive twice.
 */
export type PartnerWebhookOutcome = {
  completed: boolean
  reason: string
  order_id?: string | null
  already_completed?: boolean
}

export type PartnerWebhookDeps = {
  verify?: (opts: {
    key: string
    salt: string
    mode?: string
    txnid: string
    minAmount?: number
  }) => Promise<VerifyResult>
  complete?: typeof completePayuCart
  env?: Record<string, string | undefined>
}

/** JYT's own PayU key on this server, or null (none, or a dedicated instance). */
export function platformPayuKey(env: Record<string, string | undefined>): string | null {
  if (env.JYT_INSTANCE_PROFILE === "store") return null
  return env.PAYU_MERCHANT_KEY?.trim() || null
}

export async function processPartnerPayuWebhook(
  scope: any,
  payload: Record<string, any>,
  deps: PartnerWebhookDeps = {}
): Promise<PartnerWebhookOutcome> {
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)
  const verify = deps.verify ?? ((o) => verifyPayuTransaction(o))
  const complete = deps.complete ?? completePayuCart
  const env = deps.env ?? process.env

  const status = String(payload?.status || "").toLowerCase()
  const txnid = String(payload?.txnid || "")
  const key = String(payload?.key || "").trim()
  const sessionId = String(payload?.udf1 || "")

  if (status !== "success") return { completed: false, reason: "not_success" }
  if (!txnid || !key || !sessionId) return { completed: false, reason: "incomplete_payload" }

  // JYT's own account is the core hook's job; never second-guess it here.
  const jytKey = platformPayuKey(env)
  if (jytKey && key === jytKey) return { completed: false, reason: "jyt_account" }

  const found = await findPartnerPayuAccountByKey(scope, key)
  if (!found.ok) {
    logger.warn(`[PayU partner webhook] refused txnid=${txnid}: account ${found.reason}`)
    return { completed: false, reason: `account_${found.reason}` }
  }
  const account = found.account

  if (!payload.hash || !payuReverseHashMatches(payload, account)) {
    logger.warn(`[PayU partner webhook] refused txnid=${txnid}: bad hash (partner=${account.partner_id})`)
    return { completed: false, reason: "bad_hash" }
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: sessions } = await query.graph({
    entity: "payment_session",
    fields: ["id", "provider_id", "status", "amount", "data", "payment_collection_id"],
    filters: { id: sessionId },
  })
  const session = sessions?.[0] as any
  if (!session || !String(session.provider_id || "").startsWith("pp_payu")) {
    return { completed: false, reason: "session_not_found" }
  }
  if (String(session.data?.txnid || "") !== txnid) {
    logger.warn(`[PayU partner webhook] txnid=${txnid} does not match session ${sessionId}`)
    return { completed: false, reason: "txnid_mismatch" }
  }
  if (String(session.data?.partner_merchant_key || "") !== key) {
    logger.warn(`[PayU partner webhook] session ${sessionId} was not opened on this partner account`)
    return { completed: false, reason: "account_mismatch" }
  }

  const sessionAmount = Number(session.amount)
  let verified: VerifyResult
  try {
    verified = await verify({
      key: account.merchant_key,
      salt: account.merchant_salt,
      mode: account.mode,
      txnid,
      minAmount: Number.isFinite(sessionAmount) && sessionAmount > 0 ? sessionAmount : undefined,
    })
  } catch (e: any) {
    logger.warn(`[PayU partner webhook] verify_payment unavailable for txnid=${txnid}: ${e?.message}`)
    return { completed: false, reason: "verify_unavailable" }
  }
  if (!verified.paid) {
    logger.warn(
      `[PayU partner webhook] txnid=${txnid} not paid per PayU (status=${verified.status} amount=${verified.amount})`
    )
    return { completed: false, reason: "not_verified" }
  }

  const cartId = await cartIdForPaymentCollection(scope, session.payment_collection_id)
  if (!cartId) {
    // A payment link on an existing order: no cart, the money goes on the order.
    const settled = await settleOrderSession(scope, sessionId)
    return settled.kind === "settled"
      ? {
          completed: true,
          reason: settled.already ? "already_completed" : "completed",
          order_id: settled.order_id,
          already_completed: settled.already,
        }
      : { completed: false, reason: settled.kind === "no_order" ? "cart_not_found" : settled.kind }
  }

  const out: CompletePayuCartResult = await complete(scope, {
    cart_id: cartId,
    source: "partner webhook",
  })
  if (out.kind === "order") {
    return {
      completed: true,
      reason: out.already_completed ? "already_completed" : "completed",
      order_id: out.order_id,
      already_completed: out.already_completed,
    }
  }
  return { completed: false, reason: out.kind }
}
