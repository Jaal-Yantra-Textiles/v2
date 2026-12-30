import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { verifyPayuTransaction, type VerifyResult } from "../../api/store/payu/lib/verify-payment"
import { payuAccountOfSession } from "../../modules/payu-payment/lib/session-account"

/** A page this young may have a buyer typing on it right now. */
export const TYPING_MS = 30 * 60_000
/** A buyer waits while we ask. */
const ASK_TIMEOUT_MS = 8000

export type SessionState = "unpaid" | "paid" | "unsure"

type Session = { id: string; provider_id: string; data?: any; status?: string | null; created_at?: any; updated_at?: any }
type Deps = { verify?: typeof verifyPayuTransaction }

/** PayU answers that end a try without money. "dropped" can still be settled later by the bank, so it is not here. */
const PAYU_ENDED = new Set(["not found", "failure", "failed", "usercancelled", "bounced"])
const PAYU_PAID = new Set(["success", "captured", "auth", "authorized"])

/** What PayU's verify answer says. Anything that is not a clear answer about this very payment is "unsure". */
export const payuState = (answer: VerifyResult, txnid: string): SessionState => {
  // PayU answers status 0 for a payment nobody tried, with "Not Found" on the payment itself.
  const status = String(answer.status ?? answer.raw?.transaction_details?.[txnid]?.status ?? "").trim().toLowerCase()
  if (PAYU_PAID.has(status)) return "paid"
  return PAYU_ENDED.has(status) ? "unpaid" : "unsure"
}

/** Stripe's own words for a payment that nobody has confirmed. */
const STRIPE_ENDED = new Set(["requires_payment_method", "requires_confirmation", "canceled"])
const STRIPE_PAID = new Set(["succeeded", "requires_capture"])

/**
 * Ask the provider whether money was taken on this open session. Reads only.
 * Every doubt (no account, no answer, a provider we cannot ask) is "unsure".
 */
export const askProvider = async (container: MedusaContainer, s: Session, deps: Deps = {}): Promise<SessionState> => {
  const provider = String(s.provider_id)
  try {
    // Cash: nothing is taken online, unless our own server marked it as paid elsewhere.
    if (/^pp_system/.test(provider)) return s.data?.external_payment ? "paid" : "unpaid"
    if (/^pp_payu_/.test(provider)) {
      const txnid = String(s.data?.txnid ?? "")
      const { account } = await payuAccountOfSession(container, s.data)
      if (!txnid || !account) return "unsure"
      const verify = deps.verify ?? verifyPayuTransaction
      const within = ((url: any, init: any) => fetch(url, { ...init, signal: AbortSignal.timeout(ASK_TIMEOUT_MS) })) as typeof fetch
      return payuState(await verify({ ...account, txnid }, within), txnid)
    }
    if (/^pp_stripe/.test(provider)) {
      // The payment module has no public way to ask; order-link-refresh.ts does the same.
      const answer = await (container.resolve(Modules.PAYMENT) as any).paymentProviderService_.getStatus(provider, { data: s.data })
      const status = String(answer?.data?.status ?? "")
      return STRIPE_PAID.has(status) ? "paid" : STRIPE_ENDED.has(status) ? "unpaid" : "unsure"
    }
  } catch (e: any) {
    ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any).warn(
      `[payment] could not ask ${provider} about session ${s.id}: ${e?.message ?? e}`
    )
  }
  return "unsure"
}

const time = (v: any) => (v ? new Date(v).getTime() || 0 : 0)

/**
 * May this session still bring money? `typing`: opened or changed in the last
 * half hour, so nobody is asked yet.
 */
export const openSessionState = async (
  container: MedusaContainer,
  s: Session,
  now: Date,
  deps: Deps = {}
): Promise<SessionState | "typing"> => {
  if (s.status === "authorized" || s.status === "captured") return "paid"
  if (Math.max(time(s.created_at), time(s.updated_at)) > now.getTime() - TYPING_MS) return "typing"
  return askProvider(container, s, deps)
}
