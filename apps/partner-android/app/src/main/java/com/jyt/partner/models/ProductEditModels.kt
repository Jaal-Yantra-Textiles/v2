package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put
import java.util.Locale

// Open an existing product and edit it: title, description, status, photos,
// and per variant price(s), SKU, managed inventory, backorder and the stock at
// the partner's own warehouse.
//
// 🔴 A variant price save REPLACES every price on the variant (Medusa's
// price-set upsert drops what is not sent). So the app never sends a partial
// set: it re-reads the variant just before saving and sends EVERY price back,
// changing only the amounts the partner edited (`VariantPriceSave`).
//
// Every decoded field is optional: the shipped apps decode every row, and an
// older or newer backend must never make a product fail to open.
//
// PURE rules + wire shapes. The iOS twin is ProductEditModels.swift.

/** GET /partners/stores/{id}/products/{productId} */
@Serializable
data class ProductDetailResponse(val product: ProductDetail)

/** GET /partners/stores/{id}/products/{productId}/variants/{variantId} */
@Serializable
data class VariantDetailResponse(val variant: ProductVariantDetail)

@Serializable
data class ProductDetail(
    val id: String,
    val title: String? = null,
    val subtitle: String? = null,
    val description: String? = null,
    /** draft | proposed | published | rejected */
    val status: String? = null,
    val thumbnail: String? = null,
    val handle: String? = null,
    val images: List<Image>? = null,
    val options: List<Option>? = null,
    val variants: List<ProductVariantDetail>? = null,
    val collection: Named? = null,
    val type: Named? = null,
    val tags: List<Named>? = null,
    /** Read for drop-ship: `supplier_partner_id` names who the product was added for. */
    val metadata: JsonObject? = null,
) {
    @Serializable
    data class Image(val id: String? = null, val url: String)

    @Serializable
    data class Option(val id: String? = null, val title: String? = null, val values: List<Value>? = null) {
        @Serializable
        data class Value(val id: String? = null, val value: String? = null)
    }

    @Serializable
    data class Named(val id: String? = null, val title: String? = null, val value: String? = null)

    /** The thumbnail first, then every image, without repeats. */
    val photoUrls: List<String>
        get() = (listOfNotNull(thumbnail) + images.orEmpty().map { it.url })
            .filter { it.isNotEmpty() }
            .distinct()
}

@Serializable
data class ProductVariantDetail(
    val id: String,
    val title: String? = null,
    val sku: String? = null,
    @SerialName("manage_inventory") val manageInventory: Boolean? = null,
    @SerialName("allow_backorder") val allowBackorder: Boolean? = null,
    /** Aggregated at the store's warehouse by the route; may be absent. */
    @SerialName("inventory_quantity") val inventoryQuantity: FlexibleDouble? = null,
    val prices: List<VariantPrice>? = null,
    val options: List<OptionValue>? = null,
    @SerialName("inventory_items") val inventoryItems: List<InventoryLink>? = null,
) {
    @Serializable
    data class OptionValue(
        val value: String? = null,
        @SerialName("option_id") val optionId: String? = null,
        val option: Option? = null,
    ) {
        @Serializable
        data class Option(val title: String? = null)
    }

    @Serializable
    data class InventoryLink(
        @SerialName("inventory_item_id") val inventoryItemId: String? = null,
        @SerialName("required_quantity") val requiredQuantity: FlexibleDouble? = null,
        val inventory: Item? = null,
    ) {
        @Serializable
        data class Item(val id: String? = null, val title: String? = null, val sku: String? = null)
    }

    /** "Size: M · Colour: Red"; empty when the only option is the default one. */
    val optionLine: String
        get() = options.orEmpty().mapNotNull { ov ->
            val value = ov.value ?: return@mapNotNull null
            if (value == AddProductForm.DEFAULT_VALUE) return@mapNotNull null
            val title = ov.option?.title
            if (!title.isNullOrEmpty()) "$title: $value" else value
        }.joinToString(" · ")
}

/** Price rules read for saving back: a text map, or null when they can't be
 *  read in full (then the variant is not saved from the app). Medusa stores
 *  rule values as text; a number or true/false is turned into its text. */
