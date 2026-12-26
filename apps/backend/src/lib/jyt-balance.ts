/**
 * #3062 — a partner's prepaid balance with JYT, as the partner sees and tops
 * it up from the portal.
 *
 * It is the same ledger as the dedicated-instance deposit
 * (`lib/jyt-link-maker-orders.ts`): today it pays for courier costs on maker
 * orders; other JYT services (email and the like) can draw on it later.
 *
 * The portal sends every `/partners/jyt-balance*` call to JYT itself, also
 * for a partner whose shop is on a dedicated server, so these functions only
 * ever run on JYT and read the ledger directly.
 *
 * Top-up: the portal asks for a PayU payment into JYT's own account. PayU
 * sends the browser back to `/partners/jyt-balance/topup/return`, which asks
 * PayU itself whether the money arrived (that check is what credits the
 * balance, once) and sends the browser on to the portal. PayU's server-side
 * webhook does the same check, so a closed browser tab loses nothing.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import type { LinkCaller } from "./jyt-link"
import {
  containerMakerOrderDeps,
  DEPOSIT_TOPUP_PURPOSE,
  depositStatement,
  type MakerOrderDeps,
} from "./jyt-link-maker-orders"
import {
  containerLinkPayuDeps,
  linkPayuVerify,
  type LinkPayuDeps,
  type LinkPayuSessionInput,
} from "./jyt-link-payu"

/** `link_payment.instance_audience` of a top-up started from the portal (no instance asked for it). */
export const PORTAL_AUDIENCE = "jyt-portal"
export const BALANCE_PAGE_PATH = "/settings/jyt-balance"
export const TOPUP_RETURN_PATH = "/partners/jyt-balance/topup/return"
export const TOPUP_MIN_INR = 100
export const TOPUP_MAX_INR = 100_000

type Env = Record<string, string | undefined>

const backendUrl = (env: Env) => (env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")
const portalUrl = (env: Env) => (env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/+$/, "")

export const portalCaller = (partnerId: string, env: Env = process.env): LinkCaller => ({
  partner_id: partnerId,
  audience: PORTAL_AUDIENCE,
  api_url: backendUrl(env),
})

/** What the partner is shown: the staff statement without who at JYT recorded each line. */
export async function partnerBalance(deps: MakerOrderDeps, partnerId: string) {
  const st = await depositStatement(deps, partnerId)
  return {
    balance: st.deposit,
    included_parcels: st.included_parcels,
    entries: st.entries.map(({ created_by: _staff, ...entry }) => entry),
    waiting: st.waiting.map((o) => ({
      reference_id: o.reference_id,
      display_ref: o.display_ref,
      needs: o.needs,
      maker_paid_by: o.maker_paid_by,
    })),
    topup: { min: TOPUP_MIN_INR, max: TOPUP_MAX_INR, currency_code: "inr" as const },
  }
}

/**
 * PURE — what to ask PayU for when this partner tops up from the portal: who
 * is asking and the session, with the return URLs on JYT's own backend. The
 * route hands it to `linkPayuSession`.
 */
export function partnerTopupRequest(
  partner: { id: string; name?: string | null; admins?: Array<{ first_name?: string | null; email?: string | null; phone?: string | null }> | null },
  amount: number,
  env: Env = process.env
): { caller: LinkCaller; session: LinkPayuSessionInput } {
  const rupees = Math.round(Number(amount) * 100) / 100
  if (!(rupees >= TOPUP_MIN_INR) || rupees > TOPUP_MAX_INR) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `A top-up is between ₹${TOPUP_MIN_INR} and ₹${TOPUP_MAX_INR.toLocaleString("en-IN")}.`
    )
  }
  const admin = partner.admins?.[0]
  const email = String(admin?.email || "").trim()
  if (!email) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Add an email to your account before topping up.")
  }
  const back = `${backendUrl(env)}${TOPUP_RETURN_PATH}`
  return {
    caller: portalCaller(partner.id, env),
    session: {
      amount: rupees,
      currency_code: "inr",
      reference: `deposit_topup_${partner.id}_${Date.now()}`,
      firstname: String(admin?.first_name || partner.name || "Partner").slice(0, 60),
      email,
      phone: admin?.phone ? String(admin.phone) : undefined,
      productinfo: "JYT balance top-up",
      surl: back,
      furl: back,
    },
  }
}

/**
 * PayU sent the browser back. Nothing in what the browser carries is trusted
 * beyond the txnid: PayU itself is asked, and only a top-up row is looked at.
 * Returns where to send the browser.
 */
export async function completeTopupReturn(deps: LinkPayuDeps, txnid: string, env: Env = process.env): Promise<string> {
  const page = `${portalUrl(env)}${BALANCE_PAGE_PATH}`
  const id = String(txnid || "").trim()
  if (!id) return `${page}?payment=error`
  const [row] = await deps.payments.list({ txnid: id })
  if (!row || row.metadata?.purpose !== DEPOSIT_TOPUP_PURPOSE) return `${page}?payment=error`
  try {
    const out = await linkPayuVerify(deps, portalCaller(row.partner_id, env), id)
    return `${page}?payment=${out.paid ? "success" : out.status === "failed" ? "failed" : "pending"}`
  } catch (e: any) {
    deps.logger?.warn?.(`[jyt-balance] top-up return could not verify ${id}: ${e?.message}`)
    // The webhook will still credit it if PayU took the money.
    return `${page}?payment=pending`
  }
}

export const containerBalanceDeps = (container: MedusaContainer) => ({
  ledger: containerMakerOrderDeps(container),
  payu: containerLinkPayuDeps(container),
})
