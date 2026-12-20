package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * #2856 — buying requests (producer enquiries). A producer asks JYT to source
 * something; invited suppliers answer with quotes. One endpoint, two readers:
 * `role=buyer` is the producer's view (every quote), `role=supplier` an
 * invited supplier's (its own row only, no quotes).
 *
 * Mirrors partner-ui's hooks/api/partner-enquiries.tsx. Everything the
 * server may leave out is nullable with a default, so decoding stays lenient.
 */

@Serializable
data class EnquiryPartnerRef(
    val id: String? = null,
    val name: String? = null,
    val handle: String? = null,
)

@Serializable
data class EnquirySupplier(
    val id: String = "",
    @SerialName("supplier_partner_id") val supplierPartnerId: String? = null,
    @SerialName("supplier_partner") val supplierPartner: EnquiryPartnerRef? = null,
    /** invited | quoted | declined */
    val status: String = "invited",
    @SerialName("quote_id") val quoteId: String? = null,
)

@Serializable
data class EnquiryQuoteLine(
    @SerialName("variant_id") val variantId: String? = null,
    @SerialName("product_id") val productId: String? = null,
    val title: String? = null,
    val thumbnail: String? = null,
    val quantity: Double = 0.0,
    @SerialName("quoted_unit_amount") val quotedUnitAmount: Double? = null,
    @SerialName("quoted_subtotal") val quotedSubtotal: Double? = null,
)

@Serializable
data class EnquiryQuoteTax(
    val status: String? = null,
    val total: Double? = null,
    val inclusive: Boolean = false,
)

@Serializable
data class EnquiryQuotePayment(
    /** storefront | jyt_link */
    val via: String? = null,
    @SerialName("order_id") val orderId: String? = null,
    @SerialName("link_sent_at") val linkSentAt: String? = null,
)

@Serializable
data class EnquiryQuote(
    val id: String = "",
    @SerialName("partner_id") val partnerId: String? = null,
    @SerialName("supplier_name") val supplierName: String? = null,
    val status: String = "active",
    @SerialName("status_effective") val statusEffective: String? = null,
    @SerialName("currency_code") val currencyCode: String = "inr",
    @SerialName("quoted_subtotal") val quotedSubtotal: Double? = null,
    @SerialName("quoted_freight") val quotedFreight: Double? = null,
    @SerialName("quoted_landed_total") val quotedLandedTotal: Double? = null,
    val tax: EnquiryQuoteTax? = null,
    @SerialName("gross_total") val grossTotal: Double? = null,
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("accepted_cart_id") val acceptedCartId: String? = null,
    val payment: EnquiryQuotePayment? = null,
    val lines: List<EnquiryQuoteLine> = emptyList(),
    /** producer | customer. "customer" = emailed to the producer's own customer. Absent on older backends. */
    @SerialName("addressed_to") val addressedTo: String? = null,
    @SerialName("sent_to_name") val sentToName: String? = null,
    @SerialName("sent_to_email") val sentToEmail: String? = null,
    /** First time the link was opened; null = not opened yet. */
    @SerialName("viewed_at") val viewedAt: String? = null,
) {
    val isAccepted: Boolean get() = !acceptedCartId.isNullOrBlank()

    /** Sent to the producer's customer: she accepts from her email; the producer has no Accept. */
    val isToCustomer: Boolean get() = addressedTo == "customer"

    /** "Sent to Richa · opened" / "Accepted by Richa". */
    val customerStatusLine: String
        get() {
            val who = sentToName?.trim()?.takeIf { it.isNotEmpty() } ?: "your customer"
            if (isAccepted) return "Accepted by $who"
            return if (viewedAt != null) "Sent to $who · opened" else "Sent to $who · not opened yet"
        }
}

