package com.jyt.partner.models

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #2856 — the app's quote-on-a-buying-request form: the same rules as
 *  partner web's enquiry-quote.ts, and the exact body it sends. */
class EnquiryQuoteFormTest {
    // PartnerApi's encoder settings: nulls are left out, defaults sent.
    private val json = Json {
        ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true
        explicitNulls = false; encodeDefaults = true
    }

    private val known = QuoteLineInfo(weightKnown = true, priceKnown = true, title = "Stole")
    private val info: (String) -> QuoteLineInfo = { known }

    private fun enquiry(
        status: String = "open",
        mine: String? = "invited",
    ) = PartnerEnquiry(
        id = "enq_1",
        buyerPartner = EnquiryPartnerRef(id = "p_b", name = "Sharlho"),
        title = "Pashmina stoles",
        quantity = 5.0,
        destinationCountryCode = "IN",
        forCustomerName = "Richa",
        shipToCity = "Delhi",
        shipToPostalCode = "110001",
        status = status,
        suppliers = mine?.let { listOf(EnquirySupplier(id = "s1", status = it)) }.orEmpty(),
    )

    private fun form(vararg lines: QuoteFormLine) = EnquiryQuoteForm(
        enquiryId = "enq_1",
        lines = lines.toList(),
        destinationCountryCode = "in",
        destinationPostalCode = "110001",
        currencyCode = "inr",
    )

    @Test
    fun `the quote action follows the web's rule`() {
        assertTrue(EnquiryQuoteRules.canQuote(enquiry(), "supplier"))
        assertTrue(EnquiryQuoteRules.canQuote(enquiry(mine = "quoted"), "supplier"))
        assertFalse(EnquiryQuoteRules.canQuote(enquiry(mine = "declined"), "supplier"))
        assertFalse(EnquiryQuoteRules.canQuote(enquiry(status = "closed"), "supplier"))
        assertFalse(EnquiryQuoteRules.canQuote(enquiry(mine = null), "supplier"))
        assertFalse(EnquiryQuoteRules.canQuote(enquiry(), "buyer"))
    }

    @Test
    fun `the form opens with the request's quantity and ship-to, never a price`() {
        val f = EnquiryQuoteRules.initialForm(enquiry(), "INR")
        assertEquals("5", f.lines.single().quantity)
        assertEquals("", f.lines.single().price)
        assertEquals("in", f.destinationCountryCode)
        assertEquals("Delhi", f.destinationCity)
        assertEquals("110001", f.destinationPostalCode)
        assertEquals("inr", f.currencyCode)
        assertEquals("Sharlho", f.recipientCompany)
    }

    @Test
    fun `new fields are optional, so old rows still decode`() {
        val old = json.decodeFromString<PartnerEnquiryListResponse>(
            """{"enquiries":[{"id":"e1","title":"x","status":"open"}],"count":1}""",
        )
        assertNull(old.enquiries.single().forCustomerName)
        val p = json.decodeFromString<StoreProductListResponse>(
            """{"products":[{"id":"p1","weight":"300","variants":[{"id":"v1","weight":null,"prices":[]}]}]}""",
        ).products.single()
        assertEquals(300.0, p.weight?.value)
        assertNull(p.variants.single().weight?.value)
    }

    @Test
    fun `blank and zero quantities are dropped, duplicates merged, blank price is rate on file`() {
        val lines = EnquiryQuoteRules.buildQuoteLines(
            listOf(
                QuoteFormLine(variantId = "v1", quantity = "3", price = "1,200", weightGrams = "250.4"),
                QuoteFormLine(variantId = "v2", quantity = "0", price = "50"),
                QuoteFormLine(variantId = "v3", quantity = ""),
                QuoteFormLine(variantId = "", quantity = "4"),
                QuoteFormLine(variantId = "v1", quantity = "2"),
                QuoteFormLine(variantId = "v4", quantity = "1", price = "0"),
            ),
        )
        assertEquals(2, lines.size)
        assertEquals(QuoteLineBody("v1", 5, 0, 1200.0, 250), lines[0])
        assertEquals(QuoteLineBody("v4", 1, 1, null, null), lines[1])
    }

