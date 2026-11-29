package com.jyt.partner.models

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

@Serializable
data class ShipmentCarriersResponse(val carriers: List<ShipmentCarrierOption> = emptyList())

/** Used while the list loads, or if it fails — the two carriers the sheet
 *  offered before the list came from the server. */
val FALLBACK_SHIPMENT_CARRIERS = listOf(
    ShipmentCarrierOption("shiprocket", "Shiprocket", "api", rates = true, pickup = true),
    ShipmentCarrierOption("delhivery", "Delhivery", "api", rates = false, pickup = true),
)
