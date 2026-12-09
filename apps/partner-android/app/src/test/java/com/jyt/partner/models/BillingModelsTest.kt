package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #2732 — the plan & billing screen and the terms gate read these. */
class BillingModelsTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val money = { v: Double -> "₹${v.toLong()}" }

    private fun offer(kind: String, value: Double, remaining: Double?, status: String = "active") =
        PartnerBillingOffer(id = "o", kind = kind, value = value, remaining = remaining, status = status)

    @Test
    fun `decodes the partner billing response`() {
        val body = """
            {"bills":[{"id":"ptbill_1","period_start":"2026-12-01T00:00:00.000Z","period_end":"2027-01-01T00:00:00.000Z",
              "currency_code":"inr","status":"open","plan_amount":1000,"fees_amount":1500,"discount_amount":0,
              "deducted_amount":1800,"amount_due":700,"lines":[{"type":"fee","label":"15% on order #501","amount":1500}],
              "pay_url":"https://u.payu.in/abc","sent_at":"2027-01-01T03:30:00.000Z","paid_at":null}],
             "offers":[{"id":"ptboff_1","kind":"free_plan_months","value":2,"remaining":2,"status":"active","reason":"10 runs"}]}
        """.trimIndent()
        val r = json.decodeFromString<PartnerBillingResponse>(body)
        val bill = r.bills.single()
        assertTrue(bill.isOpen)
        assertEquals(2500.0, bill.total, 0.0)
        assertEquals(700.0, bill.amountDue, 0.0)
        assertEquals("December 2026", BillingText.month(bill.periodStart))
        assertEquals("15 January", BillingText.dueDate(bill.sentAt))
        assertEquals("2 free plan months left", BillingText.offer(r.offers.single(), money))
    }

    @Test
    fun `words each offer plainly`() {
        assertEquals("1 free plan month left", BillingText.offer(offer("free_plan_months", 2.0, 1.0), money))
        assertEquals("2 free plan months, used", BillingText.offer(offer("free_plan_months", 2.0, 0.0, "used"), money))
        assertEquals(
            "50% off the commission on your next 3 bills",
            BillingText.offer(offer("fees_percent_off", 50.0, 3.0), money),
        )
        assertEquals("₹500 off your next bill", BillingText.offer(offer("fixed_off", 500.0, null), money))
        assertNull(BillingText.dueDate(null))
    }

    @Test
    fun `terms status says whether the partner must accept`() {
        val r = json.decodeFromString<TermsResponse>(
            """{"partner":{"id":"p"},"terms":{"current_version":"2026-12-07","url":"https://www.jaalyantra.com/seller-terms",
               "accepted_version":null,"accepted_at":null,"needs_acceptance":true}}"""
        )
        assertTrue(r.terms!!.needsAcceptance)
        assertEquals("2026-12-07", r.terms!!.currentVersion)
        assertFalse(json.decodeFromString<TermsResponse>("""{"partner":{"id":"p"}}""").terms?.needsAcceptance ?: false)
    }

    @Test
    fun `accept body carries accepted true, as the server requires`() {
        // Same settings as PartnerApi's Json (encodeDefaults = true).
        val appJson = Json { ignoreUnknownKeys = true; encodeDefaults = true }
        val body = appJson.encodeToString(AcceptTermsBody.serializer(), AcceptTermsBody("2026-12-07"))
        assertTrue(body, body.contains("\"accepted\":true"))
        assertTrue(body, body.contains("\"version\":\"2026-12-07\""))
    }

    @Test
    fun `supply accept body names the document`() {
        val appJson = Json { ignoreUnknownKeys = true; encodeDefaults = true }
        val seller = appJson.encodeToString(AcceptTermsBody.serializer(), AcceptTermsBody("2026-12-07"))
        assertTrue(seller, seller.contains("\"kind\":\"seller\""))
        val supply = appJson.encodeToString(
            AcceptTermsBody.serializer(),
            AcceptTermsBody("2026-12-09", kind = TermsKind.SUPPLY.wire),
        )
        assertEquals("""{"version":"2026-12-09","accepted":true,"kind":"supply"}""", supply)
    }

    @Test
    fun `seller terms come before supply terms, and only what is owed`() {
        fun status(v: String, needs: Boolean) =
            """{"current_version":"$v","url":"u","accepted_version":null,"accepted_at":null,"needs_acceptance":$needs}"""
        val both = json.decodeFromString<TermsResponse>(
            """{"terms":${status("2026-12-07", true)},"supply_terms":${status("2026-12-09", true)}}"""
        ).pending()
        assertEquals(listOf(TermsKind.SELLER, TermsKind.SUPPLY), both.map { it.kind })
        val supplyOnly = json.decodeFromString<TermsResponse>(
            """{"terms":${status("2026-12-07", false)},"supply_terms":${status("2026-12-09", true)}}"""
        ).pending()
        assertEquals(listOf(TermsKind.SUPPLY), supplyOnly.map { it.kind })
        // An older server sends no supply_terms: nothing extra is asked.
        assertTrue(json.decodeFromString<TermsResponse>("""{"terms":${status("2026-12-07", false)}}""").pending().isEmpty())
    }
}
