/**
 * Pieces lost in transit between a maker and where they were sent
 * (founder, 2026-12-28).
 *
 * "Claiming through the courier if the insurance is turned on is a good idea
 * and JYT could absorb the lost cost too if insurance is not present."
 *
 * The rule (founder, 2026-12-28, both decisions):
 *  - A maker is paid for the pieces they HANDED OVER: what the transfer
 *    carried, by courier or by hand. A piece missing at the far end is never
 *    the maker's.
 *  - A transfer counted in short opens one `transit_loss`:
 *      insured courier booking → `claim_open`, staff claim from the courier;
 *      anything else (uninsured courier, or carried by hand) → `absorbed_by_jyt`.
 *    A rejected claim, or the unrecovered part of a paid one, is JYT's too.
 *    Neither the maker nor the producer is charged for it.
 *  - Insurance is OFF by default; the producer may ask for it
 *    (`production_runs.insure_in_transit`, or per booking).
 */
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { jobPiecesAmount } from "../modules/inventory_orders/lib/sample-price"
import { runUnitCost } from "../workflows/production-runs/lib/run-payable"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { producerForRun } from "./transit-loss-choice"
import { formatMoney } from "../workflows/inventory_orders/lib/order-whatsapp-text"
import { currencyOfRun } from "./work-orders/own-currency"