internal fun readRules(raw: JsonElement?): Pair<Map<String, String>?, Boolean> {
    if (raw == null || raw is JsonNull) return null to false
    val obj = raw as? JsonObject ?: return null to true
    val out = LinkedHashMap<String, String>()
    for ((k, v) in obj) {
        val p = v as? JsonPrimitive ?: return null to true
        if (p is JsonNull) return null to true
        out[k] = when {
            p.isString -> p.content
            p.booleanOrNull != null -> p.booleanOrNull.toString()
            p.doubleOrNull != null -> HowItWillSell.plain(p.doubleOrNull!!)
            else -> return null to true
        }
    }
    return out to false
}

/** One price as the partner routes return it (`remapVariantResponse`). */
@Serializable
data class VariantPrice(
    val id: String? = null,
    @SerialName("amount") val amountValue: FlexibleDouble? = null,
    @SerialName("currency_code") val currencyCode: String,
    /** e.g. `{ "region_id": "reg_…" }` for a region price; empty for a plain one. */
    @SerialName("rules") val rulesRaw: JsonElement? = null,
    @SerialName("min_quantity") val minQuantity: FlexibleDouble? = null,
    @SerialName("max_quantity") val maxQuantity: FlexibleDouble? = null,
    /** Set when the price was auto-converted from the store currency (FX). */
    @SerialName("fx_price_meta") val fxPriceMeta: JsonElement? = null,
) {
    /** 0.0 only for display; a price without an amount is never saved back
     *  (see [rulesUnreadable]): a made-up 0 would overwrite a real price. */
    val amount: Double get() = amountValue?.value ?: 0.0

    val rules: Map<String, String>? get() = readRules(rulesRaw).first

    /** The app can't send this price back faithfully: its rules hold a nested
     *  value, or it has no amount. Saving the variant is then refused. */
    val rulesUnreadable: Boolean get() = readRules(rulesRaw).second || amountValue?.value == null

    val hasFxMeta: Boolean get() = fxPriceMeta != null && fxPriceMeta !is JsonNull

    /** A plain price: one currency, no region rule, no quantity tier. Only
     *  these are edited in the app; the rest go back exactly as read. */
    val isPlain: Boolean
        get() = !rulesUnreadable && rules.isNullOrEmpty() && minQuantity?.value == null && maxQuantity?.value == null

    companion object {
        /** For tests and fixtures. */
        fun of(
            id: String?,
            amount: Double,
            currencyCode: String,
            rules: Map<String, String>? = null,
            hasFxMeta: Boolean = false,
            minQuantity: Double? = null,
        ) = VariantPrice(
            id = id,
            amountValue = FlexibleDouble(amount),
            currencyCode = currencyCode,
            rulesRaw = rules?.let { r -> JsonObject(r.mapValues { JsonPrimitive(it.value) }) },
            minQuantity = minQuantity?.let { FlexibleDouble(it) },
            fxPriceMeta = if (hasFxMeta) JsonObject(mapOf("rate" to JsonPrimitive(1))) else null,
        )
    }
}

/** A price as sent back on save. `id` keeps the row; `rules` keep a region
 *  price a region price. */
data class VariantPriceInput(
    val id: String? = null,
    val currencyCode: String,
    val amount: Double,
    val rules: Map<String, String>? = null,
    val minQuantity: Double? = null,
    val maxQuantity: Double? = null,
) {
    fun toJson(): JsonObject = buildJsonObject {
        id?.let { put("id", it) }
        put("currency_code", currencyCode)
        put("amount", amount)
        rules?.let { r -> put("rules", JsonObject(r.mapValues { JsonPrimitive(it.value) })) }
        minQuantity?.let { put("min_quantity", it) }
        maxQuantity?.let { put("max_quantity", it) }
    }
}

object VariantPriceSave {
    const val CANT_SAVE = "This variant has a price the app can't read in full. Change its prices on the web portal."

    /** False when any price can't be sent back faithfully: then nothing is sent. */
    fun canSave(fresh: List<VariantPrice>): Boolean = fresh.none { it.rulesUnreadable }

