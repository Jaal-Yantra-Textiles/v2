/**
 * The bells about a box on its way: to the PRODUCER for a maker's finished
 * pieces, to the MAKER for JYT's fabric. A sample and a fabric that left with a
 * courier's number, and a courier cost put on a bill, are emailed too (words
 * approved by the founder, 2026-12-31). No WhatsApp.
 * Best effort, and once each (the key names the box and the moment).
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { type Parcel, readParcel } from "../modules/fullfilled_orders/lib/parcel"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { AUTO_RECEIVE_KEY } from "../workflows/inventory-transfers/lib/material-transfer-courier"
import { emailPartnerParcelNews } from "./estimate-emails"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { parcelTo } from "./producer-parcels"
import { partnerOwnLocationIds } from "./producer-run-access"
import { producerOfRun } from "./producer-run-sends"
import { carrierDisplayName } from "./public-tracking"

type News = { title: string; description: string }

/** PURE: a sample left with a courier. Approved word for word. */
export const sampleSentNews = (design: string, courier: string, number: string): News => ({
  title: `Your sample of ${design} is on its way with ${courier}, number ${number}.`,
  description: "Count it in when it arrives, then check it.",
})

/** PURE: JYT's fabric left for the maker. Approved word for word. */
export const fabricSentNews = (metres: string, fabric: string, courier: string, number: string): News => ({
  title: `${metres} of ${fabric} is on its way to you with ${courier}, number ${number}.`,
  description: "Count it in when it arrives.",
})

/** PURE: what a courier cost its producer. Approved word for word. */
export const courierCostNews = (design: string, amount: number): News => ({
  title: `The courier for ${design} cost ₹${amount.toLocaleString("en-IN")}.`,
  description: "It is added to your bill.",
})

export type ParcelMoment = "sent" | "out_for_delivery" | "delivered"

const amount = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`

/** PURE: what the producer reads. Says only what is known: a booked courier has not collected yet. */
export function producerBell(moment: ParcelMoment, designName: string, p: Pick<Parcel, "quantity" | "by_hand" | "carrier_name" | "tracking_number">) {
  const pieces = amount(p.quantity, "piece")
  const courier = p.carrier_name ? `${p.carrier_name}${p.tracking_number ? `, tracking ${p.tracking_number}` : ""}` : null
  if (moment === "delivered") {
    return { title: "Your pieces were delivered", description: `${designName}: ${p.carrier_name ?? "The courier"} says ${pieces} reached you. Count them in and check them.` }
  }
  if (moment === "out_for_delivery") {
    return { title: "Your pieces arrive today", description: `${designName}: ${pieces} out for delivery${courier ? ` with ${courier}` : ""}.` }
  }
  return {
    title: "The maker sent your pieces",
    description: courier
      ? `${designName}: ${pieces} with ${courier}. Count them in when they reach you.`
      : `${designName}: ${pieces}, handed over without a courier. Count them in when they reach you.`,
  }
}

/** PURE: what the maker reads about JYT's fabric. */
export function fabricBell(moment: "preparing" | ParcelMoment, title: string, quantity: string, courier: string | null) {
  const what = `${quantity} of ${title}`
  if (moment === "preparing") return { title: "JYT is preparing fabric for you", description: `${what}. We tell you when a courier has it.` }
  if (moment === "delivered") return { title: "Fabric was delivered to you", description: `${what}: the courier says it reached you. Count it in.` }
  if (moment === "out_for_delivery") return { title: "Fabric arrives today", description: `${what} is out for delivery.` }
  return { title: "Fabric is on its way to you", description: `${what}${courier ? ` with ${courier}` : ""}. Count it in when it arrives.` }
}

const designNameOf = async (container: any, id: string | null | undefined): Promise<string> => {
  if (!id) return "Your design"
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "design", fields: ["id", "name"], filters: { id } })
  return data?.[0]?.name || "Your design"
}

/** Tell whoever is waiting for this box. Never throws: the box moved whatever happens here. */
export async function tellParcelMoved(container: any, transferId: string, moment: ParcelMoment): Promise<void> {
  try {
    const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const [t] = await goods.listGoodsTransfers({ id: transferId }, { take: 1 })
    if (!t || t.status === "cancelled" || t.status === "delivered") return
    const [s] = t.shipment_id ? await goods.listInventoryShipments({ id: t.shipment_id }, { take: 1 }) : []
    if (!t.production_run_id) return await tellMakerFabric(container, t, s, moment)

    const run: any = await container.resolve(PRODUCTION_RUNS_MODULE).retrieveProductionRun(t.production_run_id)
    const producerId = await producerOfRun(container, run)
    if (!producerId) return
    const to = parcelTo(t, await partnerOwnLocationIds(container, producerId))
    if (to !== "you") return
    const parcel = readParcel(t, s, { to, may_count_in: true, carrierName: carrierDisplayName })
    if (parcel.state === "not_sent") return
    const design = await designNameOf(container, run.design_id)
    const sample = moment === "sent" && run.run_type === "sample" && parcel.carrier_name && parcel.tracking_number
    await tell(
      container,
      {
        partner_id: producerId,
        ...(sample ? sampleSentNews(design, parcel.carrier_name!, parcel.tracking_number!) : producerBell(moment, design, parcel)),
        url: `/production-runs/${run.parent_run_id ?? run.id}`,
        resource_type: "production_run",
        resource_id: run.parent_run_id ?? run.id,
        trigger_type: `pieces_${moment}`,
        // A courier added or corrected later is news; the same press twice is not.
        idempotency_key: `pieces_${moment}:${t.id}${parcel.own_courier ? `:${parcel.tracking_number}` : ""}`,
      },
      !!sample
    )
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[parcel-bells] ${transferId} ${moment}: ${e?.message ?? e}`)
  }
}