type TransferLike = {
  id: string
  production_run_id?: string | null
  shipment_id?: string | null
  quantity?: number | string | null
  received_quantity?: number | string | null
  status?: string | null
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** A transfer a carrier took: it has a booked shipment row. */
export const isCourierTransfer = (t: Pick<TransferLike, "shipment_id"> | null | undefined): boolean =>
  !!t?.shipment_id

/**
 * Pieces the maker handed over on one DELIVERED transfer: what it carried, by
 * courier or by hand (founder, 2026-12-28: a hand-carried shortfall is JYT's
 * too). A transfer with no quantity falls back to what was counted.
 */
export const handedOverOnTransfer = (t: TransferLike): number =>
  t.quantity == null || t.quantity === "" ? num(t.received_quantity) : num(t.quantity)

/**
 * Pieces the maker handed over across a run's transfers, never above ordered.
 * Only delivered transfers count: one still in transit has not been counted
 * anywhere yet, so the maker's figure waits for it.
 */
export const runHandedOverQuantity = (transfers: TransferLike[], ordered?: number | null): number => {
  const total = transfers
    .filter((t) => t?.status === "delivered")
    .reduce((sum, t) => sum + handedOverOnTransfer(t), 0)
  const cap = Number(ordered)
  return Number.isFinite(cap) && cap > 0 ? Math.min(total, cap) : total
}

/**
 * Whether the booking was insured. Delhivery B2B stamps `insured: true` on the
 * shipment's `provider_refs` when `rov_insurance` was on; India Post carries an
 * insured value. Anything else is uninsured.
 */
export const shipmentInsured = (providerRefs: Record<string, any> | null | undefined): boolean =>
  providerRefs?.insured === true || num(providerRefs?.insurance_value) > 0

export type TransitLossPlan = {
  pieces_lost: number
  unit_value: number
  amount: number
  status: "claim_open" | "absorbed_by_jyt"
  absorbed_by_jyt_amount: number | null
}

/** What a short courier transfer turns into. Null when nothing was lost. */
export const planTransitLoss = (input: {
  shipped: number
  received: number
  unit_value: number
  insured: boolean
}): TransitLossPlan | null => {
  const lost = Math.max(0, num(input.shipped) - num(input.received))
  if (!(lost > 0)) return null
  const unit = Math.max(0, num(input.unit_value))
  const amount = round2(lost * unit)
  return {
    pieces_lost: lost,
    unit_value: unit,
    amount,
    status: input.insured ? "claim_open" : "absorbed_by_jyt",
    absorbed_by_jyt_amount: input.insured ? null : amount,
  }
}

/**
 * What one lost piece was worth to the person who paid for it. On a
 * producer's estimate job that is the producer's price (the bill job's amount
 * over the ordered pieces: ₹4,800 for 6 is ₹800), not the maker's share after
 * commission (₹680): the producer paid ₹800 for a piece they never got.
 * Anything else falls back to the run's own per-piece figure.
 */
async function lostPieceValue(container: MedusaContainer, run: any): Promise<number> {
  const jobId = run?.metadata?.purchase_bill_job_id
  const ordered = num(run?.quantity)
  if (jobId && ordered > 0) {
    try {
      const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
      const [job] = await bills.listPurchaseBillJobs({ id: jobId })
      // A sample's pattern is not lost with the piece.
      const amount = job ? jobPiecesAmount(job) : 0
      if (amount > 0) return round2(amount / ordered)
    } catch {
      // fall through to the run's own figure
    }
  }
  return runUnitCost(run)
}

const isUniqueViolation = (e: any) =>
  e?.code === "23505" || /duplicate key|unique/i.test(String(e?.message ?? ""))

/**
 * Record the loss for a courier transfer that was just counted in short.
 * Idempotent: one record per transfer. Best-effort for the caller (the receipt
 * is already saved), but it throws nothing it can avoid.
 */
export async function recordTransitLoss(
  container: MedusaContainer,
  run: any,
  transfer: TransferLike,
  receivedQuantity: number
): Promise<any | null> {
  if (!transfer?.production_run_id) return null
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)

  const [existing] = await service.listTransitLosses({ goods_transfer_id: transfer.id })
  if (existing) return existing

  let shipment: any = null
  if (isCourierTransfer(transfer)) {
    try {
      ;[shipment] = await service.listInventoryShipments({ id: transfer.shipment_id })
    } catch {
      shipment = null
    }
  }
  const insured = shipmentInsured(shipment?.provider_refs)
  const plan = planTransitLoss({
    shipped: num(transfer.quantity),
    received: num(receivedQuantity),
    unit_value: await lostPieceValue(container, run),
    insured,
  })
  if (!plan) return null

  // Founder 2026-12-28 — the producer chooses credit or a replacement.
  const producerPartnerId = await producerForRun(container, run).catch(() => null)

  let row: any
  try {
    row = await service.createTransitLosses({
      goods_transfer_id: transfer.id,
      producer_partner_id: producerPartnerId,
      production_run_id: transfer.production_run_id,
      partner_id: run?.partner_id ?? null,
      shipment_id: transfer.shipment_id ?? null,
      carrier: shipment?.carrier ?? null,
      awb: shipment?.awb ?? shipment?.tracking_number ?? null,
      insured,
      shipped_quantity: num(transfer.quantity),
      received_quantity: num(receivedQuantity),
      pieces_lost: plan.pieces_lost,
      unit_value: plan.unit_value,
      amount: plan.amount,
      status: plan.status,
      absorbed_by_jyt_amount: plan.absorbed_by_jyt_amount,
      ...(plan.status === "absorbed_by_jyt" ? { resolved_at: new Date() } : {}),
    })
  } catch (e: any) {
    if (isUniqueViolation(e)) {
      const [again] = await service.listTransitLosses({ goods_transfer_id: transfer.id })
      return again ?? null
    }
    throw e
  }

  const awb = row.awb ? ` (${row.carrier ?? "courier"} ${row.awb})` : shipment ? " (courier)" : " (carried by hand)"
  const currency = run ? await currencyOfRun(container, run).catch(() => "inr") : "inr"
  const money = formatMoney(plan.amount, currency)
  const { alertAdmin } = require("./payments/purchase-bill-payu") as typeof import("./payments/purchase-bill-payu")
  if (plan.status === "claim_open") {
    await alertAdmin(
      container,
      "Courier lost insured pieces — file a claim",
      `Run ${transfer.production_run_id}: ${plan.pieces_lost} of ${num(transfer.quantity)} pieces shipped on transfer ${transfer.id}${awb} were not counted in. The booking was insured: file a claim with the courier for ${money} (${plan.pieces_lost} × ${formatMoney(plan.unit_value, currency)}, the producer's price), then mark transit loss ${row.id} claimed or rejected. The maker is paid for the pieces they shipped.`
    )
  } else {
    await alertAdmin(
      container,
      "Courier lost pieces — JYT absorbs the loss",
      `Run ${transfer.production_run_id}: ${plan.pieces_lost} of ${num(transfer.quantity)} pieces shipped on transfer ${transfer.id}${awb} were not counted in. ${shipment ? "The booking was not insured" : "No courier carried them"}, so JYT absorbs ${money} (transit loss ${row.id}). The maker is paid for the pieces they shipped. Check with the maker and the receiver that the box really left with ${num(transfer.quantity)}.`
    )
  }
  // Founder 2026-12-28 — the producer is made whole and chooses how.
  if (producerPartnerId) {
    try {
      await createPartnerNotification(container as any, {
        partner_id: producerPartnerId,
        title: "Pieces lost in transit",
        description: `${plan.pieces_lost} piece(s) of your job were lost on the way (${money}). JYT covers it: choose credit on your next production, or a replacement job for the lost pieces.`,
        url: `/production-runs/${run?.parent_run_id ?? transfer.production_run_id}`,
        resource_type: "production_run",
        resource_id: run?.parent_run_id ?? transfer.production_run_id,
        trigger_type: "transit_loss",
        idempotency_key: `transit_loss:${row.id}`,
      } as any)
    } catch {
      /* best-effort: the run card shows it too */
    }
  }
  logger.info(`[transit-loss] ${row.id}: ${plan.pieces_lost} piece(s) lost on ${transfer.id}, ${plan.status}, ${money}`)
  return row
}

