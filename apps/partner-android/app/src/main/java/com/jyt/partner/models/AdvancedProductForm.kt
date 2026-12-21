package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.Locale
import java.util.UUID

// Advanced "Add a product": the same steps as partner web's create form
// (#2992) — Details → Organize → Options → Variants → (Inventory kits) →
// How it will sell — beside the quick "Add a product" form, which stays.
//
// PURE: the draft, the variant grid, shared-option linking and the create
// payload. The iOS twin is AdvancedProductForm.swift.

// ── Wire shapes the steps read ──────────────────────────────────────────

/** GET /partners/option-palettes — the shared (not exclusive) options. */
@Serializable
data class OptionPalettesResponse(val palettes: List<Palette>? = null) {
    @Serializable
    data class Palette(val id: String, val title: String, val values: List<Value>? = null) {
        @Serializable
        data class Value(val id: String, val value: String, val hex: String? = null, val custom: Boolean? = null)
    }
}

/** GET /partners/shipping-profiles. Only the top-level preview is read; it
 *  is new with #2992 and absent on an older backend (then the box hides). */
@Serializable
data class ShippingProfilesPreviewResponse(
    @SerialName("new_product_shipping_profile") val newProductShippingProfile: Preview? = null,
) {
    @Serializable
    data class Preview(
        val id: String? = null,
        val name: String? = null,
        /** "partner" | "house" */
        val side: String? = null,
        val visible: Boolean? = null,
    )
}

/** One pickable row for Organize: a type, collection, category or tag. */
data class OrganizeChoice(val id: String, val label: String)

@Serializable
data class ProductTypesResponse(@SerialName("product_types") val productTypes: List<Row>? = null) {
    @Serializable
    data class Row(val id: String, val value: String? = null)
    val choices get() = productTypes.orEmpty().map { OrganizeChoice(it.id, it.value ?: it.id) }
}

@Serializable
data class ProductCollectionsResponse(val collections: List<Row>? = null) {
    @Serializable
    data class Row(val id: String, val title: String? = null)
    val choices get() = collections.orEmpty().map { OrganizeChoice(it.id, it.title ?: it.id) }
}

@Serializable
data class ProductCategoriesResponse(@SerialName("product_categories") val productCategories: List<Row>? = null) {
    @Serializable
    data class Row(val id: String, val name: String? = null)
    val choices get() = productCategories.orEmpty().map { OrganizeChoice(it.id, it.name ?: it.id) }
}

@Serializable
data class ProductTagsResponse(@SerialName("product_tags") val productTags: List<Row>? = null) {
    @Serializable
    data class Row(val id: String, val value: String? = null)
    val choices get() = productTags.orEmpty().map { OrganizeChoice(it.id, it.value ?: it.id) }
}

/** GET /partners/inventory-items?include_products=true — kit pickers. */
@Serializable
data class PartnerInventoryItemsResponse(
    @SerialName("inventory_items") val inventoryItems: List<Item>? = null,
) {
    @Serializable
    data class Item(
        val id: String,
        val title: String? = null,
        val sku: String? = null,
        @SerialName("stocked_quantity") val stockedQuantity: FlexibleDouble? = null,
        @SerialName("reserved_quantity") val reservedQuantity: FlexibleDouble? = null,
    ) {
        val label: String get() = title ?: sku ?: id
    }

    /** Held minus reserved, by id: the kit "you can sell N" line. */
    val itemStock: Map<String, ItemStock>
        get() = inventoryItems.orEmpty().associate {
            it.id to ItemStock(it.label, (it.stockedQuantity?.value ?: 0.0) - (it.reservedQuantity?.value ?: 0.0))
        }
}

// ── The draft ───────────────────────────────────────────────────────────

data class OptionDraft(
    val title: String,
    val values: List<String>,
    /** Set when added with "Use" from the shared options. */
    val sharedId: String? = null,
    val id: String = UUID.randomUUID().toString(),
)

data class KitRowDraft(
    val itemId: String? = null,
    val quantity: String = "",
    val id: String = UUID.randomUUID().toString(),
)

data class VariantDraft(
    /** The option values, in option order: what identifies the row. */
    val key: List<String>,
    val title: String,
    val options: Map<String, String>,
    val shouldCreate: Boolean = true,
    val sku: String = "",
    /** In the store's currency, as typed. */
    val price: String = "",
    val manageInventory: Boolean = false,
    val allowBackorder: Boolean = false,
    val inventoryKit: Boolean = false,
    val kit: List<KitRowDraft> = emptyList(),
    /** App only: starting stock, written to the partner's warehouse after save. */
    val stock: String = "",
) {
    val id: String get() = key.joinToString("\u001F")
}

