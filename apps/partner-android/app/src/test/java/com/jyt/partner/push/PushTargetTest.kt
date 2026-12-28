package com.jyt.partner.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import com.jyt.partner.models.AppTarget

/** The data keys the backend stamps decide which screen a tapped push opens. */
class PushTargetTest {
    private fun target(vararg pairs: Pair<String, String>) =
        mapOf(*pairs).let { m -> PushManager.targetFrom { m[it] } }

    @Test
    fun designSentOpensTheRun() {
        assertEquals(
            AppTarget.Run("prod_run_1"),
            target("production_run_id" to "prod_run_1", "design_id" to "d1", "title" to "New design: Robe"),
        )
    }

    @Test
    fun inventoryOrderSentOpensTheOrder() {
        assertEquals(
            AppTarget.InventoryOrder("inv_order_1"),
            target("inventory_order_id" to "inv_order_1", "title" to "New inventory order"),
        )
    }

    @Test
    fun blankIdsAndUnknownPushesOpenNothing() {
        // The provider stringifies null as "" — that must not navigate.
        assertNull(target("production_run_id" to "", "design_id" to ""))
        assertEquals(
            AppTarget.Run("prod_run_1"),
            target("inventory_order_id" to "", "production_run_id" to "prod_run_1"),
        )
        assertNull(target("title" to "Broadcast"))
    }

    @Test
    fun asksWithoutANamedIdOpenByResourceType() {
        // #3041 — a task, a quote invite and an estimate request used to open Home.
        assertEquals(AppTarget.Task("task_1"), target("resource_type" to "task", "resource_id" to "task_1"))
        assertEquals(
            AppTarget.Enquiry("pqe_1"),
            target("resource_type" to "quote_enquiry", "resource_id" to "pqe_1", "url" to "/orders/enquiries/pqe_1"),
        )
        assertEquals(
            AppTarget.Web("/inquiries/dinq_1"),
            target("resource_type" to "design_inquiry", "resource_id" to "dinq_1"),
        )
        // No screen in the app: its web page, but only a portal path, never a stray absolute url.
        assertEquals(
            AppTarget.Web("/orders/purchases/po_1"),
            target("resource_type" to "purchase_bill", "resource_id" to "pb_1", "url" to "/orders/purchases/po_1"),
        )
        assertNull(target("url" to "https://evil.example/phish"))
    }
}
