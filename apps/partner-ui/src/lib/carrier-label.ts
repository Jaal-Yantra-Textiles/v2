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
 * Where a waiting India Post request stands, as the backend tells the partner
 * (`shipments[].booking_stage`). Only these three values exist; anything else
 * (an older backend sends nothing) reads as "requested" — the team books it.
 */
export type PartnerBookingStage = "booking" | "awaiting_label" | "requested"

export const normalizeBookingStage = (stage: unknown): PartnerBookingStage => {
  const s = String(stage || "").toLowerCase()
  return s === "booking" || s === "awaiting_label" ? s : "requested"
}

export type BookingPendingNoteKey =
  | "partner.workOrders.bookingStageBookingNote"
  | "partner.workOrders.bookingStageAwaitingLabelNote"
  | "partner.workOrders.bookingPendingNote"

/** i18n key for the note under a "Booking requested" row, by booking stage. */
export const bookingPendingNoteKey = (stage: unknown): BookingPendingNoteKey => {
  switch (normalizeBookingStage(stage)) {
    case "booking":
      return "partner.workOrders.bookingStageBookingNote"
    case "awaiting_label":
      return "partner.workOrders.bookingStageAwaitingLabelNote"
    default:
      return "partner.workOrders.bookingPendingNote"
  }
}

/**
 * A booked India Post parcel (AWB in hand, not cancelled). India Post does
 * not collect, so the partner is told to drop it at a post office.
 */
export const isBookedIndiaPost = (
  shipment?: { carrier?: unknown; status?: unknown; awb?: unknown; tracking_number?: unknown } | null
): boolean => {
  if (String(shipment?.carrier || "").toLowerCase() !== "india_post") return false
  const status = String(shipment?.status || "").toLowerCase()
  if (status === "booking_pending" || status === "cancelled") return false
  return !!(shipment?.awb || shipment?.tracking_number)
}