    @Test
    fun `still needed names the price for a piece with none on file, and the weight`() {
        val noPrice = QuoteLineInfo(weightKnown = false, priceKnown = false, title = "Stole (Red)")
        val f = form(QuoteFormLine(productId = "p", variantId = "v1", quantity = "2"))
            .copy(destinationPostalCode = "")
        val missing = EnquiryQuoteRules.stillNeeded(f) { noPrice }
        assertEquals(
            listOf(QuoteMissing.Price("Stole (Red)"), QuoteMissing.Weight("Stole (Red)"), QuoteMissing.Destination),
            missing,
        )
        assertEquals(
            "your price for Stole (Red), weight of one Stole (Red), ship-to postcode or city",
            EnquiryQuoteRules.stillNeededText(missing, emptyList(), false),
        )
        val typed = f.copy(
            lines = listOf(f.lines[0].copy(price = "900", weightGrams = "200")),
            destinationCity = "Delhi",
        )
        assertTrue(EnquiryQuoteRules.stillNeeded(typed) { noPrice }.isEmpty())
    }

    @Test
    fun `nothing picked asks for a product, hand freight asks for an amount`() {
        assertEquals(listOf<QuoteMissing>(QuoteMissing.Product), EnquiryQuoteRules.stillNeeded(form(QuoteFormLine()), info))
        val hand = form(QuoteFormLine(variantId = "v1", quantity = "1")).copy(freightMode = FreightMode.HAND)
        assertEquals(listOf<QuoteMissing>(QuoteMissing.Freight), EnquiryQuoteRules.stillNeeded(hand, info))
    }

    @Test
    fun `extras - blank rows dropped, half-typed rows reported, each needs a name`() {
        val extras = listOf(
            QuoteFormExtra(label = "Her own colour", amount = "500", per = ExtraPer.EACH, eachLabel = "colour"),
            QuoteFormExtra(),
            QuoteFormExtra(label = "Fibre certificate", amount = "500", per = ExtraPer.ORDER, eachLabel = "ignored"),
            QuoteFormExtra(label = "GI tag", amount = ""),
            QuoteFormExtra(label = "Tassels", amount = "50", per = ExtraPer.EACH),
        )
        val built = EnquiryQuoteRules.buildExtras(extras)
        assertEquals(
            listOf(
                QuoteExtraBody("Her own colour", 500.0, "each", "colour"),
                QuoteExtraBody("Fibre certificate", 500.0, "order", null),
            ),
            built,
        )
        assertEquals(
            listOf(QuoteMissing.Extra(3, "GI tag"), QuoteMissing.Extra(4, "Tassels")),
            EnquiryQuoteRules.extrasNeeded(extras),
        )
        assertEquals("a colour", EnquiryQuoteRules.extraPerPhrase(ExtraPer.EACH, "colour"))
        assertEquals("for the whole order", EnquiryQuoteRules.extraPerPhrase(ExtraPer.ORDER, null))
    }

    @Test
    fun `at most ten extras are sent`() {
        val many = (1..12).map { QuoteFormExtra(label = "x$it", amount = "10") }
        assertEquals(10, EnquiryQuoteRules.buildExtras(many).size)
    }

    @Test
    fun `readiness body carries the typed price and hand freight only in hand mode`() {
        val f = form(QuoteFormLine(variantId = "v1", quantity = "2", price = "900", weightGrams = "200"))
            .copy(freightAmount = "350")
        val auto = json.parseToJsonElement(
            json.encodeToString(QuoteReadinessBody.serializer(), EnquiryQuoteRules.buildReadinessBody(f)),
        ).jsonObject
        assertFalse("freight_override_amount" in auto)
        val line = auto["lines"]!!.jsonArray[0].jsonObject
        assertEquals("900.0", line["override_unit_amount"].toString())
        assertFalse("position" in line)
        val hand = EnquiryQuoteRules.buildReadinessBody(f.copy(freightMode = FreightMode.HAND))
        assertEquals(350.0, hand.freightOverrideAmount)
    }

