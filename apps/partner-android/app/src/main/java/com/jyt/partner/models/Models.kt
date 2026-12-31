package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// The partner API contract for design orders — the Kotlin mirror of the iOS
// app's Models.swift and the backend `/partners/orders?kind=design` surface.
// Dates stay raw strings in the models and parse through [parseApiDate],
// which handles both ISO-8601 and the JS `Date.toString()` format some
// design routes emit.

@Serializable
data class OrderDesignSummary(
    val id: String,
    val name: String? = null,
    val thumbnail: String? = null,
)

@Serializable
enum class WorkStatus(val label: String) {
    @SerialName("assigned") ASSIGNED("Assigned"),
    @SerialName("accepted") ACCEPTED("Accepted"),
    @SerialName("in_progress") IN_PROGRESS("In Progress"),
    @SerialName("partial") PARTIAL("Partial"),
    @SerialName("finished") FINISHED("Finished"),
    @SerialName("completed") COMPLETED("Completed"),
    @SerialName("declined") DECLINED("Declined"),
    @SerialName("cancelled") CANCELLED("Cancelled"),
    // #2948 — the one Orders list also holds rows that are not work orders.
    /** A design the partner made that is not on any order yet. */
    @SerialName("not_ordered") NOT_ORDERED("Not ordered yet"),
    /** Incoming delivery: goods JYT sends to the partner's warehouse. */
    @SerialName("on_the_way") ON_THE_WAY("On the way"),
    @SerialName("received") RECEIVED("Received"),
    /** Ship for sellers: a drop-ship order for another seller. */
    @SerialName("new") NEW("New"),
    @SerialName("label_booked") LABEL_BOOKED("Label booked"),
    @SerialName("shipped") SHIPPED("Shipped"),
    @SerialName("delivered") DELIVERED("Delivered");

    companion object {
        fun from(raw: String?): WorkStatus? =
            raw?.let { entries.firstOrNull { e -> e.name.equals(it, ignoreCase = true) } }
    }
}

@Serializable
data class UnifiedOrderStatus(
    @SerialName("partner_status") val partnerStatus: String? = null,
)

/** The typed order-kind sidecar: "collated" (one order, many designs — a
 *  bundle) or "per_run". Served by both the list and detail routes. */
@Serializable
data class UnifiedOrderKind(val kind: String? = null)

