package com.jyt.partner.models

import java.util.Locale
import kotlin.math.floor

// "How it will sell": what a buyer will be able to do with each variant of a
// product that is still being created, from the create form's own state.
//
// A faithful port of partner-ui `src/lib/how-it-will-sell.ts` (#2992) and its
// en.json wording. Every sentence there was checked against a real local run
// (store API add to cart + completed orders), not assumed:
// - stock not tracked: always orderable, nothing reserved;
// - tracked, no backorder: the variant is created with 0 stock, so add to cart
//   is refused until stock is added, and again once stock reaches 0;
// - tracked + backorder: orderable at 0; stock goes below 0;
// - kit: one sale reserves `required_quantity` of each item; the store shows
//   floor(available / required) for sale;
// - kit ticked but no item picked: saved as an ordinary stock item of its own,
//   at 0, so it behaves like "tracked, no backorder";
// - a kit row with an item but no quantity is DROPPED on save;
// - two variants kitting the same item share it: a backorder on one can use up
//   the stock the other needs.
//
// Stock typed at create (#2992): a whole number above 0 in the Stock box of a
// tracked, non-kit variant ("inStock" / "backorderInStock"). The app writes it
// at the partner's own warehouse right after the product is saved (level
// routes, not stock_quantity, so older servers work too). Stock typed on a
// kit is ignored. With no stock typed, every rule above is unchanged.
//
// PURE. The iOS twin is HowItWillSell.swift; keep the two in step.

enum class SellStep(val title: String) {
    DETAILS("Details"),
    ORGANIZE("Organize"),
    OPTIONS("Options"),
    VARIANTS("Variants"),
    INVENTORY("Inventory kits"),
}

data class SellMsg(val key: String, val params: Map<String, String> = emptyMap())

data class SellWarning(
    val key: String,
    val params: Map<String, String> = emptyMap(),
    val step: SellStep?,
    val level: String = "warning",
)

/** One kit row as typed: the item picked (or not) and its quantity text. */
data class SellKitRow(val itemId: String? = null, val requiredQuantity: String? = null)

data class SellVariantInput(
    val title: String,
    val options: Map<String, String> = emptyMap(),
    val shouldCreate: Boolean = true,
    val manageInventory: Boolean = false,
    val allowBackorder: Boolean = false,
    val inventoryKit: Boolean = false,
    val inventory: List<SellKitRow> = emptyList(),
    /** Currency code (lower case) → the amount as typed. */
    val prices: Map<String, String?> = emptyMap(),
    /** App only: starting stock as typed. Empty = not set (starts at 0). */
    val stockQuantity: String? = null,
)

/** The partner's stock of one item: what they hold minus what is reserved. */
data class ItemStock(val title: String, val available: Double)

data class VariantSale(
    val title: String,
    val options: Map<String, String>,
    /** Price in the store's default currency, or null when none is entered. */
    val price: Double?,
    val stock: SellMsg,
    /** How many can be bought now; null = no limit (not tracked or backorder). */
    val available: Int?,
    /** Add to cart works right after saving. null = depends on stock we could not read. */
    val canBuy: Boolean?,
)

object HowItWillSell {
    /** JS `Number(v)` for what a form holds: blank → null, junk → null. */
    fun num(raw: String?): Double? {
        val t = raw?.trim() ?: return null
        if (t.isEmpty()) return null
        val d = t.toDoubleOrNull() ?: return null
        return if (d.isFinite()) d else null
    }

    /** 12 → "12", 1.5 → "1.5" (how JS prints a number). */
    fun plain(d: Double): String =
        if (d == floor(d) && kotlin.math.abs(d) < 1e15) d.toLong().toString() else d.toString()

    private class KitRows(val valid: List<Pair<String, Double>>, val noQty: List<SellKitRow>)

    private fun kitRows(v: SellVariantInput): KitRows {
        val valid = mutableListOf<Pair<String, Double>>()
        val noQty = mutableListOf<SellKitRow>()
        for (r in v.inventory) {
            val id = r.itemId
            if (id.isNullOrEmpty()) continue
            val q = num(r.requiredQuantity) ?: 0.0
            if (q > 0) valid += id to q else noQty += r
        }
        return KitRows(valid, noQty)
    }

