package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * #1389 — a partner's own B2B quotes (Orders › Quotes & requests). Mirrors
 * partner-ui's hooks/api/partner-quotes.tsx.
 *
 * 🔴 Shipped apps decode every list row: EVERY field is nullable or has a
 * default, and money is [FlexibleDouble] (bigNumber columns arrive as a
 * number, a numeric string or worse). One odd row — no buyer, no total, a
 * null customer — must never fail the whole list (partner web's quote page
 * crashed on exactly that, 2026-12-20).
 */

@Serializable
data class PartnerQuoteLine(
    val id: String? = null,
    @SerialName("variant_id") val variantId: String? = null,
    @SerialName("product_id") val productId: String? = null,
    val quantity: FlexibleDouble? = null,
    val position: Int? = null,
    @SerialName("quoted_unit_amount") val quotedUnitAmount: FlexibleDouble? = null,
    @SerialName("quoted_subtotal") val quotedSubtotal: FlexibleDouble? = null,
    @SerialName("quoted_unit_weight_grams") val quotedUnitWeightGrams: FlexibleDouble? = null,
    /** variant | product | manual */
    @SerialName("quoted_weight_source") val quotedWeightSource: String? = null,
    val note: String? = null,
)

/** What the buyer still owes on an accepted quote (#1439 S11). */
@Serializable
data class PartnerQuotePaymentSchedule(
    val id: String? = null,
    @SerialName("currency_code") val currencyCode: String? = null,
    @SerialName("total_due") val totalDue: FlexibleDouble? = null,
    @SerialName("deposit_pct") val depositPct: FlexibleDouble? = null,
    @SerialName("deposit_amount") val depositAmount: FlexibleDouble? = null,
    /** pending | paid | failed | waived */
    @SerialName("deposit_status") val depositStatus: String? = null,
    @SerialName("balance_amount") val balanceAmount: FlexibleDouble? = null,
    /** not_due | due | paid | failed | waived */
    @SerialName("balance_status") val balanceStatus: String? = null,
    /** payu | stripe | manual */
    val rail: String? = null,
)

@Serializable
data class PartnerQuoteEvent(
    val id: String? = null,
    val type: String? = null,
    /** partner | admin | buyer | system */
    @SerialName("actor_type") val actorType: String? = null,
    val message: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
)

@Serializable
data class PartnerQuote(
    val id: String = "",
    @SerialName("partner_id") val partnerId: String? = null,
    val lines: List<PartnerQuoteLine>? = null,

    @SerialName("destination_country_code") val destinationCountryCode: String? = null,
    @SerialName("destination_postal_code") val destinationPostalCode: String? = null,
    @SerialName("destination_city") val destinationCity: String? = null,

    @SerialName("currency_code") val currencyCode: String? = null,

    @SerialName("recipient_name") val recipientName: String? = null,
    @SerialName("recipient_company") val recipientCompany: String? = null,
    @SerialName("email_sent_to") val emailSentTo: String? = null,
    @SerialName("partner_note") val partnerNote: String? = null,

    @SerialName("quoted_subtotal") val quotedSubtotal: FlexibleDouble? = null,
    @SerialName("quoted_freight") val quotedFreight: FlexibleDouble? = null,
    /** estimated | manual */
    @SerialName("quoted_freight_source") val quotedFreightSource: String? = null,
    @SerialName("quoted_freight_basis") val quotedFreightBasis: String? = null,
    @SerialName("quoted_landed_total") val quotedLandedTotal: FlexibleDouble? = null,

    @SerialName("quoted_tax_total") val quotedTaxTotal: FlexibleDouble? = null,
    @SerialName("quoted_tax_inclusive") val quotedTaxInclusive: Boolean? = null,
    @SerialName("quoted_tax_status") val quotedTaxStatus: String? = null,
    @SerialName("quoted_tax_reason") val quotedTaxReason: String? = null,

    /** Stored: active | revoked | superseded. */
    val status: String? = null,
    /** What `status` means today (#1510): adds `expired`. The server's word wins. */
    @SerialName("status_effective") val statusEffective: String? = null,
    @SerialName("expires_at") val expiresAt: String? = null,

    /** Null = no terms named (platform default applies); 0 = nothing up front. */
    @SerialName("deposit_pct") val depositPct: FlexibleDouble? = null,
    @SerialName("accepted_cart_id") val acceptedCartId: String? = null,
    @SerialName("accepted_at") val acceptedAt: String? = null,
    /** Detail read only, and only once accepted. */
    @SerialName("payment_schedule") val paymentSchedule: PartnerQuotePaymentSchedule? = null,

    @SerialName("last_viewed_at") val lastViewedAt: String? = null,
    @SerialName("view_count") val viewCount: Int? = null,
    @SerialName("created_at") val createdAt: String? = null,

    /** Detail read only. */
    val events: List<PartnerQuoteEvent>? = null,
)

