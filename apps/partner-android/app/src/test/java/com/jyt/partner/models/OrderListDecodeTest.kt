package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class OrderListDecodeTest {
    // The client's own settings (PartnerApi.json).
    private val json = Json {
        ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true
        explicitNulls = false; encodeDefaults = true
    }

    private val good = """{"id":"order_1","display_id":7,"total":12.5,"order_kind":"retail","status":"pending"}"""
    private val draft = """{"id":"01DESIGN","display_id":null,"order_kind":"design_draft","link":"/designs/01DESIGN","title":"Top","total":null,"designs":[{"id":"01DESIGN","name":"Top","thumbnail":null}],"unified_order_status":{"partner_status":"not_ordered"}}"""
    // A row whose shape this build can't read: display_id is text, not a number.
    private val bad = """{"id":"order_bad","display_id":"A-9","order_kind":"retail","link":"/orders/order_bad","created_at":"2026-12-25T00:00:00Z"}"""

    @Test fun `a readable page decodes every row`() {
        val r = decodeOrderList(json, """{"orders":[$good,$draft],"count":2,"offset":0,"limit":30}""")!!
        assertEquals(listOf("order_1", "01DESIGN"), r.orders.map { it.id })
        assertEquals(7, r.orders[0].displayId)
        assertEquals(OrderKind.DESIGN, r.orders[1].kind)
        assertEquals(2, r.count)
        assertEquals(30, r.limit)
    }

    @Test fun `one unreadable row becomes a placeholder and the rest still show`() {
        val reasons = mutableListOf<Int>()
        val r = decodeOrderList(json, """{"orders":[$good,$bad,$draft],"count":3,"offset":0,"limit":30}""") { i, _ -> reasons += i }!!
        assertEquals(listOf("order_1", "order_bad", "01DESIGN"), r.orders.map { it.id })
        assertEquals(UNREADABLE_ORDER_TITLE, r.orders[1].title)
        assertEquals("retail", r.orders[1].orderKind)
        assertEquals("/orders/order_bad", r.orders[1].link)
        assertEquals(listOf(1), reasons)
        // Paging stays aligned: the row count matches what the server sent.
        assertEquals(3, r.orders.size)
        assertEquals(3, r.count)
    }

    @Test fun `a row with no usable id still gets a stable placeholder id`() {
        val r = decodeOrderList(json, """{"orders":[{"id":{"x":1}}],"count":1,"offset":0,"limit":30}""")!!
        assertEquals("unreadable-0", r.orders[0].id)
    }

    @Test fun `a body that is not an orders page is reported as invalid`() {
        assertNull(decodeOrderList(json, "<html>oops</html>"))
        assertNull(decodeOrderList(json, """{"count":0}"""))
        assertNull(decodeOrderList(json, """[1,2]"""))
    }
}
