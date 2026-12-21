package com.jyt.partner.models

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Mirrors partner-ui `src/lib/how-it-will-sell.test.ts` (#2992) case for
 * case, plus the app-only starting stock and the wording.
 */
class HowItWillSellTest {
    private val items = mapOf("iitem_cone" to ItemStock("Cotton cone", 30.0))
    private val priced = mapOf("inr" to "1000")

    private fun sale(v: SellVariantInput) = HowItWillSell.describeVariantSale(v, "inr", items)

    // ── describeVariantSale (cases proved in the local run) ──

    @Test fun `a stock not tracked - always buyable, no limit`() {
        val s = sale(SellVariantInput("A", manageInventory = false, prices = priced))
        assertEquals(SellMsg("notTracked"), s.stock)
        assertEquals(true, s.canBuy)
        assertNull(s.available)
        assertEquals(1000.0, s.price)
    }

    @Test fun `b-c tracked, no backorder - starts at 0, sold out`() {
        val s = sale(SellVariantInput("B", manageInventory = true))
        assertEquals("startsAtZero", s.stock.key)
        assertEquals(false, s.canBuy)
        assertEquals(0, s.available)
    }

    @Test fun `d tracked + backorder - buyable at 0`() {
        val s = sale(SellVariantInput("D", manageInventory = true, allowBackorder = true))
        assertEquals("backorder", s.stock.key)
        assertEquals(true, s.canBuy)
        assertNull(s.available)
    }

    @Test fun `e kit of 12 from 30 held - 2 can be sold`() {
        val s = sale(
            SellVariantInput(
                "E", manageInventory = true, inventoryKit = true,
                inventory = listOf(SellKitRow("iitem_cone", "12")),
            )
        )
        assertEquals(SellMsg("kit", mapOf("uses" to "12 × Cotton cone", "count" to "2")), s.stock)
        assertEquals(true, s.canBuy)
    }

    @Test fun `e kit with too little stock - sold out`() {
        val s = sale(
            SellVariantInput(
                "E", manageInventory = true, inventoryKit = true,
                inventory = listOf(SellKitRow("iitem_cone", "31")),
            )
        )
        assertEquals(0, s.available)
        assertEquals(false, s.canBuy)
    }

    @Test fun `f kit ticked, nothing picked - its own item at 0, sold out`() {
        val s = sale(
            SellVariantInput("F", manageInventory = true, inventoryKit = true, inventory = listOf(SellKitRow("", "")))
        )
        assertEquals("kitEmpty", s.stock.key)
        assertEquals(false, s.canBuy)
    }

    @Test fun `g kit + backorder - buyable past the item's stock`() {
        val s = sale(
            SellVariantInput(
                "G", manageInventory = true, inventoryKit = true, allowBackorder = true,
                inventory = listOf(SellKitRow("iitem_cone", "12")),
            )
        )
        assertEquals("kitBackorder", s.stock.key)
        assertEquals(true, s.canBuy)
    }

    @Test fun `kit ticked with stock NOT tracked is ignored`() {
        assertEquals("notTracked", sale(SellVariantInput("x", manageInventory = false, inventoryKit = true)).stock.key)
    }

    @Test fun `kit item we cannot read - count unknown, not a guess`() {
        val s = sale(
            SellVariantInput(
                "x", manageInventory = true, inventoryKit = true,
                inventory = listOf(SellKitRow("iitem_other", "2")),
            )
        )
        assertEquals("kitUnknown", s.stock.key)
        assertNull(s.canBuy)
        assertNull(s.available)
    }

    // ── productSaleWarnings ──

    @Test fun `warns about 0 stock, a missing price and no photo, each with its step`() {
        val w = HowItWillSell.productSaleWarnings(listOf(SellVariantInput("B", manageInventory = true)), "inr", emptyMap(), false)
        assertEquals(
            listOf("soldOutAtStart" to SellStep.VARIANTS, "noPrice" to SellStep.VARIANTS, "noPhoto" to SellStep.DETAILS),
            w.map { it.key to it.step },
        )
    }

    @Test fun `says nothing for a priced, untracked variant with a photo`() {
        assertEquals(
            emptyList<SellWarning>(),
            HowItWillSell.productSaleWarnings(listOf(SellVariantInput("A", prices = priced)), "inr", emptyMap(), true),
        )
    }

    @Test fun `flags a kit with nothing picked, and a kit item with no quantity`() {
        val w = HowItWillSell.productSaleWarnings(
            listOf(
                SellVariantInput("F", manageInventory = true, inventoryKit = true, prices = priced, inventory = listOf(SellKitRow("", ""))),
                SellVariantInput("H", manageInventory = true, inventoryKit = true, prices = priced, inventory = listOf(SellKitRow("iitem_cone", ""))),
            ),
            "inr", items, true,
        )
        assertEquals(listOf("soldOutAtStart", "kitNothingPicked", "kitNoQuantity"), w.map { it.key })
        assertEquals(SellStep.INVENTORY, w.first { it.key == "kitNoQuantity" }.step)
    }

    @Test fun `flags two variants sharing a kit item when only one has backorder`() {
        val kit = SellVariantInput(
            "E", manageInventory = true, inventoryKit = true, prices = priced,
            inventory = listOf(SellKitRow("iitem_cone", "12")),
        )
        val w = HowItWillSell.productSaleWarnings(listOf(kit, kit.copy(title = "G", allowBackorder = true)), "inr", items, true)
        assertEquals(
            listOf(
                SellWarning(
                    "sharedKitBackorder",
                    mapOf("item" to "Cotton cone", "backorder" to "G", "others" to "E"),
                    SellStep.VARIANTS,
                    "warning",
                )
            ),
            w,
        )
    }

    @Test fun `skips variants the partner unticked`() {
        assertEquals(
            emptyList<SellWarning>(),
            HowItWillSell.productSaleWarnings(
                listOf(SellVariantInput("B", manageInventory = true, shouldCreate = false)), "inr", emptyMap(), true,
            ),
        )
    }

    // ── Stock typed at create (#2992) ──

    @Test fun `stock typed at create makes a tracked variant buyable`() {
        val s = sale(SellVariantInput("C", manageInventory = true, stockQuantity = "3"))
        assertEquals(SellMsg("inStock", mapOf("count" to "3")), s.stock)
        assertEquals(3, s.available)
        assertEquals(true, s.canBuy)
    }

    @Test fun `stock typed on a kit is ignored`() {
        val s = sale(
            SellVariantInput(
                "E", manageInventory = true, inventoryKit = true,
                inventory = listOf(SellKitRow("iitem_cone", "12")), stockQuantity = "50",
            )
        )
        assertEquals("kit", s.stock.key)
        assertEquals(2, s.available)
    }

    @Test fun `backorder with stock says how many are held`() {
        val s = sale(SellVariantInput("D", manageInventory = true, allowBackorder = true, stockQuantity = "2"))
        assertEquals(SellMsg("backorderInStock", mapOf("count" to "2")), s.stock)
        assertNull(s.available)
        assertEquals(true, s.canBuy)
        assertEquals("backorder", sale(SellVariantInput("D", manageInventory = true, allowBackorder = true)).stock.key)
    }

    @Test fun `warns about zero stock only for variants left at zero`() {
        val w = HowItWillSell.productSaleWarnings(
            listOf(
                SellVariantInput("Ivory", manageInventory = true, prices = priced, stockQuantity = "4"),
                SellVariantInput("Rust", manageInventory = true, prices = priced),
            ),
            "inr", emptyMap(), true,
        )
        assertEquals(listOf("soldOutAtStart"), w.map { it.key })
        assertEquals(mapOf("names" to "Rust", "count" to "1"), w.single().params)
    }

    @Test fun `stock of 0, blank, junk or a fraction still starts at zero`() {
        listOf("0", " ", "abc", "2.5").forEach {
            assertEquals(it, "startsAtZero", sale(SellVariantInput("B", manageInventory = true, stockQuantity = it)).stock.key)
        }
    }

    // ── Wording ──

    @Test fun `stock sentences fill their params`() {
        assertEquals(
            "Each sale uses 12 × Cotton cone. You can sell 2 with what you hold now.",
            HowItWillSell.stockText(SellMsg("kit", mapOf("uses" to "12 × Cotton cone", "count" to "2"))),
        )
        assertEquals(
            "Sold out: stock is 0. Type how many you have in the Stock box, or add stock after saving.",
            HowItWillSell.stockText(SellMsg("startsAtZero")),
        )
    }

    @Test fun `warning sentences match the web wording`() {
        val w = HowItWillSell.productSaleWarnings(listOf(SellVariantInput("Rust / M")), "inr", emptyMap(), true)
        assertEquals(
            "Rust / M has no INR price. Buyers in your store cannot add it to the cart without one.",
            HowItWillSell.warningText(w.single()),
        )
        assertEquals("Fix in Inventory kits", HowItWillSell.fixIt(SellStep.INVENTORY))
    }

    @Test fun `badge reads Add to cart, No price or Sold out`() {
        assertEquals("Add to cart" to true, HowItWillSell.badge(sale(SellVariantInput("A", prices = priced))))
        assertEquals("No price" to false, HowItWillSell.badge(sale(SellVariantInput("A"))))
        assertEquals("Sold out" to false, HowItWillSell.badge(sale(SellVariantInput("B", manageInventory = true, prices = priced))))
    }

    @Test fun `every key the rules can produce has a sentence`() {
        listOf("notTracked", "startsAtZero", "backorder", "kit", "kitUnknown", "kitBackorder", "kitEmpty", "kitEmptyBackorder", "inStock", "backorderInStock")
            .forEach { assertTrue(it, HowItWillSell.stockTemplates.containsKey(it)) }
        listOf("soldOutAtStart", "kitTooLittleStock", "noPrice", "kitNothingPicked", "kitNoQuantity", "sharedKitBackorder", "noPhoto")
            .forEach { assertTrue(it, HowItWillSell.warningTemplates.containsKey(it)) }
    }
}
