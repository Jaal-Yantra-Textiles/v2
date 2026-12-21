package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.util.Locale
import kotlin.math.roundToInt

// Drop-ship (#2745) on the product edit screen: the product ships from a
// supplier partner's warehouse straight to the buyer. Mirrors partner-ui's
// product "Ships from the maker" section. iOS twin: DropshipModels.swift.

/** GET /partners/products/{id}/dropship → `{ dropship: state | null }`.
 *  A server without the route answers 404: the section then hides. */
@Serializable
data class DropshipStateResponse(val dropship: DropshipState? = null)

@Serializable
data class DropshipState(
    @SerialName("supplier_partner_id") val supplierPartnerId: String? = null,
    @SerialName("supplier_name") val supplierName: String? = null,
    @SerialName("location_id") val locationId: String? = null,
    @SerialName("shipping_profile_id") val shippingProfileId: String? = null,
    @SerialName("previous_shipping_profile_id") val previousShippingProfileId: String? = null,
    @SerialName("enabled_at") val enabledAt: String? = null,
    @SerialName("supplier_pay") val supplierPay: SupplierPay? = null,
) {
    @Serializable
    data class SupplierPay(
        /** "cut" | "fixed" */
        val mode: String? = null,
        @SerialName("cut_percent") val cutPercent: FlexibleDouble? = null,
        val amount: FlexibleDouble? = null,
    )
}

/** POST /partners/products/{id}/dropship → the new state plus whether the
 *  courier pickup at the supplier was registered. */
@Serializable
data class DropshipEnableResponse(
    val dropship: DropshipState? = null,
    val pickup: Pickup? = null,
) {
    @Serializable
    data class Pickup(val registered: Boolean? = null, val name: String? = null, val error: String? = null)
}

/** GET /partners/dropship-makers?q= — who can drop-ship for this seller. A
 *  seller without the producer plan gets `producer: false` and no makers. */
@Serializable
data class DropshipMakersResponse(
    val producer: Boolean? = null,
    val makers: List<Maker>? = null,
) {
    @Serializable
    data class Maker(
        val id: String,
        val name: String? = null,
        val city: String? = null,
        val state: String? = null,
        val tags: List<String>? = null,
        val record: Record? = null,
    ) {
        @Serializable
        data class Record(
            val shipped: Int? = null,
            @SerialName("avg_days_to_ship") val avgDaysToShip: FlexibleDouble? = null,
        )
    }
}

/** The drop-ship read: the route may not exist on an older server. */
sealed class DropshipRead {
    /** 404: the server has no drop-ship route; the section hides. */
    data object RouteMissing : DropshipRead()
    data class State(val state: DropshipState?) : DropshipRead()
}

/** Pure rules + wording. */
object DropshipRules {
    fun isOn(s: DropshipState?): Boolean = !s?.supplierPartnerId.isNullOrEmpty()

    /** Show the section only when the route exists, and only to a producer —
     *  or to anyone already on drop-ship, so they can turn it off. */
    fun showSection(routeExists: Boolean, state: DropshipState?, producer: Boolean): Boolean =
        routeExists && (isOn(state) || producer)

    fun shipsFromLine(s: DropshipState?): String =
        if (isOn(s)) "Ships from ${s?.supplierName ?: "the maker"}" else "Ships from your warehouse"

    fun onDetail(s: DropshipState): String =
        "${s.supplierName ?: "The maker"} ships this straight to your buyer. Checkout quotes the courier from their workshop, and the label is booked for collection there."

    const val OFF_DETAIL =
        "Selling a maker's work? Let them ship it straight to your buyer. Checkout will quote the courier from their workshop."

    /** What turning it on changes, in plain words (the confirm step). */
    fun confirmText(supplier: String): String =
        "$supplier will ship this product straight to your buyer. Checkout will quote the courier from $supplier's pincode, $supplier books the courier and hands over the parcel, and the product moves to $supplier's shipping profile. You can switch back to your own warehouse at any time."

    /** The supplier written on the product when it was added for the seller,
     *  when that supplier is in the list. */
    fun preselect(makers: List<DropshipMakersResponse.Maker>, metadata: JsonObject?): String? {
        val raw = metadata?.get("supplier_partner_id") as? JsonPrimitive ?: return null
        if (!raw.isString) return null
        val id = raw.content
        if (id.isEmpty()) return null
        return if (makers.any { it.id == id }) id else null
    }

    /** "Jaipur, Rajasthan" */
    fun place(m: DropshipMakersResponse.Maker): String =
        listOfNotNull(m.city, m.state).filter { it.isNotEmpty() }.joinToString(", ")

    /** "12 parcels shipped for sellers · usually ships in about 2 days" */
    fun recordLine(m: DropshipMakersResponse.Maker): String {
        val shipped = m.record?.shipped ?: 0
        if (shipped == 0) return "New to drop-ship"
        val parcels = "$shipped parcel${if (shipped == 1) "" else "s"} shipped for sellers"
        val avg = m.record?.avgDaysToShip?.value ?: return parcels
        val n = avg.roundToInt()
        val days = if (avg < 1) "within a day" else "in about $n day${if (n == 1) "" else "s"}"
        return "$parcels · usually ships $days"
    }

