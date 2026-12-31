import { carrierLabel } from "./carrier-label"

/**
 * The couriers a run's goods can be booked on from "Send onwards"
 * (`POST /partners/production-runs/:id/transfers`), in the order offered.
 * Same list as the partner apps (Android `SendOnwards.CARRIERS`, iOS
 * `RunSendOnwardsCarriers.ids`).
 */
export const RUN_TRANSFER_CARRIER_IDS = ["dtdc", "delhivery", "shiprocket"] as const

/** India Post joins the list only where JYT can book it (`india_post` on the transfers read). */
export const runTransferCarriers = (indiaPost: boolean) =>
  [...RUN_TRANSFER_CARRIER_IDS, ...(indiaPost ? ["india_post"] : [])].map((id) => ({
    value: id,
    label: carrierLabel(id),
  }))

/**
 * DTDC books on the weight entered (the server would otherwise assume a
 * default), so a DTDC booking needs one. Recording without a courier and the
 * other couriers keep it optional.
 */
export const runTransferNeedsWeight = (carrier?: string | null): boolean =>
  carrier === "dtdc"

/** The parcel is ready for `carrier`: a weight above 0 when it needs one. */
export const runTransferParcelReady = (
  carrier: string | null | undefined,
  weightGrams: number | null | undefined
): boolean =>
  !runTransferNeedsWeight(carrier) || (weightGrams != null && weightGrams > 0)