@Serializable
data class PartnerEnquiry(
    val id: String,
    @SerialName("buyer_partner_id") val buyerPartnerId: String? = null,
    @SerialName("buyer_partner") val buyerPartner: EnquiryPartnerRef? = null,
    val title: String = "",
    val details: String? = null,
    val quantity: Double? = null,
    /** ISO-2, lower case. */
    @SerialName("destination_country_code") val destinationCountryCode: String? = null,
    /** The producer's own customer the goods are for. */
    @SerialName("for_customer_name") val forCustomerName: String? = null,
    /** Set = suppliers' quotes go to this customer, who pays the supplier directly. */
    @SerialName("for_customer_email") val forCustomerEmail: String? = null,
    @SerialName("for_customer_phone") val forCustomerPhone: String? = null,
    @SerialName("ship_to_address_1") val shipToAddress1: String? = null,
    @SerialName("ship_to_city") val shipToCity: String? = null,
    @SerialName("ship_to_postal_code") val shipToPostalCode: String? = null,
    /** producer | customer — the server's reading of the above. */
    @SerialName("quotes_go_to") val quotesGoTo: String? = null,
    /** open | closed | cancelled */
    val status: String = "open",
    @SerialName("created_by_type") val createdByType: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
    /** As a supplier this holds only MY row. */
    val suppliers: List<EnquirySupplier> = emptyList(),
    /** Only on the buyer's read. */
    val quotes: List<EnquiryQuote>? = null,
) {
    /** Quotes on this request go to the producer's customer, not the producer. */
    val quotesGoToCustomer: Boolean
        get() = quotesGoTo?.let { it == "customer" } ?: !forCustomerEmail.isNullOrBlank()
}

@Serializable
data class PartnerEnquiryListResponse(
    val enquiries: List<PartnerEnquiry> = emptyList(),
    val count: Int = 0,
    val limit: Int? = null,
    val offset: Int? = null,
)

@Serializable
data class PartnerEnquiryDetailResponse(
    val enquiry: PartnerEnquiry? = null,
    /** buyer | supplier */
    val role: String? = null,
)

@Serializable
data class PartnerEnquiryResponse(val enquiry: PartnerEnquiry? = null)

@Serializable
data class AcceptEnquiryQuoteResponse(
    /** Null when the supplier has no shop: JYT emails a payment link instead. */
    @SerialName("checkout_url") val checkoutUrl: String? = null,
    @SerialName("payment_via") val paymentVia: String? = null,
)

enum class EnquiryRole(val query: String, val label: String) {
    BUYER("buyer", "Your requests"),
    SUPPLIER("supplier", "Sent to you"),
}

/** The lowest landed total among the quotes that still stand. */
sealed interface BestQuote {
    data object None : BestQuote
    data object MixedCurrencies : BestQuote
    data class Best(val amount: Double, val currencyCode: String, val quoteId: String) : BestQuote
}

data class QuoteGstLine(val label: String, val value: String, val total: String?)

/**
 * Pure helpers — a port of partner-ui's routes/orders/common/enquiry-helpers.ts
 * (quoteEffectiveStatus, canAcceptQuote, bestLandedQuote, mySupplierRow,
 * enquirySummaryLine, quoteGstLine). Same rules, so the app and web agree.
 */
object EnquiryRules {
    /** Whether a quote still stands. `status_effective` wins; else `status`
     *  + `expires_at`, with `<=` like the server. */
    fun quoteEffectiveStatus(quote: EnquiryQuote, now: Long = System.currentTimeMillis()): String {
        quote.statusEffective?.takeIf { it.isNotEmpty() }?.let { return it }
        if (quote.status != "active") return quote.status
        val expires = quote.expiresAt?.let { ApiDate.parse(it) }?.time
        return if (expires != null && expires <= now) "expired" else "active"
    }

    /** A quote the buyer can still press "Accept & pay" on. */
    /** Never on a quote sent to the producer's customer: she accepts from her email. */
    fun canAcceptQuote(quote: EnquiryQuote, now: Long = System.currentTimeMillis()): Boolean =
        !quote.isToCustomer && !quote.isAccepted && quoteEffectiveStatus(quote, now) == "active"

