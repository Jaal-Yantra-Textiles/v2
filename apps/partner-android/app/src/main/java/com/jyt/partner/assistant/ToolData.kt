package com.jyt.partner.assistant

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * What a tool's `data` looks like on a phone — the partner web ToolData
 * (routes/assistant/components/tool-data.tsx) rules, laid out as cards
 * instead of a table: a list of records → up to 12 rows with the preferred
 * columns; one record → its plain fields as label/value lines.
 */
object ToolData {

    data class Field(val label: String, val value: String, val isStatus: Boolean = false)

    sealed interface View {
        data class Rows(val rows: List<List<Field>>, val total: Int, val shown: Int) : View
        data class Fields(val fields: List<Field>, val nested: List<String>) : View
    }

    private val PREFERRED = listOf(
        "display_id", "title", "name", "handle", "email", "status", "partner_status",
        "fulfillment_status", "payment_status", "quantity", "sku", "total", "total_price",
        "line_total", "amount", "currency_code", "supplier_name", "stock_location",
        "order_lines_count", "line_items_count", "payments_count", "shipments_count",
        "is_sample", "expected_delivery_date", "order_date", "created_at", "updated_at",
    )
    private val HIDDEN = setOf("id", "metadata", "raw_amount", "raw_total")
    private val STATUS = setOf("status", "fulfillment_status", "payment_status", "state")
    private val DATE = Regex("(_at|_date)$")
    private const val MAX_ROWS = 12
    private const val MAX_COLUMNS = 4

    fun summarize(data: JsonElement?): View? {
        if (data == null || data is JsonNull) return null
        findRows(data)?.let { (rows, count) ->
            val columns = pickColumns(rows)
            if (rows.isNotEmpty() && columns.isNotEmpty()) {
                val shown = rows.take(MAX_ROWS)
                return View.Rows(
                    rows = shown.map { r -> columns.map { c -> field(c, r[c]) } },
                    total = count ?: rows.size,
                    shown = shown.size,
                )
            }
        }
        val obj = data as? JsonObject ?: return null
        val scalars = obj.filter { (k, v) -> k !in HIDDEN && v !is JsonObject && v !is JsonArray }
        val nested = obj.filter { (k, v) -> k !in HIDDEN && (v is JsonObject || v is JsonArray) }
        if (scalars.isEmpty() && nested.isEmpty()) return null
        return View.Fields(
            fields = scalars.entries.take(16).map { (k, v) -> field(k, v) },
            nested = nested.map { (k, v) ->
                val n = (v as? JsonArray)?.size
                if (n != null) "${label(k)}: ${if (n == 1) "1 item" else "$n items"}" else label(k)
            },
        )
    }

    private fun findRows(data: JsonElement): Pair<List<JsonObject>, Int?>? {
        if (data is JsonArray) {
            return if (data.all { it is JsonObject }) data.map { it as JsonObject } to null else null
        }
        val obj = data as? JsonObject ?: return null
        val count = (obj["count"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.toInt()
        for (v in obj.values) {
            if (v is JsonArray && v.isNotEmpty() && v.all { it is JsonObject }) {
                return v.map { it as JsonObject } to count
            }
        }
        return null
    }

    private fun pickColumns(rows: List<JsonObject>): List<String> {
        val present = LinkedHashSet<String>()
        for (r in rows) for ((k, v) in r) {
            if (k in HIDDEN || v is JsonObject || v is JsonArray) continue
            present += k
        }
        val ordered = PREFERRED.filter { it in present }.toMutableList()
        if (ordered.size >= 3) return ordered.take(MAX_COLUMNS)
        for (k in present) {
            if (k !in ordered) ordered += k
            if (ordered.size >= MAX_COLUMNS) break
        }
        return ordered
    }

    fun label(key: String): String =
        key.replace('_', ' ').replace(Regex("\\bid\\b", RegexOption.IGNORE_CASE), "ID")
            .replaceFirstChar { it.uppercase() }

    private fun field(key: String, value: JsonElement?): Field =
        Field(label(key), format(key, value), isStatus = key in STATUS)

    fun format(key: String, value: JsonElement?): String {
        val p = value as? JsonPrimitive ?: return "—"
        if (p is JsonNull) return "—"
        if (!p.isString) {
            p.content.toBooleanStrictOrNull()?.let { return if (it) "Yes" else "No" }
            p.doubleOrNull?.let { return NumberFormat.getNumberInstance().format(it) }
            return p.content
        }
        val s = p.content
        if (s.isEmpty()) return "—"
        if (key in STATUS) return s.replace('_', ' ').replaceFirstChar { it.uppercase() }
        if (DATE.containsMatchIn(key)) parseDate(s)?.let { return it }
        return if (s.length > 48) "${s.take(45)}…" else s
    }

    private fun parseDate(s: String): String? {
        val patterns = listOf("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", "yyyy-MM-dd'T'HH:mm:ssXXX", "yyyy-MM-dd")
        for (pattern in patterns) {
            val parsed = runCatching {
                SimpleDateFormat(pattern, Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(s)
            }.getOrNull() ?: continue
            return SimpleDateFormat("d MMM yyyy", Locale.getDefault()).format(parsed)
        }
        return null
    }
}
