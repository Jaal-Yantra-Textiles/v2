package com.jyt.partner.assistant

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The chat stream parser against the AI SDK v5 UI-message stream the partner
 * chat route writes (`pipeUIMessageStreamToResponse` + the 15 s keep-alive
 * comment). Chunk shapes follow `uiMessageChunkSchema` in ai@5.0.x.
 */
class UiMessageStreamTest {

    /** One sensitive-tool turn as it comes off the wire: lead-in text, the
     *  model's tool call (input streamed then complete), the dispatcher's
     *  `requires_confirmation` output, the model's "please confirm", finish. */
    private val confirmTurn = listOf(
        """{"type":"start"}""",
        """{"type":"start-step"}""",
        """{"type":"text-start","id":"t1"}""",
        """{"type":"text-delta","id":"t1","delta":"I'll book "}""",
        """{"type":"text-delta","id":"t1","delta":"**India Post** for order #12."}""",
        """{"type":"text-end","id":"t1"}""",
        """{"type":"tool-input-start","toolCallId":"call_1","toolName":"create_inventory_order_shipment"}""",
        """{"type":"tool-input-delta","toolCallId":"call_1","inputTextDelta":"{\"id\":\"inv_1\","}""",
        """{"type":"tool-input-delta","toolCallId":"call_1","inputTextDelta":"\"carrier\":\"india_post\"}"}""",
        """{"type":"tool-input-available","toolCallId":"call_1","toolName":"create_inventory_order_shipment","input":{"id":"inv_1","carrier":"india_post"}}""",
        """{"type":"tool-output-available","toolCallId":"call_1","output":{"ok":true,"tool":"create_inventory_order_shipment","requires_confirmation":true,"plan":{"method":"POST","path":"/partners/inventory-orders/inv_1/shipments","body":{"carrier":"india_post"}},"warning":"'create_inventory_order_shipment' is a sensitive action and needs explicit confirmation before it runs."}}""",
        """{"type":"finish-step"}""",
        """{"type":"start-step"}""",
        """{"type":"text-start","id":"t2"}""",
        """{"type":"text-delta","id":"t2","delta":"Please confirm."}""",
        """{"type":"text-end","id":"t2"}""",
        """{"type":"finish-step"}""",
        """{"type":"finish","finishReason":"stop"}""",
    )

    private fun sse(events: List<String>, keepAliveAt: Int = 3): Buffer {
        val b = Buffer()
        events.forEachIndexed { i, e ->
            if (i == keepAliveAt) b.writeUtf8(": keep-alive\n\n")
            b.writeUtf8("data: $e\n\n")
        }
        b.writeUtf8("data: [DONE]\n\n")
        return b
    }

    private fun readAll(source: Buffer): List<UiChunk> {
        val out = mutableListOf<UiChunk>()
        UiMessageStream.read(source) { out += it }
        return out
    }

    @Test
    fun `every chunk type parses, keep-alive comments are skipped, DONE ends it`() {
        val chunks = readAll(sse(confirmTurn))
        assertEquals(confirmTurn.size + 1, chunks.size)
        assertEquals(UiChunk.Start(null), chunks[0])
        assertEquals(UiChunk.TextDelta("t1", "I'll book "), chunks[3])
        assertEquals(
            UiChunk.ToolInputStart("call_1", "create_inventory_order_shipment"),
            chunks[6],
        )
        assertTrue(chunks[10] is UiChunk.ToolOutputAvailable)
        assertEquals(UiChunk.Finish("stop"), chunks[confirmTurn.size - 1])
        assertEquals(UiChunk.Done, chunks.last())
    }