data class AdvancedProductDraft(
    val title: String = "",
    val subtitle: String = "",
    val description: String = "",
    val typeId: String? = null,
    val collectionId: String? = null,
    val categoryIds: List<String> = emptyList(),
    val tagIds: List<String> = emptyList(),
    val options: List<OptionDraft> = emptyList(),
    val variants: List<VariantDraft> = AdvancedProductForm.regenerate(emptyList(), "", emptyList()),
)

/** How the shared option was matched: the payload links it by id. */
data class SharedOption(val id: String, val title: String, val values: List<Value>) {
    data class Value(val id: String, val value: String)

    companion object {
        fun of(p: OptionPalettesResponse.Palette) =
            SharedOption(p.id, p.title, p.values.orEmpty().map { Value(it.id, it.value) })
    }
}

sealed class PayloadOption {
    data class Own(val title: String, val values: List<String>) : PayloadOption()
    data class Linked(val id: String, val valueIds: List<String>) : PayloadOption()

    fun toJson(): JsonObject = when (this) {
        is Own -> buildJsonObject {
            put("title", title)
            put("values", JsonArray(values.map { JsonPrimitive(it) }))
        }
        is Linked -> buildJsonObject {
            put("id", id)
            put("value_ids", JsonArray(valueIds.map { JsonPrimitive(it) }))
        }
    }
}

/** POST /partners/stores/{id}/products (the full create body). */
data class AdvancedProductBody(
    val title: String,
    val subtitle: String?,
    val description: String?,
    val status: String,
    val thumbnail: String?,
    val images: List<String>,
    val typeId: String?,
    val collectionId: String?,
    val categories: List<String>,
    val tags: List<String>?,
    val options: List<PayloadOption>,
    val variants: List<Variant>,
) {
    data class KitItem(val inventoryItemId: String, val requiredQuantity: Double)

    data class Variant(
        val title: String,
        val options: Map<String, String>,
        val sku: String?,
        val manageInventory: Boolean,
        val allowBackorder: Boolean,
        val prices: List<StoreProduct.Price>,
        val inventoryItems: List<KitItem>?,
    )

    /** Absent fields are left out, as the iOS encoder does. */
    fun toJson(): JsonObject = buildJsonObject {
        put("title", title)
        subtitle?.let { put("subtitle", it) }
        description?.let { put("description", it) }
        put("status", status)
        thumbnail?.let { put("thumbnail", it) }
        put("images", buildJsonArray { images.forEach { add(buildJsonObject { put("url", it) }) } })
        typeId?.let { put("type_id", it) }
        collectionId?.let { put("collection_id", it) }
        put("categories", buildJsonArray { categories.forEach { add(buildJsonObject { put("id", it) }) } })
        tags?.let { t -> put("tags", buildJsonArray { t.forEach { add(buildJsonObject { put("id", it) }) } }) }
        put("options", buildJsonArray { options.forEach { add(it.toJson()) } })
        put("variants", buildJsonArray {
            variants.forEach { v ->
                add(buildJsonObject {
                    put("title", v.title)
                    put("options", JsonObject(v.options.mapValues { JsonPrimitive(it.value) }))
                    v.sku?.let { put("sku", it) }
                    put("manage_inventory", v.manageInventory)
                    put("allow_backorder", v.allowBackorder)
                    put("prices", buildJsonArray {
                        v.prices.forEach { p ->
                            add(buildJsonObject { put("amount", p.amount); put("currency_code", p.currencyCode) })
                        }
                    })
                    v.inventoryItems?.let { items ->
                        put("inventory_items", buildJsonArray {
                            items.forEach { k ->
                                add(buildJsonObject {
                                    put("inventory_item_id", k.inventoryItemId)
                                    put("required_quantity", k.requiredQuantity)
                                })
                            }
                        })
                    }
                })
            }
        })
    }
}

object AdvancedProductForm {
    const val MAX_VARIANTS = 100

    private fun norm(s: String?) = (s ?: "").trim().lowercase(Locale.ROOT)

    /** Option rows that count: a title and at least one value. */
    fun usableOptions(options: List<OptionDraft>) = options.filter { it.title.isNotBlank() && it.values.isNotEmpty() }

    /** Every combination of the options, keeping what the partner already
     *  typed on a row that still exists. No options → one default variant. */
    fun regenerate(options: List<OptionDraft>, productTitle: String, keeping: List<VariantDraft>): List<VariantDraft> {
        val usable = usableOptions(options)
        if (usable.isEmpty()) {
            val key = listOf(AddProductForm.DEFAULT_VALUE)
            val v = keeping.firstOrNull { it.key == key } ?: VariantDraft(
                key = key,
                title = productTitle,
                options = mapOf(AddProductForm.DEFAULT_OPTION to AddProductForm.DEFAULT_VALUE),
            )
            return listOf(v.copy(title = productTitle))
        }
        val combos = usable.fold(listOf(emptyList<String>())) { acc, option ->
            acc.flatMap { partial -> option.values.map { partial + it } }
        }
        return combos.map { combo ->
            val opts = usable.mapIndexed { i, o -> o.title to combo[i] }.toMap()
            keeping.firstOrNull { it.key == combo }?.copy(options = opts)
                ?: VariantDraft(key = combo, title = combo.joinToString(" / "), options = opts)
        }
    }

