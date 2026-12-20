package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.util.Locale

/**
 * Send a quote on a buying request from the app (#2856) — the pure rules
 * behind the one-page form. A port of partner-ui's
 * routes/orders/quote-create/components/enquiry-quote-form/enquiry-quote.ts,
 * so the app and web send the same body for the same answers.
 *
 * The form keeps what the partner typed as TEXT; every number is read through
 * [parseAmount], where blank is "no value" and never a zero.
 */

// ── Wire bodies (POST /partners/quotes/readiness, POST /partners/quotes) ──

@Serializable
data class QuoteLineBody(
    @SerialName("variant_id") val variantId: String,
    val quantity: Int,
    val position: Int? = null,
    /** In the STORE's default currency, for this quote only. */
    @SerialName("override_unit_amount") val overrideUnitAmount: Double? = null,
    @SerialName("unit_weight_grams") val unitWeightGrams: Int? = null,
)

@Serializable
data class QuoteExtraBody(
    val label: String,
    /** In the QUOTE currency. */
    val amount: Double,
    /** order | piece | each */
    val per: String,
    @SerialName("each_label") val eachLabel: String? = null,
)

@Serializable
data class QuoteReadinessBody(
    val lines: List<QuoteLineBody>,
    @SerialName("destination_country_code") val destinationCountryCode: String,
    @SerialName("destination_postal_code") val destinationPostalCode: String? = null,
    @SerialName("destination_city") val destinationCity: String? = null,
    @SerialName("currency_code") val currencyCode: String,
    @SerialName("freight_override_amount") val freightOverrideAmount: Double? = null,
)

/**
 * The mint body. `buyer_email` is left out on purpose: with an `enquiry_id`
 * the backend addresses the quote to the producer's own email. Terms are left
 * to the partner's house default (deposit null, never 0), and no DDP promise
 * is made from the app (`duties_prepaid` false: the buyer pays import costs).
 */
@Serializable
data class MintQuoteBody(
    @SerialName("enquiry_id") val enquiryId: String,
    @SerialName("recipient_company") val recipientCompany: String? = null,
    @SerialName("partner_note") val partnerNote: String? = null,
    val lines: List<QuoteLineBody>,
    @SerialName("destination_country_code") val destinationCountryCode: String,
    @SerialName("destination_postal_code") val destinationPostalCode: String? = null,
    @SerialName("destination_city") val destinationCity: String? = null,
    @SerialName("currency_code") val currencyCode: String,
    @SerialName("ttl_days") val ttlDays: Int = 14,
    @SerialName("freight_override_amount") val freightOverrideAmount: Double? = null,
    @SerialName("freight_basis") val freightBasis: String? = null,
    val extras: List<QuoteExtraBody>? = null,
    @SerialName("duties_prepaid") val dutiesPrepaid: Boolean = false,
)

// ── Replies (lenient: every field optional) ──────────────────────────────

@Serializable
data class QuoteReadinessResponse(val readiness: QuoteReadiness? = null)

@Serializable
data class QuoteReadiness(
    val ready: Boolean = false,
    val issues: List<QuoteReadinessIssue> = emptyList(),
    @SerialName("blocking_count") val blockingCount: Int? = null,
    val freight: QuoteReadinessFreight? = null,
) {
    val blockingIssues: List<QuoteReadinessIssue>
        get() = issues.filter { it.severity == "blocking" }
}

@Serializable
data class QuoteReadinessIssue(
    val code: String? = null,
    /** blocking | warning */
    val severity: String? = null,
    val message: String? = null,
    @SerialName("variant_id") val variantId: String? = null,
)

@Serializable
data class QuoteReadinessFreight(
    val chosen: Chosen? = null,
    @SerialName("total_weight_grams") val totalWeightGrams: FlexibleDouble? = null,
    val error: String? = null,
) {
    @Serializable
    data class Chosen(
        val name: String? = null,
        val amount: FlexibleDouble? = null,
        @SerialName("currency_code") val currencyCode: String? = null,
    )
}