    /** The maker's pay as the web words it; the server default is a 20% cut. */
    fun payLine(pay: DropshipState.SupplierPay?): String {
        val amount = pay?.amount?.value
        if (pay?.mode == "fixed" && amount != null) {
            return "The maker is paid ₹${HowItWillSell.plain(amount)} a piece."
        }
        val cut = pay?.cutPercent?.value?.let { HowItWillSell.plain(it) } ?: "20"
        return "You keep $cut% of the item price (before tax, after discounts); the maker is paid the rest."
    }

    /** Search box: name, place or what they make. */
    fun filter(makers: List<DropshipMakersResponse.Maker>, query: String): List<DropshipMakersResponse.Maker> {
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isEmpty()) return makers
        return makers.filter { m ->
            (listOfNotNull(m.name, m.city, m.state) + m.tags.orEmpty()).joinToString(" ").lowercase(Locale.ROOT).contains(q)
        }
    }
}

/** What the maker is paid for a drop-shipped piece, as the seller sets it.
 *  The server's `SupplierPayRule` (lib/dropship-supplier-pay-rule.ts). */
sealed class MakerPayRule {
    /** The SELLER keeps this % of the item price; the maker is paid the rest. */
    data class Cut(val percent: Double) : MakerPayRule()
    /** The maker is paid this many rupees a piece, whatever the sale price. */
    data class Fixed(val amount: Double) : MakerPayRule()

    /** The `supplier_pay` the server reads. */
    fun toJson(): JsonObject = when (this) {
        is Cut -> JsonObject(mapOf("mode" to JsonPrimitive("cut"), "cut_percent" to JsonPrimitive(percent)))
        is Fixed -> JsonObject(mapOf("mode" to JsonPrimitive("fixed"), "amount" to JsonPrimitive(amount)))
    }
}

/**
 * Changing the maker's pay from the app. Every limit and every word here is
 * partner-ui's (product-dropship-section.tsx) or the server's
 * (dropship-supplier-pay-rule.ts): the seller's cut is 15–20%, or a fixed
 * rupee price per piece above zero. The server checks again; these only save
 * a round trip. iOS twin: `MakerPay` in DropshipModels.swift.
 */
object MakerPay {
    const val CUT_MIN = 15
    const val CUT_MAX = 20
    const val DEFAULT_CUT = 20

    const val TITLE = "Maker's pay"
    const val MODE_CUT = "I keep a cut of the price"
    const val MODE_FIXED = "Fixed price per piece"
    const val FIXED_PLACEHOLDER = "₹ per piece"
    const val SAVE = "Save maker's pay"
    const val PAID_WHEN = "We pay the maker once the courier has the parcel."
    const val SAVED = "Maker's pay saved. Orders already accepted keep their old figure."
    const val CUT_PROBLEM = "Your cut must be $CUT_MIN–$CUT_MAX%."
    const val FIXED_PROBLEM = "Enter the maker's price per piece."
    const val CONFIRM_TITLE = "Change the maker's pay?"

    sealed class Read {
        data class Ok(val rule: MakerPayRule) : Read()
        data class Bad(val message: String) : Read()
    }

    private fun round2(n: Double): Double = Math.round(n * 100.0) / 100.0

    /** Digits with at most one dot; anything else is not a number here. */
    private fun number(raw: String): Double? {
        val t = raw.trim()
        if (t.isEmpty() || t.count { it == '.' } > 1 || t.none { it in '0'..'9' }) return null
        if (!t.all { it in '0'..'9' || it == '.' }) return null
        return t.toDoubleOrNull()?.takeIf { it.isFinite() }
    }

    /** The rule the server works with for this product: what it stored when
     *  that is valid, its default 20% cut otherwise (`supplierPayRuleOf`). */
    fun current(pay: DropshipState.SupplierPay?): MakerPayRule {
        val default = MakerPayRule.Cut(DEFAULT_CUT.toDouble())
        return when (pay?.mode) {
            "fixed" -> pay.amount?.value?.let { round2(it) }?.takeIf { it > 0 }?.let { MakerPayRule.Fixed(it) } ?: default
            "cut", null -> {
                val cut = pay?.cutPercent?.value ?: return default
                if (cut < CUT_MIN || cut > CUT_MAX) default else MakerPayRule.Cut(round2(cut))
            }
            else -> default
        }
    }

