/**
 * Human names for the carrier ids the backend stores on a shipment row.
 * Unknown ids fall back to a title-cased version of the id ("blue_dart" →
 * "Blue Dart") so a new backend carrier never renders as a raw snake_case id.
 */
const CARRIER_LABELS: Record<string, string> = {
  shiprocket: "Shiprocket",
  delhivery: "Delhivery",
  dtdc: "DTDC",
  india_post: "India Post",
}

export const carrierLabel = (id?: string | null): string => {
  const key = String(id || "").trim().toLowerCase()
  if (!key) return ""
  if (CARRIER_LABELS[key]) return CARRIER_LABELS[key]
  return key
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
}

/** Inventory shipment waiting for our team to book it (no AWB, no label yet). */
export const isBookingPending = (shipment?: { status?: unknown } | null): boolean =>
  String(shipment?.status || "").toLowerCase() === "booking_pending"

/**
 * A parcel JYT still has to finish with India Post (`booking_stage` from the
 * server). It must never read as booked. Anything else waiting is a request the
 * team books by hand.
 */
export const isWaitingForJyt = (shipment?: { status?: unknown; booking_stage?: unknown } | null): boolean =>
  isBookingPending(shipment) && String(shipment?.booking_stage || "").toLowerCase() === "waiting_confirm"

/**
 * A booked India Post parcel (AWB in hand, not cancelled). The
 * partner is told to print, pack and hand it over.
 */
export const isBookedIndiaPost = (
  shipment?: { carrier?: unknown; status?: unknown; awb?: unknown; tracking_number?: unknown } | null
): boolean => {
  if (String(shipment?.carrier || "").toLowerCase() !== "india_post") return false
  const status = String(shipment?.status || "").toLowerCase()
  if (status === "booking_pending" || status === "cancelled") return false
  return !!(shipment?.awb || shipment?.tracking_number)
}