/** Only the new quote's id is read; the one-time token is not kept. */
@Serializable
data class MintQuoteResponse(val quote: MintedQuote? = null) {
    @Serializable
    data class MintedQuote(val id: String? = null)
}

// ── Form state ───────────────────────────────────────────────────────────

/** One line of the basket: a variant from the partner's own store. */
data class QuoteFormLine(
    val productId: String = "",
    val variantId: String = "",
    val quantity: String = "",
    /** Price per piece for this quote, store currency. Blank = rate on file. */
    val price: String = "",
    /** Weight of one piece in grams, only when the catalogue has none. */
    val weightGrams: String = "",
)

enum class ExtraPer(val wire: String, val label: String) {
    ORDER("order", "Whole order"),
    PIECE("piece", "A piece"),
    EACH("each", "Each"),
}

/** One optional extra the producer can tick when they accept. */
data class QuoteFormExtra(
    val label: String = "",
    val amount: String = "",
    val per: ExtraPer = ExtraPer.PIECE,
    val eachLabel: String = "",
)

enum class FreightMode { AUTO, HAND }

data class EnquiryQuoteForm(
    val enquiryId: String,
    val recipientCompany: String? = null,
    val lines: List<QuoteFormLine> = listOf(QuoteFormLine()),
    /** ISO-2, lower case. */
    val destinationCountryCode: String = "in",
    val destinationPostalCode: String = "",
    val destinationCity: String = "",
    val currencyCode: String = "inr",
    val freightMode: FreightMode = FreightMode.AUTO,
    val freightAmount: String = "",
    val freightBasis: String = "",
    val readyInDays: String = "",
    val partnerNote: String = "",
    val extras: List<QuoteFormExtra> = emptyList(),
    val ttlDays: Int = 14,
)

/** What the catalogue knows about a picked variant. */
data class QuoteLineInfo(
    val weightKnown: Boolean,
    /** False when the piece has no price on file (a draft from photos). */
    val priceKnown: Boolean,
    val title: String,
)

sealed interface QuoteMissing {
    data object Product : QuoteMissing
    data object Quantity : QuoteMissing
    data class Price(val title: String) : QuoteMissing
    data class Weight(val title: String) : QuoteMissing
    data object Destination : QuoteMissing
    data object Freight : QuoteMissing
    data class Extra(val index: Int, val label: String) : QuoteMissing
}

data class QuoteSummaryLine(
    val variantId: String,
    val title: String,
    val quantity: Int,
    /** Store currency; null when there is no price yet. */
    val unit: Double?,
    val subtotal: Double?,
)

data class QuoteTotals(
    val lines: List<QuoteSummaryLine>,
    /** Every line has a price. */
    val goodsKnown: Boolean,
    val goodsTotal: Double,
    /** Goods + freight, only when both are known and in one currency. */
    val total: Double?,
)

object EnquiryQuoteRules {
    const val MAX_EXTRAS = 10

    /** Text → number. Blank or unreadable is null; "1,200" reads as 1200. */
    fun parseAmount(raw: String?): Double? {
        val s = raw?.trim()?.replace(",", "").orEmpty()
        if (s.isEmpty()) return null
        return s.toDoubleOrNull()?.takeIf { it.isFinite() }
    }

    private fun positive(v: Double?): Double? = v?.takeIf { it.isFinite() && it > 0 }

    /** The web's rule for offering "Make a quote": I am an invited supplier,
     *  the request is open and I have not declined. */
    fun canQuote(enquiry: PartnerEnquiry, role: String?): Boolean {
        if (role != "supplier" || enquiry.status != "open") return false
        val mine = EnquiryRules.mySupplierRow(enquiry) ?: return false
        return mine.status != "declined"
    }

