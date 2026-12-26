/**
 * #3062 — paying a seller on a dedicated instance the rest of what JYT
 * collected for them.
 *
 * When a buyer pays through JYT's own PayU account (`link_payment.merchant =
 * jyt`), JYT holds the whole amount. Part of it may already have moved to the
 * seller's JYT balance to pay a maker and the courier
 * (`link_deposit_entry.source_ref = link_payment:<txnid>`). The rest is the
 * seller's, and this is where it is counted and recorded as paid on.
 *
 *   owed = paid by the buyer
 *        − refunded to the buyer through the link
 *        − moved to the seller's JYT balance (maker's share)
 *        − the payment gateway fee
 *
 * The gateway fee is `PLATFORM_GATEWAY_FEE_BPS` (default 2%) of what the buyer
 * paid. No commission is taken here: a dedicated instance pays its plan.
 * (Both are this file's defaults until the founder says otherwise.)
 *
 * It becomes payable `SELLER_REMAINDER_HOLD_DAYS` after PayU confirmed the
 * payment, so a refund can still be raised first. The money itself is sent by
 * bank transfer; `recordSellerPayout` writes down that it was, once per
 * payment. A payment into the seller's OWN PayU account is theirs already
 * and never appears here, and neither does a balance top-up.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { DEPOSIT_TOPUP_PURPOSE, paymentSourceRef } from "./jyt-link-maker-orders"
import { JYT_LINK_MODULE } from "../modules/jyt_link"
import { parsePlatformFeeBps } from "../modules/partner_billing/compute-fee"
import { PLATFORM_DEFAULT_GATEWAY_BPS } from "../modules/partner_billing/resolve-fee-rate"

export const SELLER_REMAINDER_HOLD_DAYS = 7

const round2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown): number => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw ?? 0)
  return Number.isFinite(n) ? n : 0
}

export type SellerRemainderStatus = "hold" | "payable" | "paid" | "nothing_owed"

export type SellerRemainder = {
  txnid: string
  /** The instance's own reference for the payment (its payment session). */
  reference: string | null
  captured_at: string | null
  /** What the buyer paid, INR. */
  paid: number
  refunded: number
  /** Moved to the seller's JYT balance to pay the maker and the courier. */
  moved_to_balance: number
  gateway_fee: number
  /** What the seller gets for this payment in all. */
  share: number
  /** Already sent to the seller. */
  paid_on: number
  /** Still to send. Never below zero. */
  owed: number
  /** Sent, then refunded to the buyer: what the seller now owes back. */
  overpaid: number
  status: SellerRemainderStatus
  releasable_at: string | null
  paid_on_at: string | null
  payout_ref: string | null
}

type PaymentRow = {
  id: string
  txnid: string
  partner_id: string
  reference?: string | null
  status: string
  merchant: string
  amount: unknown
  verified_amount?: unknown
  verified_at?: Date | string | null
  currency_code?: string | null
  refunds?: any[] | null
  metadata?: Record<string, any> | null
  seller_paid_amount?: unknown
  seller_fee_amount?: unknown
  seller_paid_at?: Date | string | null
  seller_payout_ref?: string | null
}

/** PURE — is this a buyer's payment that JYT itself holds? */
export const isJytHeldBuyerPayment = (p: Pick<PaymentRow, "status" | "merchant" | "metadata" | "currency_code">) =>
  p.status === "captured" &&
  p.merchant === "jyt" &&
  p.metadata?.purpose !== DEPOSIT_TOPUP_PURPOSE &&
  String(p.currency_code || "inr").toLowerCase() === "inr"

/** PURE — what the seller is owed for one payment. */
export function sellerRemainder(
  payment: PaymentRow,
  opts: { movedToBalance: number; gatewayBps: number; now?: Date }
): SellerRemainder {
  const at = opts.now ?? new Date()
  const paid = round2(num(payment.verified_amount) > 0 ? num(payment.verified_amount) : num(payment.amount))
  const refunded = round2(
    (payment.refunds || []).filter((r: any) => r?.accepted !== false).reduce((s: number, r: any) => s + num(r?.amount), 0)
  )
  const moved = round2(Math.max(0, opts.movedToBalance))
  const wasPaidOn = payment.seller_paid_at != null
  // The fee is fixed at the moment of payout; before that it follows the rate.
  const fee = wasPaidOn ? round2(num(payment.seller_fee_amount)) : round2((paid * Math.max(0, opts.gatewayBps)) / 10_000)
  const share = round2(Math.max(0, paid - refunded - moved - fee))
  const paidOn = wasPaidOn ? round2(num(payment.seller_paid_amount)) : 0
  const iso = (v: unknown) => (v ? new Date(v as any).toISOString() : null)
  const captured = payment.verified_at ? new Date(payment.verified_at as any) : null
  const releasable = captured ? new Date(captured.getTime() + SELLER_REMAINDER_HOLD_DAYS * 86_400_000) : null
  const owed = wasPaidOn ? 0 : share
  const status: SellerRemainderStatus = wasPaidOn
    ? "paid"
    : !(owed > 0)
      ? "nothing_owed"
      : releasable && releasable.getTime() <= at.getTime()
        ? "payable"
        : "hold"
  return {
    txnid: payment.txnid,
    reference: payment.reference ?? null,
    captured_at: iso(payment.verified_at),
    paid,
    refunded,
    moved_to_balance: moved,
    gateway_fee: fee,
    share,
    paid_on: paidOn,
    owed,
    overpaid: wasPaidOn ? round2(Math.max(0, paidOn - share)) : 0,
    status,
    releasable_at: iso(releasable),
    paid_on_at: iso(payment.seller_paid_at),
    payout_ref: payment.seller_payout_ref ?? null,
  }
}