    @Test
    fun `mint body - enquiry id, no buyer email, note with ready-in, basis only with hand freight`() {
        val f = form(QuoteFormLine(variantId = "v1", quantity = "5", price = "1200"))
            .copy(
                recipientCompany = "Sharlho",
                partnerNote = "Hand woven.",
                readyInDays = "11",
                freightBasis = "India Post counter",
                extras = listOf(QuoteFormExtra(label = "Gift box", amount = "200", per = ExtraPer.PIECE)),
            )
        val auto = EnquiryQuoteRules.buildMintBody(f)
        assertEquals("enq_1", auto.enquiryId)
        assertEquals("Hand woven.\n\nReady in 11 days.", auto.partnerNote)
        assertNull(auto.freightOverrideAmount)
        assertNull(auto.freightBasis)
        assertEquals(14, auto.ttlDays)
        assertFalse(auto.dutiesPrepaid)

        val encoded = json.parseToJsonElement(
            json.encodeToString(MintQuoteBody.serializer(), auto),
        ).jsonObject
        assertFalse("buyer_email" in encoded)
        assertFalse("deposit_pct" in encoded)
        assertEquals(listOf("label", "amount", "per"), encoded["extras"]!!.jsonArray[0].jsonObject.keys.toList())

        val hand = EnquiryQuoteRules.buildMintBody(f.copy(freightMode = FreightMode.HAND, freightAmount = "400"))
        assertEquals(400.0, hand.freightOverrideAmount)
        assertEquals("India Post counter", hand.freightBasis)

        // No extras → no key at all.
        val bare = json.parseToJsonElement(
            json.encodeToString(MintQuoteBody.serializer(), EnquiryQuoteRules.buildMintBody(f.copy(extras = emptyList()))),
        ).jsonObject
        assertFalse("extras" in bare)
    }

    @Test
    fun `ready-in alone, one day, and blank`() {
        assertEquals("Ready in 1 day.", EnquiryQuoteRules.appendReadyIn("", 1.0))
        assertEquals("Note", EnquiryQuoteRules.appendReadyIn(" Note ", null))
        assertEquals("Note", EnquiryQuoteRules.appendReadyIn("Note", 0.0))
    }

    @Test
    fun `totals add freight only in the store currency`() {
        val f = form(
            QuoteFormLine(variantId = "v1", quantity = "2", price = "900"),
            QuoteFormLine(variantId = "v2", quantity = "1"),
        )
        val rate: (String) -> Double? = { if (it == "v2") 500.0 else null }
        val t = EnquiryQuoteRules.totals(f, info, rate, 300.0, "inr", "inr")
        assertTrue(t.goodsKnown)
        assertEquals(2300.0, t.goodsTotal, 0.0)
        assertEquals(2600.0, t.total!!, 0.0)
        assertNull(EnquiryQuoteRules.totals(f, info, rate, 30.0, "usd", "inr").total)
        val unknown = EnquiryQuoteRules.totals(f, info, { null }, 300.0, "inr", "inr")
        assertFalse(unknown.goodsKnown)
        assertNull(unknown.total)
    }

    @Test
    fun `readiness reply decodes leniently`() {
        val r = json.decodeFromString<QuoteReadinessResponse>(
            """{"readiness":{"ready":false,"issues":[{"code":"no_rate","severity":"blocking","message":"No courier"},
               {"code":"w","severity":"warning"}],"freight":{"chosen":{"name":"Delhivery","amount":"412.5","currency_code":"inr"},
               "total_weight_grams":1000,"error":null}}}""",
        ).readiness!!
        assertEquals(1, r.blockingIssues.size)
        assertEquals(412.5, r.freight?.chosen?.amount?.value)
        val minted = json.decodeFromString<MintQuoteResponse>("""{"quote":{"id":"pq_9","lines":[]},"token":"t"}""")
        assertEquals("pq_9", minted.quote?.id)
    }

    @Test
    fun `domestic lane and title match`() {
        assertTrue(EnquiryQuoteRules.isDomesticLane(null, "in", "inr"))
        assertFalse(EnquiryQuoteRules.isDomesticLane(null, "au", "inr"))
        assertFalse(EnquiryQuoteRules.isDomesticLane("IN", "au", "inr"))
        data class P(val title: String)
        val ps = listOf(P("Pashmina stole, natural"), P("Cotton kurta"))
        assertEquals(ps[0], EnquiryQuoteRules.matchProductByTitle("Pashmina stoles for a bride", ps) { it.title })
        assertNull(EnquiryQuoteRules.matchProductByTitle("Silk scarf", ps) { it.title })
        val tie = listOf(P("Pashmina shawl"), P("Pashmina stole"))
        assertNull(EnquiryQuoteRules.matchProductByTitle("Pashmina", tie) { it.title })
    }

    @Test
    fun `parseAmount reads blank as nothing`() {
        assertNull(EnquiryQuoteRules.parseAmount(" "))
        assertNull(EnquiryQuoteRules.parseAmount("abc"))
        assertEquals(1200.5, EnquiryQuoteRules.parseAmount("1,200.5"))
    }
}