    /** The form a buying request opens with: its quantity, ship-to and the
     *  producer as the company. The price is never prefilled. */
    fun initialForm(enquiry: PartnerEnquiry, currencyCode: String?): EnquiryQuoteForm =
        EnquiryQuoteForm(
            enquiryId = enquiry.id,
            // A quote to the producer's customer carries no company: the
            // producer's company on her quote would be wrong.
            recipientCompany = if (enquiry.quotesGoToCustomer) null
                else enquiry.buyerPartner?.name?.takeIf { it.isNotBlank() },
            lines = listOf(
                QuoteFormLine(quantity = enquiry.quantity?.let { QuoteRules.plainNumber(it) }.orEmpty()),
            ),
            destinationCountryCode = enquiry.destinationCountryCode?.lowercase(Locale.ROOT)
                ?.takeIf { it.isNotBlank() } ?: "in",
            destinationPostalCode = enquiry.shipToPostalCode.orEmpty(),
            destinationCity = enquiry.shipToCity.orEmpty(),
            currencyCode = (currencyCode ?: "inr").lowercase(Locale.ROOT),
        )

    /**
     * Whether the quote crosses a border. A known origin decides it; an
     * unknown one is not "domestic", except an India destination quoted in
     * rupees (every store that quotes INR to India dispatches from India).
     */
    fun isDomesticLane(origin: String?, destination: String?, currency: String?): Boolean {
        val o = origin?.trim()?.uppercase(Locale.ROOT).orEmpty()
        val d = destination?.trim()?.uppercase(Locale.ROOT).orEmpty()
        if (d.isEmpty()) return false
        if (o.isNotEmpty()) return o == d
        return d == "IN" && currency?.trim()?.lowercase(Locale.ROOT) == "inr"
    }

    /** The note with "Ready in N days." appended; blank days leave it alone. */
    fun appendReadyIn(note: String?, days: Double?): String {
        val base = note?.trim().orEmpty()
        val d = positive(days) ?: return base
        val n = Math.round(d)
        val sentence = "Ready in $n ${if (n == 1L) "day" else "days"}."
        return if (base.isEmpty()) sentence else "$base\n\n$sentence"
    }

    /** What the catalogue already knows about a variant's weight, or null. */
    fun catalogueWeight(variantWeight: Double?, productWeight: Double?): Double? =
        positive(variantWeight) ?: positive(productWeight)

    /**
     * The lines both calls send. A blank or zero quantity is "not in this
     * basket" — dropped, never sent as a zero. A blank price is "rate on
     * file", never a zero. The same variant twice is merged.
     */
    fun buildQuoteLines(lines: List<QuoteFormLine>): List<QuoteLineBody> {
        val out = mutableListOf<QuoteLineBody>()
        for (line in lines) {
            val qty = positive(parseAmount(line.quantity)) ?: continue
            if (line.variantId.isBlank()) continue
            val i = out.indexOfFirst { it.variantId == line.variantId }
            if (i >= 0) {
                out[i] = out[i].copy(quantity = out[i].quantity + Math.round(qty).toInt())
                continue
            }
            out += QuoteLineBody(
                variantId = line.variantId,
                quantity = Math.round(qty).toInt(),
                position = out.size,
                overrideUnitAmount = positive(parseAmount(line.price)),
                unitWeightGrams = positive(parseAmount(line.weightGrams))?.let { Math.round(it).toInt() },
            )
        }
        return out
    }

    /** Freight typed by hand is sent ONLY in hand mode. */
    fun handFreight(form: EnquiryQuoteForm): Double? =
        if (form.freightMode == FreightMode.HAND) positive(parseAmount(form.freightAmount)) else null

    fun buildReadinessBody(form: EnquiryQuoteForm): QuoteReadinessBody = QuoteReadinessBody(
        // The typed price reaches the check too: a piece with no price on
        // file is priced by it, and without it the check refuses the line.
        lines = buildQuoteLines(form.lines).map { it.copy(position = null) },
        destinationCountryCode = form.destinationCountryCode.trim().lowercase(Locale.ROOT),
        destinationPostalCode = form.destinationPostalCode.trim().ifEmpty { null },
        destinationCity = form.destinationCity.trim().ifEmpty { null },
        currencyCode = form.currencyCode.lowercase(Locale.ROOT),
        freightOverrideAmount = handFreight(form),
    )

    private fun isBlankExtra(x: QuoteFormExtra): Boolean =
        x.label.isBlank() && parseAmount(x.amount) == null && x.eachLabel.isBlank()

