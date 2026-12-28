/**
 * Founder 2026-12-28 — a producer is made whole for pieces lost between makers.
 *
 * Every transit loss (`lib/transit-loss.ts`) is JYT's cost. The PRODUCER (who
 * hired the maker and paid for the pieces) chooses, once, how they get them
 * back:
 *
 *  · `credit` — the loss amount (pieces lost × the producer's per-piece price)
 *    comes off their NEXT production bill: when they accept a maker's estimate,
 *    the open credit is booked on the new bill as a `transit_loss_credit`
 *    adjustment linked to the loss. A credit larger than one bill carries over
 *    to the next. Credit on a bill that is later cancelled comes back.
 *    (Not the JYT prepaid balance: that pays couriers on maker orders, and no
 *    production bill ever draws on it.)
 *
 *  · `replacement` — a new job for the lost pieces: same design, the same maker
 *    or one the producer picks, quantity = pieces lost, on a bill JYT waives in
 *    full. The maker is paid as normal (workflow `transit-loss-replacement`).
 *
 * A courier claim recovered later lowers JYT's cost only (`recovered_amount`);
 * it never changes what the producer was given.
 *
 * One choice per loss: the write is conditional on `producer_choice IS NULL`,
 * so a double tap, the producer and staff at once, or credit-then-replacement
 * all find it taken. Nobody chooses automatically: a loss left unchosen for
 * `TRANSIT_LOSS_CHOICE_ALERT_DAYS` (default 14) is flagged to staff.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, generateEntityId, MedusaError } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { billPaidByCredit, nextBillStatus } from "../modules/inventory_orders/lib/purchase-bill"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { producerOnRun } from "./producer-run-access"

export type TransitLossChoice = "credit" | "replacement"

export const LOSS_ALREADY_CHOSEN = "This loss has already been settled"
export const NO_PRODUCER = "No producer is recorded for this loss, so there is no one to make whole. Ask JYT."

const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0
  const n = typeof v === "object" && v !== null && "value" in (v as any) ? Number((v as any).value) : Number(v)
  return Number.isFinite(n) ? n : 0
}
const round2 = (n: number) => Math.round(n * 100) / 100

export const choiceAlertDays = (env: Record<string, string | undefined> = process.env): number => {
  const d = Number(env.TRANSIT_LOSS_CHOICE_ALERT_DAYS)
  return Number.isFinite(d) && d > 0 ? d : 14
}

/** The producer of the run the pieces were shipped on: never the maker who shipped them. */
export async function producerForRun(container: any, run: any): Promise<string | null> {
  if (!run) return null
  const onRun = producerOnRun(run)
  if (onRun && onRun !== run.partner_id) return onRun
  if (run.parent_run_id) {
    try {
      const parent: any = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(run.parent_run_id)
      if (parent?.partner_id && parent.partner_id !== run.partner_id) return String(parent.partner_id)
    } catch {
      /* no parent: no producer */
    }
  }
  return null
}

/**
 * PURE — may this caller choose on this loss? `partnerId` null = staff acting
 * for the producer. Someone else's loss reads exactly like a missing one.
 */
