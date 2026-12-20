package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #1389 — partner quotes: lenient decoding and partner web's quote-page rules. */
class QuoteRulesTest {
    // The same settings as PartnerApi's decoder.
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true; explicitNulls = false }
    private val now = ApiDate.parse("2026-12-20T00:00:00.000Z")!!.time

    @Test
    fun `one odd row never fails the whole list`() {
        val body = """
            {"quotes":[
              {"id":"pq_1","recipient_company":"Acme","recipient_name":null,"email_sent_to":"a@b.co",
               "currency_code":"inr","quoted_landed_total":"12500.5","status":"active","status_effective":"active",
               "lines":[{"variant_id":"v1","quantity":3,"quoted_unit_amount":{"value":"1"}},{"variant_id":"v2","quantity":2}],
               "view_count":2,"customer":null,"extra":{"x":1}},
              {"id":null,"recipient_company":null,"recipient_name":null,"currency_code":null,
               "quoted_landed_total":null,"status":null,"lines":null,"view_count":null,"customer":null},
              {}
            ],"count":3,"limit":20,"offset":0}
        """.trimIndent()
        val r = json.decodeFromString<PartnerQuoteListResponse>(body)
        assertEquals(3, r.quotes.size)
        assertEquals(12500.5, r.quotes[0].quotedLandedTotal?.value)
        // An object where a number belongs reads as "no number", not a crash.
        assertNull(r.quotes[0].lines!![0].quotedUnitAmount?.value)
        assertEquals("2 lines · 5 units", QuoteRules.linesSummary(r.quotes[0]))
        assertEquals("", r.quotes[1].id)
        assertNull(QuoteRules.buyer(r.quotes[1]))
        assertEquals("0 lines · 0 units", QuoteRules.linesSummary(r.quotes[2]))
        assertEquals("Not opened", QuoteRules.viewsLabel(r.quotes[2]))
    }

    @Test
    fun `server status wins, else expiry at the boundary is expired`() {
        assertEquals("superseded", QuoteRules.effectiveStatus(PartnerQuote(status = "active", statusEffective = "superseded"), now))
        assertEquals("expired", QuoteRules.effectiveStatus(PartnerQuote(status = "active", expiresAt = "2026-12-20T00:00:00.000Z"), now))
        assertEquals("active", QuoteRules.effectiveStatus(PartnerQuote(status = null), now))
        assertEquals("revoked", QuoteRules.effectiveStatus(PartnerQuote(status = "revoked"), now))
    }

    @Test
    fun `withdraw only while active and not accepted`() {
        assertTrue(QuoteRules.canRevoke(PartnerQuote(status = "active", statusEffective = "active")))
        assertFalse(QuoteRules.canRevoke(PartnerQuote(statusEffective = "active", acceptedAt = "2026-12-01T00:00:00Z")))
        assertFalse(QuoteRules.canRevoke(PartnerQuote(statusEffective = "expired")))
    }

    @Test
    fun `deposit terms tell null from zero`() {
        assertEquals("Default (30%)", QuoteRules.depositTerms(PartnerQuote()))
        assertEquals("0%", QuoteRules.depositTerms(PartnerQuote(depositPct = FlexibleDouble(0.0))))
    }
}