    @Test
    fun `the builder folds a confirm turn into text, tool and text parts`() {
        val builder = AssistantMessageBuilder("local-1")
        readAll(sse(confirmTurn)).forEach(builder::apply)
        val msg = builder.snapshot()

        assertEquals("assistant", msg.role)
        assertTrue(builder.finished)
        assertNull(builder.errorText)
        val visible = msg.parts.filter { it !is ChatPart.StepStart }
        assertEquals(3, visible.size)
        assertEquals("I'll book **India Post** for order #12.", (visible[0] as ChatPart.Text).text)
        assertEquals("done", (visible[0] as ChatPart.Text).state)

        val tool = visible[1] as ChatPart.Tool
        assertEquals("call_1", tool.toolCallId)
        assertEquals("create_inventory_order_shipment", tool.toolName)
        assertEquals("output-available", tool.state)
        assertEquals(JsonPrimitive("india_post"), (tool.input as JsonObject)["carrier"])
        assertEquals(JsonPrimitive(true), tool.outputObject!!["requires_confirmation"])
        assertEquals("Please confirm.", (visible[2] as ChatPart.Text).text)

        // Stored the way the web stores it, so either app can reopen it.
        val stored = tool.toJson()
        assertEquals("tool-create_inventory_order_shipment", stored.str("type"))
        assertEquals("output-available", stored.str("state"))
    }

    @Test
    fun `tool output error and server error chunks surface`() {
        val events = listOf(
            """{"type":"start","messageId":"srv-msg-9"}""",
            """{"type":"tool-input-available","toolCallId":"c2","toolName":"list_orders","input":{}}""",
            """{"type":"tool-output-error","toolCallId":"c2","errorText":"Upstream 500"}""",
            """{"type":"error","errorText":"partner assistant provider failed"}""",
        )
        val builder = AssistantMessageBuilder("local")
        readAll(sse(events)).forEach(builder::apply)

        assertEquals("srv-msg-9", builder.id)
        val tool = builder.snapshot().parts.single() as ChatPart.Tool
        assertEquals("output-error", tool.state)
        assertEquals("Upstream 500", tool.errorText)
        assertEquals("partner assistant provider failed", builder.errorText)
    }

    @Test
    fun `multi-line data joins with a newline and a cut stream still delivers its last event`() {
        val b = Buffer()
        b.writeUtf8("data: {\"type\":\"text-delta\",\n")
        b.writeUtf8("data: \"id\":\"t\",\"delta\":\"hi\"}\n\n")
        b.writeUtf8("event: ignored\n")
        b.writeUtf8("data: {\"type\":\"finish\"}") // no trailing blank line, no [DONE]
        val chunks = readAll(b)
        assertEquals(listOf(UiChunk.TextDelta("t", "hi"), UiChunk.Finish(null)), chunks)
    }

    @Test
    fun `unknown chunk types and junk lines don't break the stream`() {
        val chunks = readAll(
            sse(
                listOf(
                    """{"type":"data-progress","data":{"pct":40}}""",
                    "not json",
                    """{"type":"text-delta","id":"x","delta":"ok"}""",
                )
            )
        )
        assertEquals(UiChunk.Unknown("data-progress"), chunks[0])
        assertEquals(UiChunk.TextDelta("x", "ok"), chunks[1])
        assertEquals(UiChunk.Done, chunks[2])
    }

    @Test
    fun `a text delta with no text-start still lands, and stop closes streaming text`() {
        val builder = AssistantMessageBuilder("m")
        builder.apply(UiChunk.TextDelta("late", "partial"))
        assertEquals("streaming", (builder.snapshot().parts.single() as ChatPart.Text).state)
        builder.apply(UiChunk.Abort)
        assertEquals("done", (builder.snapshot().parts.single() as ChatPart.Text).state)
        assertFalse(builder.finished)
    }

    @Test
    fun `a web-stored message round-trips, unknown parts verbatim`() {
        val raw = kotlinx.serialization.json.Json.parseToJsonElement(
            """{"id":"m1","role":"assistant","parts":[{"type":"step-start"},{"type":"text","text":"Hi","state":"done"},{"type":"file","url":"https://x/y.jpg","mediaType":"image/jpeg"},{"type":"dynamic-tool","toolName":"describe_image","toolCallId":"d1","state":"output-available","input":{},"output":{"ok":true}}]}"""
        )
        val msg = ChatMessage.fromJson(raw) { "fallback" }!!
        assertEquals(raw, msg.toJson())
    }
}