export function assertMayChoose(
  row: { id: string; producer_partner_id?: string | null; producer_choice?: string | null; amount?: unknown; pieces_lost?: unknown } | null | undefined,
  partnerId: string | null
): void {
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Transit loss not found")
  if (partnerId !== null && row.producer_partner_id !== partnerId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Transit loss not found")
  }
  if (!row.producer_partner_id) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NO_PRODUCER)
  if (row.producer_choice) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${LOSS_ALREADY_CHOSEN}: the producer took ${row.producer_choice}.`)
  }
  if (!(num(row.amount) > 0) || !(num(row.pieces_lost) > 0)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This loss has no value to make good.")
  }
}

/** Read one loss, filling in a missing producer from its run (rows from before the column). */
export async function loadTransitLoss(container: any, id: string): Promise<any | null> {
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [row] = await service.listTransitLosses({ id })
  if (!row) return null
  if (!row.producer_partner_id && row.production_run_id) {
    const run: any = await (container.resolve(PRODUCTION_RUNS_MODULE) as any)
      .retrieveProductionRun(row.production_run_id)
      .catch(() => null)
    const producer = await producerForRun(container, run)
    if (producer) {
      await service.updateTransitLosses({ id: row.id, producer_partner_id: producer })
      row.producer_partner_id = producer
    }
  }
  return row
}

/**
 * Take the choice: ONE conditional update. Returns false when someone chose
 * first (the caller turns that into a refusal).
 */
export async function claimTransitLossChoice(
  container: any,
  id: string,
  choice: TransitLossChoice,
  by: string | null,
  extra: Record<string, unknown> = {}
): Promise<boolean> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const updated = await pg("transit_loss")
    .where({ id })
    .whereNull("producer_choice")
    .whereNull("deleted_at")
    .update({ producer_choice: choice, producer_choice_at: new Date(), producer_choice_by: by, updated_at: new Date(), ...extra })
  return !!updated
}

/** Undo a claim (a replacement that failed before its job existed). */
export async function releaseTransitLossChoice(container: any, id: string, choice: TransitLossChoice): Promise<void> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await pg("transit_loss").where({ id, producer_choice: choice }).update({
    producer_choice: null,
    producer_choice_at: null,
    producer_choice_by: null,
    credit_amount: null,
    raw_credit_amount: null,
    replacement_bill_id: null,
    replacement_job_id: null,
    updated_at: new Date(),
  })
}

/** The producer (or staff for them) takes the loss as credit toward the next production. */
export async function chooseTransitLossCredit(
  container: MedusaContainer,
  id: string,
  input: { partner_id: string | null; actor_id: string | null }
): Promise<any> {
  const row = await loadTransitLoss(container, id)
  assertMayChoose(row, input.partner_id)
  const amount = round2(num(row.amount))
  const ok = await claimTransitLossChoice(container, id, "credit", input.actor_id, {
    credit_amount: amount,
    raw_credit_amount: { value: String(amount), precision: 20 },
  })
  if (!ok) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, LOSS_ALREADY_CHOSEN)
  return loadTransitLoss(container, id)
}

/**
 * Credit used so far per loss: live `transit_loss_credit` adjustments on bills
 * that are not cancelled (credit on a withdrawn bill comes back).
 */
const usedCreditSql = `
  select a.transit_loss_id, coalesce(sum(a.amount), 0) as used
    from inventory_purchase_bill_adjustment a
    join inventory_purchase_bill b on b.id = a.bill_id and b.deleted_at is null and b.status <> 'cancelled'
   where a.deleted_at is null and a.status = 'active' and a.kind = 'credit'
     and a.reason = 'transit_loss_credit' and a.transit_loss_id = any(?)
   group by a.transit_loss_id`

/** What each credit-chosen loss of this producer still has to give, oldest first. */
export async function openTransitLossCredits(
  db: any,
  producerId: string,
  opts: { forUpdate?: boolean } = {}
): Promise<Array<{ id: string; credit_amount: number; used: number; remaining: number }>> {
  let q = db("transit_loss")
    .select("id", "credit_amount")
    .where({ producer_partner_id: producerId, producer_choice: "credit" })
    .whereNull("deleted_at")
    .orderBy("producer_choice_at", "asc")
  if (opts.forUpdate) q = q.forUpdate()
  const rows: any[] = await q
  if (!rows.length) return []
  const used = await db.raw(usedCreditSql, [rows.map((r) => r.id)])
  const usedBy = new Map<string, number>((used?.rows ?? []).map((u: any) => [u.transit_loss_id, num(u.used)]))
  return rows.map((r) => {
    const credit = num(r.credit_amount)
    const u = usedBy.get(r.id) ?? 0
    return { id: r.id, credit_amount: credit, used: round2(u), remaining: round2(Math.max(0, credit - u)) }
  })
}

/** PURE — split open credit across a bill that still owes `owed`, oldest loss first. */
export function planCreditOnBill(
  owed: number,
  credits: Array<{ id: string; remaining: number }>
): Array<{ transit_loss_id: string; amount: number }> {
  let left = round2(Math.max(0, owed))
  const out: Array<{ transit_loss_id: string; amount: number }> = []
  for (const c of credits) {
    if (left <= 0) break
    const take = round2(Math.min(left, c.remaining))
    if (take <= 0) continue
    out.push({ transit_loss_id: c.id, amount: take })
    left = round2(left - take)
  }
  return out
}

export type AppliedCredit = { adjustment_ids: string[]; applied: number; owed_after: number }

/**
 * Book the producer's open transit-loss credit on a new production bill.
 * The producer's credit rows are locked for the whole computation, so two
 * acceptances at once cannot spend the same credit twice.
 */
export async function applyTransitLossCreditsToBill(container: any, billId: string): Promise<AppliedCredit> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return pg.transaction(async (trx: any) => {
    const [bill] = await trx("inventory_purchase_bill").select("id", "buyer_partner_id", "total", "status").where({ id: billId }).whereNull("deleted_at")
    if (!bill || bill.status === "cancelled") return { adjustment_ids: [], applied: 0, owed_after: 0 }
    const credits = await openTransitLossCredits(trx, bill.buyer_partner_id, { forUpdate: true })
    const existing = await trx.raw(
      `select coalesce(sum(amount), 0) as credited from inventory_purchase_bill_adjustment
        where bill_id = ? and kind = 'credit' and status = 'active' and deleted_at is null`,
      [billId]
    )
    const owed = round2(Math.max(0, Math.round(num(bill.total)) - num(existing?.rows?.[0]?.credited)))
    const plan = planCreditOnBill(owed, credits)
    const ids: string[] = []
    for (const p of plan) {
      const id = generateEntityId(undefined, "pbadj")
      await trx("inventory_purchase_bill_adjustment").insert({
        id,
        bill_id: billId,
        kind: "credit",
        reason: "transit_loss_credit",
        amount: p.amount,
        raw_amount: { value: String(p.amount), precision: 20 },
        status: "active",
        transit_loss_id: p.transit_loss_id,
        notes: `Pieces lost in transit (${p.transit_loss_id}), credited at JYT's cost`,
        created_by: "system:transit-loss-credit",
        created_at: new Date(),
        updated_at: new Date(),
      })
      ids.push(id)
    }
    const applied = round2(plan.reduce((s, p) => s + p.amount, 0))
    return { adjustment_ids: ids, applied, owed_after: round2(owed - applied) }
  })
}