@Serializable
data class PartnerOrder(
    val id: String,
    /** #2948 — null on the rows that are not numbered orders (a design not
     *  ordered yet, an incoming delivery, a drop-ship order); their `total`
     *  is null too and decodes as 0.0, so it is never shown for them. */
    @SerialName("display_id") val displayId: Int? = null,
    val status: String = "",
    @SerialName("payment_status") val paymentStatus: String? = null,
    @SerialName("fulfillment_status") val fulfillmentStatus: String? = null,
    val email: String? = null,
    val total: Double = 0.0,
    @SerialName("currency_code") val currencyCode: String? = null,
    /** Design work orders: what the job should pay. Read by [ExpectedPay.from]. */
    @SerialName("expected_pay") val expectedPay: JsonElement? = null,
    @SerialName("created_at") val createdAt: String? = null,
    /** Present on LIST rows, absent on the detail read. */
    val designs: List<OrderDesignSummary>? = null,
    /** Line items (present on the detail read). */
    val items: List<PartnerOrderItem>? = null,
    /** Run refs attached by the detail read — the matching production runs. */
    @SerialName("production_runs") val productionRuns: List<ProductionRunRef>? = null,
    @SerialName("unified_order_status") val unifiedOrderStatus: UnifiedOrderStatus? = null,
    @SerialName("unified_order_kind") val unifiedOrderKind: UnifiedOrderKind? = null,
    /** Kept raw — read only for the pre-sidecar `collated_design_order` flag. */
    val metadata: JsonObject? = null,
    /** "retail" | "design" | "inventory" — tagged by the server on kind=all lists. */
    @SerialName("order_kind") val orderKind: String? = null,
    /** #2948 — the partner-web path the row opens, and its one-line title
     *  ("For <seller> · 3 pieces"), on the rows that are not orders. */
    val link: String? = null,
    val title: String? = null,
    /** Inventory rows: the inventory order this row stands for. */
    @SerialName("inventory_orders") val inventoryOrders: List<OrderRef>? = null,
    val customer: OrderCustomer? = null,
    @SerialName("shipping_address") val shippingAddress: OrderAddress? = null,
    val subtotal: Double? = null,
    @SerialName("tax_total") val taxTotal: Double? = null,
    @SerialName("shipping_total") val shippingTotal: Double? = null,
    @SerialName("discount_total") val discountTotal: Double? = null,
) {
    /** A design not ordered yet (#2948): opens the design itself. */
    val isDesignDraft: Boolean get() = orderKind == "design_draft"

    /** Which kind of order this row is; untagged rows are judged by shape. */
    val kind: OrderKind
        get() = when (orderKind) {
            // The rows that are not orders carry their own kind (#2948).
            "dropship" -> OrderKind.SHIP_FOR_SELLERS
            "incoming" -> OrderKind.INCOMING
            "design_draft" -> OrderKind.DESIGN
            "retail" -> OrderKind.RETAIL
            "inventory" -> OrderKind.INVENTORY
            "design" -> OrderKind.DESIGN
            else -> when {
                !inventoryOrders.isNullOrEmpty() -> OrderKind.INVENTORY
                designs != null || unifiedOrderStatus != null -> OrderKind.DESIGN
                else -> OrderKind.RETAIL
            }
        }

    val workStatus: WorkStatus?
        get() = WorkStatus.from(unifiedOrderStatus?.partnerStatus)

    /**
     * A bundle: one collated work order carrying many designs (the web's
     * isCollatedOrder). An ABSENT kind means "nobody said" — orders from
     * before the sidecar — so it falls back to the metadata flag; only an
     * explicit "per_run" may mean per-run, or a bundle would render as its
     * first design alone.
     */
    val isCollated: Boolean
        get() = when (unifiedOrderKind?.kind) {
            "collated" -> true
            "per_run" -> false
            // Boolean true only, like the web's `=== true` — not the string "true".
            else -> (metadata?.get("collated_design_order") as? JsonPrimitive)
                ?.let { !it.isString && it.content == "true" } == true
        }
}

@Serializable
data class ProductionRunRef(val id: String)

@Serializable
data class PartnerOrderItem(
    val id: String,
    val title: String? = null,
    val subtitle: String? = null,
    val thumbnail: String? = null,
    val quantity: Int = 0,
    val total: Double = 0.0,
    /** The work-order line's design — a typed column on the detail read.
     *  (`metadata.design_id` is only a compatibility echo; don't read it.) */
    @SerialName("design_id") val designId: String? = null,
)

/**
 * The design an order is for. The order DETAIL read carries no `designs` list
 * (only list rows do), so: the line's typed `design_id`, then a production
 * run's `design_id`, then the list-row summary.
 */
fun PartnerOrder.resolveDesignId(runs: List<com.jyt.partner.models.ProductionRun>): String? =
    items.orEmpty().firstNotNullOfOrNull { it.designId }
        ?: runs.firstNotNullOfOrNull { it.designId }
        ?: designs?.firstOrNull()?.id

@Serializable
data class OrderRef(val id: String)

@Serializable
data class OrderCustomer(
    @SerialName("first_name") val firstName: String? = null,
    @SerialName("last_name") val lastName: String? = null,
    val email: String? = null,
    val phone: String? = null,
    @SerialName("company_name") val companyName: String? = null,
) {
    val displayName: String?
        get() = listOfNotNull(firstName, lastName).joinToString(" ").trim().ifBlank { null }
            ?: companyName?.takeIf { it.isNotBlank() } ?: email
}

@Serializable
data class OrderAddress(
    @SerialName("first_name") val firstName: String? = null,
    @SerialName("last_name") val lastName: String? = null,
    val company: String? = null,
    @SerialName("address_1") val address1: String? = null,
    @SerialName("address_2") val address2: String? = null,
    val city: String? = null,
    val province: String? = null,
    @SerialName("postal_code") val postalCode: String? = null,
    @SerialName("country_code") val countryCode: String? = null,
    val phone: String? = null,
) {
    val name: String? get() = listOfNotNull(firstName, lastName).joinToString(" ").trim().ifBlank { null }
    /** "Ahmedabad, GJ" for a list row. */
    val place: String? get() = listOfNotNull(city, province).filter { it.isNotBlank() }.joinToString(", ").ifBlank { null }
    val lines: List<String>
        get() = listOfNotNull(
            company, address1, address2,
            listOfNotNull(city, province, postalCode).filter { it.isNotBlank() }.joinToString(" ").ifBlank { null },
            countryCode?.uppercase(),
        ).filter { it.isNotBlank() }
}

