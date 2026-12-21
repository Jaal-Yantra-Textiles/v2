package com.jyt.partner.models

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProductEditModelsTest {
    // Same settings as PartnerApi's decoder.
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true; explicitNulls = false }

    private val inr = VariantPrice.of("price_inr", 2500.0, "inr")
    private val gbpFx = VariantPrice.of("price_gbp", 24.0, "gbp", hasFxMeta = true)
    private val usdFx = VariantPrice.of("price_usd", 30.0, "usd", hasFxMeta = true)
    private val region = VariantPrice.of("price_reg", 2600.0, "inr", rules = mapOf("region_id" to "reg_in"))
    private val tier = VariantPrice.of("price_tier", 2000.0, "inr", minQuantity = 10.0)
    private val fresh = listOf(inr, gbpFx, usdFx, region, tier)

    // ── Price save: never a partial set ──

    @Test fun `save sends every price back, with ids, changing only the edited plain one`() {
        val out = VariantPriceSave.prices(fresh, mapOf("inr" to 2800.0))
        assertEquals(listOf("price_inr", "price_gbp", "price_usd", "price_reg", "price_tier"), out.map { it.id })
        assertEquals(listOf(2800.0, 24.0, 30.0, 2600.0, 2000.0), out.map { it.amount })
        assertEquals(mapOf("region_id" to "reg_in"), out[3].rules)
        assertEquals(10.0, out[4].minQuantity)
        assertNull(out[0].rules)
    }

    @Test fun `the edit lands on the plain price even when a region or tier price of that currency comes first`() {
        val order = listOf(
            VariantPrice.of("p_reg", 1700.0, "inr", rules = mapOf("region_id" to "reg_1")),
            VariantPrice.of("p_tier", 1500.0, "inr", minQuantity = 10.0),
            VariantPrice.of("p_usd", 21.5, "usd", hasFxMeta = true),
            VariantPrice.of("p_inr", 1800.0, "inr"),
        )
        val out = VariantPriceSave.prices(order, mapOf("inr" to 2000.0))
        assertEquals(listOf("p_reg", "p_tier", "p_usd", "p_inr"), out.map { it.id })
        assertEquals(listOf(1700.0, 1500.0, 21.5, 2000.0), out.map { it.amount })
    }

    @Test fun `no edits sends the variant's prices back unchanged`() {
        val out = VariantPriceSave.prices(fresh, emptyMap())
        assertEquals(fresh.size, out.size)
        assertEquals(fresh.map { it.amount }, out.map { it.amount })
    }

    @Test fun `a currency with no plain price is added, nothing removed`() {
        val out = VariantPriceSave.prices(listOf(region), mapOf("inr" to 3000.0))
        assertEquals(2, out.size)
        assertEquals("price_reg", out[0].id)
        assertEquals(2600.0, out[0].amount, 0.0)
        assertEquals(VariantPriceInput(currencyCode = "inr", amount = 3000.0), out[1])
    }

    @Test fun `the sent JSON carries ids, rules and an explicit null sku`() {
        val body = VariantUpdateBody(
            sku = null, manageInventory = true, allowBackorder = false,
            prices = VariantPriceSave.prices(listOf(inr, region), emptyMap()),
        ).toJson()
        assertEquals(JsonNull, body["sku"])
        val prices = body["prices"]!!.jsonArray
        assertEquals("price_inr", prices[0].jsonObject["id"]!!.jsonPrimitive.content)
        assertEquals("reg_in", prices[1].jsonObject["rules"]!!.jsonObject["region_id"]!!.jsonPrimitive.content)
        assertFalse(prices[0].jsonObject.containsKey("rules"))
    }

    @Test fun `fx markers are detached only for auto-converted prices that changed`() {
        assertEquals(listOf("price_gbp"), VariantPriceSave.fxToDetach(fresh, mapOf("gbp" to 26.0, "usd" to 30.0, "inr" to 2700.0)))
        assertEquals(emptyList<String>(), VariantPriceSave.fxToDetach(fresh, emptyMap()))
    }

    @Test fun `editable rows are plain prices, store currency first`() {
        assertEquals(listOf("inr", "gbp", "usd"), VariantPriceSave.editableRows(fresh, "INR").map { it.currencyCode })
    }

    // ── Stock target ──

    private fun variant(manage: Boolean?, vararg links: Pair<String?, Double?>) = ProductVariantDetail(
        id = "variant_1",
        manageInventory = manage,
        inventoryItems = links.map { (id, q) ->
            ProductVariantDetail.InventoryLink(inventoryItemId = id, requiredQuantity = q?.let { FlexibleDouble(it) })
        },
    )

    @Test fun `stock target`() {
        assertEquals(VariantStockTarget.NotTracked, VariantStockTarget.of(variant(false, "iitem_1" to 1.0)))
        assertEquals(VariantStockTarget.NotTracked, VariantStockTarget.of(variant(null)))
        assertEquals(VariantStockTarget.NoItem, VariantStockTarget.of(variant(true)))
        assertEquals(VariantStockTarget.Item("iitem_1"), VariantStockTarget.of(variant(true, "iitem_1" to 1.0)))
        assertEquals(VariantStockTarget.Item("iitem_1"), VariantStockTarget.of(variant(true, "iitem_1" to null)))
        assertEquals(VariantStockTarget.Kit, VariantStockTarget.of(variant(true, "iitem_1" to 12.0)))
        assertEquals(VariantStockTarget.Kit, VariantStockTarget.of(variant(true, "iitem_1" to 1.0, "iitem_2" to 1.0)))
    }

    // ── Status, stock and price boxes ──

    @Test fun `only draft and live can be flipped`() {
        assertEquals(listOf("draft", "published"), ProductEditRules.statusChoices("draft"))
        assertEquals(listOf("draft", "published"), ProductEditRules.statusChoices("published"))
        assertEquals(emptyList<String>(), ProductEditRules.statusChoices("proposed"))
        assertEquals(emptyList<String>(), ProductEditRules.statusChoices("rejected"))
        assertEquals(emptyList<String>(), ProductEditRules.statusChoices(null))
    }

    @Test fun `stock box parsing`() {
        assertEquals(ProductEditRules.StockParse.Ok(null), ProductEditRules.parseStock(" "))
        assertEquals(ProductEditRules.StockParse.Ok(12), ProductEditRules.parseStock("12"))
        assertEquals(ProductEditRules.StockParse.Bad(ProductEditRules.STOCK_NOT_WHOLE), ProductEditRules.parseStock("1.5"))
        assertEquals(ProductEditRules.StockParse.Bad(ProductEditRules.STOCK_NEGATIVE), ProductEditRules.parseStock("-2"))
    }

    @Test fun `price boxes - blank leaves the price, junk and zero are refused`() {
        assertEquals(ProductEditRules.PriceEdits.Ok(mapOf("inr" to 2800.0)), ProductEditRules.priceEdits(mapOf("INR" to "2,800", "gbp" to "")))
        assertTrue(ProductEditRules.priceEdits(mapOf("inr" to "abc")) is ProductEditRules.PriceEdits.Bad)
        assertTrue(ProductEditRules.priceEdits(mapOf("inr" to "0")) is ProductEditRules.PriceEdits.Bad)
    }

    @Test fun `photos keep their ids, new ones are added`() {
        val existing = listOf(ProductDetail.Image("img_1", "https://x/a.jpg"), ProductDetail.Image("img_2", "https://x/b.jpg"))
        assertEquals(
            listOf(ProductUpdateBody.Image("img_2", "https://x/b.jpg"), ProductUpdateBody.Image(null, "https://x/c.jpg")),
            ProductEditRules.images(existing, listOf("https://x/b.jpg"), listOf("https://x/c.jpg")),
        )
    }

    // ── Decoding: old and new shapes ──

    @Test fun `an OLD product shape still decodes`() {
        val p = json.decodeFromString<ProductDetailResponse>(
            """{"product":{"id":"prod_1","title":"Shawl","variants":[{"id":"variant_1","prices":[{"amount":2500,"currency_code":"inr"}]}]}}"""
        ).product
        assertEquals("Shawl", p.title)
        val v = p.variants!!.single()
        assertEquals(2500.0, v.prices!!.single().amount, 0.0)
        assertTrue(v.prices!!.single().isPlain)
        assertFalse(v.prices!!.single().hasFxMeta)
        assertEquals(VariantStockTarget.NotTracked, VariantStockTarget.of(v))
        assertEquals(emptyList<String>(), p.photoUrls)
    }

    @Test fun `a NEW full product shape decodes`() {
        val p = json.decodeFromString<ProductDetailResponse>(
            """
            {"product":{"id":"prod_1","title":"Shawl","status":"published","thumbnail":"https://x/a.jpg",
             "images":[{"id":"img_1","url":"https://x/a.jpg"},{"id":"img_2","url":"https://x/b.jpg"}],
             "options":[{"id":"opt_1","title":"Size","values":[{"id":"optval_1","value":"M"}]}],
             "collection":null,"type":{"id":"ptyp_1","value":"Shawl"},"tags":[],
             "production_runs":[],
             "variants":[{"id":"variant_1","title":"M","sku":"SH-M","manage_inventory":true,"allow_backorder":false,
               "inventory_quantity":"4",
               "options":[{"value":"M","option_id":"opt_1","option":{"title":"Size"}}],
               "inventory_items":[{"inventory_item_id":"iitem_1","required_quantity":1,
                  "inventory":{"id":"iitem_1","title":"Shawl M","location_levels":[{"location_id":"sloc_1","stocked_quantity":4}]}}],
               "prices":[
                 {"id":"price_1","amount":2500,"currency_code":"inr","rules":{},"min_quantity":null,"max_quantity":null},
                 {"id":"price_2","amount":"24.5","currency_code":"gbp","rules":{},"fx_price_meta":{"rate":0.0098,"source":"inr"}},
                 {"id":"price_3","amount":2600,"currency_code":"inr","rules":{"region_id":"reg_in","weird":5,"flag":true,"ratio":1.5}}
               ]}]}}
            """
        ).product
        assertEquals(listOf("https://x/a.jpg", "https://x/b.jpg"), p.photoUrls)
        val v = p.variants!!.single()
        assertEquals("Size: M", v.optionLine)
        assertEquals(4.0, v.inventoryQuantity!!.value!!, 0.0)
        assertEquals(VariantStockTarget.Item("iitem_1"), VariantStockTarget.of(v))
        val prices = v.prices!!
        assertTrue(prices[1].hasFxMeta)
        assertEquals(24.5, prices[1].amount, 0.0)
        // Numbers and true/false become text; still a region price.
        assertEquals(mapOf("region_id" to "reg_in", "weird" to "5", "flag" to "true", "ratio" to "1.5"), prices[2].rules)
        assertFalse(prices[2].isPlain)
        assertFalse(prices[2].rulesUnreadable)
        assertTrue(VariantPriceSave.canSave(prices))
    }

    private fun decodePrices(pricesJson: String) = json.decodeFromString<VariantDetailResponse>(
        """{"variant":{"id":"variant_1","prices":$pricesJson}}"""
    ).variant.prices!!

    @Test fun `a number rule becomes text and the price is not plain`() {
        val p = decodePrices("""[{"id":"price_w","amount":100,"currency_code":"inr","rules":{"weird":5}}]""").single()
        assertEquals(mapOf("weird" to "5"), p.rules)
        assertFalse(p.isPlain)
        assertTrue(VariantPriceSave.canSave(listOf(p)))
    }

    @Test fun `a nested rule is unreadable - the product still decodes, but the variant can't be saved`() {
        val prices = decodePrices(
            """[{"id":"price_inr","amount":2500,"currency_code":"inr"},
                {"id":"price_n","amount":2600,"currency_code":"inr","rules":{"nested":{"a":1}}}]"""
        )
        assertTrue(prices[1].rulesUnreadable)
        assertFalse(prices[1].isPlain)
        assertFalse(VariantPriceSave.canSave(prices))
        assertTrue(VariantPriceSave.canSave(prices.take(1)))
        assertTrue(decodePrices("""[{"amount":1,"currency_code":"inr","rules":[1]}]""").single().rulesUnreadable)
    }

    @Test fun `a price with no amount is never sent back as 0`() {
        val prices = decodePrices("""[{"id":"price_x","currency_code":"inr"},{"id":"price_y","amount":null,"currency_code":"gbp"}]""")
        assertTrue(prices.all { it.rulesUnreadable })
        assertFalse(VariantPriceSave.canSave(prices))
    }

    @Test fun `variant detail and levels decode`() {
        val v = json.decodeFromString<VariantDetailResponse>("""{"variant":{"id":"variant_1","product_id":"prod_1"}}""").variant
        assertEquals("variant_1", v.id)
        val levels = json.decodeFromString<InventoryLevelsResponse>(
            """{"inventory_levels":[{"id":"ilev_1","location_id":"sloc_1","stocked_quantity":7,"reserved_quantity":1}],"count":1}"""
        ).inventoryLevels!!
        assertEquals("sloc_1", levels.single().locationId)
        assertEquals(7.0, levels.single().stockedQuantity!!.value!!, 0.0)
        assertEquals(emptyList<InventoryLevelsResponse.Level>(), json.decodeFromString<InventoryLevelsResponse>("{}").inventoryLevels.orEmpty())
    }

    @Test fun `shipping profiles response with and without the new preview`() {
        val old = json.decodeFromString<ShippingProfilesPreviewResponse>(
            """{"shipping_profiles":[{"id":"sp_1","name":"Partner Shipping Profile","type":"custom"}],"count":1}"""
        )
        assertNull(old.newProductShippingProfile)
        assertNull(AdvancedProductForm.shippingProfileText(old.newProductShippingProfile))

        val new = json.decodeFromString<ShippingProfilesPreviewResponse>(
            """{"shipping_profiles":[],"count":0,"new_product_shipping_profile":{"id":"sp_1","name":"Partner Shipping Profile","side":"partner","visible":true}}"""
        )
        assertEquals("sp_1", new.newProductShippingProfile!!.id)
        assertEquals("Partner Shipping Profile", AdvancedProductForm.shippingProfileText(new.newProductShippingProfile)!!.first)
    }

    @Test fun `fx markers come from the product read, since the variant read has none`() {
        // The variant GET carries no fx_price_meta; only the product GET does.
        val fresh = listOf(VariantPrice.of("price_inr", 2100.0, "inr"), VariantPrice.of("price_usd", 24.0, "usd"))
        val fromProduct = listOf(VariantPrice.of("price_inr", 2100.0, "inr"), VariantPrice.of("price_usd", 24.0, "usd", hasFxMeta = true))
        val merged = VariantPriceSave.withFxMarkers(fresh, fromProduct)
        assertEquals(listOf(false, true), merged.map { it.hasFxMeta })
        assertEquals(listOf("price_usd"), VariantPriceSave.fxToDetach(merged, mapOf("usd" to 25.0)))
        assertEquals(emptyList<String>(), VariantPriceSave.fxToDetach(fresh, mapOf("usd" to 25.0)))
        // Nothing else changes: amounts and ids go back as read.
        assertEquals(fresh.map { it.id to it.amount }, merged.map { it.id to it.amount })
    }
}
