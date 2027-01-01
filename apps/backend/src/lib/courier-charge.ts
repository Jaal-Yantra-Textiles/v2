/**
 * The producer pays what a courier really cost (founder 2026-12-31).
 *
 * The cost of one booking goes on the job's own bill: an unpaid balance grows
 * by it, a bill already paid asks for just this amount. Nothing is taken by
 * itself, nothing on its way is held back, and the maker's pay never waits for
 * it (`courier_rupees`, read by `makerPayoutHold`).
 *
 * Only a job accepted with these terms on it (`courier_payer`) is ever billed.
 */
import { ContainerRegistrationKeys, MedusaError, generateEntityId } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { moveBillTotal, withBillLock } from "./bill-total"
import { setMaterialFreight } from "./jyt-materials"
import { tellCourierCost } from "./parcel-bells"
import { cancelOpenBillPayment } from "./payments/cancel-open-bill-payment"

/** Is this one of JYT's own warehouses? Throws when that cannot be read. */
export async function isJytWarehouse(container: any, locationId: string | null | undefined): Promise<boolean> {
  if (!locationId) return false
  const rows = await container
    .resolve("location_ownership")
    .listLocationOwnerships({ stock_location_id: locationId, is_core: true }, { take: 1 })
  return rows.length > 0
}

/** `to_jyt`: goods JYT is getting. Pieces the producer paid us to inspect stay theirs, and so does their courier. */
type JobFacts = { job: any | null; to_jyt: boolean; reworked: boolean }
type Facts = JobFacts & { transfer: any; shipment: any | null }

/** PURE: whose courier a job's parcel is, before one is booked. Null `billed` = the job does not say. */
export function jobCourier({ job, to_jyt, reworked }: JobFacts): { billed: boolean | null; reason: string } {
  if (!job) return { billed: null, reason: "No producer's job is behind this parcel, so there is nobody to bill." }
  if (to_jyt) return { billed: false, reason: "The goods are coming to JYT, so JYT pays this courier." }
  if (job.replaces_transit_loss_id) return { billed: false, reason: "These pieces replace goods lost on the way. JYT pays this courier." }
  if (job.courier_payer !== "producer") return { billed: null, reason: "This job was agreed before producers paid the courier, so it is not billed." }
  if (reworked) {
    return { billed: null, reason: "The maker is sending again after a failed check, so the producer does not pay for this parcel." }
  }
  return { billed: true, reason: "JYT pays the courier and bills the producer at cost, on the job's bill." }
}

/** PURE: why this booking is not the producer's to pay, or null. */
export function whyNotBilled(facts: Facts): string | null {
  const { job, transfer, shipment } = facts
  const whose = jobCourier(facts)
  if (!whose.billed) return whose.reason
  if (job.status !== "sent") return "This job is not with the maker any more, so its courier is not billed."
  if (!shipment) return "No courier was booked for this parcel."
  if (shipment.own_courier) return "The maker used their own courier. They and the producer settle that between them."
  if (shipment.status === "booking_pending") return "This parcel is not booked yet."
  if (shipment.status === "cancelled" || transfer.status === "cancelled") return "This booking was cancelled, so it is not billed."
  return null
}