    /** The typed boxes as a rule, or the web's message when they are not valid. */
    fun read(fixed: Boolean, cutText: String, amountText: String): Read {
        if (fixed) {
            val n = number(amountText.replace(",", ""))?.let { round2(it) }
            return if (n != null && n > 0) Read.Ok(MakerPayRule.Fixed(n)) else Read.Bad(FIXED_PROBLEM)
        }
        val c = number(cutText)
        return if (c != null && c >= CUT_MIN && c <= CUT_MAX) Read.Ok(MakerPayRule.Cut(round2(c))) else Read.Bad(CUT_PROBLEM)
    }

    /** The web's one-line description of a rule. */
    fun describe(rule: MakerPayRule): String = when (rule) {
        is MakerPayRule.Fixed -> "The maker is paid ₹${HowItWillSell.plain(rule.amount)} a piece."
        is MakerPayRule.Cut ->
            "You keep ${HowItWillSell.plain(rule.percent)}% of the item price (before tax, after discounts); the maker is paid the rest."
    }

    /** Same rule, to the paisa: the read-back check and "nothing changed". */
    fun same(a: MakerPayRule, b: MakerPayRule): Boolean = when {
        a is MakerPayRule.Cut && b is MakerPayRule.Cut -> round2(a.percent) == round2(b.percent)
        a is MakerPayRule.Fixed && b is MakerPayRule.Fixed -> round2(a.amount) == round2(b.amount)
        else -> false
    }

    /** The price the worked example uses: the first variant's first plain
     *  price above zero, the store currency first. Null when there is none. */
    fun examplePrice(variants: List<ProductVariantDetail>, storeCurrency: String?): VariantPrice? =
        variants.firstNotNullOfOrNull { v ->
            VariantPriceSave.editableRows(v.prices.orEmpty(), storeCurrency).firstOrNull { it.amount > 0 }
        }

    /**
     * A worked example in the product's own price. The sum is the server's
     * (`supplierPayForLine`): the maker gets the item price less the seller's
     * cut, or the fixed rupees. "Before fees": JYT's store fee comes off the
     * seller's share later and is not shown here, as on the web.
     */
    fun example(rule: MakerPayRule, price: Double?, currencyCode: String?): String? {
        if (price == null || price <= 0 || currencyCode.isNullOrEmpty()) return null
        val sale = "On a ${formatMoney(price, currencyCode)} sale (before tax, no discount)"
        val inr = currencyCode.equals("inr", ignoreCase = true)
        when (rule) {
            is MakerPayRule.Cut -> {
                val maker = round2(price * (1 - rule.percent / 100))
                val keep = round2(price - maker)
                val line = "$sale the maker gets ${formatMoney(maker, currencyCode)}, you keep ${formatMoney(keep, currencyCode)} before fees."
                return if (inr) line else "$line The maker is paid in rupees at the day's exchange rate."
            }
            is MakerPayRule.Fixed -> {
                val maker = formatMoney(rule.amount, "inr")
                if (!inr) {
                    return "The maker gets $maker a piece whatever the sale price. Your price is in ${currencyCode.uppercase(Locale.ROOT)}, so what you keep depends on the day's exchange rate."
                }
                val keep = round2(price - rule.amount)
                return if (keep >= 0) "$sale the maker gets $maker, you keep ${formatMoney(keep, "inr")} before fees."
                else "$sale the maker gets $maker. That is ${formatMoney(-keep, "inr")} more than the sale, so you lose money on each piece."
            }
        }
    }

    /** The confirm step, in plain words. Orders the maker already accepted
     *  keep their figure: the server locks it at accept / label. */
    fun confirmText(maker: String, rule: MakerPayRule): String {
        val what = when (rule) {
            is MakerPayRule.Fixed -> "$maker will be paid ₹${HowItWillSell.plain(rule.amount)} a piece."
            is MakerPayRule.Cut ->
                "You will keep ${HowItWillSell.plain(rule.percent)}% of the item price (before tax, after discounts) and $maker is paid the rest."
        }
        return "$what This applies to orders the maker has not accepted yet. Orders already accepted keep their old figure. $PAID_WHEN"
    }

    /** Read fresh just before saving: null when the product still ships from
     *  the maker the sheet was opened for, else why nothing is saved. */
    fun freshProblem(shownSupplierId: String?, fresh: DropshipState?): String? {
        if (!DropshipRules.isOn(fresh)) {
            return "This product no longer ships from a maker, so there is no maker's pay to change. Nothing was saved."
        }
        if (fresh?.supplierPartnerId != shownSupplierId) {
            return "This product now ships from ${fresh?.supplierName ?: "another maker"}. Close this and open it again to set their pay. Nothing was saved."
        }
        return null
    }

    /** After the save, from the server's own state: null when it holds the
     *  rule that was sent, else what to tell the seller. */
    fun readBackProblem(sent: MakerPayRule, back: DropshipState?): String? {
        if (!DropshipRules.isOn(back)) {
            return "Reading it back shows the product no longer ships from a maker. Open the product again to check."
        }
        val now = current(back?.supplierPay)
        return if (same(sent, now)) null
        else "Reading it back shows a different figure: ${describe(now)} Open the product again to check."
    }
}
