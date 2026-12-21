package com.jyt.partner.models

import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AdvancedProductFormTest {
    private val colour = SharedOption(
        "opt_colour", "Colour",
        listOf(SharedOption.Value("v_ivory", "Ivory"), SharedOption.Value("v_rust", "Rust")),
    )

    // ── Variant grid ──

    @Test fun `no options gives one default variant named after the product`() {
        val v = AdvancedProductForm.regenerate(emptyList(), "Shawl", emptyList()).single()
        assertEquals("Shawl", v.title)
        assertEquals(mapOf(AddProductForm.DEFAULT_OPTION to AddProductForm.DEFAULT_VALUE), v.options)
    }

    @Test fun `regenerate makes every combination and keeps what was typed`() {
        val size = OptionDraft("Size", listOf("S", "M"))
        val first = AdvancedProductForm.regenerate(listOf(size), "Shawl", emptyList())
        assertEquals(listOf("S", "M"), first.map { it.title })
        val typed = first.map { if (it.title == "M") it.copy(price = "2500", sku = "SH-M") else it }

        val withColour = listOf(size, OptionDraft("Colour", listOf("Rust")))
        val second = AdvancedProductForm.regenerate(withColour, "Shawl", typed)
        assertEquals(listOf("S / Rust", "M / Rust"), second.map { it.title })

        val again = AdvancedProductForm.regenerate(listOf(size.copy(values = listOf("M", "L"))), "Shawl", typed)
        assertEquals("2500", again.first { it.title == "M" }.price)
        assertEquals("SH-M", again.first { it.title == "M" }.sku)
        assertEquals("", again.first { it.title == "L" }.price)
    }

    @Test fun `an option without values does not make variants`() {
        val out = AdvancedProductForm.regenerate(listOf(OptionDraft("Size", emptyList())), "Shawl", emptyList())
        assertEquals(listOf("Shawl"), out.map { it.title })
        assertEquals(1, AdvancedProductForm.combinationCount(listOf(OptionDraft("Size", emptyList()))))
    }

    // ── linkSharedOptions (web link-shared-options.test.ts) ──

    @Test fun `findShared matches a title trimmed and case-blind, and never an empty one`() {
        assertEquals("opt_colour", AdvancedProductForm.findShared(" colour ", listOf(colour))?.id)
        assertNull(AdvancedProductForm.findShared("Fabric", listOf(colour)))
        assertNull(AdvancedProductForm.findShared("", listOf(colour)))
    }

    @Test fun `links a shared option by id with ONLY the picked values`() {
        val (options, _) = AdvancedProductForm.linkSharedOptions(listOf("Colour" to listOf("Rust")), emptyList(), listOf(colour))
        assertEquals(listOf(PayloadOption.Linked("opt_colour", listOf("v_rust"))), options)
    }

    @Test fun `leaves the partner's own option as title + values`() {
        val (options, _) = AdvancedProductForm.linkSharedOptions(listOf("Fabric" to listOf("Silk")), emptyList(), listOf(colour))
        assertEquals(listOf(PayloadOption.Own("Fabric", listOf("Silk"))), options)
    }

    @Test fun `does not link when a value is not on the shared option (nothing dropped)`() {
        val (options, _) = AdvancedProductForm.linkSharedOptions(listOf("Colour" to listOf("Rust", "Neon")), emptyList(), listOf(colour))
        assertEquals(listOf(PayloadOption.Own("Colour", listOf("Rust", "Neon"))), options)
    }

    @Test fun `renames variant keys and values to the shared spelling`() {
        val (_, variants) = AdvancedProductForm.linkSharedOptions(
            listOf("colour" to listOf("ivory"), "Fabric" to listOf("Silk")),
            listOf(mapOf("colour" to "ivory", "Fabric" to "Silk")),
            listOf(colour),
        )
        assertEquals(mapOf("Colour" to "Ivory", "Fabric" to "Silk"), variants[0])
    }

    @Test fun `drops untitled placeholder options`() {
        val (options, _) = AdvancedProductForm.linkSharedOptions(listOf("" to emptyList()), emptyList(), listOf(colour))
        assertEquals(emptyList<PayloadOption>(), options)
    }

    // ── Create body ──

    private fun draftWith(vararg edit: (VariantDraft) -> VariantDraft): AdvancedProductDraft {
        val options = listOf(OptionDraft("Colour", listOf("Rust", "Ivory"), sharedId = "opt_colour"))
        val variants = AdvancedProductForm.regenerate(options, "Shawl", emptyList())
            .mapIndexed { i, v -> edit.getOrNull(i)?.invoke(v) ?: v }
        return AdvancedProductDraft(title = " Shawl ", options = options, variants = variants)
    }

    @Test fun `a used shared option is linked by id and the JSON says id + value_ids`() {
        val body = AdvancedProductForm.body(draftWith(), "INR", listOf("https://x/a.jpg"), publish = true, shared = listOf(colour))
        assertEquals(listOf(PayloadOption.Linked("opt_colour", listOf("v_rust", "v_ivory"))), body.options)
        val o = body.toJson()["options"]!!.jsonArray[0].jsonObject
        assertEquals("opt_colour", o["id"]!!.jsonPrimitive.content)
        assertEquals(listOf("v_rust", "v_ivory"), o["value_ids"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertFalse(o.containsKey("title"))
        assertEquals("Shawl", body.title)
        assertEquals("published", body.status)
        assertEquals("https://x/a.jpg", body.thumbnail)
    }

    @Test fun `own options go as title + values, no option makes the default one`() {
        val own = AdvancedProductDraft(title = "Shawl", options = listOf(OptionDraft("Border", listOf("Plain"))))
            .let { it.copy(variants = AdvancedProductForm.regenerate(it.options, "Shawl", emptyList())) }
        assertEquals(listOf(PayloadOption.Own("Border", listOf("Plain"))), AdvancedProductForm.body(own, "inr", emptyList(), false, listOf(colour)).options)

        val none = AdvancedProductForm.body(AdvancedProductDraft(title = "Shawl"), "inr", emptyList(), false, emptyList())
        assertEquals(listOf(PayloadOption.Own(AddProductForm.DEFAULT_OPTION, listOf(AddProductForm.DEFAULT_VALUE))), none.options)
        assertEquals("draft", none.status)
        assertEquals("Shawl", none.variants.single().title)
    }

    @Test fun `kit rows go only when managed + kit, and rows without item or quantity are dropped`() {
        val body = AdvancedProductForm.body(
            draftWith(
                { it.copy(manageInventory = true, inventoryKit = true, kit = listOf(KitRowDraft("iitem_cone", "12"), KitRowDraft("iitem_x", ""), KitRowDraft(null, "3"))) },
                { it.copy(manageInventory = false, inventoryKit = true, kit = listOf(KitRowDraft("iitem_cone", "12"))) },
            ),
            "inr", emptyList(), true, listOf(colour),
        )
        assertEquals(listOf(AdvancedProductBody.KitItem("iitem_cone", 12.0)), body.variants[0].inventoryItems)
        assertNull(body.variants[1].inventoryItems)
        val v0 = body.toJson()["variants"]!!.jsonArray[0].jsonObject
        assertEquals("iitem_cone", v0["inventory_items"]!!.jsonArray[0].jsonObject["inventory_item_id"]!!.jsonPrimitive.content)
        assertFalse(body.toJson()["variants"]!!.jsonArray[1].jsonObject.containsKey("inventory_items"))
    }

    @Test fun `price, sku and unticked variants`() {
        val body = AdvancedProductForm.body(
            draftWith({ it.copy(price = "2,500", sku = " SH-R ") }, { it.copy(shouldCreate = false) }),
            "INR", emptyList(), true, listOf(colour),
        )
        val v = body.variants.single()
        assertEquals(listOf(StoreProduct.Price(2500.0, "inr")), v.prices)
        assertEquals("SH-R", v.sku)
        assertEquals(mapOf("Colour" to "Rust"), v.options)
    }

    @Test fun `starting stock is for tracked, non-kit variants with a number`() {
        val draft = draftWith(
            { it.copy(manageInventory = true, stock = "5") },
            { it.copy(manageInventory = true, inventoryKit = true, stock = "9") },
        )
        assertEquals(mapOf("Rust" to 5), AdvancedProductForm.startingStock(draft))
        assertEquals(emptyMap<String, Int>(), AdvancedProductForm.startingStock(draftWith({ it.copy(stock = "5") })))
    }

    @Test fun `still needed`() {
        assertEquals(listOf("Give the product a name (Details)."), AdvancedProductForm.stillNeeded(AdvancedProductDraft()).take(1))
        val shared = AdvancedProductDraft(title = "Shawl", options = listOf(OptionDraft("Colour", emptyList(), sharedId = "opt_colour")))
        assertTrue(AdvancedProductForm.stillNeeded(shared).contains("Pick at least one Colour value (Options)."))
        val dup = AdvancedProductDraft(title = "Shawl", options = listOf(OptionDraft("Size", listOf("S")), OptionDraft("size", listOf("M"))))
        assertTrue(AdvancedProductForm.stillNeeded(dup).contains("Two options have the same name (Options)."))
        val none = draftWith({ it.copy(shouldCreate = false) }, { it.copy(shouldCreate = false) })
        assertTrue(AdvancedProductForm.stillNeeded(none).contains("Pick at least one variant to sell (Variants)."))
        val badStock = draftWith({ it.copy(manageInventory = true, stock = "1.5") })
        assertTrue(AdvancedProductForm.stillNeeded(badStock).contains("Rust: Stock must be a whole number, for example 10. (Variants)"))
        assertEquals(emptyList<String>(), AdvancedProductForm.stillNeeded(draftWith()))
    }

    @Test fun `the kit step shows only when a chosen variant asks for it`() {
        assertFalse(AdvancedProductForm.needsKitStep(draftWith()))
        assertTrue(AdvancedProductForm.needsKitStep(draftWith({ it.copy(manageInventory = true, inventoryKit = true) })))
        assertFalse(AdvancedProductForm.needsKitStep(draftWith({ it.copy(manageInventory = true, inventoryKit = true, shouldCreate = false) })))
    }

    @Test fun `sell inputs carry the store-currency price and the starting stock`() {
        val input = AdvancedProductForm.sellInputs(draftWith({ it.copy(price = "2,500", manageInventory = true, stock = "3") }), "INR")[0]
        assertEquals(mapOf("inr" to "2500"), input.prices)
        assertEquals("3", input.stockQuantity)
        assertEquals("inStock", HowItWillSell.describeVariantSale(input, "inr", emptyMap()).stock.key)
    }

    @Test fun `shipping lines in the web's words`() {
        assertEquals("Shipped by Jaal Yantra", AdvancedProductForm.shippingProfileText(ShippingProfilesPreviewResponse.Preview(side = "house"))!!.first)
        assertTrue(AdvancedProductForm.shippingProfileText(ShippingProfilesPreviewResponse.Preview(side = "partner"))!!.second.startsWith("You do not have a shipping profile yet."))
        assertEquals("Ships with: Jaal Yantra", AdvancedProductForm.shippingLine(ShippingProfilesPreviewResponse.Preview(side = "house")))
        assertEquals(HowItWillSell.SHIPPING_PENDING, AdvancedProductForm.shippingLine(null))
    }

    @Test fun `palette stock map is held minus reserved`() {
        val r = PartnerInventoryItemsResponse(
            listOf(PartnerInventoryItemsResponse.Item("iitem_cone", "Cotton cone", stockedQuantity = FlexibleDouble(30.0), reservedQuantity = FlexibleDouble(6.0)))
        )
        assertEquals(ItemStock("Cotton cone", 24.0), r.itemStock["iitem_cone"])
    }
}