async function readJobFacts(container: any, runId: string | null, toLocationId: string | null, at: Date): Promise<JobFacts> {
  const [[job], atJyt] = await Promise.all([
    runId
      ? (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs({ production_run_id: runId }, { relations: ["checks"], take: 1 })
      : [null],
    isJytWarehouse(container, toLocationId),
  ])
  const reworked = (job?.checks ?? []).some(
    (c: any) => c.result === "failed" && c.outcome === "rework" && new Date(c.created_at).getTime() <= at.getTime()
  )
  const inspected = !!job?.inspection_location_id && job.inspection_location_id === toLocationId
  return { job: job ?? null, to_jyt: atJyt && !inspected, reworked }
}

/** Whose courier a parcel leaving this run now would be. */
export const courierOfRun = async (container: any, runId: string, toLocationId: string | null) => {
  const facts = await readJobFacts(container, runId, toLocationId, new Date())
  return { ...jobCourier(facts), to_jyt: facts.to_jyt }
}

async function readFacts(container: any, transferId: string): Promise<Facts> {
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [transfer] = await goods.listGoodsTransfers({ id: transferId }, { take: 1 })
  if (!transfer) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Parcel not found")
  const [[shipment], facts] = await Promise.all([
    transfer.shipment_id ? goods.listInventoryShipments({ id: transfer.shipment_id }, { take: 1 }) : [null],
    readJobFacts(container, transfer.production_run_id ?? null, transfer.to_location_id ?? null, new Date(transfer.created_at)),
  ])
  return { ...facts, transfer, shipment: shipment ?? null }
}

/** JYT's fabric in this parcel, when its producer agreed to pay the whole freight. */
async function fabricLineOf(container: any, transferId: string): Promise<any | null> {
  const [line]: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillMaterials(
    { transfer_id: transferId, status: "active" },
    { take: 1 }
  )
  return line?.freight_producer_share != null ? line : null
}

export type CourierCharge = { bill_id: string; transfer_id: string; actual: number; billed: number; bill_total: number }

/** Write one booking's cost; the bill moves by the difference to what it already carried. */
async function writeCharge(
  container: any,
  input: { bill_id: string; job_id: string; transfer_id: string; shipment_id: string; paise: number; notes: string | null; by: string | null }
): Promise<CourierCharge> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const billed = Math.floor(input.paise / 100)
  return withBillLock(container, input.bill_id, async () => {
      const { total, moved } = await pg.transaction(async (trx: any) => {
        const old = (
          await trx.raw(`select id, billed_rupees from inventory_purchase_bill_courier where shipment_id = ? and deleted_at is null for update`, [
            input.shipment_id,
          ])
        ).rows[0]
        const diff = billed - Number(old?.billed_rupees ?? 0)
        if (old) {
          await trx.raw(
            `update inventory_purchase_bill_courier set actual_paise = ?, billed_rupees = ?, notes = coalesce(?, notes), created_by = ?, updated_at = now() where id = ?`,
            [input.paise, billed, input.notes, input.by, old.id]
          )
        } else {
          await trx.raw(
            `insert into inventory_purchase_bill_courier
               (id, bill_id, purchase_bill_job_id, goods_transfer_id, shipment_id, actual_paise, billed_rupees, notes, created_by)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [generateEntityId(undefined, "pbcour"), input.bill_id, input.job_id, input.transfer_id, input.shipment_id, input.paise, billed, input.notes, input.by]
          )
        }
        return { total: await moveBillTotal(trx, input.bill_id, diff, true), moved: diff !== 0 }
      })
      // An open link still asks for the old amount: off, so the next one is right.
      if (moved) await cancelOpenBillPayment(container, input.bill_id, "Courier cost changed").catch(() => null)
      return { bill_id: input.bill_id, transfer_id: input.transfer_id, actual: input.paise / 100, billed, bill_total: total }
  })
}

/** JYT says what a booking cost. Saying it again replaces the figure; 0 takes it off. */
export async function setCourierCost(container: any, input: { transfer_id: string; amount: number; notes?: string | null; by: string | null }) {
  const facts = await readFacts(container, input.transfer_id)
  const why = whyNotBilled(facts)
  if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
  const charged = await writeCharge(container, {
    bill_id: facts.job.bill_id,
    job_id: facts.job.id,
    transfer_id: input.transfer_id,
    shipment_id: facts.shipment.id,
    paise: Math.round(input.amount * 100),
    notes: input.notes ?? null,
    by: input.by,
  })
  const [bill] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBills({ id: charged.bill_id }, { take: 1 })
  await tellCourierCost(container, {
    producer_partner_id: bill.buyer_partner_id,
    design_id: facts.job.design_id ?? null,
    bill_id: charged.bill_id,
    about: facts.shipment.id,
    rupees: charged.billed,
  })
  return charged
}

/** After a booking whose price is known. Not the producer's to pay: nothing happens. */
export async function chargeBookedCourier(container: any, transferId: string, pricePaise: number | null, by: string | null) {
  if (!(Number(pricePaise) > 0)) return
  const amount = Number(pricePaise) / 100
  const line = await fabricLineOf(container, transferId)
  if (line) {
    // A repeat, or a freight staff already stated, stands.
    if (!(Number(line.freight_actual_amount) > 0)) await setMaterialFreight(container, { line_id: line.id, amount, by })
    return
  }
  if (!whyNotBilled(await readFacts(container, transferId))) await setCourierCost(container, { transfer_id: transferId, amount, by })
}

/** The booking was cancelled: what it put on the bill comes off. Safe to repeat. */
export async function dropCourierCharge(container: any, transferId: string, by: string | null) {
  const line = await fabricLineOf(container, transferId)
  if (line && Number(line.freight_amount) > 0) {
    await setMaterialFreight(container, { line_id: line.id, amount: 0, notes: "Booking cancelled", by })
  }
  const rows: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillCouriers({ goods_transfer_id: transferId }, { take: null })
  for (const r of rows.filter((x) => Number(x.billed_rupees) > 0)) {
    await writeCharge(container, {
      bill_id: r.bill_id,
      job_id: r.purchase_bill_job_id,
      transfer_id: transferId,
      shipment_id: r.shipment_id,
      paise: 0,
      notes: "Booking cancelled",
      by,
    })
  }
}
