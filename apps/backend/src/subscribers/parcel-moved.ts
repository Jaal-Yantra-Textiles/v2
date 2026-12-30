import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { networkOnly } from "../lib/instance-profile"
import { type ParcelMoment, tellParcelMoved } from "../lib/parcel-bells"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { INVENTORY_SHIPMENT_STATUS_CHANGED_EVENT } from "../workflows/inventory_orders/sync-inventory-shipment-tracking"

const MOMENT: Record<string, ParcelMoment> = { out_for_delivery: "out_for_delivery", delivered: "delivered" }

/** The courier moved a box of pieces or fabric: a bell to whoever waits for it. */
async function parcelMoved({ event: { data }, container }: SubscriberArgs<{ id: string; status: string }>) {
  const moment = MOMENT[data?.status]
  if (!moment) return
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [transfer] = await goods.listGoodsTransfers({ shipment_id: data.id }, { take: 1 })
  if (transfer) await tellParcelMoved(container, transfer.id, moment)
}

export default networkOnly(parcelMoved)

export const config: SubscriberConfig = { event: INVENTORY_SHIPMENT_STATUS_CHANGED_EVENT }
