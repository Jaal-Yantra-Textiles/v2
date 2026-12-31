import type { GoodsTransfer } from "../hooks/api/partner-goods-transfers"

/** A hop to the next maker of a job carries this (backend HANDOVER_TO_RUN_KEY). */
export const HANDOVER_TO_RUN_KEY = "handover_to_run_id"

export const isStageHandover = (t: Pick<GoodsTransfer, "metadata">): boolean => !!t.metadata?.[HANDOVER_TO_RUN_KEY]

/** Only a transfer no courier was booked for can be cancelled (the server decides again). */
export const canCancelTransfer = (t: Pick<GoodsTransfer, "status" | "shipment_id">): boolean =>
  t.status === "draft" && !t.shipment_id

/** Still on its way, and coming to one of the producer's own warehouses. */
export const canReceiveTransfer = (
  t: Pick<GoodsTransfer, "status" | "to_location_id">,
  ownLocationIds: string[]
): boolean =>
  (t.status === "draft" || t.status === "in_transit") &&
  !!t.to_location_id &&
  ownLocationIds.includes(t.to_location_id)

/** What arrived once counted, else what was sent. A count of 0 is a count. */
export const receivedCount = (t: Pick<GoodsTransfer, "status" | "quantity" | "received_quantity">): number =>
  t.status === "delivered" && t.received_quantity != null ? Number(t.received_quantity) : Number(t.quantity)
