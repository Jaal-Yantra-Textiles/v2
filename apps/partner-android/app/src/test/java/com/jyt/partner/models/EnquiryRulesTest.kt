package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #2856 — the buying-request rules, ported from partner-ui's enquiry-helpers. */
class EnquiryRulesTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }
    private val money = { v: Double? -> if (v == null) "—" else "₹${v.toLong()}" }
    private val now = ApiDate.parse("2026-12-20T00:00:00.000Z")!!.time

    private fun quote(
        id: String = "q",
        status: String = "active",
        landed: Double? = 100.0,
        currency: String = "inr",
        expires: String? = null,
        accepted: String? = null,
    ) = EnquiryQuote(
        id = id, status = status, quotedLandedTotal = landed, currencyCode = currency,
        expiresAt = expires, acceptedCartId = accepted,
    )

    @Test
    fun `decodes a buyer list with nulls and unknown keys`() {
        val body = """
            {"enquiries":[{"id":"enq_1","title":"Pashmina","details":null,"quantity":5,
              "destination_country_code":"in","status":"open","created_at":"2026-12-12T10:00:00.000Z",
              "suppliers":[{"id":"s1","supplier_partner_id":"p2","status":"quoted","quote_id":"qt_1"}],
              "quotes":[{"id":"qt_1","partner_id":"p2","supplier_name":"Raja","status":"active",
                "currency_code":"inr","quoted_subtotal":null,"quoted_freight":null,"quoted_landed_total":315000,
                "tax":null,"gross_total":null,"expires_at":null,"accepted_cart_id":null,"payment":null,
                "lines":[{"variant_id":"v1","title":"Shawl","thumbnail":null,"quantity":5,
                  "quoted_unit_amount":63000,"quoted_subtotal":315000}],"extra":1}]}],
             "count":1,"limit":50,"offset":0}
        """.trimIndent()
        val r = json.decodeFromString<PartnerEnquiryListResponse>(body)
        val e = r.enquiries.single()
        assertEquals("Qty 5 · to IN", EnquiryRules.enquirySummaryLine(e))
        assertEquals(315000.0, e.quotes!!.single().quotedLandedTotal!!, 0.0)
        assertEquals("qt_1", EnquiryRules.mySupplierRow(e)?.quoteId)
    }

    @Test
    fun `an expired quote cannot be accepted, status_effective wins`() {
        assertEquals("expired", EnquiryRules.quoteEffectiveStatus(quote(expires = "2026-12-19T00:00:00.000Z"), now))
        assertEquals("active", EnquiryRules.quoteEffectiveStatus(quote(expires = "2026-12-21T00:00:00.000Z"), now))
        assertEquals("revoked", EnquiryRules.quoteEffectiveStatus(quote().copy(statusEffective = "revoked"), now))
        assertFalse(EnquiryRules.canAcceptQuote(quote(accepted = "cart_1"), now))
        assertTrue(EnquiryRules.canAcceptQuote(quote(), now))
    }

    @Test
    fun `lowest landed total only within one currency`() {
        val best = EnquiryRules.bestLandedQuote(listOf(quote("a", landed = 300.0), quote("b", landed = 200.0), quote("c", status = "expired", landed = 1.0)), now)
        assertEquals(BestQuote.Best(200.0, "inr", "b"), best)
        assertEquals(BestQuote.MixedCurrencies, EnquiryRules.bestLandedQuote(listOf(quote("a"), quote("b", currency = "usd")), now))
        assertEquals(BestQuote.None, EnquiryRules.bestLandedQuote(listOf(quote(landed = null)), now))
    }

    @Test
    fun `GST line never invents a figure`() {
        val none = EnquiryRules.quoteGstLine(quote(), money)
        assertEquals("Added when you pay", none.value)
        assertNull(none.total)
        assertEquals("₹100 + GST", EnquiryRules.payTotal(quote(), money))
        val added = quote().copy(tax = EnquiryQuoteTax("calculated", 5.0, false), grossTotal = 105.0)
        assertEquals(QuoteGstLine("GST", "+ ₹5", "₹105"), EnquiryRules.quoteGstLine(added, money))
        val incl = added.copy(tax = EnquiryQuoteTax("calculated", 5.0, true), grossTotal = 100.0)
        assertEquals("GST (included)", EnquiryRules.quoteGstLine(incl, money).label)
        val export = quote().copy(tax = EnquiryQuoteTax("zero_rated_export", null, false), grossTotal = 100.0)
        assertEquals(QuoteGstLine("GST", "None (export)", "₹100"), EnquiryRules.quoteGstLine(export, money))
    }

    @Test
    fun `a quote sent to the producer's customer decodes and has no Accept for the producer`() {
        val body = """
            {"enquiry":{"id":"enq_1","title":"5 stoles for Richa","status":"open",
              "for_customer_name":"Richa","for_customer_email":"richa@example.com",
              "for_customer_phone":"98450","ship_to_address_1":"12 MG Road","quotes_go_to":"customer",
              "quotes":[{"id":"qt_1","status":"active","currency_code":"inr","quoted_landed_total":1000,
                "addressed_to":"customer","sent_to_name":"Richa","sent_to_email":"richa@example.com",
                "email_sent_at":"2026-12-20T10:00:00.000Z","viewed_at":null,"lines":[]}]},
             "role":"buyer"}
        """.trimIndent()
        val e = json.decodeFromString<PartnerEnquiryDetailResponse>(body).enquiry!!
        assertTrue(e.quotesGoToCustomer)
        assertEquals("12 MG Road", e.shipToAddress1)
        val q = e.quotes!!.single()
        assertTrue(q.isToCustomer)
        assertFalse(EnquiryRules.canAcceptQuote(q, now))
        assertEquals("Sent to Richa · not opened yet", q.customerStatusLine)
        assertEquals("Accepted by Richa", q.copy(acceptedCartId = "cart_1").customerStatusLine)
        // An older backend without the new fields: the producer quote is unchanged.
        assertFalse(PartnerEnquiry(id = "e").quotesGoToCustomer)
        assertTrue(PartnerEnquiry(id = "e", forCustomerEmail = "a@b.co").quotesGoToCustomer)
        assertTrue(EnquiryRules.canAcceptQuote(quote(), now))
    }
}
