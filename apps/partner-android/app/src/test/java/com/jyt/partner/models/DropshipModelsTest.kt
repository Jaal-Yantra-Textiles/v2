package com.jyt.partner.models

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DropshipModelsTest {
    // Same settings as PartnerApi's decoder.
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true; explicitNulls = false }

    private val on = DropshipState(supplierPartnerId = "partner_maker", supplierName = "Kala Weaves")
    private fun maker(id: String, name: String? = null, shipped: Int? = null, avg: Double? = null, city: String? = null, state: String? = null, tags: List<String>? = null) =
        DropshipMakersResponse.Maker(id, name, city, state, tags, DropshipMakersResponse.Maker.Record(shipped, avg?.let { FlexibleDouble(it) }))

    // ── Decoding ──

    @Test fun `old shape - dropship null is off`() {
        val r = json.decodeFromString<DropshipStateResponse>("""{"dropship":null}""")
        assertNull(r.dropship)
        assertFalse(DropshipRules.isOn(r.dropship))
        assertNull(json.decodeFromString<DropshipStateResponse>("{}").dropship)
    }

    @Test fun `full state with a cut and with a fixed pay`() {
        val cut = json.decodeFromString<DropshipStateResponse>(
            """{"dropship":{"supplier_partner_id":"partner_maker","supplier_name":"Kala Weaves","location_id":"sloc_1",
              "shipping_profile_id":"sp_2","previous_shipping_profile_id":"sp_1","enabled_at":"2026-12-21T01:00:00Z",
              "supplier_pay":{"mode":"cut","cut_percent":15}}}"""
        ).dropship!!
        assertTrue(DropshipRules.isOn(cut))
        assertEquals("sp_1", cut.previousShippingProfileId)
        assertEquals(15.0, cut.supplierPay!!.cutPercent!!.value!!, 0.0)
        val fixed = json.decodeFromString<DropshipStateResponse>(
            """{"dropship":{"supplier_partner_id":"partner_maker","supplier_pay":{"mode":"fixed","amount":"450"}}}"""
        ).dropship!!
        assertEquals("The maker is paid ₹450 a piece.", DropshipRules.payLine(fixed.supplierPay))
    }

    @Test fun `enable response with a pickup error`() {
        val r = json.decodeFromString<DropshipEnableResponse>(
            """{"dropship":{"supplier_partner_id":"partner_maker"},"pickup":{"registered":false,"name":"Kala Weaves","error":"Pincode not serviceable"}}"""
        )
        assertEquals(false, r.pickup!!.registered)
        assertEquals("Pincode not serviceable", r.pickup!!.error)
        assertTrue(DropshipRules.isOn(r.dropship))
    }

    @Test fun `makers for a seller without the producer plan`() {
        val r = json.decodeFromString<DropshipMakersResponse>("""{"producer":false,"makers":[]}""")
        assertEquals(false, r.producer)
        assertEquals(emptyList<DropshipMakersResponse.Maker>(), r.makers)
        assertNull(json.decodeFromString<DropshipMakersResponse>("{}").makers)
    }

    @Test fun `unknown extra fields are ignored`() {
        val r = json.decodeFromString<DropshipMakersResponse>(
            """{"producer":true,"plan":"producer","makers":[{"id":"partner_a","name":"A","logo":"x","record":{"shipped":3,"avg_days_to_ship":2.4,"returns":0},"rating":5}]}"""
        )
        assertEquals("3 parcels shipped for sellers · usually ships in about 2 days", DropshipRules.recordLine(r.makers!!.single()))
        val s = json.decodeFromString<DropshipStateResponse>("""{"dropship":{"supplier_partner_id":"p","new_thing":{"a":1}},"extra":1}""")
        assertTrue(DropshipRules.isOn(s.dropship))
    }

    // ── Rules ──

    @Test fun `showSection matrix`() {
        assertFalse(DropshipRules.showSection(routeExists = false, state = on, producer = true))
        assertFalse(DropshipRules.showSection(routeExists = true, state = null, producer = false))
        assertTrue(DropshipRules.showSection(routeExists = true, state = null, producer = true))
        assertTrue(DropshipRules.showSection(routeExists = true, state = on, producer = false))
        assertTrue(DropshipRules.showSection(routeExists = true, state = on, producer = true))
        assertFalse(DropshipRules.showSection(routeExists = true, state = DropshipState(supplierPartnerId = ""), producer = false))
    }

    @Test fun `shipsFromLine`() {
        assertEquals("Ships from Kala Weaves", DropshipRules.shipsFromLine(on))
        assertEquals("Ships from the maker", DropshipRules.shipsFromLine(DropshipState(supplierPartnerId = "p")))
        assertEquals("Ships from your warehouse", DropshipRules.shipsFromLine(null))
    }

    @Test fun `preselect only a supplier that is in the list`() {
        val makers = listOf(maker("partner_a"), maker("partner_b"))
        val meta = JsonObject(mapOf("supplier_partner_id" to JsonPrimitive("partner_b")))
        assertEquals("partner_b", DropshipRules.preselect(makers, meta))
        assertNull(DropshipRules.preselect(makers, JsonObject(mapOf("supplier_partner_id" to JsonPrimitive("partner_z")))))
        assertNull(DropshipRules.preselect(makers, null))
        assertNull(DropshipRules.preselect(makers, JsonObject(emptyMap())))
    }

    @Test fun `recordLine`() {
        assertEquals("New to drop-ship", DropshipRules.recordLine(maker("a", shipped = 0)))
        assertEquals("New to drop-ship", DropshipRules.recordLine(DropshipMakersResponse.Maker("a")))
        assertEquals("1 parcel shipped for sellers · usually ships within a day", DropshipRules.recordLine(maker("a", shipped = 1, avg = 0.5)))
        assertEquals("12 parcels shipped for sellers · usually ships in about 2 days", DropshipRules.recordLine(maker("a", shipped = 12, avg = 2.4)))
        assertEquals("2 parcels shipped for sellers", DropshipRules.recordLine(maker("a", shipped = 2)))
    }

    @Test fun `payLine`() {
        assertEquals("You keep 20% of the item price (before tax, after discounts); the maker is paid the rest.", DropshipRules.payLine(null))
        assertEquals(
            "You keep 15% of the item price (before tax, after discounts); the maker is paid the rest.",
            DropshipRules.payLine(DropshipState.SupplierPay("cut", FlexibleDouble(15.0))),
        )
        assertEquals("The maker is paid ₹450 a piece.", DropshipRules.payLine(DropshipState.SupplierPay("fixed", amount = FlexibleDouble(450.0))))
    }

    @Test fun `filter by name, place or craft`() {
        val makers = listOf(
            maker("a", "Kala Weaves", city = "Bhuj", state = "Gujarat", tags = listOf("kala cotton")),
            maker("b", "Raja Embroidery", city = "Lucknow", state = "Uttar Pradesh", tags = listOf("chikankari")),
        )
        assertEquals(listOf("a", "b"), DropshipRules.filter(makers, "  ").map { it.id })
        assertEquals(listOf("b"), DropshipRules.filter(makers, "LUCKNOW").map { it.id })
        assertEquals(listOf("a"), DropshipRules.filter(makers, "cotton").map { it.id })
        assertEquals(emptyList<String>(), DropshipRules.filter(makers, "silk").map { it.id })
        assertEquals("Bhuj, Gujarat", DropshipRules.place(makers[0]))
    }

    @Test fun `product metadata decodes and is optional`() {
        val p = json.decodeFromString<ProductDetailResponse>(
            """{"product":{"id":"prod_1","metadata":{"supplier_partner_id":"partner_b","n":1}}}"""
        ).product
        assertEquals("partner_b", DropshipRules.preselect(listOf(maker("partner_b")), p.metadata))
        assertNull(json.decodeFromString<ProductDetailResponse>("""{"product":{"id":"prod_1","metadata":null}}""").product.metadata)
    }

    // ── Maker's pay: the web's rules (15–20% cut, or a fixed ₹ per piece) ──

    private fun cut(p: Double) = MakerPayRule.Cut(p)
    private fun fixed(a: Double) = MakerPayRule.Fixed(a)
    private fun pay(mode: String?, cut: Double? = null, amount: Double? = null) =
        DropshipState.SupplierPay(mode, cut?.let { FlexibleDouble(it) }, amount?.let { FlexibleDouble(it) })

    @Test fun `the cut is 15 to 20 percent, the web's limits and words`() {
        assertEquals(MakerPay.Read.Ok(cut(15.0)), MakerPay.read(false, "15", ""))
        assertEquals(MakerPay.Read.Ok(cut(20.0)), MakerPay.read(false, " 20 ", ""))
        assertEquals(MakerPay.Read.Ok(cut(17.5)), MakerPay.read(false, "17.5", ""))
        val bad = MakerPay.Read.Bad("Your cut must be 15–20%.")
        assertEquals(bad, MakerPay.read(false, "14.99", ""))
        assertEquals(bad, MakerPay.read(false, "20.01", ""))
        assertEquals(bad, MakerPay.read(false, "21", ""))
        assertEquals(bad, MakerPay.read(false, "0", ""))
        assertEquals(bad, MakerPay.read(false, "", ""))
        assertEquals(bad, MakerPay.read(false, "abc", ""))
        assertEquals(bad, MakerPay.read(false, "-17", ""))
        assertEquals(bad, MakerPay.read(false, "17,5", ""))
        assertEquals(bad, MakerPay.read(false, "NaN", ""))
        // The amount box is ignored while the cut is chosen.
        assertEquals(MakerPay.Read.Ok(cut(18.0)), MakerPay.read(false, "18", "junk"))
    }

    @Test fun `a fixed price is rupees above zero, to the paisa`() {
        assertEquals(MakerPay.Read.Ok(fixed(450.0)), MakerPay.read(true, "", "450"))
        assertEquals(MakerPay.Read.Ok(fixed(1500.0)), MakerPay.read(true, "", "1,500"))
        assertEquals(MakerPay.Read.Ok(fixed(99.99)), MakerPay.read(true, "", "99.994"))
        assertEquals(MakerPay.Read.Ok(fixed(0.01)), MakerPay.read(true, "", "0.01"))
        val bad = MakerPay.Read.Bad("Enter the maker's price per piece.")
        assertEquals(bad, MakerPay.read(true, "", ""))
        assertEquals(bad, MakerPay.read(true, "", "0"))
        assertEquals(bad, MakerPay.read(true, "", "0.004"))
        assertEquals(bad, MakerPay.read(true, "", "-5"))
        assertEquals(bad, MakerPay.read(true, "", "five"))
        assertEquals(bad, MakerPay.read(true, "", "Infinity"))
        assertEquals(bad, MakerPay.read(true, "", "1.2.3"))
    }

    @Test fun `current rule falls back to the 20 percent default like the server`() {
        assertEquals(cut(20.0), MakerPay.current(null))
        assertEquals(cut(20.0), MakerPay.current(pay(null)))
        assertEquals(cut(15.0), MakerPay.current(pay("cut", cut = 15.0)))
        assertEquals(cut(20.0), MakerPay.current(pay("cut", cut = 40.0)))
        assertEquals(fixed(450.0), MakerPay.current(pay("fixed", amount = 450.0)))
        assertEquals(cut(20.0), MakerPay.current(pay("fixed", amount = 0.0)))
        assertEquals(cut(20.0), MakerPay.current(pay("fixed")))
        assertEquals(cut(20.0), MakerPay.current(pay("share", cut = 15.0)))
    }

    @Test fun `the body sent is the server's supplier_pay`() {
        assertEquals("""{"mode":"cut","cut_percent":17.5}""", cut(17.5).toJson().toString())
        assertEquals("""{"mode":"fixed","amount":450.0}""", fixed(450.0).toJson().toString())
    }

    @Test fun `describe uses the web's words`() {
        assertEquals("You keep 17.5% of the item price (before tax, after discounts); the maker is paid the rest.", MakerPay.describe(cut(17.5)))
        assertEquals("The maker is paid ₹450 a piece.", MakerPay.describe(fixed(450.0)))
        assertEquals("Maker's pay saved. Orders already accepted keep their old figure.", MakerPay.SAVED)
        assertEquals("We pay the maker once the courier has the parcel.", MakerPay.PAID_WHEN)
    }

    @Test fun `worked example - the seller keeps the cut, the maker gets the rest`() {
        assertEquals(
            "On a ₹2,000 sale (before tax, no discount) the maker gets ₹1,600, you keep ₹400 before fees.",
            MakerPay.example(cut(20.0), 2000.0, "inr"),
        )
        assertEquals(
            "On a ₹1,999 sale (before tax, no discount) the maker gets ₹1,699.15, you keep ₹299.85 before fees.",
            MakerPay.example(cut(15.0), 1999.0, "INR"),
        )
        assertEquals(
            "On a $120 sale (before tax, no discount) the maker gets $99, you keep $21 before fees. The maker is paid in rupees at the day's exchange rate.",
            MakerPay.example(cut(17.5), 120.0, "usd"),
        )
    }

    @Test fun `worked example - a fixed price`() {
        assertEquals(
            "On a ₹2,000 sale (before tax, no discount) the maker gets ₹500, you keep ₹1,500 before fees.",
            MakerPay.example(fixed(500.0), 2000.0, "inr"),
        )
        assertEquals(
            "On a ₹2,000 sale (before tax, no discount) the maker gets ₹2,500. That is ₹500 more than the sale, so you lose money on each piece.",
            MakerPay.example(fixed(2500.0), 2000.0, "inr"),
        )
        assertEquals(
            "The maker gets ₹500 a piece whatever the sale price. Your price is in USD, so what you keep depends on the day's exchange rate.",
            MakerPay.example(fixed(500.0), 120.0, "usd"),
        )
    }

    @Test fun `no example without a price`() {
        assertNull(MakerPay.example(cut(20.0), null, "inr"))
        assertNull(MakerPay.example(cut(20.0), 0.0, "inr"))
        assertNull(MakerPay.example(cut(20.0), 2000.0, null))
    }

    @Test fun `example price is the first variant's store-currency price`() {
        val a = ProductVariantDetail("v1", prices = listOf(VariantPrice.of("p1", 30.0, "usd"), VariantPrice.of("p2", 2000.0, "inr")))
        val b = ProductVariantDetail("v2", prices = listOf(VariantPrice.of("p3", 2500.0, "inr")))
        assertEquals("p2", MakerPay.examplePrice(listOf(a, b), "inr")!!.id)
        assertEquals("p1", MakerPay.examplePrice(listOf(a, b), "usd")!!.id)
        // A variant with no price is skipped; a region price is not a plain price.
        val none = ProductVariantDetail("v0", prices = listOf(VariantPrice.of("p0", 900.0, "inr", rules = mapOf("region_id" to "reg_1"))))
        assertEquals("p3", MakerPay.examplePrice(listOf(none, b), "inr")!!.id)
        assertNull(MakerPay.examplePrice(listOf(none), "inr"))
        assertNull(MakerPay.examplePrice(emptyList(), "inr"))
    }

    @Test fun `confirm text says what changes and what does not`() {
        assertEquals(
            "You will keep 15% of the item price (before tax, after discounts) and Kala Weaves is paid the rest. This applies to orders the maker has not accepted yet. Orders already accepted keep their old figure. We pay the maker once the courier has the parcel.",
            MakerPay.confirmText("Kala Weaves", cut(15.0)),
        )
        assertEquals(
            "Kala Weaves will be paid ₹450 a piece. This applies to orders the maker has not accepted yet. Orders already accepted keep their old figure. We pay the maker once the courier has the parcel.",
            MakerPay.confirmText("Kala Weaves", fixed(450.0)),
        )
    }

    @Test fun `fresh read before saving - nothing is saved when the maker changed`() {
        assertNull(MakerPay.freshProblem("partner_maker", on))
        assertEquals(
            "This product no longer ships from a maker, so there is no maker's pay to change. Nothing was saved.",
            MakerPay.freshProblem("partner_maker", null),
        )
        assertEquals(
            "This product now ships from Raja Embroidery. Close this and open it again to set their pay. Nothing was saved.",
            MakerPay.freshProblem("partner_maker", DropshipState(supplierPartnerId = "partner_other", supplierName = "Raja Embroidery")),
        )
    }

    @Test fun `success only when the read-back holds the rule that was sent`() {
        assertNull(MakerPay.readBackProblem(cut(15.0), on.copy(supplierPay = pay("cut", cut = 15.0))))
        assertNull(MakerPay.readBackProblem(fixed(450.0), on.copy(supplierPay = pay("fixed", amount = 450.0))))
        // The server kept the old 20%: not a success.
        assertEquals(
            "Reading it back shows a different figure: You keep 20% of the item price (before tax, after discounts); the maker is paid the rest. Open the product again to check.",
            MakerPay.readBackProblem(cut(15.0), on.copy(supplierPay = pay("cut", cut = 20.0))),
        )
        assertEquals(
            "Reading it back shows a different figure: The maker is paid ₹400 a piece. Open the product again to check.",
            MakerPay.readBackProblem(fixed(450.0), on.copy(supplierPay = pay("fixed", amount = 400.0))),
        )
        // A cut is never "the same" as a fixed price of the same number.
        assertFalse(MakerPay.same(cut(20.0), fixed(20.0)))
        assertEquals(
            "Reading it back shows the product no longer ships from a maker. Open the product again to check.",
            MakerPay.readBackProblem(cut(15.0), null),
        )
    }
}