/** The three kinds of order a partner sees under one Orders tab. */
/** #2948 — the Type filter on the one Orders list; `query` is the `?kind=`. */
enum class OrderKind(val label: String, val filterLabel: String, val query: String) {
    RETAIL("Retail", "Retail", "retail"),
    DESIGN("Design", "Design", "design"),
    INVENTORY("Inventory", "Inventory", "inventory"),
    SHIP_FOR_SELLERS("Ship for seller", "Ship for sellers", "ship_for_sellers"),
    INCOMING("Incoming", "Incoming deliveries", "incoming"),
}

@Serializable
data class PartnerOrderListResponse(
    val orders: List<PartnerOrder>,
    val count: Int,
    val offset: Int,
    val limit: Int,
)

@Serializable
data class PartnerOrderDetailResponse(val order: PartnerOrder)

@Serializable
data class PartnerMe(
    val admin: Admin? = null,
    @SerialName("partner_id") val partnerId: String? = null,
    /** The partner's persona ("seller" | "manufacturer" | "individual" |
     *  "designer") — drives which tabs the app shows, the same field the
     *  partner-ui's resolveWorkspaceType routes on. */
    @SerialName("workspace_type") val workspaceType: String? = null,
) {
    @Serializable
    data class Admin(
        val id: String = "",
        val email: String = "",
        @SerialName("first_name") val firstName: String? = null,
        @SerialName("last_name") val lastName: String? = null,
        val role: String? = null,
    )

    /** "E2E Partner" from first/last name, falling back to the email. */
    val displayName: String
        get() {
            val joined = listOfNotNull(admin?.firstName, admin?.lastName)
                .joinToString(" ")
                .trim()
            return joined.ifEmpty { admin?.email ?: "Partner" }
        }
}

/** A wrapper carrying the caller-facing failure — the Swift PartnerError. */
sealed class PartnerException(message: String) : Exception(message) {
    object InvalidResponse : PartnerException("The server sent an unexpected response.")
    class Decoding(detail: String) : PartnerException("The server sent an unexpected response ($detail).")
    /** [serverMessage] is the backend's own text, kept for callers that
     *  need more than the generic 401 wording (phone login: locked vs wrong PIN). */
    /** A 401 the token refresh could not recover from — the session is over
     *  and the app signs out (PartnerApi.sessionExpired fires alongside). */
    object SessionExpired : PartnerException("Your session expired, please sign in again.")
    class Http(val status: Int, val serverMessage: String) : PartnerException(
        if (status == 401) "Invalid email or password."
        else serverMessage.ifEmpty { "Something went wrong (error $status). Please try again." }
    )
}

object ApiDate {
    private val iso by lazy {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US).apply {
            isLenient = true
        }
    }
    private val isoNoMillis by lazy {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).apply {
            isLenient = true
        }
    }

    /** JS `Date.toString()` — "Wed Sep 23 2026 09:18:09 GMT+1000 (AEST)" —
     *  parsed on its own terms after stripping the trailing zone name. */
    private val js by lazy {
        SimpleDateFormat("EEE MMM dd yyyy HH:mm:ss 'GMT'Z", Locale.US)
    }

    /** Parse without throwing: each format is tried in turn and a mismatch
     *  falls through to the next (the throwing `parse(String)` crashed on
     *  the first mismatch, so an ISO date without millis — or a JS-format
     *  date — took the whole composable down instead of rendering "—"). */
    fun parse(raw: String?): Date? {
        if (raw.isNullOrBlank()) return null
        val pos = java.text.ParsePosition(0)
        iso.parse(raw, pos)?.let { return it }
        pos.index = 0
        isoNoMillis.parse(raw, pos)?.let { return it }
        val candidate = raw.substringBefore(" (")
        pos.index = 0
        return js.parse(candidate, pos)
    }
}

fun formatDate(date: Date?): String {
    if (date == null) return "—"
    return SimpleDateFormat("MMM d, yyyy", Locale.US).format(date)
}