    /** One variant, as a buyer will meet it. */
    fun describeVariantSale(v: SellVariantInput, currency: String, items: Map<String, ItemStock>): VariantSale {
        val price = num(v.prices[currency.lowercase(Locale.ROOT)])
        fun sale(stock: SellMsg, available: Int?, canBuy: Boolean?) =
            VariantSale(v.title, v.options, price, stock, available, canBuy)
        val backorder = v.allowBackorder

        if (!v.manageInventory) return sale(SellMsg("notTracked"), null, true)

        val valid = kitRows(v).valid
        if (v.inventoryKit && valid.isNotEmpty()) {
            val uses = valid.joinToString(", ") { (id, qty) -> "${plain(qty)} × ${items[id]?.title ?: id}" }
            val counts: List<Int?> = valid.map { (id, qty) ->
                items[id]?.let { floor(maxOf(it.available, 0.0) / qty).toInt() }
            }
            val canSell: Int? = if (counts.all { it != null }) counts.filterNotNull().minOrNull() else null

            if (backorder) return sale(SellMsg("kitBackorder", mapOf("uses" to uses)), null, true)
            if (canSell == null) return sale(SellMsg("kitUnknown", mapOf("uses" to uses)), null, null)
            return sale(SellMsg("kit", mapOf("uses" to uses, "count" to canSell.toString())), canSell, canSell > 0)
        }

        if (v.inventoryKit) {
            return if (backorder) sale(SellMsg("kitEmptyBackorder"), null, true)
            else sale(SellMsg("kitEmpty"), 0, false)
        }

        // Stock typed at create (#2992): a whole number above 0 counts, else 0.
        val qty = num(v.stockQuantity)
        val held = if (qty != null && qty > 0 && qty == floor(qty) && qty < 1e9) qty.toInt() else 0

        if (backorder) {
            return if (held > 0) sale(SellMsg("backorderInStock", mapOf("count" to held.toString())), null, true)
            else sale(SellMsg("backorder"), null, true)
        }
        if (held > 0) return sale(SellMsg("inStock", mapOf("count" to held.toString())), held, true)
        return sale(SellMsg("startsAtZero"), 0, false)
    }

    /** The warnings for the whole product, each pointing at the step that fixes it. */
    fun productSaleWarnings(
        variants: List<SellVariantInput>,
        currency: String,
        items: Map<String, ItemStock>,
        hasPhoto: Boolean,
    ): List<SellWarning> {
        val chosen = variants.filter { it.shouldCreate }
        val sales = chosen.map { describeVariantSale(it, currency, items) }
        val warnings = mutableListOf<SellWarning>()
        fun names(list: List<String>) = list.joinToString(", ")

        val atZero = sales.filter { it.stock.key == "startsAtZero" || it.stock.key == "kitEmpty" }
        if (atZero.isNotEmpty()) {
            warnings += SellWarning(
                "soldOutAtStart",
                mapOf("names" to names(atZero.map { it.title }), "count" to atZero.size.toString()),
                SellStep.VARIANTS,
            )
        }

        val kitShort = sales.filter { it.stock.key == "kit" && it.available == 0 }
        if (kitShort.isNotEmpty()) {
            warnings += SellWarning("kitTooLittleStock", mapOf("names" to names(kitShort.map { it.title })), SellStep.INVENTORY)
        }

        val noPrice = sales.filter { it.price == null }
        if (noPrice.isNotEmpty()) {
            warnings += SellWarning(
                "noPrice",
                mapOf("names" to names(noPrice.map { it.title }), "currency" to currency.uppercase(Locale.ROOT)),
                SellStep.VARIANTS,
            )
        }

        val kitEmpty = chosen.filter { it.manageInventory && it.inventoryKit && kitRows(it).valid.isEmpty() }
        if (kitEmpty.isNotEmpty()) {
            warnings += SellWarning("kitNothingPicked", mapOf("names" to names(kitEmpty.map { it.title })), SellStep.INVENTORY)
        }

        val kitNoQty = chosen.filter { it.manageInventory && it.inventoryKit && kitRows(it).noQty.isNotEmpty() }
        if (kitNoQty.isNotEmpty()) {
            warnings += SellWarning("kitNoQuantity", mapOf("names" to names(kitNoQty.map { it.title })), SellStep.INVENTORY)
        }

        // Two variants on the same kit item, one with backorder and one without.
        // Insertion order kept, as a JS Map iterates.
        val byItem = LinkedHashMap<String, MutableList<SellVariantInput>>()
        for (v in chosen.filter { it.manageInventory && it.inventoryKit }) {
            for ((id, _) in kitRows(v).valid) byItem.getOrPut(id) { mutableListOf() } += v
        }
        for ((itemId, users) in byItem) {
            val withBackorder = users.filter { it.allowBackorder }
            val without = users.filter { !it.allowBackorder }
            if (withBackorder.isNotEmpty() && without.isNotEmpty()) {
                warnings += SellWarning(
                    "sharedKitBackorder",
                    mapOf(
                        "item" to (items[itemId]?.title ?: itemId),
                        "backorder" to names(withBackorder.map { it.title }),
                        "others" to names(without.map { it.title }),
                    ),
                    SellStep.VARIANTS,
                )
            }
        }

        if (!hasPhoto) warnings += SellWarning("noPhoto", step = SellStep.DETAILS)
        return warnings
    }

