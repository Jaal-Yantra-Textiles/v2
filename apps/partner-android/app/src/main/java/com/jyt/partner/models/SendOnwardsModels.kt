package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// "Send onwards": after a run is finished, the maker sends the goods where
// JYT said (the run's `send_to`). Every field is optional: an older server
// sends none of this, and an odd shape must not stop the run from decoding.

/** Where JYT wants the finished goods sent: one of our locations, or a
 *  customer (then this is the shipping label and nothing more). */
@Serializable
data class RunSendTo(
    /** "location" | "customer". */
    val kind: String? = null,
    val name: String? = null,
    /** "City 176215". */
    val summary: String? = null,
    @SerialName("location_id") val locationId: String? = null,
    @SerialName("address_1") val address1: String? = null,
    @SerialName("address_2") val address2: String? = null,
    val city: String? = null,
    val province: String? = null,
    @SerialName("postal_code") val postalCode: String? = null,
    @SerialName("country_code") val countryCode: String? = null,
    val phone: String? = null,
    /** What a courier booking still needs ("pincode", "phone"…). */
    val missing: List<String>? = null,
)

/** GET /partners/production-runs/:id/transfers — newest first. */
@Serializable
data class GoodsTransfersResponse(
    @SerialName("goods_transfers") val goodsTransfers: List<GoodsTransfer> = emptyList(),
)

/** One hop of a run's goods. */
@Serializable
data class GoodsTransfer(
    val id: String? = null,
    val quantity: Double? = null,
    @SerialName("to_location_id") val toLocationId: String? = null,
    /** Set on the customer leg (no location then). */
    @SerialName("to_order_id") val toOrderId: String? = null,
    val reason: String? = null,
    /** "draft" | "in_transit" | "delivered" | "cancelled". */
    val status: String? = null,
    /** "not_booked" | "booked" | "unresolved". */
    @SerialName("carrier_state") val carrierState: String? = null,
    val shipment: Shipment? = null,
    @SerialName("shipped_at") val shippedAt: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
) {
    @Serializable
    data class Shipment(
        val carrier: String? = null,
        val awb: String? = null,
        @SerialName("tracking_number") val trackingNumber: String? = null,
        @SerialName("tracking_url") val trackingUrl: String? = null,
        @SerialName("label_url") val labelUrl: String? = null,
        val status: String? = null,
    )
}

/** POST /partners/production-runs/:id/transfers. Nulls are left out. No
 *  destination is sent: the server uses the run's `send_to`. */
@Serializable
data class CreateGoodsTransferBody(
    /** "dtdc" | "delhivery" | "shiprocket"; null records the hop without a courier. */
    val carrier: String? = null,
    @SerialName("weight_grams") val weightGrams: Int? = null,
    @SerialName("dimensions_cm") val dimensionsCm: Dimensions? = null,
    val quantity: Double? = null,
    val notes: String? = null,
) {
    @Serializable
    data class Dimensions(
        val length: Double? = null,
        val breadth: Double? = null,
        val height: Double? = null,
    )
}

@Serializable
data class CreateGoodsTransferResponse(
    @SerialName("goods_transfer") val goodsTransfer: CreatedGoodsTransfer = CreatedGoodsTransfer(),
)

@Serializable
data class CreatedGoodsTransfer(
    @SerialName("transfer_id") val transferId: String? = null,
    val status: String? = null,
    val carrier: String? = null,
    val awb: String? = null,
    @SerialName("tracking_url") val trackingUrl: String? = null,
    @SerialName("label_url") val labelUrl: String? = null,
)

/** The screen's rules, kept free of Compose so they can be tested. */
object SendOnwards {
    /** The couriers this route books with (the order-shipment carrier list
     *  does not apply to a run's goods). */
    val CARRIERS: List<String> = listOf("dtdc", "delhivery", "shiprocket")

    /** DTDC books on the weight entered (the server would otherwise assume a
     *  default), so a DTDC booking needs one. Record-only and the other
     *  couriers keep it optional. */
    fun needsWeight(carrier: String?): Boolean = carrier == "dtdc"

    /** Whether the parcel is ready for [carrier]: a weight in grams above 0
     *  when the courier needs one. */
    fun isParcelReady(carrier: String?, weightGrams: Int?): Boolean =
        !needsWeight(carrier) || (weightGrams != null && weightGrams > 0)

    /** Offered once the work is finished or completed, never on a cancelled run. */
    fun isOffered(run: ProductionRun): Boolean =
        run.status != "cancelled" &&
            (run.status == "completed" || !run.finishedAt.isNullOrBlank())

    /** JYT has said where the goods go. */
    fun hasDestination(sendTo: RunSendTo?): Boolean =
        sendTo != null && !sendTo.kind.isNullOrBlank()

    /** What a courier still needs before it can be booked; empty = bookable. */
    fun missingForCourier(sendTo: RunSendTo?): List<String> =
        sendTo?.missing.orEmpty().map { it.trim() }.filter { it.isNotEmpty() }

    fun canBookCourier(sendTo: RunSendTo?): Boolean =
        hasDestination(sendTo) && missingForCourier(sendTo).isEmpty()

    fun destinationName(sendTo: RunSendTo): String =
        sendTo.name?.trim()?.takeIf { it.isNotEmpty() }
            ?: if (sendTo.kind == "customer") "Customer" else "JYT location"

    /** Street lines, then "City, State 176215"; blanks dropped. */
    fun addressLines(sendTo: RunSendTo): List<String> {
        fun clean(v: String?) = v?.trim()?.takeIf { it.isNotEmpty() }
        val cityLine = listOfNotNull(
            listOfNotNull(clean(sendTo.city), clean(sendTo.province)).joinToString(", ")
                .takeIf { it.isNotEmpty() },
            clean(sendTo.postalCode),
        ).joinToString(" ").takeIf { it.isNotEmpty() }
        return listOfNotNull(clean(sendTo.address1), clean(sendTo.address2), cityLine)
    }

    /** Where a past hop went, in the words the card uses. */
    fun hopDestination(transfer: GoodsTransfer, sendTo: RunSendTo?): String = when {
        transfer.toLocationId.isNullOrBlank() && !transfer.toOrderId.isNullOrBlank() -> "Customer"
        sendTo != null && !transfer.toLocationId.isNullOrBlank() &&
            transfer.toLocationId == sendTo.locationId -> destinationName(sendTo)
        transfer.toLocationId.isNullOrBlank() -> "Destination not recorded"
        else -> "Another location"
    }

    fun statusLabel(status: String?): String = when (status) {
        "draft" -> "Recorded"
        "in_transit" -> "On the way"
        "delivered" -> "Received"
        "cancelled" -> "Cancelled"
        else -> status.orEmpty().replace('_', ' ').replaceFirstChar { it.uppercase() }
    }

    /** "Delhivery · AWB 123", "No courier", or null when nothing is known. */
    fun carrierLine(transfer: GoodsTransfer): String? {
        val shipment = transfer.shipment
        if (shipment == null) {
            return if (transfer.carrierState == "unresolved") "Courier booked" else "No courier"
        }
        val number = shipment.awb?.trim()?.takeIf { it.isNotEmpty() }
            ?: shipment.trackingNumber?.trim()?.takeIf { it.isNotEmpty() }
        return listOfNotNull(
            carrierLabel(shipment.carrier).takeIf { it.isNotEmpty() },
            number?.let { "AWB $it" },
        ).joinToString(" · ").takeIf { it.isNotEmpty() }
    }
}
