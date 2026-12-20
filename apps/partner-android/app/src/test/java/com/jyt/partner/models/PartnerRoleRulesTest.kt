package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** #2942 — the Orders role rules, ported from partner-ui's partner-role.ts (and its test). */
class PartnerRoleRulesTest {
    private val none = PartnerRoleSignals()
    private val producer = none.copy(producer = true)
    private val maker = none.copy(maker = true)
    private val store = none.copy(sellsDirect = true)
    private val dropship = none.copy(maker = true, dropshipListed = true)

    @Test
    fun `decodes the server's snake_case signals`() {
        val json = Json { ignoreUnknownKeys = true }
        val body = """{"signals":{"producer":true,"maker":false,"sells_direct":true,
            "dropship_listed":false,"has_design_work":true,"extra":1}}"""
        val s = json.decodeFromString(PartnerRoleSignalsResponse.serializer(), body).signals
        assertEquals(PartnerRoleSignals(producer = true, sellsDirect = true, hasDesignWork = true), s)
    }

    @Test
    fun `a partner who has done nothing yet sees everything`() {
        assertEquals(OrdersTab.entries.size, PartnerRoleRules.visibleOrdersTabs(none).size)
        assertEquals(CreateOrderChoice.entries.size, PartnerRoleRules.visibleCreateChoices(none).size)
        assertEquals(OrderKind.entries, PartnerRoleRules.visibleOrderKinds(none))
        assertFalse(PartnerRoleRules.canReveal(none))
        // dropship_listed alone is a default flag, not activity.
        val listedOnly = none.copy(dropshipListed = true)
        assertEquals(CreateOrderChoice.entries.size, PartnerRoleRules.visibleCreateChoices(listedOnly).size)
    }

    @Test
    fun `a producer sees Design and Buying requests, creates inventory orders`() {
        assertEquals(
            listOf(OrdersTab.ALL, OrdersTab.DESIGN, OrdersTab.INVENTORY, OrdersTab.BUYING_REQUESTS),
            PartnerRoleRules.visibleOrdersTabs(producer),
        )
        assertEquals(listOf(CreateOrderChoice.INVENTORY, CreateOrderChoice.DESIGN), PartnerRoleRules.visibleCreateChoices(producer))
        assertEquals(OrderKind.entries, PartnerRoleRules.visibleOrderKinds(producer))
    }

    @Test
    fun `a maker sees Design, Quotes and Buying requests, creates quotes`() {
        assertEquals(
            listOf(OrdersTab.ALL, OrdersTab.DESIGN, OrdersTab.INVENTORY, OrdersTab.QUOTES, OrdersTab.BUYING_REQUESTS),
            PartnerRoleRules.visibleOrdersTabs(maker),
        )
        assertEquals(listOf(CreateOrderChoice.QUOTE, CreateOrderChoice.DESIGN), PartnerRoleRules.visibleCreateChoices(maker))
        assertFalse(PartnerRoleRules.createChoiceFits(CreateOrderChoice.DRAFT, maker.copy(producer = true)))
    }

    @Test
    fun `an own store sees Quotes, no Design, every create choice and its sales`() {
        assertEquals(listOf(OrdersTab.ALL, OrdersTab.INVENTORY, OrdersTab.QUOTES), PartnerRoleRules.visibleOrdersTabs(store))
        assertEquals(
            listOf(CreateOrderChoice.INVENTORY, CreateOrderChoice.QUOTE, CreateOrderChoice.DRAFT),
            PartnerRoleRules.visibleCreateChoices(store),
        )
        assertEquals(listOf(OrderKind.RETAIL, OrderKind.INVENTORY), PartnerRoleRules.visibleOrderKinds(store))
    }

    @Test
    fun `ship for sellers follows the drop-ship listing only`() {
        assertTrue(PartnerRoleRules.ordersTabFits(OrdersTab.SHIP_FOR_SELLERS, dropship))
        assertFalse(PartnerRoleRules.ordersTabFits(OrdersTab.SHIP_FOR_SELLERS, maker.copy(sellsDirect = true)))
        assertTrue(PartnerRoleRules.orderKindFits(OrderKind.RETAIL, dropship))
        // Retail is for every partner (founder 2026-12-20).
        assertTrue(PartnerRoleRules.orderKindFits(OrderKind.RETAIL, producer))
        assertTrue(PartnerRoleRules.orderKindFits(OrderKind.RETAIL, maker))
    }

    @Test
    fun `has design work alone shows Design and New design`() {
        assertTrue(PartnerRoleRules.ordersTabFits(OrdersTab.DESIGN, none.copy(hasDesignWork = true)))
        assertTrue(PartnerRoleRules.createChoiceFits(CreateOrderChoice.DESIGN, none.copy(hasDesignWork = true)))
    }

    @Test
    fun `null signals (loading or failed) show everything`() {
        assertEquals(OrdersTab.entries, PartnerRoleRules.visibleOrdersTabs(null))
        assertEquals(CreateOrderChoice.entries, PartnerRoleRules.visibleCreateChoices(null))
        assertEquals(OrderKind.entries, PartnerRoleRules.visibleOrderKinds(null))
        assertFalse(PartnerRoleRules.canReveal(null))
    }

    @Test
    fun `show all reveals everything, and the current one always stays`() {
        assertEquals(6, PartnerRoleRules.visibleOrdersTabs(producer, showAll = true).size)
        assertTrue(OrdersTab.QUOTES in PartnerRoleRules.visibleOrdersTabs(producer, current = OrdersTab.QUOTES))
        assertEquals(4, PartnerRoleRules.visibleCreateChoices(producer, showAll = true).size)
        assertEquals(OrderKind.entries, PartnerRoleRules.visibleOrderKinds(producer, showAll = true))
        assertTrue(OrderKind.DESIGN in PartnerRoleRules.visibleOrderKinds(producer, current = OrderKind.DESIGN))
        assertTrue(PartnerRoleRules.canReveal(producer))
        assertFalse(PartnerRoleRules.hasHiddenOrdersTabs(PartnerRoleSignals(true, true, true, true, true)))
    }
}
