/**
 * The bells about a box on its way: to the PRODUCER for a maker's finished
 * pieces, to the MAKER for JYT's fabric. Bells only: no email, no WhatsApp.
 * Best effort, and once each (the key names the box and the moment).
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { type Parcel, readParcel } from "../modules/fullfilled_orders/lib/parcel"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { AUTO_RECEIVE_KEY } from "../workflows/inventory-transfers/lib/material-transfer-courier"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { parcelTo } from "./producer-parcels"
import { partnerOwnLocationIds } from "./producer-run-access"
import { producerOfRun } from "./producer-run-sends"
import { carrierDisplayName } from "./public-tracking"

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
    await createPartnerNotification(container, {
      partner_id: producerId,
      ...producerBell(moment, await designNameOf(container, run.design_id), parcel),
      url: `/production-runs/${run.parent_run_id ?? run.id}`,
      resource_type: "production_run",
      resource_id: run.parent_run_id ?? run.id,
      trigger_type: `pieces_${moment}`,
      // A courier added or corrected later is news; the same press twice is not.
      idempotency_key: `pieces_${moment}:${t.id}${parcel.own_courier ? `:${parcel.tracking_number}` : ""}`,
    })
  } catch (e: any) {
    container.resolve(ContainerRegistrationKeys.LOGGER)?.warn?.(`[parcel-bells] ${transferId} ${moment}: ${e?.message ?? e}`)
  }
}

async function tellMakerFabric(container: any, t: any, s: any, moment: ParcelMoment) {
  const [line] = await container.resolve(ORDER_INVENTORY_MODULE).listPurchaseBillMaterials({ transfer_id: t.id }, { take: 1 })
  if (!line?.maker_partner_id || line.received_at) return
  // Counted in by the courier's own scan: nothing left for the maker to do.
  if (moment === "delivered" && s?.metadata?.[AUTO_RECEIVE_KEY]) return
  const number = s?.awb ?? s?.tracking_number
  const courier = s?.carrier ? `${carrierDisplayName(s.carrier)}${number ? `, tracking ${number}` : ""}` : null
  const bell = fabricBell(moment, line.title ?? "fabric", `${Number(line.quantity)} ${String(line.unit ?? "").toLowerCase()}`.trim(), courier)
  await createPartnerNotification(container, {
    partner_id: line.maker_partner_id,
    ...bell,
    url: "/orders/incoming",
    resource_type: "purchase_bill_material",
    resource_id: line.id,
    trigger_type: `jyt_material_${moment}`,
    idempotency_key: `jyt_material_${moment}:${line.id}:${t.id}`,
  })
}
