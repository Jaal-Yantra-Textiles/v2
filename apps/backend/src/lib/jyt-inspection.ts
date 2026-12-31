/**
 * JYT's paid inspection on a producer's request: switching it, where the
 * pieces go, and what it costs (founder, 2026-12-31). It is the producer's
 * choice, off by default, and can change until a price is accepted.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import productionRunsTasksLink from "../links/production-runs-tasks"
import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import type { FabricOffer } from "../modules/design_inquiry/lib/own-fabric-offer"
import type { RequestMaterial } from "../modules/design_inquiry/lib/sample"
import { INSPECTION_RULE, type InspectionPrice, JYT_INSPECTION_GST_BPS, isInspected } from "../modules/inventory_orders/lib/inspection-fee"
import { type InspectionQuote, readInspectionQuotes } from "./inspection-price"
import { readFabricOffers } from "./maker-fabric-offer"
import { estimateRequestLockKey } from "./sample-stage"
import { taskIsJyts } from "./task-done-by"

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

export const NO_INSPECTION_PLACE = "JYT cannot take pieces for inspection right now. Ask JYT, or go on without it."
export const INSPECTION_LAST_STAGE = "JYT inspects the finished pieces, so choose the inspection on the last maker's request."
const TOO_LATE = "You accepted a price on this request, so the inspection can no longer change. Take the acceptance back first if you have not paid."

/**
 * JYT's warehouse the pieces are sent to: the one named in
 * `JYT_INSPECTION_LOCATION_ID`, else our only one. With several and none named
 * nobody can tell which, so the inspection is refused.
 */
export async function inspectionLocationId(container: any): Promise<string> {
  const rows: any[] = await container.resolve("location_ownership").listLocationOwnerships({ is_core: true }, { take: null })
  const ours = Array.from(new Set(rows.map((r) => r.stock_location_id).filter(Boolean))) as string[]
  const named = process.env.JYT_INSPECTION_LOCATION_ID
  const id = named ? ours.find((l) => l === named) : ours.length === 1 ? ours[0] : null
  if (!id) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      ?.warn?.(`[jyt-inspection] no place to inspect: ${named ? `${named} is not one of our warehouses` : `${ours.length} warehouses and JYT_INSPECTION_LOCATION_ID is not set`}`)
    throw refuse(NO_INSPECTION_PLACE)
  }
  return id
}

/** Our warehouse as the producer reads it before they accept: that is where their parcel goes. */
async function inspectionPlace(container: any): Promise<{ to: { name: string; city: string | null } | null; blocked: string | null }> {
  try {
    const id = await inspectionLocationId(container)
    const row = await container.resolve(Modules.STOCK_LOCATION).retrieveStockLocation(id, { relations: ["address"] })
    return { to: { name: "JYT", city: row.address?.city ?? null }, blocked: null }
  } catch (e: any) {
    return { to: null, blocked: e.message as string }
  }
}

/** The producer's own request with its answers; anything else reads as missing. */
async function ownRequest(container: any, input: { inquiry_id: string; design_id: string; producer_partner_id: string }) {
  const [inquiry] = await container.resolve(DESIGN_INQUIRY_MODULE).listDesignInquiries(
    { id: input.inquiry_id, design_id: input.design_id, kind: "estimate", requested_by_partner_id: input.producer_partner_id },
    { relations: ["responses"], take: 1 }
  )
  if (!inquiry) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found")
  return inquiry
}

const comesAfter = async (container: any, inquiryId: string) =>
  (await container.resolve(DESIGN_INQUIRY_MODULE).listDesignInquiries({ after_inquiry_id: inquiryId, cancelled_at: null }, { take: 1 })).length > 0

