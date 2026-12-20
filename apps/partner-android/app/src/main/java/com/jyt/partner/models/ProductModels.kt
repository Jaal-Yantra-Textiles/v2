package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

// #2717 — a seller's own products on the phone: the list on Home and the
// "Add a product" form behind the (+) action.

/** GET /partners/stores/{id}/products — the store's catalogue. */
@Serializable
data class StoreProductListResponse(
    val products: List<StoreProduct> = emptyList(),
    val count: Int = 0,
) {
    /** The route returns products oldest first; a seller looks for the one
     *  they just added. ISO timestamps sort as text. */
    val newestFirst: List<StoreProduct>
        get() = products.sortedByDescending { it.createdAt.orEmpty() }
}

@Serializable
data class StoreProduct(
    val id: String,
    val title: String? = null,
    /** draft | proposed | published | rejected */
    val status: String? = null,
    val thumbnail: String? = null,
    val variants: List<Variant> = emptyList(),
    @SerialName("created_at") val createdAt: String? = null,
    /** Grams. The quote form uses it for the courier price (#2856). */
    val weight: FlexibleDouble? = null,
) {
    @Serializable
    data class Variant(
        val id: String,
        val title: String? = null,
        val prices: List<Price> = emptyList(),
        /** Grams; wins over the product's weight. */
        val weight: FlexibleDouble? = null,
    )

    /** The price on file for [variantId] in [currencyCode], or null. */
    fun rateOnFile(variantId: String, currencyCode: String): Double? =
        variants.firstOrNull { it.id == variantId }?.prices
            ?.firstOrNull { it.currencyCode.equals(currencyCode, ignoreCase = true) }
            ?.amount

    @Serializable
    data class Price(
        val amount: Double,
        @SerialName("currency_code") val currencyCode: String,
    )

    /**
     * The lowest price across sizes/colours, in [currencyCode] only. A product
     * can carry prices in several currencies (₹ and £ on the same variant):
     * the lowest NUMBER across them is a pound price shown to a rupee store.
     * No price in that currency → null, never another currency's figure.
     */
    fun fromPrice(currencyCode: String?): Price? {
        val code = currencyCode?.lowercase(Locale.ROOT) ?: return null
        return variants.flatMap { it.prices }
            .filter { it.currencyCode.lowercase(Locale.ROOT) == code }
            .minByOrNull { it.amount }
    }

    /** "3 sizes" style line; empty for a single-variant product. */
    val variantLine: String
        get() = if (variants.size > 1) "${variants.size} options" else ""

    /** What the status means for a seller, in plain words. */
    val statusLabel: String
        get() = when (status) {
            "published" -> "Live"
            "draft" -> "Draft"
            "proposed" -> "Waiting for review"
            "rejected" -> "Not approved"
            else -> status.orEmpty()
        }
}

/** Money in the store's currency, the Indian way for rupees (₹1,00,000).
 *  Grouped by hand for INR: java.text does not do lakh grouping. */
fun formatMoney(amount: Double, currencyCode: String): String {
    val code = currencyCode.uppercase(Locale.ROOT)
    val whole = amount % 1.0 == 0.0
    if (code == "INR") {
        val rupees = kotlin.math.floor(kotlin.math.abs(amount)).toLong()
        val digits = rupees.toString()
        val grouped = if (digits.length <= 3) digits else {
            val head = digits.dropLast(3)
            head.reversed().chunked(2).joinToString(",").reversed() + "," + digits.takeLast(3)
        }
        val paise = if (whole) "" else ".%02d".format(Math.round((kotlin.math.abs(amount) - rupees) * 100))
        return (if (amount < 0) "-" else "") + "₹" + grouped + paise
    }
    return runCatching {
        NumberFormat.getCurrencyInstance(Locale.US).apply {
            currency = Currency.getInstance(code)
            maximumFractionDigits = if (whole) 0 else 2
            minimumFractionDigits = if (whole) 0 else 2
        }.format(amount)
    }.getOrElse { "$code ${"%.2f".format(amount)}" }
}

/** POST /partners/stores/{id}/products/quick — one price, one variant. The
 *  server picks the store's currency, publishes it and seeds the stock. */
@Serializable
data class QuickProductBody(
    val title: String,
    val description: String? = null,
    val thumbnail: String? = null,
    val images: List<String> = emptyList(),
    /** Major units: 28000 is ₹28,000. */
    val price: Double,
    @SerialName("stock_quantity") val stockQuantity: Int? = null,
)

/** POST /partners/stores/{id}/products — used when the seller lists sizes
 *  or colours: one variant per combination, all at the same price. */