const gatewayBps = (env: Record<string, string | undefined> = process.env) =>
  parsePlatformFeeBps(env.PLATFORM_GATEWAY_FEE_BPS, PLATFORM_DEFAULT_GATEWAY_BPS)

async function load(container: MedusaContainer, partnerId: string, now?: Date) {
  const svc: any = container.resolve(JYT_LINK_MODULE)
  const payments: PaymentRow[] = (
    await svc.listLinkPayments({ partner_id: partnerId, status: "captured" }, { take: 5000, order: { created_at: "DESC" } })
  ).filter(isJytHeldBuyerPayment)
  if (!payments.length) return { svc, rows: [] as Array<{ payment: PaymentRow; remainder: SellerRemainder }> }
  const entries: any[] = await svc.listLinkDepositEntries(
    { partner_id: partnerId, source_ref: payments.map((p) => paymentSourceRef(p.txnid)) },
    { take: 20000 }
  )
  const moved = new Map<string, number>()
  for (const e of entries) moved.set(e.source_ref, (moved.get(e.source_ref) ?? 0) + num(e.amount))
  const bps = gatewayBps()
  return {
    svc,
    rows: payments.map((payment) => ({
      payment,
      remainder: sellerRemainder(payment, { movedToBalance: moved.get(paymentSourceRef(payment.txnid)) ?? 0, gatewayBps: bps, now }),
    })),
  }
}

/** What JYT holds of this seller's buyer payments, newest first, and the totals. */
export async function listSellerRemainders(
  container: MedusaContainer,
  partnerId: string,
  opts: { includeAll?: boolean; now?: Date } = {}
) {
  const { rows } = await load(container, partnerId, opts.now)
  const all = rows.map((r) => r.remainder)
  const sum = (status: SellerRemainderStatus) => round2(all.filter((r) => r.status === status).reduce((s, r) => s + r.owed, 0))
  return {
    payments: opts.includeAll ? all : all.filter((r) => r.status === "payable" || r.status === "hold" || r.overpaid > 0),
    totals: {
      currency_code: "inr" as const,
      payable: sum("payable"),
      on_hold: sum("hold"),
      paid_on: round2(all.reduce((s, r) => s + r.paid_on, 0)),
      overpaid: round2(all.reduce((s, r) => s + r.overpaid, 0)),
    },
    hold_days: SELLER_REMAINDER_HOLD_DAYS,
    gateway_fee_bps: gatewayBps(),
  }
}

export type SellerPayoutInput = {
  txnids: string[]
  /** The bank reference (UTR) of the transfer that paid them. */
  reference: string
  by?: string | null
  /** Staff may pay before the hold is over. Said out loud, never by default. */
  include_on_hold?: boolean
}

export type SellerPayoutUndo = Array<{ id: string }>

/**
 * Write down that these payments' remainders were sent to the seller in one
 * bank transfer. All or nothing: a payment that is not owed (already paid on,
 * nothing left, still on hold) refuses the whole call before anything is
 * written. Returns what to undo.
 */
export async function recordSellerPayout(container: MedusaContainer, partnerId: string, input: SellerPayoutInput) {
  const reference = String(input.reference || "").trim()
  if (!reference) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Give the bank reference of the transfer.")
  const wanted = Array.from(new Set((input.txnids || []).map((t) => String(t).trim()).filter(Boolean)))
  if (!wanted.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Name the payments this transfer pays.")
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(`jyt-link-seller-payout:${partnerId}`, async () => {
    const { svc, rows } = await load(container, partnerId)
    const byTxn = new Map(rows.map((r) => [r.payment.txnid, r]))
    const chosen = wanted.map((txnid) => {
      const row = byTxn.get(txnid)
      if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, `No payment ${txnid} that JYT holds for this seller.`)
      const { status } = row.remainder
      if (status === "paid") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Payment ${txnid} was already paid on.`)
      if (status === "nothing_owed") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Nothing is owed on payment ${txnid}.`)
      if (status === "hold" && !input.include_on_hold) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Payment ${txnid} is on hold until ${row.remainder.releasable_at?.slice(0, 10)}, in case of a refund.`
        )
      }
      return row
    })
    const at = new Date()
    const undo: SellerPayoutUndo = []
    try {
      for (const { payment, remainder } of chosen) {
        await svc.updateLinkPayments({
          id: payment.id,
          seller_paid_amount: remainder.owed,
          seller_fee_amount: remainder.gateway_fee,
          seller_paid_at: at,
          seller_payout_ref: reference,
          seller_paid_by: input.by ?? null,
        })
        undo.push({ id: payment.id })
      }
    } catch (e) {
      await undoSellerPayout(container, undo).catch(() => undefined)
      throw e
    }
    return {
      reference,
      amount: round2(chosen.reduce((s, r) => s + r.remainder.owed, 0)),
      payments: chosen.map((r) => ({ txnid: r.payment.txnid, amount: r.remainder.owed, gateway_fee: r.remainder.gateway_fee })),
      undo,
    }
  })
}

/** Take a recorded payout back off these payments (only ever as an undo of a failed record). */
export async function undoSellerPayout(container: MedusaContainer, undo: SellerPayoutUndo | undefined) {
  if (!undo?.length) return
  const svc: any = container.resolve(JYT_LINK_MODULE)
  for (const { id } of undo) {
    await svc.updateLinkPayments({
      id,
      seller_paid_amount: null,
      seller_fee_amount: null,
      seller_paid_at: null,
      seller_payout_ref: null,
      seller_paid_by: null,
    })
  }
}
