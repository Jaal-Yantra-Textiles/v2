package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Work money reads in its own record's currency, and a job without a price
 *  says what it should pay, never "₹0". Invented data. */
class WorkMoneyTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    private fun order(extra: String, kind: String = "design", status: String = "pending") =
        json.decodeFromString<PartnerOrder>("""{"id":"o1","display_id":7,"status":"$status","order_kind":"$kind"$extra}""")

    private fun run(extra: String) =
        json.decodeFromString<ProductionRun>("""{"id":"r1","status":"in_progress"$extra}""")

    @Test fun `amounts read in their own currency`() {
        assertEquals("₹1,23,456", recordMoney(123_456.0, "inr"))
        assertEquals("A$30", recordMoney(30.0, "AUD"))
        assertEquals("€12.50", recordMoney(12.5, "eur"))
        // Nobody said which: the plain number, never a guessed ₹.
        for (code in listOf(null, "", "  ", "rupees", "₹")) assertEquals("4,000", recordMoney(4000.0, code))
    }

    @Test fun `a run's currency is what the server resolved, then what was stated`() {
        assertEquals("AUD", run(""","currency_code":"aud","cost_currency":null""").moneyCode)
        assertEquals("EUR", run(""","cost_currency":"eur"""").moneyCode)
        assertNull(run("").moneyCode)
    }

    @Test fun `an estimate says it is one`() {
        val line = order(
            ""","total":0,"currency_code":"inr","expected_pay":{"kind":"estimate","amount":4000,"amount_max":null,"currency_code":"inr","basis_text":"Your last price for this design: ₹200 a piece × 20 pieces"}""",
        ).moneyLine
        assertEquals("Estimated pay", line.label)
        assertEquals("₹4,000", line.value)
        assertEquals("₹4,000", line.rowValue)
        assertEquals("Your last price for this design: ₹200 a piece × 20 pieces. The final price is not agreed yet.", line.note)
        val range = order(""","total":0,"expected_pay":{"kind":"estimate","amount":4000,"amount_max":5000,"currency_code":"aud"}""").moneyLine
        assertEquals("A$4,000 – A$5,000", range.value)
        assertEquals("From A$4,000", range.rowValue)
    }

    @Test fun `what jobs like it paid, and the top of a rate card`() {
        val others = order(""","total":0,"expected_pay":{"kind":"estimate","basis":"platform_jobs","amount":1800,"amount_max":2200,"amount_is_max":false,"currency_code":"inr","basis_text":"Jobs like this usually paid ₹180 to ₹220 a piece"}""").moneyLine
        assertEquals("₹1,800 – ₹2,200", others.value)
        assertEquals("From ₹1,800", others.rowValue)
        assertEquals("Jobs like this usually paid ₹180 to ₹220 a piece. The final price is not agreed yet.", others.note)
        val card = order(""","total":0,"expected_pay":{"kind":"estimate","basis":"own_rate","amount":4000,"amount_max":null,"amount_is_max":true,"currency_code":"inr"}""").moneyLine
        assertEquals("Up to ₹4,000", card.value)
        assertEquals("Up to ₹4,000", card.rowValue)
        // An odd value for the flag never hides the figure.
        val odd = order(""","total":0,"expected_pay":{"kind":"estimate","amount":4000,"amount_is_max":"yes","currency_code":"inr"}""").moneyLine
        assertEquals("₹4,000", odd.value)
    }

    @Test fun `the agreed or final price replaces the estimate`() {
        val agreed = order(""","total":0,"expected_pay":{"kind":"agreed","amount":5200,"currency_code":"inr","basis_text":"The agreed price for the job"}""").moneyLine
        assertEquals("Agreed pay", agreed.label)
        assertEquals("The agreed price for the job", agreed.note)
        val final = order(""","total":5200,"currency_code":"aud","expected_pay":{"kind":"estimate","amount":4000,"currency_code":"inr"}""").moneyLine
        assertEquals(OrderMoney("Total", "Total", "A$5,200"), final)
    }

    @Test fun `no estimate means no figure`() {
        // An older server, an explicit null, and shapes that make no sense.
        for (extra in listOf(
            "", ""","expected_pay":null""", ""","expected_pay":"soon"""",
            ""","expected_pay":{"amount":"4000","currency_code":"inr"}""",
            ""","expected_pay":{"kind":"estimate","amount":0,"currency_code":"inr"}""",
            ""","expected_pay":{"kind":"estimate","amount":4000}""",
        )) {
            assertEquals(extra, "Price not set yet", order(""","total":0$extra""").moneyLine.value)
            assertNull(extra, ExpectedPay.from(run(extra).expectedPay))
        }
        assertEquals("—", order(""","total":0""", status = "canceled").moneyLine.value)
        assertEquals("₹0", order(""","total":0,"currency_code":"inr"""", kind = "retail").moneyLine.value)
    }

    @Test fun `one payment request is in one currency`() {
        fun payable(id: String, code: String?) = PayableRun(runId = id, designId = "d", currencyCode = code)
        val inr = payable("a", "inr")
        val aud = payable("b", "aud")
        val old = payable("c", null)
        assertTrue(PaymentClaim.sameCurrency(inr, emptyList()))
        assertTrue(PaymentClaim.sameCurrency(inr, listOf(payable("d", "INR"))))
        assertFalse(PaymentClaim.sameCurrency(aud, listOf(inr)))
        assertTrue(PaymentClaim.sameCurrency(old, listOf(old)))
    }

    @Test fun `a material price is sent in the currency the form showed`() {
        fun sent(price: String, currency: String?) = (AddMaterialForm.forLocal(
            LocalMaterialDraft(name = "Sample cloth", pricePerUnit = price, currency = currency), "", "",
        ) as AddMaterialRequest.Ready).body.material
        assertEquals("aud", sent("120", "AUD")?.currency)
        assertNull(sent("", "AUD")?.currency)
    }
}
