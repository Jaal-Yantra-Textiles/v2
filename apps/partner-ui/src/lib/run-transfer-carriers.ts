import { carrierLabel } from "./carrier-label"

/**
 * The couriers a run's goods can be booked on from "Send onwards"
 * (`POST /partners/production-runs/:id/transfers`), in the order offered.
 * Same list as the partner apps (Android `SendOnwards.CARRIERS`, iOS
 * `RunSendOnwardsCarriers.ids`).
 */
export const RUN_TRANSFER_CARRIER_IDS = ["dtdc", "delhivery", "shiprocket"] as const

export const RUN_TRANSFER_CARRIERS = RUN_TRANSFER_CARRIER_IDS.map((id) => ({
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