    /** Fully blank rows are dropped; `each_label` goes only with "each". */
    fun buildExtras(extras: List<QuoteFormExtra>): List<QuoteExtraBody> {
        val out = mutableListOf<QuoteExtraBody>()
        for (x in extras) {
            if (isBlankExtra(x)) continue
            val label = x.label.trim()
            val amount = positive(parseAmount(x.amount)) ?: continue
            val each = x.eachLabel.trim()
            if (label.isEmpty()) continue
            if (x.per == ExtraPer.EACH && each.isEmpty()) continue
            out += QuoteExtraBody(
                label = label,
                amount = amount,
                per = x.per.wire,
                eachLabel = if (x.per == ExtraPer.EACH) each else null,
            )
        }
        return out.take(MAX_EXTRAS)
    }

    /** Started-but-incomplete extra rows: a label with no price, or "each"
     *  with no name. They stop the send, not the courier price. */
    fun extrasNeeded(extras: List<QuoteFormExtra>): List<QuoteMissing.Extra> =
        extras.mapIndexedNotNull { index, x ->
            if (isBlankExtra(x)) return@mapIndexedNotNull null
            val label = x.label.trim()
            val incomplete = label.isEmpty() ||
                positive(parseAmount(x.amount)) == null ||
                (x.per == ExtraPer.EACH && x.eachLabel.isBlank())
            if (incomplete) QuoteMissing.Extra(index, label) else null
        }

    /** "a colour" / "for the whole order" / "a piece". */
    fun extraPerPhrase(per: ExtraPer, eachLabel: String?): String = when (per) {
        ExtraPer.ORDER -> "for the whole order"
        ExtraPer.PIECE -> "a piece"
        ExtraPer.EACH -> eachLabel?.trim()?.takeIf { it.isNotEmpty() }?.let { "a $it" } ?: "each"
    }

    fun buildMintBody(form: EnquiryQuoteForm): MintQuoteBody {
        val freight = handFreight(form)
        val note = appendReadyIn(form.partnerNote, parseAmount(form.readyInDays))
        val extras = buildExtras(form.extras)
        return MintQuoteBody(
            enquiryId = form.enquiryId,
            recipientCompany = form.recipientCompany?.trim()?.ifEmpty { null },
            partnerNote = note.ifEmpty { null },
            lines = buildQuoteLines(form.lines),
            destinationCountryCode = form.destinationCountryCode.trim().lowercase(Locale.ROOT),
            destinationPostalCode = form.destinationPostalCode.trim().ifEmpty { null },
            destinationCity = form.destinationCity.trim().ifEmpty { null },
            currencyCode = form.currencyCode.lowercase(Locale.ROOT),
            ttlDays = form.ttlDays,
            // An amount and where it came from travel together, or not at all.
            freightOverrideAmount = freight,
            freightBasis = if (freight != null) form.freightBasis.trim().ifEmpty { null } else null,
            extras = extras.ifEmpty { null },
            dutiesPrepaid = false,
        )
    }

    /** A country, and a postcode or city to rate against. */
    fun isDestinationComplete(form: EnquiryQuoteForm): Boolean =
        form.destinationCountryCode.trim().length == 2 &&
            (form.destinationPostalCode.isNotBlank() || form.destinationCity.isNotBlank())

    /** What still stops the quote, in the order the page asks. */
    fun stillNeeded(form: EnquiryQuoteForm, lineInfo: (String) -> QuoteLineInfo): List<QuoteMissing> {
        val missing = mutableListOf<QuoteMissing>()
        val picked = form.lines.filter { it.variantId.isNotBlank() }
        if (picked.isEmpty()) {
            missing += QuoteMissing.Product
        } else if (picked.none { positive(parseAmount(it.quantity)) != null }) {
            missing += QuoteMissing.Quantity
        }
        for (line in picked) {
            if (positive(parseAmount(line.quantity)) == null) continue
            val info = lineInfo(line.variantId)
            if (!info.priceKnown && positive(parseAmount(line.price)) == null) {
                missing += QuoteMissing.Price(info.title)
            }
            if (!info.weightKnown && positive(parseAmount(line.weightGrams)) == null) {
                missing += QuoteMissing.Weight(info.title)
            }
        }
        if (!isDestinationComplete(form)) missing += QuoteMissing.Destination
        if (form.freightMode == FreightMode.HAND && positive(parseAmount(form.freightAmount)) == null) {
            missing += QuoteMissing.Freight
        }
        return missing
    }