/** Whether the inspection is on, whether it can change, and what it costs with each maker's price. */
export async function readRequestInspection(
  container: any,
  input: { inquiry_id: string; design_id: string; producer_partner_id: string }
) {
  const inquiry = await ownRequest(container, input)
  const place = await inspectionPlace(container)
  const accepted = (inquiry.responses ?? []).some((r: any) => r.accepted_at)
  const blocked = inquiry.cancelled_at
    ? "You took that request back"
    : accepted
      ? TOO_LATE
      : (await comesAfter(container, inquiry.id))
        ? INSPECTION_LAST_STAGE
        : place.blocked
  // Only what can still be chosen has an amount to show; an accepted one is on its bill.
  const quotes = blocked
    ? new Map<string, InspectionQuote>()
    : await readInspectionQuotes(container, { producer_partner_id: input.producer_partner_id, design_id: input.design_id, inquiries: [inquiry] })
  // With a maker's own fabric the order is worth something else, and so is the fee.
  const own_fabrics = new Map(
    [...(blocked ? [] : await readFabricOffers(container, (inquiry.responses ?? []).map((r: any) => r.id)))].filter(([, o]) => o.status === "verified")
  )
  const withOwn = own_fabrics.size
    ? await readInspectionQuotes(container, {
        producer_partner_id: input.producer_partner_id,
        design_id: input.design_id,
        inquiries: [{ ...inquiry, responses: inquiry.responses.filter((r: any) => own_fabrics.has(r.id)) }],
        own_fabrics,
      })
    : new Map<string, InspectionQuote>()
  return {
    wanted: !!inquiry.jyt_inspection,
    can_change: !blocked,
    /** Why it cannot change, in words. */
    blocked,
    /** Where the maker sends the pieces when it is on. */
    sent_to: place.to,
    quotes: (inquiry.responses ?? [])
      .filter((r: any) => quotes.has(r.id))
      .map((r: any) => ({ response_id: r.id as string,
        ...quotes.get(r.id)!,
        /** The same with the maker's own fabric; null when they offer none. */
        own_fabric: withOwn.get(r.id) ?? null,
      })),
  }
}

/** Switch it on or off. Pressing twice changes nothing. */
export async function setRequestInspection(
  container: any,
  input: { inquiry_id: string; design_id: string; producer_partner_id: string; wanted: boolean }
) {
  const inquiry = await ownRequest(container, input)
  if (input.wanted) await inspectionLocationId(container)
  await container.resolve(Modules.LOCKING).execute(
    [estimateRequestLockKey(inquiry.id)],
    async () => {
      const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await pg.transaction(async (trx: any) => {
        // The same row lock as accepting a price: the fee is on the bill, or it is not.
        const row = (await trx.raw(`select cancelled_at from design_inquiry where id = ? for update`, [inquiry.id])).rows[0]
        if (!row || row.cancelled_at) throw refuse("You took that request back")
        const taken = await trx.raw(
          `select id from design_inquiry_response where inquiry_id = ? and accepted_at is not null and deleted_at is null limit 1`,
          [inquiry.id]
        )
        if (taken.rows.length) throw refuse(TOO_LATE)
        const later = await trx.raw(
          `select id from design_inquiry where after_inquiry_id = ? and cancelled_at is null and deleted_at is null limit 1`,
          [inquiry.id]
        )
        if (input.wanted && later.rows.length) throw refuse(INSPECTION_LAST_STAGE)
        await trx.raw(`update design_inquiry set jyt_inspection = ?, updated_at = now() where id = ?`, [input.wanted, inquiry.id])
      })
    },
    { timeout: 10 }
  )
}

export type AgreedInspection = { price: InspectionPrice; location_id: string }

/**
 * The inspection of the price being accepted, read after the acceptance is
 * claimed (it can no longer be switched). Null when the producer did not ask.
 */