    /**
     * Every price on the variant, as read FRESH just before saving, with the
     * partner's edits (currency code → new amount) applied to the plain
     * price of that currency. Nothing read is ever left out; a currency the
     * variant had no plain price in is added.
     */
    fun prices(fresh: List<VariantPrice>, edits: Map<String, Double>): List<VariantPriceInput> {
        val used = mutableSetOf<String>()
        val out = fresh.map { p ->
            val code = p.currencyCode.lowercase(Locale.ROOT)
            var amount = p.amount
            val edit = edits[code]
            if (p.isPlain && code !in used && edit != null) {
                amount = edit
                used += code
            }
            VariantPriceInput(
                id = p.id,
                currencyCode = p.currencyCode,
                amount = amount,
                rules = p.rules?.takeIf { it.isNotEmpty() },
                minQuantity = p.minQuantity?.value,
                maxQuantity = p.maxQuantity?.value,
            )
        }.toMutableList()
        for (code in edits.keys.sorted()) {
            if (code in used) continue
            out += VariantPriceInput(currencyCode = code, amount = edits.getValue(code))
        }
        return out
    }

    /** The variant GET carries no `fx_price_meta`; only the product GET does.
     *  Mark a fresh price as auto-converted when the price with the same id is
     *  auto-converted in the product read, so [fxToDetach] can see it. */
    fun withFxMarkers(fresh: List<VariantPrice>, fromProduct: List<VariantPrice>): List<VariantPrice> {
        val marked = fromProduct.filter { it.hasFxMeta && it.id != null }.associateBy { it.id }
        return fresh.map { p -> if (p.hasFxMeta) p else marked[p.id]?.let { p.copy(fxPriceMeta = it.fxPriceMeta) } ?: p }
    }

    /** Auto-converted prices the partner just changed by hand: their FX marker
     *  is removed so the daily re-rate leaves them alone (as partner web does). */
    fun fxToDetach(fresh: List<VariantPrice>, edits: Map<String, Double>): List<String> {
        val used = mutableSetOf<String>()
        val out = mutableListOf<String>()
        for (p in fresh) {
            val code = p.currencyCode.lowercase(Locale.ROOT)
            val edit = edits[code]
            if (!p.isPlain || code in used || edit == null) continue
            used += code
            if (p.hasFxMeta && p.id != null && edit != p.amount) out += p.id
        }
        return out
    }

    /** The plain prices to show as editable rows, store currency first. */
    fun editableRows(prices: List<VariantPrice>, storeCurrency: String?): List<VariantPrice> {
        val seen = mutableSetOf<String>()
        val plain = prices.filter { it.isPlain && seen.add(it.currencyCode.lowercase(Locale.ROOT)) }
        val store = storeCurrency?.lowercase(Locale.ROOT)
        return plain.sortedWith(
            compareBy<VariantPrice>({ it.currencyCode.lowercase(Locale.ROOT) != store }, { it.currencyCode })
        )
    }
}

/** POST /partners/stores/{id}/products/{productId}/variants/{variantId} */
data class VariantUpdateBody(
    val title: String? = null,
    /** Null clears it: sent as an explicit null. */
    val sku: String?,
    val manageInventory: Boolean,
    val allowBackorder: Boolean,
    val prices: List<VariantPriceInput>,
) {
    /** Built by hand: the API's Json drops nulls, and a cleared SKU must reach
     *  the server as `"sku": null`. */
    fun toJson(): JsonObject = buildJsonObject {
        title?.let { put("title", it) }
        put("sku", sku?.let { JsonPrimitive(it) } ?: JsonNull)
        put("manage_inventory", manageInventory)
        put("allow_backorder", allowBackorder)
        put("prices", buildJsonArray { prices.forEach { add(it.toJson()) } })
    }
}

/** What the stock box of a variant can do. */
sealed class VariantStockTarget {
    /** Stock not tracked: always sellable, nothing to count. */
    data object NotTracked : VariantStockTarget()
    /** Tracked, one stock item of its own: its level is edited here. */
    data class Item(val inventoryItemId: String) : VariantStockTarget()
    /** Made from other stock items (a kit): edited where those items live. */
    data object Kit : VariantStockTarget()
    /** Tracked but no stock item linked yet. */
    data object NoItem : VariantStockTarget()

    companion object {
        fun of(v: ProductVariantDetail): VariantStockTarget {
            if (v.manageInventory != true) return NotTracked
            val links = v.inventoryItems.orEmpty().filter { (it.inventoryItemId ?: it.inventory?.id) != null }
            if (links.isEmpty()) return NoItem
            if (links.size == 1) {
                val link = links.first()
                val qty = link.requiredQuantity?.value ?: 1.0
                val id = link.inventoryItemId ?: link.inventory?.id
                if (qty == 1.0 && id != null) return Item(id)
            }
            return Kit
        }
    }
}

