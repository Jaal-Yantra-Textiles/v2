package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.net.URI
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

// Where a parcel is, in the same words as the partner web
// (`partner.designs.activity.parcel.*`, `partner.workOrders.indiaPost.*`),
// and the parcels of a design read from its plan.

/** The words every screen uses for a parcel. */
object ParcelWords {
    const val WAITING_FOR_JYT = "Waiting for JYT to confirm"
    const val WAITING_NOTE =
        "It isn't booked yet, so please wait. We'll message you when it's time to print and pack."
    const val NO_TRACKING = "Tracking not available yet"

    private val STATES = mapOf(
        "not_sent" to "Not sent yet",
        "sent" to "Sent",
        "on_the_way" to "On the way",
        "out_for_delivery" to "Out for delivery",
        "delivered_not_counted" to "Delivered, not counted in yet",
        "received" to "Received",
        "lost" to "Lost on the way",
    )

    /** A parcel with a number the courier has said nothing about reads
     *  "Tracking not available yet", never a state we do not know. Null for
     *  a state this app does not know. */
    fun status(state: String?, trackingNumber: String?, trackingAvailable: Boolean?): String? {
        val words = state?.let { STATES[it] } ?: return null
        val numbered = !trackingNumber.isNullOrBlank()
        return if (numbered && trackingAvailable == false && state != "received" && state != "lost") {
            NO_TRACKING
        } else words
    }

    /** https only, and nothing that carries a login. Null = not to be opened. */
    fun safeLink(raw: String?): String? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty() || text.length > 500) return null
        val uri = runCatching { URI(text) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (uri.host.isNullOrBlank() || uri.userInfo != null) return null
        return text
    }

    /** "2027-01-05" → "5 January 2027"; null when it is not a date. */
    fun longDate(ymd: String?): String? {
        if (ymd == null || ymd.length != 10) return null
        return runCatching {
            LocalDate.parse(ymd).format(DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH))
        }.getOrNull()
    }

    /** `partner.workOrders.indiaPost.ready` */
    fun readyNote(day: String): String =
        "Print the label, pack the parcel and keep it ready for the postman on $day."
}

/** One reading of a parcel (backend `fullfilled_orders/lib/parcel.ts`). */
@Serializable
data class Parcel(
    /** "not_sent" | "sent" | "on_the_way" | "out_for_delivery" |
     *  "delivered_not_counted" | "received" | "lost". */
    val state: String? = null,
    @SerialName("carrier_name") val carrierName: String? = null,
    @SerialName("tracking_number") val trackingNumber: String? = null,
    @SerialName("tracking_link") val trackingLink: String? = null,
    /** False: the courier has told us nothing about this parcel yet. */
    @SerialName("tracking_available") val trackingAvailable: Boolean? = null,
) {
    val statusText: String? get() = ParcelWords.status(state, trackingNumber, trackingAvailable)
}

/** An India Post parcel in JYT's account, as a partner may know it. */
@Serializable
data class CourierBooking(
    /** "waiting_confirm" | "confirmed" | "cancelled". */
    val state: String? = null,
    /** "YYYY-MM-DD". */
    @SerialName("pickup_date") val pickupDate: String? = null,
)

/** When India Post can collect (`pickupOffer` in the backend). */
@Serializable
data class IndiaPostOffer(
    @SerialName("first_date") val firstDate: String? = null,
    @SerialName("today_before") val todayBefore: String? = null,
    val windows: List<String>? = null,
) {
    /** The web's own two lines: with the postman's hours when known. */
    val pickupHint: String
        get() {
            val hours = windows.orEmpty().filter { it.isNotBlank() }
            return if (hours.isEmpty()) "The postman collects it from you."
            else "The postman collects it from you between ${hours.joinToString(", ")}."
        }
}

// ── A design's parcels (GET /partners/designs/:id/plan, design owner only) ──

@Serializable
data class DesignPlanResponse(val plan: DesignPlan? = null)

/** Only the steps that carry a parcel are read; the rest of the plan stays on the web. */
@Serializable
data class DesignPlan(val phases: List<Phase>? = null) {
    @Serializable
    data class Phase(
        /** "design" | "sample" | "full". */
        val key: String? = null,
        val steps: List<Step>? = null,
    )

    @Serializable
    data class Step(
        val id: String? = null,
        /** "fabric_courier" | "sample_courier" | "stage_courier" | "courier" … */
        val key: String? = null,
        val parcel: StepParcel? = null,
    )

    /** `boxOf` in the backend's `lib/design-plan.ts`: `carrier` is already a name. */
    @Serializable
    data class StepParcel(
        val state: String? = null,
        val carrier: String? = null,
        @SerialName("tracking_number") val trackingNumber: String? = null,
        @SerialName("tracking_url") val trackingUrl: String? = null,
        @SerialName("tracking_available") val trackingAvailable: Boolean? = null,
    )

    /** Every parcel on the design, in the order of the plan. */
    val parcels: List<DesignParcelRow>
        get() {
            val rows = mutableListOf<DesignParcelRow>()
            for (phase in phases.orEmpty()) {
                for (step in phase.steps.orEmpty()) {
                    val parcel = step.parcel ?: continue
                    val number = parcel.trackingNumber?.trim()?.takeIf { it.isNotEmpty() }
                    rows += DesignParcelRow(
                        id = step.id ?: "${phase.key}-${step.key}-${rows.size}",
                        title = step.key?.let { DesignParcelRow.TITLES[it] } ?: "Parcel",
                        phase = phase.key?.let { DesignParcelRow.PHASES[it] },
                        courier = carrierLabel(parcel.carrier),
                        trackingNumber = number,
                        link = ParcelWords.safeLink(parcel.trackingUrl),
                        status = ParcelWords.status(parcel.state, number, parcel.trackingAvailable),
                    )
                }
            }
            return rows
        }
}

/** One parcel as the design screen shows it. */
data class DesignParcelRow(
    val id: String,
    /** What this parcel is, in the partner web's words ("Send the sample to you"). */
    val title: String,
    /** "Sample" | "Full order"; null when the plan names neither. */
    val phase: String?,
    /** "India Post"; empty when no courier is named (handed over). */
    val courier: String,
    val trackingNumber: String?,
    val link: String?,
    /** "Not sent yet", "On the way", "Tracking not available yet"… */
    val status: String?,
) {
    /** "India Post · AWB 123", or null when neither is known. */
    val courierLine: String?
        get() = listOfNotNull(courier.takeIf { it.isNotEmpty() }, trackingNumber?.let { "AWB $it" })
            .joinToString(" · ").takeIf { it.isNotEmpty() }

    companion object {
        /** `partner.designs.activity.step.*` */
        val TITLES = mapOf(
            "fabric_courier" to "Send the fabric to the maker",
            "sample_courier" to "Send the sample to you",
            "stage_courier" to "Send the pieces to the next maker",
            "courier" to "Deliver to you",
        )

        /** `partner.designs.activity.phase.*` */
        val PHASES = mapOf("design" to "Design", "sample" to "Sample", "full" to "Full order")
    }
}