    /** One missing item, in plain words. */
    fun missingLabel(m: QuoteMissing): String = when (m) {
        QuoteMissing.Product -> "a product"
        QuoteMissing.Quantity -> "a quantity"
        is QuoteMissing.Price -> "your price for ${m.title.ifBlank { "the piece" }}"
        is QuoteMissing.Weight -> "weight of one ${m.title.ifBlank { "piece" }}"
        QuoteMissing.Destination -> "ship-to postcode or city"
        QuoteMissing.Freight -> "the freight amount"
        is QuoteMissing.Extra ->
            if (m.label.isNotEmpty()) "price and unit for the extra \"${m.label}\""
            else "a name for each extra"
    }

    /** "Still needed: …" — empty when the quote can be sent. */
    fun stillNeededText(
        missing: List<QuoteMissing>,
        extrasMissing: List<QuoteMissing.Extra>,
        hasBlockingIssues: Boolean,
    ): String = (
        missing.map(::missingLabel) +
            extrasMissing.map(::missingLabel) +
            (if (hasBlockingIssues) listOf("fix the delivery problems above") else emptyList())
        ).joinToString(", ")

    /** Goods in the store currency; freight added only when it is in the same one. */
    fun totals(
        form: EnquiryQuoteForm,
        lineInfo: (String) -> QuoteLineInfo,
        rateOnFile: (String) -> Double?,
        freightAmount: Double?,
        freightCurrency: String?,
        storeCurrency: String,
    ): QuoteTotals {
        val lines = buildQuoteLines(form.lines).map { l ->
            val unit = l.overrideUnitAmount ?: rateOnFile(l.variantId)
            QuoteSummaryLine(
                variantId = l.variantId,
                title = lineInfo(l.variantId).title,
                quantity = l.quantity,
                unit = unit,
                subtotal = unit?.let { it * l.quantity },
            )
        }
        val known = lines.isNotEmpty() && lines.all { it.subtotal != null }
        val goods = lines.sumOf { it.subtotal ?: 0.0 }
        val sameCurrency = freightCurrency?.lowercase(Locale.ROOT) == storeCurrency.lowercase(Locale.ROOT)
        val total = if (known && freightAmount != null && sameCurrency) goods + freightAmount else null
        return QuoteTotals(lines, known, goods, total)
    }

    /** "30% deposit · balance when the goods ship · quote valid 14 days" —
     *  the app sends no terms, so the house default applies. */
    fun defaultTermsSummary(ttlDays: Int = 14): String =
        "30% deposit · balance when the goods ship · quote valid $ttlDays ${if (ttlDays == 1) "day" else "days"}"

    private val STOP_WORDS = setOf(
        "with", "from", "that", "this", "pieces", "piece", "ready", "style", "made", "order",
    )

    private fun words(s: String?): Set<String> =
        s.orEmpty().lowercase(Locale.ROOT)
            .split(Regex("[^a-z0-9]+"))
            .filter { it.length >= 4 && it !in STOP_WORDS }
            .map { if (it.endsWith("s")) it.dropLast(1) else it }
            .toSet()

    /** The one product whose title shares the most words with the request
     *  title — null on no overlap or a tie. */
    fun <P> matchProductByTitle(requestTitle: String?, products: List<P>, title: (P) -> String?): P? {
        val wanted = words(requestTitle)
        if (wanted.isEmpty()) return null
        var best: P? = null
        var bestScore = 0
        var tie = false
        for (p in products) {
            val score = words(title(p)).count { it in wanted }
            if (score > bestScore) {
                best = p; bestScore = score; tie = false
            } else if (score > 0 && score == bestScore) {
                tie = true
            }
        }
        return if (bestScore > 0 && !tie) best else null
    }
}