/**
 * Re-derive a bill's status after its transit-loss credit changed, and keep
 * `paid_by_credit_at` in step: set when the credit covers everything owed
 * (status `paid`, no money asked), cleared when it no longer does.
 */
export async function refreshBillCreditStatus(container: any, billId: string): Promise<{ status: string; paid_by_credit: boolean } | null> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bill: any = await svc.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] }).catch(() => null)
  if (!bill) return null
  const payments = (bill.payments ?? []).filter((p: any) => !p.deleted_at)
  const adjustments = (bill.adjustments ?? []).filter((a: any) => !a.deleted_at)
  const status = nextBillStatus(bill, payments, adjustments)
  const byCredit = billPaidByCredit(bill, payments, adjustments)
  const paidByCreditAt = byCredit ? bill.paid_by_credit_at ?? new Date() : null
  if (status !== bill.status || !!bill.paid_by_credit_at !== byCredit) {
    await svc.updatePurchaseBills({ id: bill.id, status, paid_by_credit_at: paidByCreditAt })
  }
  return { status, paid_by_credit: byCredit }
}

/** Undo `applyTransitLossCreditsToBill` (compensation, or staff withdrawing a credit): the credit is open again. */
export async function cancelTransitLossCreditAdjustments(container: any, adjustmentIds: string[]): Promise<void> {
  if (!adjustmentIds?.length) return
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const rows: any[] = await pg("inventory_purchase_bill_adjustment").select("bill_id").whereIn("id", adjustmentIds)
  await pg("inventory_purchase_bill_adjustment")
    .whereIn("id", adjustmentIds)
    .update({ status: "cancelled", updated_at: new Date() })
  for (const billId of Array.from(new Set(rows.map((r) => r.bill_id).filter(Boolean)))) {
    await refreshBillCreditStatus(container, billId as string)
  }
}

/** What the producer and staff see for one loss. */
export async function transitLossView(container: any, row: any): Promise<any> {
  let credit: { used: number; remaining: number } | null = null
  if (row.producer_choice === "credit" && row.producer_partner_id) {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const open = await openTransitLossCredits(pg, row.producer_partner_id)
    const mine = open.find((c) => c.id === row.id)
    credit = mine ? { used: mine.used, remaining: mine.remaining } : null
  }
  return {
    id: row.id,
    production_run_id: row.production_run_id,
    goods_transfer_id: row.goods_transfer_id,
    maker_partner_id: row.partner_id ?? null,
    producer_partner_id: row.producer_partner_id ?? null,
    carrier: row.carrier ?? null,
    awb: row.awb ?? null,
    insured: !!row.insured,
    shipped_quantity: num(row.shipped_quantity),
    received_quantity: num(row.received_quantity),
    pieces_lost: num(row.pieces_lost),
    unit_value: num(row.unit_value),
    amount: num(row.amount),
    currency_code: row.currency_code ?? "inr",
    status: row.status,
    recovered_amount: row.recovered_amount == null ? null : num(row.recovered_amount),
    absorbed_by_jyt_amount: row.absorbed_by_jyt_amount == null ? null : num(row.absorbed_by_jyt_amount),
    producer_choice: row.producer_choice ?? null,
    producer_choice_at: row.producer_choice_at ?? null,
    choices: row.producer_choice || !row.producer_partner_id ? [] : (["credit", "replacement"] as TransitLossChoice[]),
    credit_amount: row.credit_amount == null ? null : num(row.credit_amount),
    credit_used: credit?.used ?? null,
    credit_remaining: credit?.remaining ?? null,
    replacement_bill_id: row.replacement_bill_id ?? null,
    replacement_job_id: row.replacement_job_id ?? null,
    created_at: row.created_at,
  }
}

/** PURE — losses still waiting on the producer after `days`, not yet flagged to staff. */
export function selectUnchosenLossesDue<
  T extends { producer_partner_id?: string | null; producer_choice?: string | null; choice_reminded_at?: unknown; created_at: unknown }
>(rows: T[], now: Date, days: number): T[] {
  const cutoff = now.getTime() - days * 86_400_000
  return rows.filter(
    (r) =>
      !!r.producer_partner_id &&
      !r.producer_choice &&
      !r.choice_reminded_at &&
      new Date(r.created_at as any).getTime() <= cutoff
  )
}
