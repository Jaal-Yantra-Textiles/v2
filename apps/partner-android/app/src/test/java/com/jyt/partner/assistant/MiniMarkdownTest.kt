package com.jyt.partner.assistant

import com.jyt.partner.assistant.MiniMarkdown.Block
import com.jyt.partner.assistant.MiniMarkdown.Span
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MiniMarkdownTest {

    @Test
    fun `bold, code, links and snake_case ids`() {
        assertEquals(
            listOf(
                Span("Order "),
                Span("#12", bold = true),
                Span(" uses "),
                Span("india_post", code = true),
                Span(" — "),
                Span("track", url = "https://x.in/t"),
                Span(" ref inv_order_1"),
            ),
            MiniMarkdown.inline("Order **#12** uses `india_post` — [track](https://x.in/t) ref inv_order_1"),
        )
    }

    @Test
    fun `lists, headings and fenced code become blocks`() {
        val blocks = MiniMarkdown.parse("## Today\n- one\n- *two*\n\n1. first\n2. second\n```\nPOST /x\n```\nSee https://jyt.in.")
        assertEquals(Block.Heading(2, listOf(Span("Today"))), blocks[0])
        assertEquals(Block.Bullets(listOf(listOf(Span("one")), listOf(Span("two", italic = true)))), blocks[1])
        assertEquals(Block.Numbered(1, listOf(listOf(Span("first")), listOf(Span("second")))), blocks[2])
        assertEquals(Block.Code("POST /x"), blocks[3])
        assertEquals(Block.Paragraph(listOf(Span("See "), Span("https://jyt.in", url = "https://jyt.in"), Span("."))), blocks[4])
    }

    @Test
    fun `tool data picks rows and the preferred columns`() {
        val data = Json.parseToJsonElement(
            """{"orders":[{"id":"o1","display_id":12,"status":"pending_payment","total":1500,"metadata":{}}],"count":30}"""
        )
        val view = ToolData.summarize(data) as ToolData.View.Rows
        assertEquals(30, view.total)
        val row = view.rows.single()
        assertEquals(listOf("Display ID", "Status", "Total"), row.map { it.label })
        assertEquals("Pending payment", row[1].value)
        assertTrue(row[1].isStatus)
    }
}
