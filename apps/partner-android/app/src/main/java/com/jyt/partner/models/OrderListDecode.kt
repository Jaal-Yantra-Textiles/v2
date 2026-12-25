package com.jyt.partner.models

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull

/** What a row the app cannot read shows instead of breaking the whole list. */
const val UNREADABLE_ORDER_TITLE = "This order can't be shown in the app yet"

/**
 * Decodes GET /partners/orders one row at a time.
 *
 * Decoding the whole page in one go meant a single row the app could not read
 * (a field shape newer than this build) failed the entire Orders list with
 * "The server sent an unexpected response" (25 Dec 2026, the All filter). Now
 * such a row becomes a placeholder carrying its id, kind and link, so the
 * other rows still show and paging (`offset = rows shown`) stays aligned.
 *
 * Returns null when the body is not an orders page at all, so the caller can
 * keep reporting that as an invalid response.
 */
fun decodeOrderList(
    json: Json,
    raw: String,
    onBadRow: (index: Int, reason: String) -> Unit = { _, _ -> },
): PartnerOrderListResponse? {
    val root = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonObject ?: return null
    val rows = root["orders"] as? JsonArray ?: return null

    val orders = rows.mapIndexed { index, element ->
        try {
            json.decodeFromJsonElement(PartnerOrder.serializer(), element)
        } catch (e: kotlinx.serialization.SerializationException) {
            onBadRow(index, e.message?.take(160) ?: "SerializationException")
            placeholder(element, index)
        } catch (e: IllegalArgumentException) {
            onBadRow(index, e.message?.take(160) ?: "IllegalArgumentException")
            placeholder(element, index)
        }
    }

    fun int(key: String, default: Int): Int =
        (root[key] as? JsonPrimitive)?.let { it.intOrNull ?: it.doubleOrNull?.toInt() } ?: default

    return PartnerOrderListResponse(
        orders = orders,
        count = int("count", orders.size),
        offset = int("offset", 0),
        limit = int("limit", orders.size),
    )
}

private fun placeholder(element: kotlinx.serialization.json.JsonElement, index: Int): PartnerOrder {
    val obj = element as? JsonObject
    fun str(key: String): String? =
        (obj?.get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content
    return PartnerOrder(
        id = str("id") ?: "unreadable-$index",
        orderKind = str("order_kind"),
        link = str("link"),
        createdAt = str("created_at"),
        title = UNREADABLE_ORDER_TITLE,
    )
}