    /** Only compared within one currency: mixed currencies say so instead. */
    fun bestLandedQuote(quotes: List<EnquiryQuote>?, now: Long = System.currentTimeMillis()): BestQuote {
        val priced = quotes.orEmpty().filter {
            it.quotedLandedTotal != null && quoteEffectiveStatus(it, now) == "active"
        }
        if (priced.isEmpty()) return BestQuote.None
        if (priced.map { it.currencyCode.lowercase() }.toSet().size > 1) return BestQuote.MixedCurrencies
        val best = priced.minBy { it.quotedLandedTotal ?: Double.MAX_VALUE }
        return BestQuote.Best(best.quotedLandedTotal ?: 0.0, best.currencyCode, best.id)
    }

    /** As a supplier the backend returns ONLY my row, so it is the first one;
     *  the partner id is matched when given. */
    fun mySupplierRow(enquiry: PartnerEnquiry, partnerId: String? = null): EnquirySupplier? {
        if (!partnerId.isNullOrEmpty()) return enquiry.suppliers.firstOrNull { it.supplierPartnerId == partnerId }
        return enquiry.suppliers.firstOrNull()
    }

    /** "Qty 5 · to AU" — the one-line summary of the ask. */
    fun enquirySummaryLine(enquiry: PartnerEnquiry): String = listOfNotNull(
        enquiry.quantity?.let { "Qty ${plainNumber(it)}" },
        enquiry.destinationCountryCode?.takeIf { it.isNotEmpty() }?.let { "to ${it.uppercase()}" },
    ).joinToString(" · ")

    /** #2858 — the quote's GST and the total the producer pays. Inclusive
     *  prices already contain the GST; no figure is invented when the quote
     *  never worked tax out. */
    fun quoteGstLine(quote: EnquiryQuote, money: (Double?) -> String): QuoteGstLine {
        val t = quote.tax
        val gross = quote.grossTotal
        return when {
            t?.status == "zero_rated_export" -> QuoteGstLine("GST", "None (export)", money(gross))
            t?.status == "not_applicable" -> QuoteGstLine("GST", "Not applicable", money(gross))
            t?.status == "calculated" && t.total != null && gross != null ->
                if (t.inclusive) QuoteGstLine("GST (included)", money(t.total), money(gross))
                else QuoteGstLine("GST", "+ ${money(t.total)}", money(gross))
            else -> QuoteGstLine("GST", "Added when you pay", null)
        }
    }

    /** What the producer agrees to pay; without a GST figure, GST comes on top. */
    fun payTotal(quote: EnquiryQuote, money: (Double?) -> String): String =
        quoteGstLine(quote, money).total ?: "${money(quote.quotedLandedTotal)} + GST"

    /** Partner web's EnquiryStatusBadge words. */
    fun enquiryStatusLabel(status: String): String = when (status) {
        "open" -> "Open"
        "cancelled" -> "Cancelled"
        else -> "Closed"
    }

    /** Partner web's SupplierRowBadge words; [forBuyer] = InvitedSupplierBadge
     *  (the producer looking at who JYT asked). */
    fun supplierStatusLabel(status: String, forBuyer: Boolean = false): String = when (status) {
        "quoted" -> "Quoted"
        "declined" -> "Declined"
        else -> if (forBuyer) "Waiting for a quote" else "Waiting for your quote"
    }

    /** Partner web's QuoteStatusBadge words. */
    fun quoteStatusLabel(status: String, accepted: Boolean): String = when {
        accepted -> "Accepted"
        status == "active" -> "Active"
        status == "expired" -> "Expired"
        status == "superseded" -> "Superseded"
        status == "revoked" -> "Withdrawn"
        else -> status
    }

    private fun plainNumber(value: Double): String =
        if (value == value.toLong().toDouble()) value.toLong().toString() else value.toString()
}
