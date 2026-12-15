package com.jyt.partner.models

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** #2717 — Home's "Getting started" card and greeting. */
class HomeRulesTest {

    @Test
    fun `a new seller sees store, verify and first product to do`() {
        val steps = HomeRules.startSteps("seller", isVerified = false, hasStore = false, productCount = 0)
        assertEquals(
            listOf(StartStep.Key.ACCOUNT, StartStep.Key.STORE, StartStep.Key.VERIFY, StartStep.Key.FIRST_PRODUCT),
            steps.map { it.key },
        )
        assertEquals(1, steps.count { it.done })
        assertTrue(HomeRules.showChecklist(steps))
    }

    @Test
    fun `the card goes away once everything is done`() {
        val steps = HomeRules.startSteps("seller", isVerified = true, hasStore = true, productCount = 3)
        assertFalse(HomeRules.showChecklist(steps))
    }

    @Test
    fun `an artisan is never asked for a store or a product`() {
        val steps = HomeRules.startSteps("individual", isVerified = false, hasStore = false, productCount = 0)
        assertEquals(listOf(StartStep.Key.ACCOUNT, StartStep.Key.VERIFY), steps.map { it.key })
    }

    @Test
    fun `greeting uses the store name first`() {
        assertEquals("Dal Lake Designs", HomeRules.greetingName("Dal Lake Designs", "DLD Pvt", "dld"))
        assertEquals("DLD Pvt", HomeRules.greetingName(" ", "DLD Pvt", "dld"))
        assertEquals(null, HomeRules.greetingName(null, null, ""))
    }
}
