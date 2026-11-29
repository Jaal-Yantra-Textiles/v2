package com.jyt.partner.assistant

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * What the app sends for approvals and chat turns. The resolveToolPart /
 * approvalNote cases are ported one-for-one from partner web's
 * src/lib/__tests__/assistant-approval.spec.ts so both clients answer the
 * model the same way.
 */
class AssistantProtocolTest {

    private fun obj(s: String) = Json.parseToJsonElement(s).jsonObject

    private fun confirmTurn(): List<ChatPart> = listOf(
        ChatPart.Text("Here is what I'll create."),
        ChatPart.Tool(
            toolCallId = "call_1",
            toolName = "create_product",
            state = "output-available",
            input = obj("""{"title":"Ikat grid"}"""),
            output = obj("""{"ok":false,"tool":"create_product","requires_confirmation":true}"""),
        ),
        ChatPart.Text("Please confirm that you want me to proceed."),
    )

    // ── Approval payload ────────────────────────────────────────────────

    @Test
    fun `approve posts the model's exact arguments plus confirm true as JSON-RPC tools-call`() {
        val body = AssistantProtocol.mcpToolCallBody(
            "create_inventory_order_shipment",
            obj("""{"id":"inv_1","carrier":"india_post","lines":[{"id":"l1","quantity":2}]}"""),
        )
        assertEquals(
            """{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_inventory_order_shipment",""" +
                """"arguments":{"id":"inv_1","carrier":"india_post","lines":[{"id":"l1","quantity":2}],"confirm":true}}}""",
            body,
        )
    }

    @Test
    fun `confirm true wins over a confirm the model already put in, and no input still confirms`() {
        val overridden = obj(AssistantProtocol.mcpToolCallBody("t", obj("""{"confirm":false,"a":1}""")))
        assertEquals(
            obj("""{"confirm":true,"a":1}"""),
            overridden["params"]!!.jsonObject["arguments"],
        )
        val empty = obj(AssistantProtocol.mcpToolCallBody("t", null))
        assertEquals(obj("""{"confirm":true}"""), empty["params"]!!.jsonObject["arguments"])
    }

    @Test
    fun `the MCP result is read from plain JSON-RPC or an SSE frame`() {
        val inner = """{\"ok\":true,\"tool\":\"t\",\"data\":{\"id\":\"s_1\"}}"""
        val rpc = """{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"$inner"}]}}"""
        assertEquals("s_1", AssistantProtocol.parseMcpResult(rpc)["data"]!!.jsonObject.str("id"))
        assertEquals(
            JsonPrimitive(true),
            AssistantProtocol.parseMcpResult("event: message\ndata: $rpc\n\n")["ok"],
        )
    }

    @Test
    fun `a JSON-RPC error throws instead of reading as a result`() {
        try {
            AssistantProtocol.parseMcpResult("""{"jsonrpc":"2.0","id":1,"error":{"code":-32602,"message":"Unknown tool"}}""")
            fail("expected a throw")
        } catch (e: IllegalStateException) {
            assertEquals("Unknown tool", e.message)
        }
    }

    // ── resolveToolPart (ported from the web spec) ──────────────────────

    @Test
    fun `writes the real result into the approved call`() {
        val result = obj("""{"ok":true,"tool":"create_product","data":{"id":"prod_1"}}""")
        val parts = AssistantProtocol.resolveToolPart(confirmTurn(), "call_1", result, AssistantProtocol.Decision.APPROVED)
        val call = parts.filterIsInstance<ChatPart.Tool>().single()
        assertEquals(result, call.output)
        assertNull(call.outputObject!!["requires_confirmation"])
        assertEquals("output-available", call.state)
    }

    @Test
    fun `drops the stale ask written after the card, keeping the lead-in`() {
        val parts = AssistantProtocol.resolveToolPart(confirmTurn(), "call_1", obj("""{"ok":true}"""), AssistantProtocol.Decision.APPROVED)
        assertEquals(listOf("Here is what I'll create."), parts.filterIsInstance<ChatPart.Text>().map { it.text })
    }

    @Test
    fun `keeps everything from a later tool call onwards`() {
        val parts = AssistantProtocol.resolveToolPart(
            confirmTurn() + listOf(
                ChatPart.Tool("call_2", "list_products", "output-available", output = obj("""{"ok":true}""")),
                ChatPart.Text("…and these are your products."),
            ),
            "call_1",
            obj("""{"ok":true}"""),
            AssistantProtocol.Decision.APPROVED,
        )
        assertEquals(
            listOf("text", "tool-create_product", "tool-list_products", "text"),
            parts.map { it.toJson().str("type") },
        )
    }

