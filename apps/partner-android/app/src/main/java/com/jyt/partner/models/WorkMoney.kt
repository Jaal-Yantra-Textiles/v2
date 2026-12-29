package com.jyt.partner.models

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import java.text.NumberFormat
import java.util.Locale

/**
 * Money on work: what a job pays, what an order costs, what was paid out.
 *
 * 🔴 An amount is shown in the currency ITS OWN record names. A record that
 * names none shows the plain number: putting ₹ (or the store's currency) in
 * front of it would say something nobody told us.
 */
fun recordMoney(amount: Double, code: String?): String =
    currencyCode(code)?.let { formatMoney(amount, it) }
        ?: NumberFormat.getNumberInstance(Locale.US).apply { maximumFractionDigits = 2 }.format(amount)

/** "inr" → "INR"; null for nothing, blanks, or something that is not a code. */
fun currencyCode(raw: String?): String? =
    raw?.trim()?.uppercase(Locale.ROOT)?.takeIf { c -> c.length == 3 && c.all { it in 'A'..'Z' } }

/**
 * What a maker can expect for an open job: the agreed price, or an estimate
 * from past work or a rate card. Absent on older servers. Read leniently,
 * so an odd shape means "no estimate", never "couldn't load this run".
 */
data class ExpectedPay(
    val isEstimate: Boolean,
    val amount: Double,
    /** Set when the estimate is a range. */
    val amountMax: Double?,
    /** [amount] is the most it could be (a rate card), not what to expect. */
    val amountIsMax: Boolean,
    val currency: String,
    val basis: String?,
) {
    /** "₹4,000", "₹4,000 – ₹5,000" for a range, "Up to ₹4,000" for a rate card. */
    val text: String
        get() = recordMoney(amount, currency).let { low ->
            if (amountIsMax) "Up to $low"
            else low + (amountMax?.takeIf { it > amount }?.let { " – ${recordMoney(it, currency)}" } ?: "")
        }

    /** For a narrow row, where a range would be cut off: "From ₹4,000". */
    val shortText: String
        get() = recordMoney(amount, currency).let { if (amountIsMax || text == it) text else "From $it" }

    /** The small line under it. An estimate always says it is not the final price. */
    val note: String?
        get() = if (!isEstimate) basis
        else listOfNotNull(basis, "The final price is not agreed yet.").joinToString(". ")

    val label: String get() = if (isEstimate) "Estimated pay" else "Agreed pay"

    /** The label with Hindi beside it, where there is room for it. */
    val longLabel: String get() = if (isEstimate) "Estimated pay · अनुमानित कमाई" else "Agreed pay · तय कमाई"

    companion object {
        fun from(raw: JsonElement?): ExpectedPay? {
            val o = raw as? JsonObject ?: return null
            fun number(key: String) = (o[key] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
            fun text(key: String) = (o[key] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
            return ExpectedPay(
                isEstimate = text("kind") != "agreed",
                amount = number("amount")?.takeIf { it > 0 } ?: return null,
                amountMax = number("amount_max"),
                amountIsMax = (o["amount_is_max"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true,
                currency = currencyCode(text("currency_code")) ?: return null,
                basis = text("basis_text"),
            )
        }
    }
}

/** The one money line an order shows. */
data class OrderMoney(
    val label: String,
    val longLabel: String,
    val value: String,
    val note: String? = null,
    /** What a narrow list row shows. */
    val rowValue: String = value,
)

/**
 * The price once there is one; before that the agreed or estimated pay; else
 * says there is no price. A design job never reads "Total ₹0".
 */
val PartnerOrder.moneyLine: OrderMoney
    get() {
        if (total > 0 || kind != OrderKind.DESIGN) {
            return OrderMoney("Total", "Total", recordMoney(total, currencyCode))
        }
        ExpectedPay.from(expectedPay)?.let { return OrderMoney(it.label, it.longLabel, it.text, it.note, it.shortText) }
        return OrderMoney("Total", "Total", if (status == "canceled") "—" else "Price not set yet")
    }

/** The currency this job's money is in; null when nobody said. */
val ProductionRun.moneyCode: String?
    get() = currencyCode(currencyCode) ?: currencyCode(costCurrency)