type Told = News & { partner_id: string; url: string; resource_type: string; resource_id: string; trigger_type: string; idempotency_key: string }

/** The bell and the phone, and the same words by email when asked. */
async function tell(container: any, n: Told, email: boolean) {
  await createPartnerNotification(container, n)
  if (!email) return
  await emailPartnerParcelNews(container, n.partner_id, {
    title: n.title,
    rest: n.description,
    path: n.url,
    trigger_type: n.trigger_type,
    resource_type: n.resource_type,
    resource_id: n.resource_id,
    key: n.idempotency_key,
  })
}

/** A courier's cost is on the producer's bill. Once per parcel and figure; never throws. */
export async function tellCourierCost(
  container: any,
  input: { producer_partner_id: string; design_id: string | null; bill_id: string; about: string; rupees: number }
): Promise<void> {
  if (!(input.rupees > 0)) return
  try {
    await tell(
      container,
      {
        partner_id: input.producer_partner_id,
        ...courierCostNews(await designNameOf(container, input.design_id), input.rupees),
        url: input.design_id ? `/designs/${input.design_id}` : "/designs",
        resource_type: "purchase_bill",
        resource_id: input.bill_id,
        trigger_type: "courier_cost_billed",
        idempotency_key: `courier-cost:${input.about}:${input.rupees}`,
      },
      true
    )
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[parcel-bells] courier cost ${input.about}: ${e?.message ?? e}`)
  }
}

async function tellMakerFabric(container: any, t: any, s: any, moment: ParcelMoment) {
  const [line] = await container.resolve(ORDER_INVENTORY_MODULE).listPurchaseBillMaterials({ transfer_id: t.id }, { take: 1 })
  if (!line?.maker_partner_id || line.received_at) return
  // Counted in by the courier's own scan: nothing left for the maker to do.
  if (moment === "delivered" && s?.metadata?.[AUTO_RECEIVE_KEY]) return
  const number = s?.awb ?? s?.tracking_number
  const courier = s?.carrier ? `${carrierDisplayName(s.carrier)}${number ? `, tracking ${number}` : ""}` : null
  const unit = String(line.unit ?? "").toLowerCase()
  const quantity = `${Number(line.quantity)} ${unit === "meter" ? "m" : unit}`.trim()
  const left = moment === "sent" && s?.carrier && number
  await tell(
    container,
    {
      partner_id: line.maker_partner_id,
      ...(left ? fabricSentNews(quantity, line.title ?? "fabric", carrierDisplayName(s.carrier)!, number) : fabricBell(moment, line.title ?? "fabric", quantity, courier)),
      url: "/orders/incoming",
      resource_type: "purchase_bill_material",
      resource_id: line.id,
      trigger_type: `jyt_material_${moment}`,
      idempotency_key: `jyt_material_${moment}:${line.id}:${t.id}`,
    },
    !!left
  )
}
