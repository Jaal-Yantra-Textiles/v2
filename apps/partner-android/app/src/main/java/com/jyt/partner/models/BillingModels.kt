package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * #2732 — the seller and maker terms an existing partner must accept, as
 * GET /partners/details reports them. The version sent back on accept is
 * always the server's [currentVersion], never one baked into the app.
 */
@Serializable
data class TermsStatus(
    @SerialName("current_version") val currentVersion: String,
    val url: String,
    @SerialName("accepted_version") val acceptedVersion: String? = null,
    @SerialName("accepted_at") val acceptedAt: String? = null,
    @SerialName("needs_acceptance") val needsAcceptance: Boolean = false,
)

@Serializable
data class TermsResponse(
    val terms: TermsStatus? = null,
    /** #2732 — "Making and supplying for JYT"; asked only of partners JYT sends work to. */
    @SerialName("supply_terms") val supplyTerms: TermsStatus? = null,
)

/** Which terms document: the seller and maker terms, or the supply terms. */
enum class TermsKind(val wire: String) { SELLER("seller"), SUPPLY("supply") }

/** A document this partner still has to accept, seller terms first. */
data class PendingTerms(val kind: TermsKind, val status: TermsStatus)

fun TermsResponse.pending(): List<PendingTerms> = buildList {
    terms?.takeIf { it.needsAcceptance }?.let { add(PendingTerms(TermsKind.SELLER, it)) }
    supplyTerms?.takeIf { it.needsAcceptance }?.let { add(PendingTerms(TermsKind.SUPPLY, it)) }
}

@Serializable
/** The server requires an explicit `accepted: true` next to the version
 *  (backend api/partners/terms/validators.ts); the version alone is a 400. */
data class AcceptTermsBody(val version: String, val accepted: Boolean = true, val kind: String = "seller")

/** GET /partners/subscription — only what the plan screen shows. */
@Serializable
data class SubscriptionResponse(val subscription: PartnerSubscription? = null)

@Serializable
data class PartnerSubscription(
    val status: String,
    @SerialName("current_period_end") val currentPeriodEnd: String? = null,
    val plan: PartnerPlanSummary? = null,
)

@Serializable
data class PartnerPlanSummary(
    val name: String,
    val price: Double = 0.0,
    @SerialName("currency_code") val currencyCode: String = "inr",
    val interval: String = "monthly",
)

/** GET /partners/billing — the monthly bills and billing offers. */
@Serializable
data class PartnerBillingResponse(
    val bills: List<PartnerBill> = emptyList(),
    val offers: List<PartnerBillingOffer> = emptyList(),
)

@Serializable
data class PartnerBillLine(val type: String, val label: String, val amount: Double = 0.0)

@Serializable
data class PartnerBill(
    val id: String,
    @SerialName("period_start") val periodStart: String,
    @SerialName("period_end") val periodEnd: String? = null,
    @SerialName("currency_code") val currencyCode: String = "inr",
    val status: String,
    @SerialName("plan_amount") val planAmount: Double = 0.0,
    @SerialName("fees_amount") val feesAmount: Double = 0.0,
    @SerialName("discount_amount") val discountAmount: Double = 0.0,
    @SerialName("deducted_amount") val deductedAmount: Double = 0.0,
    @SerialName("amount_due") val amountDue: Double = 0.0,
    val lines: List<PartnerBillLine> = emptyList(),
    @SerialName("pay_url") val payUrl: String? = null,
    @SerialName("sent_at") val sentAt: String? = null,
    @SerialName("paid_at") val paidAt: String? = null,
) {
    val isOpen get() = status == "open"
    val total get() = planAmount + feesAmount - discountAmount
}

@Serializable
data class PartnerBillingOffer(
    val id: String,
    val kind: String,
    val value: Double = 0.0,
    val remaining: Double? = null,
    val status: String,
    val reason: String = "",
    @SerialName("expires_at") val expiresAt: String? = null,
)

/** Plain wording shared with the web portal (partner-ui monthly-bills.tsx). */
object BillingText {
    /** The bill is due 14 days after it is sent (backend lib/partner-bill-payment.ts). */
    const val DUE_DAYS = 14

    private fun utc(pattern: String) =
        SimpleDateFormat(pattern, Locale.UK).apply { timeZone = TimeZone.getTimeZone("UTC") }

    /** "December 2026" — the month the bill covers, read in UTC. */
    fun month(periodStart: String): String =
        ApiDate.parse(periodStart)?.let { utc("MMMM yyyy").format(it) } ?: "—"

    fun dayMonth(raw: String?): String? =
        ApiDate.parse(raw)?.let { utc("d MMMM").format(it) }

    fun dueDate(sentAt: String?): String? {
        val sent = ApiDate.parse(sentAt) ?: return null
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            time = sent
            add(Calendar.DAY_OF_MONTH, DUE_DAYS)
        }
        return utc("d MMMM").format(cal.time)
    }

    private fun n(v: Double) = if (v % 1.0 == 0.0) v.toLong().toString() else v.toString()
    private fun plural(count: Double, word: String) = "${n(count)} $word${if (count == 1.0) "" else "s"}"

    fun offer(o: PartnerBillingOffer, money: (Double) -> String): String = when (o.kind) {
        "free_plan_months" ->
            if (o.status == "active") "${plural(o.remaining ?: o.value, "free plan month")} left"
            else "${plural(o.value, "free plan month")}, used"
        "fees_percent_off" ->
            "${n(o.value)}% off the commission" +
                (if (o.remaining != null && o.status == "active") " on your next ${plural(o.remaining, "bill")}" else "")
        else -> "${money(o.value)} off ${if (o.status == "active") "your next bill" else "a bill"}"
    }

    fun interval(interval: String) = if (interval == "yearly") "year" else "month"

    @Suppress("unused")
    fun date(d: Date) = utc("d MMMM yyyy").format(d)
}