    fun combinationCount(options: List<OptionDraft>): Int =
        usableOptions(options).fold(1) { acc, o -> acc * maxOf(o.values.size, 1) }

    /** "S, M, L" typed for an own option → its values (blanks, repeats dropped). */
    fun ownValues(raw: String) = AddProductForm.splitValues(raw)

    /** A shared option a title names, or null for the partner's own. */
    fun findShared(title: String?, shared: List<SharedOption>): SharedOption? {
        val n = norm(title)
        if (n.isEmpty()) return null
        return shared.firstOrNull { norm(it.title) == n }
    }

    /**
     * Port of partner-ui `linkSharedOptions`: an option is LINKED to the
     * shared one (by id, with only the picked values) when EVERY value is on
     * it; otherwise sent as typed, so nothing is dropped. Variant keys are
     * renamed to the shared option's own spelling.
     */
    fun linkSharedOptions(
        options: List<Pair<String, List<String>>>,
        variants: List<Map<String, String>>,
        shared: List<SharedOption>,
    ): Pair<List<PayloadOption>, List<Map<String, String>>> {
        val linked = mutableMapOf<String, SharedOption>()
        val payload = options.filter { it.first.isNotEmpty() }.map { (title, values) ->
            val match = findShared(title, shared) ?: return@map PayloadOption.Own(title, values)
            val ids = values.map { v -> match.values.firstOrNull { norm(it.value) == norm(v) }?.id }
            if (ids.isEmpty() || ids.any { it == null }) return@map PayloadOption.Own(title, values)
            linked[title] = match
            PayloadOption.Linked(match.id, ids.filterNotNull())
        }
        val outVariants = variants.map { opts ->
            val next = LinkedHashMap<String, String>()
            for ((title, value) in opts) {
                val match = linked[title]
                if (match == null) {
                    next[title] = value
                } else {
                    next[match.title] = match.values.firstOrNull { norm(it.value) == norm(value) }?.value ?: value
                }
            }
            next as Map<String, String>
        }
        return payload to outVariants
    }

    /** What blocks saving, in plain words; empty when it can be saved. */
    fun stillNeeded(draft: AdvancedProductDraft): List<String> {
        val out = mutableListOf<String>()
        if (draft.title.isBlank()) out += "Give the product a name (Details)."
        for (o in draft.options) {
            if (o.title.isNotBlank() && o.values.isEmpty()) {
                out += if (o.sharedId != null) "Pick at least one ${o.title} value (Options)."
                else "Add at least one value to ${o.title} (Options)."
            }
        }
        if (draft.options.any { it.title.isBlank() && it.values.isNotEmpty() }) {
            out += "Give every option a name (Options)."
        }
        val titles = draft.options.map { norm(it.title) }.filter { it.isNotEmpty() }
        if (titles.toSet().size != titles.size) out += "Two options have the same name (Options)."
        if (combinationCount(draft.options) > MAX_VARIANTS) {
            out += "That makes more than $MAX_VARIANTS variants. Use fewer values (Options)."
        }
        val chosen = draft.variants.filter { it.shouldCreate }
        if (chosen.isEmpty()) out += "Pick at least one variant to sell (Variants)."
        for (v in chosen) {
            val p = v.price.trim()
            if (p.isNotEmpty() && AddProductForm.parsePrice(p) == null) {
                out += "${v.title}: the price is not a number (Variants)."
            }
            if (v.manageInventory && !v.inventoryKit) {
                val s = ProductEditRules.parseStock(v.stock)
                if (s is ProductEditRules.StockParse.Bad) out += "${v.title}: ${s.message} (Variants)"
            }
        }
        return out
    }

    /** The form as the "How it will sell" step reads it. */
    fun sellInputs(draft: AdvancedProductDraft, currency: String): List<SellVariantInput> =
        draft.variants.map { v ->
            SellVariantInput(
                title = v.title,
                options = v.options,
                shouldCreate = v.shouldCreate,
                manageInventory = v.manageInventory,
                allowBackorder = v.allowBackorder,
                inventoryKit = v.inventoryKit,
                inventory = v.kit.map { SellKitRow(it.itemId, it.quantity) },
                prices = mapOf(currency.lowercase(Locale.ROOT) to v.price.replace(",", "")),
                stockQuantity = if (v.manageInventory && !v.inventoryKit) v.stock else null,
            )
        }