export type ResolveTransitLossInput = {
  outcome: "claimed" | "rejected"
  /** Money the courier paid, on `claimed`. */
  recovered_amount?: number
  note?: string | null
  actor_id?: string | null
}

/**
 * Staff close an insured claim. `claimed` records the money recovered and JYT
 * carries any gap; `rejected` puts the whole amount on JYT. Only an open claim
 * can be resolved; the update is conditional on that status so two clicks
 * cannot both land.
 */
export async function resolveTransitLoss(
  container: MedusaContainer,
  id: string,
  input: ResolveTransitLossInput
): Promise<any> {
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [row] = await service.listTransitLosses({ id })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Transit loss ${id} not found`)
  if (row.status !== "claim_open") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Transit loss ${id} is ${row.status}; only an open courier claim can be resolved.`
    )
  }
  const amount = num(row.amount)
  let recovered = 0
  if (input.outcome === "claimed") {
    recovered = num(input.recovered_amount)
    if (!(recovered > 0)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A claimed loss needs the amount the courier paid (recovered_amount > 0).")
    }
    if (recovered > amount) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `recovered_amount ₹${recovered} is above the loss of ₹${amount}.`
      )
    }
  }
  const absorbed = round2(amount - recovered)

  // Conditional on still being open: a second click finds nothing to update.
  const manager: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const updated = await manager("transit_loss")
    .where({ id, status: "claim_open" })
    .whereNull("deleted_at")
    .update({
      status: input.outcome === "claimed" ? "claimed" : "claim_rejected",
      recovered_amount: input.outcome === "claimed" ? recovered : null,
      raw_recovered_amount: input.outcome === "claimed" ? { value: String(recovered), precision: 20 } : null,
      absorbed_by_jyt_amount: absorbed,
      raw_absorbed_by_jyt_amount: { value: String(absorbed), precision: 20 },
      resolved_at: new Date(),
      resolved_by: input.actor_id ?? null,
      resolution_note: input.note ?? null,
      updated_at: new Date(),
    })
  if (!updated) {
    throw new MedusaError(MedusaError.Types.CONFLICT, `Transit loss ${id} was resolved by someone else just now.`)
  }
  const [after] = await service.listTransitLosses({ id })
  return after
}
