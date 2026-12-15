package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #2717 — "Add a product" form → request: quick route without sizes or
 *  colours, one variant per combination with them, prices in major units. */
class AddProductFormTest {

    private fun draft(
        title: String = "Kani Pashmina Shawl",
        price: String = "28,000",
        stock: String = "",
        sizes: String = "",
        colours: String = "",
    ) = ProductDraft(title = title, price = price, stock = stock, sizes = sizes, colours = colours)

    @Test
    fun `no sizes or colours uses the quick route in major units`() {
        val r = AddProductForm.build(draft(stock = "5"), "inr", listOf("https://cdn/a.jpg", "https://cdn/b.jpg"))
        assertTrue(r is ProductRequest.Quick)
        val body = (r as ProductRequest.Quick).body
        assertEquals(28000.0, body.price, 0.0)
        assertEquals(5, body.stockQuantity)
        assertEquals("https://cdn/a.jpg", body.thumbnail)
        assertEquals(2, body.images.size)
    }

    @Test
    fun `blank stock means always sellable, never zero in stock`() {
        // The quick route tracks stock: blank there was 0 in stock and unbuyable.
        val body = (AddProductForm.build(draft(), "inr", emptyList()) as ProductRequest.WithOptions).body
        val v = body.variants.single()
        assertEquals(false, v.manageInventory)
        assertEquals("Kani Pashmina Shawl", v.title)
        assertEquals(listOf("Default option"), body.options.map { it.title })
        assertEquals(28000.0, v.prices.single().amount, 0.0)
        assertNull(body.thumbnail)
    }

    @Test
    fun `sizes and colours make every combination at one price`() {
        val r = AddProductForm.build(draft(sizes = "S, M, L", colours = "Red, Indigo"), "INR", listOf("https://cdn/a.jpg"))
        val body = (r as ProductRequest.WithOptions).body
        assertEquals(listOf("Size", "Colour"), body.options.map { it.title })
        assertEquals(6, body.variants.size)
        assertEquals("S / Red", body.variants.first().title)
        assertEquals(mapOf("Size" to "L", "Colour" to "Indigo"), body.variants.last().options)
        assertTrue(body.variants.all { v -> v.prices.single().let { it.amount == 28000.0 && it.currencyCode == "inr" } })
        assertEquals("published", body.status)
        assertEquals("https://cdn/a.jpg", body.images.single().url)
    }

    @Test
    fun `sizes alone, repeats and blanks dropped`() {
        val body = (AddProductForm.build(draft(sizes = "S, s, , M"), "inr", emptyList()) as ProductRequest.WithOptions).body
        assertEquals(listOf("S", "M"), body.options.single().values)
        assertEquals(2, body.variants.size)
    }

    @Test
    fun `the form says what is wrong, in words`() {
        fun msg(d: ProductDraft, currency: String? = "inr") =
            (AddProductForm.build(d, currency, emptyList()) as ProductRequest.Invalid).message
        assertEquals("Give the product a name.", msg(draft(title = "  ")))
        assertEquals("Enter the price, for example 2500.", msg(draft(price = "")))
        assertEquals("The price must be more than zero.", msg(draft(price = "0")))
        assertEquals("Stock must be a whole number, for example 10.", msg(draft(stock = "2.5")))
        assertTrue(msg(draft(sizes = "S"), currency = null).contains("no currency"))
    }

    @Test
    fun `price parsing accepts commas and a rupee sign`() {
        assertEquals(28000.0, AddProductForm.parsePrice("₹ 28,000")!!, 0.0)
        assertEquals(2500.5, AddProductForm.parsePrice("2500.50")!!, 0.0)
        assertNull(AddProductForm.parsePrice("1.2.3"))
        assertNull(AddProductForm.parsePrice("abc"))
    }

    @Test
    fun `the quick body matches the server's strict schema keys`() {
        val json = Json { explicitNulls = false; encodeDefaults = true }
        val encoded = json.encodeToString(QuickProductBody.serializer(), QuickProductBody(title = "A", price = 10.0, stockQuantity = 2))
        // The quick route's zod is .strict(): an unknown key is a 400.
        val allowed = setOf("title", "description", "thumbnail", "images", "price", "stock_quantity", "status")
        val keys = Regex("\"([a-z_]+)\":").findAll(encoded).map { it.groupValues[1] }.toSet()
        assertTrue("unexpected keys ${keys - allowed}", allowed.containsAll(keys))
        assertTrue(encoded.contains("\"stock_quantity\":2"))
    }

    @Test
    fun `the list price is the store currency's, never a lower foreign one`() {
        val p = StoreProduct(
            id = "prod_1",
            variants = listOf(
                StoreProduct.Variant("v1", prices = listOf(StoreProduct.Price(28000.0, "inr"), StoreProduct.Price(217.61, "gbp"))),
                StoreProduct.Variant("v2", prices = listOf(StoreProduct.Price(42000.0, "inr"))),
            ),
        )
        assertEquals(28000.0, p.fromPrice("INR")!!.amount, 0.0)
        assertEquals("inr", p.fromPrice("inr")!!.currencyCode)
        assertNull(p.fromPrice("usd"))
        assertNull(p.fromPrice(null))
    }

    @Test
    fun `the newest product comes first`() {
        val list = StoreProductListResponse(
            products = listOf(
                StoreProduct("old", createdAt = "2026-12-01T10:00:00.000Z"),
                StoreProduct("new", createdAt = "2026-12-15T09:00:00.000Z"),
                StoreProduct("mid", createdAt = "2026-12-10T10:00:00.000Z"),
            ),
        )
        assertEquals(listOf("new", "mid", "old"), list.newestFirst.map { it.id })
    }

    @Test
    fun `store currency prefers the default one`() {
        val store = PartnerStoresResponse.StoreSummary(
            id = "store_1",
            supportedCurrencies = listOf(
                PartnerStoresResponse.SupportedCurrency("usd", isDefault = false),
                PartnerStoresResponse.SupportedCurrency("inr", isDefault = true),
            ),
        )
        assertEquals("inr", store.defaultCurrency)
    }

    @Test
    fun `money shows rupees the Indian way`() {
        assertEquals("₹28,000", formatMoney(28000.0, "inr"))
        assertEquals("₹1,00,000", formatMoney(100000.0, "INR"))
        assertEquals("₹9,11,610.50", formatMoney(911610.5, "inr"))
        assertEquals("₹750", formatMoney(750.0, "inr"))
        assertEquals("$12.50", formatMoney(12.5, "usd"))
    }
}