    /** Whether the Inventory kits step is shown: only when a variant asks. */
    fun needsKitStep(draft: AdvancedProductDraft): Boolean =
        draft.variants.any { it.shouldCreate && it.manageInventory && it.inventoryKit }

    /** The create body. [photoUrls] are already uploaded, first = thumbnail. */
    fun body(
        draft: AdvancedProductDraft,
        currency: String,
        photoUrls: List<String>,
        publish: Boolean,
        shared: List<SharedOption>,
    ): AdvancedProductBody {
        val title = draft.title.trim()
        val usable = usableOptions(draft.options)
        val optionPairs = if (usable.isEmpty()) {
            listOf(AddProductForm.DEFAULT_OPTION to listOf(AddProductForm.DEFAULT_VALUE))
        } else {
            usable.map { it.title.trim() to it.values }
        }
        val chosen = regenerate(draft.options, title, draft.variants).filter { it.shouldCreate }
        // Trimmed titles as variant keys, to match the options sent.
        val variantOptions = chosen.map { v -> v.options.mapKeys { it.key.trim() } }
        val (linkedOptions, linkedVariants) = linkSharedOptions(optionPairs, variantOptions, shared)
        val code = currency.lowercase(Locale.ROOT)

        val variants = chosen.zip(linkedVariants).map { (v, opts) ->
            val isKit = v.manageInventory && v.inventoryKit
            val kit = if (isKit) v.kit.mapNotNull { row ->
                val id = row.itemId?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                val q = HowItWillSell.num(row.quantity)?.takeIf { it > 0 } ?: return@mapNotNull null
                AdvancedProductBody.KitItem(id, q)
            } else emptyList()
            val sku = v.sku.trim()
            val price = AddProductForm.parsePrice(v.price)
            val fallbackTitle = opts.values.sorted().joinToString(" / ")
            AdvancedProductBody.Variant(
                title = v.title.ifEmpty { title.ifEmpty { fallbackTitle } },
                options = opts,
                sku = sku.ifEmpty { null },
                manageInventory = v.manageInventory,
                allowBackorder = v.allowBackorder,
                prices = price?.let { listOf(StoreProduct.Price(it, code)) } ?: emptyList(),
                // Only a kit sends rows: empty → Medusa makes the variant its own item.
                inventoryItems = kit.ifEmpty { null },
            )
        }

        return AdvancedProductBody(
            title = title,
            subtitle = draft.subtitle.trim().ifEmpty { null },
            description = draft.description.trim().ifEmpty { null },
            status = if (publish) "published" else "draft",
            thumbnail = photoUrls.firstOrNull(),
            images = photoUrls,
            typeId = draft.typeId,
            collectionId = draft.collectionId,
            categories = draft.categoryIds,
            tags = draft.tagIds.ifEmpty { null },
            options = linkedOptions,
            variants = variants,
        )
    }

    /** Starting stock to write after the product exists: variant title →
     *  quantity, for tracked, non-kit variants with a number typed. */
    fun startingStock(draft: AdvancedProductDraft): Map<String, Int> {
        val out = LinkedHashMap<String, Int>()
        for (v in draft.variants) {
            if (!v.shouldCreate || !v.manageInventory || v.inventoryKit) continue
            val s = ProductEditRules.parseStock(v.stock)
            if (s is ProductEditRules.StockParse.Ok && s.value != null && s.value > 0) out[v.title] = s.value
        }
        return out
    }

    /** The shipping profile box, in the web's words; null = hide the box
     *  (an older backend that does not send the preview). */
    fun shippingProfileText(p: ShippingProfilesPreviewResponse.Preview?): Pair<String, String>? {
        if (p == null) return null
        if (p.side == "house") {
            return "Shipped by Jaal Yantra" to "Your products sell on the main store, so they use our shipping."
        }
        if (p.id == null) {
            return "Partner Shipping Profile" to
                "You do not have a shipping profile yet. It is made for you when you save this product. Nothing to choose here."
        }
        return (p.name ?: "Partner Shipping Profile") to
            "Every new product uses this profile, so your shipping options work for it at checkout."
    }

    /** "How it will sell" → "Where it sells" shipping line. */
    fun shippingLine(p: ShippingProfilesPreviewResponse.Preview?): String {
        if (p == null) return HowItWillSell.SHIPPING_PENDING
        if (p.side == "house") return HowItWillSell.shipping("Jaal Yantra")
        if (p.id != null) return HowItWillSell.shipping(p.name ?: "Partner Shipping Profile")
        return HowItWillSell.SHIPPING_PENDING
    }
}