    // ── Wording (en.json `products.create.howItSells`) ──────────────────

    const val HEADER = "How it will sell"
    const val INTRO = "This is what a buyer will see and be able to do. Nothing to fill in here: go back to any step to change it."
    const val PREVIEW_HEADER = "Shop preview"
    const val PREVIEW_NOTE = "A simple preview. Your shop's real page looks a little different."
    const val ADD_TO_CART = "Add to cart"
    const val SOLD_OUT = "Sold out"
    const val NO_PRICE_SHORT = "No price"
    const val NO_PHOTO = "No photo"
    const val VARIANTS_HEADER = "Each variant"
    const val WARNINGS_HEADER = "Check before you save"
    const val ALL_GOOD = "Nothing to fix. Each variant can be sold as it is."
    const val WHERE_HEADER = "Where it sells"
    const val NO_CHANNELS = "Sold in: your store's default sales channel"
    const val SHIPPING_PENDING = "Ships with: your partner shipping profile (made when you save)"
    const val DRAFT_OR_PUBLISH = "Save as draft: buyers cannot see it yet. Publish: it shows in your store straight away."

    fun fixIt(step: SellStep) = "Fix in ${step.title}"
    fun shipping(profile: String) = "Ships with: $profile"

    fun fill(template: String, params: Map<String, String>): String =
        params.entries.fold(template) { acc, (k, v) -> acc.replace("{{$k}}", v) }

    val stockTemplates: Map<String, String> = mapOf(
        "notTracked" to "Always available: stock is not tracked.",
        "startsAtZero" to "Sold out: stock is 0. Type how many you have in the Stock box, or add stock after saving.",
        "backorder" to "Can be ordered when stock is 0 (made to order). Stock can go below 0.",
        "kit" to "Each sale uses {{uses}}. You can sell {{count}} with what you hold now.",
        "kitUnknown" to "Each sale uses {{uses}}.",
        "kitBackorder" to "Each sale uses {{uses}}. Can still be ordered when that runs out (made to order).",
        "kitEmpty" to "Kit ticked but no items picked: it gets its own stock item at 0, so it is sold out until you add stock.",
        "kitEmptyBackorder" to "Kit ticked but no items picked: it gets its own stock item. Can be ordered at 0 stock.",
        // App only (see header).
        "inStock" to "{{count}} in stock. Sold out when it reaches 0.",
        "backorderInStock" to "{{count}} in stock. Can still be ordered at 0 (made to order); stock can go below 0.",
    )

    val warningTemplates: Map<String, String> = mapOf(
        // The web's sentence points at its own ⋯ menu; the app has a stock box in
        // Variants instead, so only that how-to-fix part differs.
        "soldOutAtStart" to "{{names}} will show Sold out: stock is counted and is 0. Type how many you have in the Stock box on Variants. Made to order? Tick Allow backorder instead.",
        "kitTooLittleStock" to "{{names}}: you do not hold enough of the kit item for one sale, so it shows Sold out.",
        "noPrice" to "{{names}} has no {{currency}} price. Buyers in your store cannot add it to the cart without one.",
        "kitNothingPicked" to "{{names}}: Has inventory kit is ticked but no item is picked. It will get its own stock item at 0 instead.",
        "kitNoQuantity" to "{{names}}: a kit item has no quantity. An item without a quantity is left out when you save.",
        "sharedKitBackorder" to "{{backorder}} and {{others}} use the same {{item}}. {{backorder}} can be ordered past your stock, which can leave {{others}} sold out.",
        "noPhoto" to "No photo yet. Products with a photo sell much better.",
    )

    fun stockText(m: SellMsg): String = fill(stockTemplates[m.key] ?: m.key, m.params)
    fun warningText(w: SellWarning): String = fill(warningTemplates[w.key] ?: w.key, w.params)

    /** The badge a variant gets: Add to cart, No price or Sold out. */
    fun badge(s: VariantSale): Pair<String, Boolean> {
        val buyable = s.price != null && s.canBuy != false
        if (buyable) return ADD_TO_CART to true
        return (if (s.price == null) NO_PRICE_SHORT else SOLD_OUT) to false
    }
}