/** GET /partners/inventory-items/{id}/levels — only the partner's own location. */
@Serializable
data class InventoryLevelsResponse(
    @SerialName("inventory_levels") val inventoryLevels: List<Level>? = null,
) {
    @Serializable
    data class Level(
        val id: String? = null,
        @SerialName("location_id") val locationId: String,
        @SerialName("stocked_quantity") val stockedQuantity: FlexibleDouble? = null,
        @SerialName("reserved_quantity") val reservedQuantity: FlexibleDouble? = null,
        @SerialName("available_quantity") val availableQuantity: FlexibleDouble? = null,
    )
}

/** POST /partners/stores/{id}/products/{productId} */
@Serializable
data class ProductUpdateBody(
    val title: String,
    val description: String,
    val subtitle: String? = null,
    val status: String? = null,
    val thumbnail: String? = null,
    /** Only sent when photos changed: existing ones keep their id. */
    val images: List<Image>? = null,
) {
    @Serializable
    data class Image(val id: String? = null, val url: String)
}

object ProductEditRules {
    /** The partner flips only between Draft and Live. A product waiting for
     *  review (or not approved) keeps its status: changing it here would skip
     *  JYT's review. */
    fun statusChoices(status: String?): List<String> = when (status) {
        "draft", "published" -> listOf("draft", "published")
        else -> emptyList()
    }

    fun statusLabel(status: String): String = when (status) {
        "published" -> "Live"
        "draft" -> "Draft"
        "proposed" -> "Waiting for review"
        "rejected" -> "Not approved"
        else -> status
    }

    sealed class StockParse {
        data class Ok(val value: Int?) : StockParse()
        data class Bad(val message: String) : StockParse()
    }

    const val STOCK_NOT_WHOLE = "Stock must be a whole number, for example 10."
    const val STOCK_NEGATIVE = "Stock can't be below zero."

    /** "", "12" → null / 12; junk and negatives are a message. */
    fun parseStock(raw: String): StockParse {
        val t = raw.trim()
        if (t.isEmpty()) return StockParse.Ok(null)
        val n = t.toIntOrNull() ?: return StockParse.Bad(STOCK_NOT_WHOLE)
        if (n < 0) return StockParse.Bad(STOCK_NEGATIVE)
        return StockParse.Ok(n)
    }

    /** Check the product fields before saving. */
    fun productProblem(title: String): String? =
        if (title.isBlank()) "Give the product a name." else null

    sealed class PriceEdits {
        data class Ok(val edits: Map<String, Double>) : PriceEdits()
        data class Bad(val message: String) : PriceEdits()
    }

    /** Parse each edited price box; a blank box leaves that price as it is. */
    fun priceEdits(boxes: Map<String, String>): PriceEdits {
        val out = mutableMapOf<String, Double>()
        for (code in boxes.keys.sorted()) {
            val t = boxes.getValue(code).trim()
            if (t.isEmpty()) continue
            val upper = code.uppercase(Locale.ROOT)
            val amount = AddProductForm.parsePrice(t)
                ?: return PriceEdits.Bad("Enter the $upper price as a number, for example 2500.")
            if (amount <= 0.0) return PriceEdits.Bad("The $upper price must be more than zero.")
            out[code.lowercase(Locale.ROOT)] = amount
        }
        return PriceEdits.Ok(out)
    }

    /** The photo list to save: existing photos keep their id, new ones are
     *  added, and the first is the thumbnail. */
    fun images(
        existing: List<ProductDetail.Image>,
        keptUrls: List<String>,
        newUrls: List<String>,
    ): List<ProductUpdateBody.Image> {
        val byUrl = existing.groupBy { it.url }.mapValues { it.value.first().id }
        return keptUrls.map { ProductUpdateBody.Image(byUrl[it], it) } + newUrls.map { ProductUpdateBody.Image(null, it) }
    }
}

/** The batch create body for a level at the partner's own location (the
 *  server fills the location). */
fun createLevelBody(stocked: Int): JsonObject = buildJsonObject {
    put("create", JsonArray(listOf(buildJsonObject { put("stocked_quantity", stocked) })))
}