@Serializable
data class OptionsProductBody(
    val title: String,
    val description: String? = null,
    val status: String = "published",
    val thumbnail: String? = null,
    val images: List<Image> = emptyList(),
    val options: List<Option>,
    val variants: List<Variant>,
) {
    @Serializable
    data class Image(val url: String)

    @Serializable
    data class Option(val title: String, val values: List<String>)

    @Serializable
    data class Variant(
        val title: String,
        val options: Map<String, String>,
        val prices: List<StoreProduct.Price>,
        /** No stock count per size from the phone: always sellable. */
        @SerialName("manage_inventory") val manageInventory: Boolean = false,
    )
}

@Serializable
data class CreateProductResponse(val product: StoreProduct)

/** What the seller typed, before any photo is uploaded. */
data class ProductDraft(
    val title: String,
    val price: String,
    val description: String = "",
    val stock: String = "",
    val sizes: String = "",
    val colours: String = "",
)

sealed class ProductRequest {
    data class Invalid(val message: String) : ProductRequest()
    data class Quick(val body: QuickProductBody) : ProductRequest()
    data class WithOptions(val body: OptionsProductBody) : ProductRequest()
}

object AddProductForm {
    const val SIZE = "Size"
    const val COLOUR = "Colour"
    /** Medusa needs an option even for a one-variant product; the web uses these. */
    const val DEFAULT_OPTION = "Default option"
    const val DEFAULT_VALUE = "Default option value"

    /** "S, M, L" → [S, M, L]; blanks and repeats dropped, order kept. */
    fun splitValues(raw: String): List<String> =
        raw.split(',', '\n')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinctBy { it.lowercase(Locale.ROOT) }

    /** "28,000" or "₹ 28000.50" → 28000.0 / 28000.5; null when not a price. */
    fun parsePrice(raw: String): Double? {
        val cleaned = raw.replace(Regex("[^0-9.]"), "")
        if (cleaned.isEmpty() || cleaned.count { it == '.' } > 1) return null
        return cleaned.toDoubleOrNull()
    }

    /**
     * Check the form and shape the request. [photoUrls] are already uploaded;
     * call once with an empty list to check BEFORE uploading anything.
     */
    fun build(draft: ProductDraft, currencyCode: String?, photoUrls: List<String>): ProductRequest {
        val title = draft.title.trim()
        if (title.isEmpty()) return ProductRequest.Invalid("Give the product a name.")
        val price = parsePrice(draft.price)
            ?: return ProductRequest.Invalid("Enter the price, for example 2500.")
        if (price <= 0.0) return ProductRequest.Invalid("The price must be more than zero.")
        val description = draft.description.trim().ifEmpty { null }

        val sizes = splitValues(draft.sizes)
        val colours = splitValues(draft.colours)
        val stock = draft.stock.trim()
        if (sizes.isEmpty() && colours.isEmpty() && stock.isNotEmpty()) {
            // A stock count: the quick route tracks stock and seeds it at the
            // store's warehouse.
            val stockQty = stock.toIntOrNull()
                ?: return ProductRequest.Invalid("Stock must be a whole number, for example 10.")
            if (stockQty < 0) return ProductRequest.Invalid("Stock can't be below zero.")
            return ProductRequest.Quick(
                QuickProductBody(
                    title = title,
                    description = description,
                    thumbnail = photoUrls.firstOrNull(),
                    images = photoUrls,
                    price = price,
                    stockQuantity = stockQty,
                )
            )
        }

        val currency = currencyCode?.lowercase(Locale.ROOT)
            ?: return ProductRequest.Invalid("Your store has no currency set. Set one on the web portal first.")
        if (sizes.size * maxOf(colours.size, 1) > 100) {
            return ProductRequest.Invalid("That makes more than 100 combinations. List fewer sizes or colours.")
        }

        // 🔴 No stock count → always sellable (made to order). The quick route
        // cannot do that: it tracks stock, so an empty box meant 0 in stock
        // and a product nobody could buy (found on the emulator, #2717).
        val options = buildList {
            if (sizes.isNotEmpty()) add(OptionsProductBody.Option(SIZE, sizes))
            if (colours.isNotEmpty()) add(OptionsProductBody.Option(COLOUR, colours))
            if (isEmpty()) add(OptionsProductBody.Option(DEFAULT_OPTION, listOf(DEFAULT_VALUE)))
        }
        val single = sizes.isEmpty() && colours.isEmpty()
        // Every combination: S/Red, S/Blue, M/Red …
        val combos: List<Map<String, String>> = options.fold(listOf(emptyMap())) { acc, option ->
            acc.flatMap { partial -> option.values.map { partial + (option.title to it) } }
        }
        val variants = combos.map { combo ->
            OptionsProductBody.Variant(
                title = if (single) title else options.joinToString(" / ") { combo.getValue(it.title) },
                options = combo,
                prices = listOf(StoreProduct.Price(amount = price, currencyCode = currency)),
            )
        }
        return ProductRequest.WithOptions(
            OptionsProductBody(
                title = title,
                description = description,
                thumbnail = photoUrls.firstOrNull(),
                images = photoUrls.map { OptionsProductBody.Image(it) },
                options = options,
                variants = variants,
            )
        )
    }
}