    @Test
    fun `keeps the prose on cancel and records the cancellation`() {
        val parts = AssistantProtocol.resolveToolPart(
            confirmTurn(), "call_1", AssistantProtocol.cancelledResult("create_product"), AssistantProtocol.Decision.REJECTED,
        )
        assertEquals(3, parts.size)
        assertEquals("Please confirm that you want me to proceed.", (parts[2] as ChatPart.Text).text)
        val out = (parts[1] as ChatPart.Tool).outputObject!!
        assertEquals(JsonPrimitive(true), out["cancelled"])
        assertEquals("Cancelled — nothing ran.", out.str("error"))
    }

    @Test
    fun `leaves a message that doesn't hold the call untouched`() {
        val parts = confirmTurn()
        assertSame(parts, AssistantProtocol.resolveToolPart(parts, "call_other", obj("{}"), AssistantProtocol.Decision.APPROVED))
    }

    // ── approvalNote (ported) ───────────────────────────────────────────

    @Test
    fun `the approval note names the tool and carries the result`() {
        val note = AssistantProtocol.approvalNote("create_product", obj("""{"ok":true,"data":{"id":"p_1"}}"""))
        assertTrue(note.startsWith(AssistantProtocol.APPROVAL_NOTE_PREFIX))
        assertTrue(note.contains("`create_product`"))
        assertTrue(note.contains("\"id\":\"p_1\""))
        assertTrue(note.contains("ALREADY RUN"))
        assertEquals(
            "[approved-tool-result] I approved `create_product` in the UI and it has ALREADY RUN. Its result:\n" +
                "{\"ok\":true,\"data\":{\"id\":\"p_1\"}}\n" +
                "Do not ask for confirmation again and do not call it again — tell me what actually happened, based on this result.",
            note,
        )
    }

    @Test
    fun `a large result is truncated`() {
        val big = buildJsonObject {
            put("data", buildJsonObject {
                put("variants", JsonArray((0 until 500).map { buildJsonObject { put("id", "v_$it") } }))
            })
        }
        val note = AssistantProtocol.approvalNote("create_product", big)
        assertTrue(note.contains("(truncated)"))
        assertTrue(note.length < 2400)
    }

    @Test
    fun `an approval turn reads back its tool, typed text doesn't`() {
        assertEquals("delete_design", AssistantProtocol.approvalNoteTool(AssistantProtocol.approvalNote("delete_design", obj("""{"ok":true}"""))))
        assertNull(AssistantProtocol.approvalNoteTool("please create the product"))
        assertNull(AssistantProtocol.approvalNoteTool(""))
    }

    // ── Chat request body ───────────────────────────────────────────────

    @Test
    fun `the chat body carries id, messages, trigger and the held attachments`() {
        val body = obj(
            AssistantProtocol.chatRequestBody(
                threadKey = "chat_abc",
                messages = listOf(ChatMessage.user("u1", "Book India Post for order 12")),
                trigger = "submit-message",
                attachments = listOf(AssistantAttachment("https://cdn/x.jpg", "x.jpg", "image/jpeg", "media_1")),
            )
        )
        assertEquals("chat_abc", body.str("id"))
        assertEquals("submit-message", body.str("trigger"))
        assertNull(body["messageId"])
        assertEquals(
            obj("""{"id":"u1","role":"user","parts":[{"type":"text","text":"Book India Post for order 12"}]}"""),
            (body["messages"] as JsonArray).single(),
        )
        assertEquals(
            obj("""{"url":"https://cdn/x.jpg","name":"x.jpg","mime_type":"image/jpeg","media_id":"media_1"}"""),
            (body["attachments"] as JsonArray).single(),
        )
    }

    @Test
    fun `no attachments key without attachments, and at most 60 messages`() {
        val many = (1..75).map { ChatMessage.user("u$it", "m$it") }
        val body = obj(AssistantProtocol.chatRequestBody("k", many, "regenerate-message"))
        assertNull(body["attachments"])
        val sent = body["messages"] as JsonArray
        assertEquals(60, sent.size)
        assertEquals("u75", (sent.last() as JsonObject).str("id"))
    }

    @Test
    fun `the title comes from the first user message`() {
        assertEquals("New chat", AssistantProtocol.deriveTitle(emptyList()))
        val long = "x".repeat(80)
        assertEquals("x".repeat(57) + "…", AssistantProtocol.deriveTitle(listOf(ChatMessage.user("1", long))))
    }

    @Test
    fun `an upload row maps type to mime_type`() {
        val a = AssistantAttachment.fromUploadJson(obj("""{"media_id":"m1","name":"saree.jpg","type":"image/png","url":"https://cdn/s.png"}"""))!!
        assertEquals(AssistantAttachment("https://cdn/s.png", "saree.jpg", "image/png", "m1"), a)
        assertNull(AssistantAttachment.fromUploadJson(obj("""{"name":"no-url"}""")))
    }
}
