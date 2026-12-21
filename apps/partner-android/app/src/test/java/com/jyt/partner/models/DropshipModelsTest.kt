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
}
