package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Human names for the carrier ids the backend stores on a shipment row
 *  (web: partner-ui `lib/carrier-label.ts`). */
private val CARRIER_LABELS = mapOf(
    "shiprocket" to "Shiprocket",
    "delhivery" to "Delhivery",
    "dtdc" to "DTDC",
    "india_post" to "India Post",
)

/** "dtdc" → "DTDC", "india_post" → "India Post"; an unknown id is
 *  title-cased ("blue_dart" → "Blue Dart") so a new backend carrier never
 *  shows as a raw snake_case id. Blank → "". */
fun carrierLabel(id: String?): String {
    val key = id.orEmpty().trim().lowercase()
    if (key.isEmpty()) return ""
    CARRIER_LABELS[key]?.let { return it }
    return key.split(Regex("[_\\s-]+"))
        .filter { it.isNotEmpty() }
        .joinToString(" ") { it.replaceFirstChar { c -> c.uppercase() } }
}

/** An inventory shipment waiting for our team to book it (no AWB, no label yet). */
fun isBookingPendingStatus(status: String?): Boolean =
    status.orEmpty().trim().lowercase() == "booking_pending"

/** Shown under a booked India Post shipment: India Post does not collect. */
const val INDIA_POST_DROP_OFF_HINT =
    "Print the label and drop the parcel at your post office. India Post doesn't pick up."

/** Shown on the create-shipment sheet when India Post is selected. */
const val INDIA_POST_CREATE_HELPER =
    "We book India Post for you (Speed Post). You'll drop the parcel at your post office once the label is ready."

/** The note under a "Booking requested" row, chosen by the backend's
 *  `booking_stage`: "booking" (our bot is booking it now), "awaiting_label"
 *  (booked; the team is fetching the label), else "requested" — the team books
 *  it by hand. Missing/unknown (older servers) reads as "requested".
 *  Web: partner-ui `bookingPendingNoteKey` in `lib/carrier-label.ts`. */
fun bookingPendingNote(stage: String?, carrierName: String): String =
    when (stage.orEmpty().trim().lowercase()) {
        "booking" -> "Booking with India Post. This takes about a minute."
        "awaiting_label" -> "Booked with India Post. The AWB and label will appear here soon."
        else -> "We're booking this with $carrierName. The AWB and label will appear here."
    }

/** The confirmation after a manual booking request, by the response's `booking_stage`. */
fun bookingRequestedMessage(stage: String?): String =
    if (stage.orEmpty().trim().lowercase() == "booking") {
        "Booking with India Post — the AWB and label will appear here"
    } else {
        "Booking requested — we'll add the AWB here"
    }

/** A booked India Post parcel: AWB in hand, not waiting, not cancelled. */
fun isBookedIndiaPost(carrier: String?, status: String?, awb: String?): Boolean {
    if (carrier.orEmpty().trim().lowercase() != "india_post") return false
    val s = status.orEmpty().trim().lowercase()
    if (s == "booking_pending" || s == "cancelled") return false
    return !awb.isNullOrBlank()
}

/** A nested string in a raw metadata blob, or null for any other shape. */
internal fun metadataString(root: JsonElement?, vararg path: String): String? {
    var node: JsonElement? = root
    for (key in path) node = (node as? JsonObject)?.get(key)
    return (node as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
}

/** One carrier the shipment route books with
 *  (GET /partners/inventory-orders/:id/shipment-carriers). */
@Serializable
data class ShipmentCarrierOption(
    val id: String,
    val label: String? = null,
    /** "api" (booked on the spot) or "manual" (our team books it — India Post). */
    val booking: String? = null,
    /** Offers live courier quotes ("Get rates"). */
    val rates: Boolean = false,
    /** Can book a courier pickup with the shipment. */
    val pickup: Boolean = false,
) {
    val isManual: Boolean get() = booking.equals("manual", ignoreCase = true)
    val displayLabel: String get() = label?.takeIf { it.isNotBlank() } ?: carrierLabel(id)
}

/** A booking on the order that is not cancelled and not yet picked up. While
 *  one exists the partner cannot book another (the server answers 409). */
@Serializable
data class OpenBooking(
    val id: String,
    val carrier: String? = null,
    val awb: String? = null,
    val status: String? = null,
)

/** The sentence shown when a second booking is blocked (the server sends its
 *  own; this is the fallback for an older server or a missing message). */
fun openBookingMessage(open: OpenBooking): String {
    val name = carrierLabel(open.carrier).ifEmpty { "courier" }
    val ref = open.awb?.takeIf { it.isNotBlank() }?.let { " (AWB $it)" } ?: ""
    return "This order already has an open $name booking$ref. Cancel it before booking another shipment."
}

@Serializable
data class ShipmentCarriersResponse(
    val carriers: List<ShipmentCarrierOption> = emptyList(),
    @SerialName("open_booking") val openBooking: OpenBooking? = null,
    @SerialName("open_booking_message") val openBookingMessage: String? = null,
)

/** Used while the list loads, or if it fails — the two carriers the sheet
 *  offered before the list came from the server. */
val FALLBACK_SHIPMENT_CARRIERS = listOf(
    ShipmentCarrierOption("shiprocket", "Shiprocket", "api", rates = true, pickup = true),
    ShipmentCarrierOption("delhivery", "Delhivery", "api", rates = false, pickup = true),
)
