/**
 * #3062 slice 4 / #3125 hardening — a HOUSE store's maker-job bills and its
 * JYT ledger (`link_deposit_entry`).
 *
 * A house store does not pay its bills: JYT waives them (`waived_by =
 * jyt-link:house`) and charges the house ledger instead. The ledger must
 * follow the bill for the rest of its life: when the bill later owes less
 * (the maker's run cancelled, a quality-check money back, the bill
 * cancelled), the difference goes back to the ledger; never more than was
 * charged, and only once.
 *
 * One rule, re-derived every time (so a retry, a crash or a second path can
 * never double it): the ledger's net charge for a bill = what the bill still
 * owes for work, capped at what JYT waived for the house. The difference from
 * what is already on the ledger is written as a `charge` or a `refund`.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import {
  billEffectiveTotal,
  billPaidSoFar,
  billRefundedTotal,
  billWaivedSoFar,
} from "../modules/inventory_orders/lib/purchase-bill"
import { JYT_LINK_MODULE } from "../modules/jyt_link"

export const HOUSE_WAIVER_BY = "jyt-link:house"
export const HOUSE_WAIVER_REASON = "House store: charged to the JYT house ledger"
export const houseChargeRef = (billId: string) => `house:pbill:${billId}`

const num = (v: unknown) => {
  const n = Number((v as any)?.numeric ?? v)
  return Number.isFinite(n) ? n : 0
}
const round2 = (n: number) => Math.round(n * 100) / 100 + 0

type Payment = { status?: string | null; waived_by?: string | null; amount?: unknown; deleted_at?: unknown }

/** PURE — what JYT waived on this bill for the house. */
export function houseWaived(payments: Payment[] | null | undefined): number {
  return round2(
    (payments ?? [])
      .filter((p) => !p.deleted_at && p.status === "waived" && p.waived_by === HOUSE_WAIVER_BY)
      .reduce((s, p) => s + num(p.amount), 0)
  )
}

/**
 * PURE — what the house ledger's net charge for this bill should be now:
 * what the bill still owes for work (total less credits, less real money in,
 * less other waivers), never below 0 and never above what was waived for the
 * house. A cancelled bill owes nothing.
 */
export function houseLedgerTarget(
  bill: { status?: string | null; total?: unknown },
  payments: Payment[] | null | undefined,
  adjustments: any[] | null | undefined
): number {
  const live = (payments ?? []).filter((p) => !p.deleted_at) as any[]
  const waived = houseWaived(live)
  if (waived <= 0 || bill.status === "cancelled") return 0
  const otherWaived = billWaivedSoFar(live) - waived
  const money = billPaidSoFar(live) - billRefundedTotal(adjustments as any)
  const owed = billEffectiveTotal(bill as any, adjustments as any) - money - otherWaived
  return round2(Math.min(waived, Math.max(0, owed)))
}

/** PURE — the ledger's net charge for a bill so far (charges are negative). */
export function houseLedgerNet(entries: Array<{ amount?: unknown }>): number {
  return round2(-entries.reduce((s, e) => s + num(e.amount), 0))
}

export type HouseReconcileResult = {
  bill_id: string
  target: number
  before: number
  /** > 0 charged now, < 0 credited back now, 0 nothing to do. */
  delta: number
  entry_id: string | null
}

/**
 * Bring the house ledger in line with one bill. Safe to call from anywhere,
 * any number of times: under one lock per bill, it writes only the difference.
 * A bill that was never charged to the house (no house waiver, no ledger
 * entries) is left alone.
 */
export async function reconcileHouseBill(container: any, billId: string): Promise<HouseReconcileResult | null> {
  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(
    `house-ledger:${billId}`,
    async () => {
      const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
      const link: any = container.resolve(JYT_LINK_MODULE)
      const bill: any = await bills
        .retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
        .catch(() => null)
      if (!bill) return null
      const ref = houseChargeRef(bill.id)
      const entries: any[] = await link.listLinkDepositEntries({ partner_id: bill.buyer_partner_id, source_ref: ref }, { take: 500 })
      if (!entries.length && houseWaived(bill.payments) <= 0) return null
      const target = houseLedgerTarget(bill, bill.payments, bill.adjustments)
      const before = houseLedgerNet(entries)
      const delta = round2(target - before)
      let entry: any = null
      if (delta !== 0) {
        entry = await link.createLinkDepositEntries({
          partner_id: bill.buyer_partner_id,
          kind: delta > 0 ? "charge" : "refund",
          amount: -delta,
          currency_code: String(bill.currency_code ?? "inr").toLowerCase(),
          source_ref: ref,
          reason:
            delta > 0
              ? `Maker job bill ${bill.id}, made through JYT for the house store`
              : `Maker job bill ${bill.id} owes less now (cancelled or credited): back to the house ledger`,
          created_by: HOUSE_WAIVER_BY,
          metadata: { bill_id: bill.id, target, before },
        })
        const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
        logger?.info?.(`[house-ledger] bill=${bill.id} partner=${bill.buyer_partner_id} ${delta > 0 ? "charged" : "credited"} ${Math.abs(delta)} (net ${target})`)
      }
      return { bill_id: bill.id, target, before, delta, entry_id: entry?.id ?? null }
    },
    { timeout: 60 }
  )
}

/** Every house-charged bill of one partner, reconciled (used by the store's status read). */
export async function reconcileHouseBillsOf(container: any, partnerId: string): Promise<HouseReconcileResult[]> {
  const link: any = container.resolve(JYT_LINK_MODULE)
  const entries: any[] = await link.listLinkDepositEntries({ partner_id: partnerId, created_by: HOUSE_WAIVER_BY }, { take: 5000 })
  const billIds = Array.from(new Set(entries.map((e) => e.metadata?.bill_id).filter(Boolean))) as string[]
  const out: HouseReconcileResult[] = []
  for (const id of billIds) {
    const r = await reconcileHouseBill(container, id)
    if (r && r.delta !== 0) out.push(r)
  }
  return out
}
