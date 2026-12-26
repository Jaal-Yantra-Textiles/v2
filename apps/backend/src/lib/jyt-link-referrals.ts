/**
 * #3062 — how JYT knows it brought a sale to a dedicated store, without staff
 * marking each one (founder, 2026-12-27: "set a value as referrer on the cart").
 *
 * JYT gives out a referral code for the store (`createReferral`). A link with
 * `?ref=<code>` is what JYT shares: in its own shop, in a campaign, with a
 * person. The store already copies `ref` onto the cart and Medusa copies cart
 * metadata onto the order, so nothing new is asked of the storefront.
 *
 * When the sale is paid, the store's server tells JYT the `ref` it carried
 * (`claimReferral`, over the link). JYT checks the code is one of ITS codes
 * for THIS seller and still active, and only then marks the payment
 * `jyt_brought`: commission is kept on it at payout.
 *
 * 🔑 `ref` is typed by the buyer (it is a link), so it is never trusted by
 * itself: a made-up or another seller's code matches nothing and marks
 * nothing. The code is random, so it cannot be guessed.
 *
 * A sale is marked from its code ONCE (`jyt_ref` is written with it). If staff
 * then take the mark back, a repeat call does not put it on again. Staff can
 * still mark a sale that had no code. Nothing changes once it is paid on.
 */
import { randomInt } from "crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { DEPOSIT_TOPUP_PURPOSE } from "./jyt-link-maker-orders"
import { JYT_REF_PREFIX } from "./jyt-order-referral"

export { JYT_REF_PREFIX }

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"

/** A new code: the prefix and 10 random characters (no look-alikes). `randomInt` picks evenly: no modulo on raw bytes. */
export function newReferralCode(pick: (max: number) => number = randomInt): string {
  let out = ""
  for (let i = 0; i < 10; i++) out += ALPHABET[pick(ALPHABET.length)]
  return `${JYT_REF_PREFIX}${out}`
}

/** PURE — a `ref` as JYT compares it, or null when it cannot be a JYT code. */
export function normalizeRef(ref: unknown): string | null {
  if (typeof ref !== "string") return null
  const code = ref.trim().toLowerCase()
  return code.startsWith(JYT_REF_PREFIX) && code.length > JYT_REF_PREFIX.length && code.length <= 64 ? code : null
}

const view = (row: any, sales = 0) => ({
  id: row.id,
  partner_id: row.partner_id,
  code: row.code,
  label: row.label,
  /** What to add to any page address of the store. */
  query: `?ref=${row.code}`,
  active: !row.revoked_at,
  revoked_at: row.revoked_at ?? null,
  /** Sales this code marked as brought by JYT. */
  sales,
  created_by: row.created_by ?? null,
  created_at: row.created_at ?? null,
})

/** The store's codes, newest first, each with how many sales it marked. */
export async function listReferrals(container: MedusaContainer, partnerId: string) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const rows: any[] = await svc.listLinkReferrals({ partner_id: partnerId }, { take: 500, order: { created_at: "DESC" } })
  const codes = rows.map((r) => r.code)
  const count = new Map<string, number>()
  if (codes.length) {
    const [payments, orders] = await Promise.all([
      svc.listLinkPayments({ partner_id: partnerId, jyt_ref: codes }, { take: 20000, select: ["id", "jyt_ref"] }),
      svc.listLinkMakerOrders({ partner_id: partnerId, cod_jyt_ref: codes }, { take: 20000, select: ["id", "cod_jyt_ref"] }),
    ])
    for (const p of payments) count.set(p.jyt_ref, (count.get(p.jyt_ref) ?? 0) + 1)
    for (const o of orders) count.set(o.cod_jyt_ref, (count.get(o.cod_jyt_ref) ?? 0) + 1)
  }
  return { referrals: rows.map((r) => view(r, count.get(r.code) ?? 0)) }
}

/** Staff make a code for one place JYT will share the store from. */
export async function createReferral(
  container: MedusaContainer,
  partnerId: string,
  input: { label: string; by?: string | null }
) {
  const label = String(input.label || "").trim()
  if (label.length < 2) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say where this link will be shared (label).")
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const row = await svc.createLinkReferrals({
    partner_id: partnerId,
    code: newReferralCode(),
    label: label.slice(0, 120),
    created_by: input.by ?? null,
  })
  return view(row)
}

/** Stop a code counting for new sales. Sales it already marked stay marked. Safe to repeat. */
export async function revokeReferral(
  container: MedusaContainer,
  partnerId: string,
  input: { code: string; by?: string | null; now?: Date }
) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const code = normalizeRef(input.code)
  const [row] = code ? await svc.listLinkReferrals({ partner_id: partnerId, code }, { take: 1 }) : []
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No such referral code for this seller.")
  if (row.revoked_at) return view(row)
  return view(
    await svc.updateLinkReferrals({ id: row.id, revoked_at: input.now ?? new Date(), revoked_by: input.by ?? null })
  )
}

export type ClaimReferralInput = {
  ref: string
  /** PayU txnids of the buyer's payment(s) for the order. */
  txnids?: string[]
  /** The store's own order id: marks a cash-on-delivery maker order sent for it. */
  reference_id?: string
}

/**
 * The store's server says: this sale arrived with this `ref`. Marks the
 * seller's own unpaid-on payments (and the COD maker order) as brought by JYT
 * when the code is an active JYT code for this seller. Anything else is
 * answered `jyt_brought: false` and changes nothing: a seller's own `ref`
 * values are not an error.
 */
export async function claimReferral(container: MedusaContainer, partnerId: string, input: ClaimReferralInput) {
  const none = { jyt_brought: false, code: null as string | null, marked: [] as string[] }
  const code = normalizeRef(input.ref)
  if (!code) return none
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const [referral] = await svc.listLinkReferrals({ partner_id: partnerId, code }, { take: 1 })
  if (!referral || referral.revoked_at) return none

  const txnids = Array.from(new Set((input.txnids || []).map((t) => String(t).trim()).filter(Boolean)))
  const referenceId = String(input.reference_id || "").trim()
  const locking: any = container.resolve(Modules.LOCKING)
  // The same lock a payout takes: a sale is never marked while it is being paid on.
  return locking.execute(`jyt-link-seller-payout:${partnerId}`, async () => {
    const marked: string[] = []
    const payments: any[] = txnids.length ? await svc.listLinkPayments({ partner_id: partnerId, txnid: txnids }, { take: 200 }) : []
    for (const p of payments) {
      // Only money JYT holds for the seller; not a balance top-up; once per sale; never after it was paid on.
      if (p.merchant !== "jyt" || p.metadata?.purpose === DEPOSIT_TOPUP_PURPOSE) continue
      if (p.jyt_ref || p.seller_paid_at) continue
      await svc.updateLinkPayments({ id: p.id, jyt_brought: true, jyt_ref: code })
      marked.push(p.txnid)
    }
    const orders: any[] = referenceId
      ? await svc.listLinkMakerOrders({ partner_id: partnerId, reference_id: referenceId }, { take: 50 })
      : []
    for (const o of orders) {
      if (!(Number(o.cod_amount?.value ?? o.cod_amount) > 0) || o.purpose === "stock" || o.status === "canceled") continue
      if (o.cod_jyt_ref || o.cod_paid_on_at) continue
      await svc.updateLinkMakerOrders({ id: o.id, cod_jyt_brought: true, cod_jyt_ref: code })
      marked.push(o.id)
    }
    return { jyt_brought: true, code, marked }
  })
}
