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