@Serializable
data class PartnerQuoteListResponse(
    val quotes: List<PartnerQuote> = emptyList(),
    val count: Int = 0,
    val limit: Int? = null,
    val offset: Int? = null,
)

@Serializable
data class PartnerQuoteDetailResponse(val quote: PartnerQuote? = null)

/**
 * Pure helpers — the rules partner web's quote-list-table.tsx and
 * quote-detail.tsx apply, so the app and web say the same words.
 */
object QuoteRules {
    /** The badge word. `status_effective` wins; else `status` + `expires_at`,
     *  with `<=` like the server (#1510). */
    fun effectiveStatus(quote: PartnerQuote, now: Long = System.currentTimeMillis()): String {
        quote.statusEffective?.takeIf { it.isNotEmpty() }?.let { return it }
        val stored = quote.status?.takeIf { it.isNotEmpty() } ?: "active"
        if (stored != "active") return stored
        val expires = quote.expiresAt?.let { ApiDate.parse(it) }?.time
        return if (expires != null && expires <= now) "expired" else "active"
    }

    /** Web's StatusBadge words on the quote pages ("Revoked", not "Withdrawn"). */
    fun statusLabel(status: String): String = when (status) {
        "revoked" -> "Revoked"
        "superseded" -> "Superseded"
        "expired" -> "Expired"
        "active" -> "Active"
        else -> status.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }

    fun isAccepted(quote: PartnerQuote): Boolean = !quote.acceptedAt.isNullOrBlank()

    /** Withdraw is offered only while there is something to withdraw: an
     *  accepted quote is an operator's to unwind (the route refuses it). */
    fun canRevoke(quote: PartnerQuote): Boolean =
        effectiveStatus(quote) == "active" && !isAccepted(quote)

    /** Company, else name — null when the quote names neither. */
    fun buyer(quote: PartnerQuote): String? =
        quote.recipientCompany?.takeIf { it.isNotBlank() }
            ?: quote.recipientName?.takeIf { it.isNotBlank() }

    /** "1 line · 5 units" / "3 lines · 40 units". */
    fun linesSummary(quote: PartnerQuote): String {
        val lines = quote.lines.orEmpty()
        val units = lines.sumOf { it.quantity?.value ?: 0.0 }
        val u = plainNumber(units)
        return if (lines.size == 1) "1 line · $u units" else "${lines.size} lines · $u units"
    }

    /** "Not opened" / "1 view" / "4 views". */
    fun viewsLabel(quote: PartnerQuote): String = when (val n = quote.viewCount ?: 0) {
        0 -> "Not opened"
        1 -> "1 view"
        else -> "$n views"
    }

    /** Null and 0 are different answers (#1439 S11). */
    fun depositTerms(quote: PartnerQuote): String =
        quote.depositPct?.value?.let { "${plainNumber(it)}%" } ?: "Default (30%)"

    fun destination(quote: PartnerQuote): String = listOfNotNull(
        quote.destinationCountryCode?.takeIf { it.isNotBlank() }?.uppercase(),
        quote.destinationPostalCode?.takeIf { it.isNotBlank() },
    ).joinToString(" ").ifEmpty { "—" }

    fun taxLabel(quote: PartnerQuote): String =
        if (quote.quotedTaxInclusive == true) "Tax (included in price)" else "Tax"

    fun taxStatusLabel(status: String): String = status.replace('_', ' ')

    fun paymentStatusLabel(status: String): String = status.replaceFirst('_', ' ')

    fun railLabel(rail: String?): String = when (rail) {
        "payu" -> "PayU"
        "stripe" -> "Stripe"
        "manual" -> "Off-platform"
        null, "" -> "—"
        else -> rail
    }

    fun actorLabel(actor: String?): String = when (actor) {
        "partner" -> "You"
        "admin" -> "Admin"
        "buyer" -> "Buyer"
        "system" -> "System"
        null, "" -> "—"
        else -> actor
    }

    fun plainNumber(value: Double): String =
        if (value == value.toLong().toDouble()) value.toLong().toString() else value.toString()
}