export async function inspectionToBill(
  container: any,
  input: { inquiry: any; response_id: string; producer_partner_id: string; design_id: string; own_fabric?: FabricOffer | null }
): Promise<AgreedInspection | null> {
  if (!input.inquiry?.jyt_inspection) return null
  const location_id = await inspectionLocationId(container)
  const responses = (input.inquiry.responses ?? []).filter((r: any) => r.id === input.response_id)
  const own_fabrics = input.own_fabric ? new Map([[input.response_id, input.own_fabric]]) : undefined
  const quote = (await readInspectionQuotes(container, { ...input, inquiries: [{ ...input.inquiry, responses }], own_fabrics })).get(input.response_id)
  if (!quote?.price) throw refuse(quote?.why ?? "The inspection cannot be priced now")
  return { price: quote.price, location_id }
}

/** The job's columns for it. */
export const inspectionColumns = (agreed: AgreedInspection | null) =>
  agreed
    ? {
        inspection_location_id: agreed.location_id,
        inspection_order_value: agreed.price.order_value,
        inspection_bps: agreed.price.bps,
        inspection_fee_amount: agreed.price.fee,
        inspection_gst_amount: agreed.price.gst,
        inspection_amount: agreed.price.amount,
      }
    : {}

/**
 * The run's "JYT Quality Check" step cannot be ticked by hand while a paid
 * inspection's report is owed: the producer paid for the report, not a tick.
 */
export async function assertTaskReportNotOwed(container: any, taskId: string) {
  if (!(await taskIsJyts(container, taskId))) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: productionRunsTasksLink.entryPoint,
    fields: ["production_runs_id"],
    filters: { task_id: taskId },
  })
  const runIds = ((data ?? []) as any[]).map((l) => l.production_runs_id).filter(Boolean)
  if (!runIds.length) return
  const jobs: any[] = await container.resolve(ORDER_INVENTORY_MODULE).listPurchaseBillJobs({ production_run_id: runIds, status: "sent" }, { take: null })
  if (!jobs.some((j) => isInspected(j) && (!j.inspected_at || j.inspection_waiting_since))) return
  throw refuse("The producer paid for an inspection of this job. Record the inspection report instead: it ticks this step.")
}

/** The inspection on a request that is not sent yet: the rule, whether JYT can take it, and the amount per maker. */
export async function quoteDraftInspection(
  container: any,
  input: {
    producer_partner_id: string
    design_id: string
    purpose?: "production" | "sample"
    quantity: number
    materials?: RequestMaterial[] | null
    after_request_id?: string | null
    /** `price`: what this maker will likely ask for all the pieces; left out when nobody knows. */
    makers: { maker_id: string; price?: number | null }[]
  }
) {
  if (input.after_request_id) await ownRequest(container, { ...input, inquiry_id: input.after_request_id })
  const { to: sent_to, blocked } = await inspectionPlace(container)
  const draft = {
    id: "draft",
    purpose: input.purpose ?? "production",
    after_inquiry_id: input.after_request_id ?? null,
    facets: { quantity: input.quantity, materials: input.materials ?? [] },
    responses: input.makers.map((m) => ({
      id: m.maker_id,
      partner_id: m.maker_id,
      quantity: input.quantity,
      verdict: "can_make",
      indicative_price: m.price ?? null,
    })),
  }
  const quotes = blocked
    ? new Map<string, InspectionQuote>()
    : await readInspectionQuotes(container, { producer_partner_id: input.producer_partner_id, design_id: input.design_id, inquiries: [draft] })
  return {
    available: !blocked,
    blocked,
    sent_to,
    rule: {
      sample_fee: INSPECTION_RULE.sample_paise / 100,
      low_percent: INSPECTION_RULE.low_bps / 100,
      low_up_to: INSPECTION_RULE.low_up_to_paise / 100,
      high_percent: INSPECTION_RULE.high_bps / 100,
      least_fee: INSPECTION_RULE.least_paise / 100,
      gst_percent: JYT_INSPECTION_GST_BPS / 100,
    },
    quotes: input.makers.filter((m) => quotes.has(m.maker_id)).map((m) => ({ maker_id: m.maker_id, ...quotes.get(m.maker_id)! })),
  }
}
