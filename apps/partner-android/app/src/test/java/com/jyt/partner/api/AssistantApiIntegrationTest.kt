package com.jyt.partner.api

import com.jyt.partner.assistant.AssistantMessageBuilder
import com.jyt.partner.assistant.ChatMessage
import com.jyt.partner.assistant.ChatPart
import com.jyt.partner.assistant.UiMessageStream
import com.jyt.partner.models.PartnerException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/** The assistant endpoints through the real client against a mock server:
 *  paths, bearer auth, bodies, the SSE read, and the shared 401 handling. */
class AssistantApiIntegrationTest {

    private lateinit var server: MockWebServer
    private lateinit var api: PartnerApi
    private val tokens = object : PartnerApi.TokenAccess {
        var value: String? = "jwt-1"
        override fun load(context: android.content.Context?) = value
        override fun save(context: android.content.Context?, token: String) { value = token }
        override fun clear(context: android.content.Context?) { value = null }
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        tokens.value = "jwt-1"
        api = PartnerApi.forTesting(server.url("/").toString().trimEnd('/'), tokens)
    }

    @After
    fun tearDown() = server.shutdown()

    private val stream = listOf(
        """{"type":"start"}""",
        """{"type":"text-start","id":"t"}""",
        """{"type":"text-delta","id":"t","delta":"You have 3 orders."}""",
        """{"type":"text-end","id":"t"}""",
        """{"type":"finish"}""",
    ).joinToString("") { "data: $it\n\n" } + "data: [DONE]\n\n"

    private fun sseResponse() = MockResponse()
        .setHeader("Content-Type", "text/event-stream")
        .setHeader("x-vercel-ai-ui-message-stream", "v1")
        .setBody(stream)

    @Test
    fun `chat posts the body with the bearer and streams the reply`() = runBlocking {
        server.enqueue(sseResponse())
        val response = api.openAssistantChat("""{"id":"chat_1","messages":[],"trigger":"submit-message"}""") {}
        val builder = AssistantMessageBuilder("m")
        response.use { UiMessageStream.read(it.body!!.source(), builder::apply) }

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/partners/assistant/chat", request.path)
        assertEquals("Bearer jwt-1", request.getHeader("Authorization"))
        assertEquals("""{"id":"chat_1","messages":[],"trigger":"submit-message"}""", request.body.readUtf8())
        assertEquals("You have 3 orders.", (builder.snapshot().parts.single() as ChatPart.Text).text)
    }

    @Test
    fun `a chat 401 refreshes the token once and retries, like every other call`() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"message":"Unauthorized"}"""))
        server.enqueue(MockResponse().setBody("""{"token":"jwt-2"}"""))
        server.enqueue(sseResponse())

        api.openAssistantChat("{}") {}.close()

        assertEquals("/partners/assistant/chat", server.takeRequest().path)
        assertEquals("/partners/auth/refresh", server.takeRequest().path)
        val retry = server.takeRequest()
        assertEquals("/partners/assistant/chat", retry.path)
        assertEquals("Bearer jwt-2", retry.getHeader("Authorization"))
    }

    @Test
    fun `a chat 401 the refresh can't fix ends the session`() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(401))
        server.enqueue(MockResponse().setResponseCode(401))
        try {
            api.openAssistantChat("{}") {}
            fail("expected SessionExpired")
        } catch (e: PartnerException.SessionExpired) {
            // the same exception every other call throws
        }
    }

    @Test
    fun `a 503 surfaces the server's error text`() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(503).setBody("""{"error":"The partner assistant is not configured."}"""))
        try {
            api.openAssistantChat("{}") {}
            fail("expected Http")
        } catch (e: PartnerException.Http) {
            assertEquals(503, e.status)
            assertEquals("The partner assistant is not configured.", e.message)
        }
    }

    @Test
    fun `approve runs the tool through partners-mcp with confirm true`() = runBlocking {
        val inner = """{\"ok\":true,\"tool\":\"create_inventory_order_shipment\",\"data\":{\"id\":\"ship_1\"}}"""
        server.enqueue(MockResponse().setBody("""{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"$inner"}]}}"""))

        val result = api.runAssistantTool(
            "create_inventory_order_shipment",
            Json.parseToJsonElement("""{"id":"inv_1","carrier":"india_post"}""").jsonObject,
        )

        val request = server.takeRequest()
        assertEquals("/partners/mcp", request.path)
        assertEquals("Bearer jwt-1", request.getHeader("Authorization"))
        assertEquals("application/json, text/event-stream", request.getHeader("Accept"))
        val params = Json.parseToJsonElement(request.body.readUtf8()).jsonObject["params"]!!.jsonObject
        assertEquals(JsonPrimitive("create_inventory_order_shipment"), params["name"])
        assertEquals(JsonPrimitive(true), params["arguments"]!!.jsonObject["confirm"])
        assertEquals(JsonPrimitive(true), result["ok"])
    }

    @Test
    fun `an approval 500 is thrown, never re-sent`() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(500).setBody("""{"message":"boom"}"""))
        try {
            api.runAssistantTool("t", null)
            fail("expected Http")
        } catch (e: PartnerException.Http) {
            assertEquals(500, e.status)
        }
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `photos upload as multipart files with the thread key`() = runBlocking {
        server.enqueue(
            MockResponse().setResponseCode(201)
                .setBody("""{"folder_id":"f1","attachments":[{"media_id":"m1","name":"a.jpg","type":"image/jpeg","url":"https://cdn/a.jpg"}]}""")
        )
        val list = api.uploadAssistantAttachments(
            listOf(PartnerApi.MediaPart("a.jpg", "image/jpeg", byteArrayOf(1, 2, 3))),
            "chat_key_1",
        )
        val request = server.takeRequest()
        assertEquals("/partners/assistant/attachments", request.path)
        val body = request.body.readUtf8()
        assertTrue(request.getHeader("Content-Type")!!.startsWith("multipart/form-data"))
        assertTrue(body.contains("name=\"files\"; filename=\"a.jpg\""))
        assertTrue(Regex("name=\"conversation_id\"[\\s\\S]*?\r\n\r\nchat_key_1\r\n").containsMatchIn(body))
        assertEquals("https://cdn/a.jpg", list.single().url)
    }

    @Test
    fun `conversations list, open, create with thread key, patch, delete`() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"conversations":[{"id":"c1","title":"Orders","created_at":"x","updated_at":"y"}],"count":1}"""))
        server.enqueue(
            MockResponse().setBody(
                """{"conversation":{"id":"c1","title":"Orders","messages":[{"id":"u1","role":"user","parts":[{"type":"text","text":"hi"}]}],"metadata":{"thread_key":"chat_k"}}}"""
            )
        )
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"conversation":{"id":"c2","title":"hi"}}"""))
        server.enqueue(MockResponse().setBody("""{"conversation":{"id":"c2"}}"""))
        server.enqueue(MockResponse().setBody("""{"deleted":true}"""))

        assertEquals("Orders", api.assistantConversations().single().title)
        val conv = api.assistantConversation("c1")
        assertEquals("chat_k", conv.threadKey)
        assertEquals("hi", conv.messages.single().text)
        val messages = listOf(ChatMessage.user("u1", "hi"))
        assertEquals("c2", api.createAssistantConversation("hi", messages, "chat_k2"))
        api.updateAssistantConversation("c2", messages)
        api.deleteAssistantConversation("c2")

        assertEquals("GET /partners/assistant/conversations", server.takeRequest().let { "${it.method} ${it.path}" })
        assertEquals("GET /partners/assistant/conversations/c1", server.takeRequest().let { "${it.method} ${it.path}" })
        val create = server.takeRequest()
        assertEquals("POST /partners/assistant/conversations", "${create.method} ${create.path}")
        val createBody = Json.parseToJsonElement(create.body.readUtf8()).jsonObject
        assertEquals(JsonPrimitive("chat_k2"), createBody["metadata"]!!.jsonObject["thread_key"])
        assertEquals(JsonPrimitive("hi"), createBody["title"])
        val patch = server.takeRequest()
        assertEquals("PATCH /partners/assistant/conversations/c2", "${patch.method} ${patch.path}")
        assertTrue(Json.parseToJsonElement(patch.body.readUtf8()).jsonObject.containsKey("messages"))
        assertEquals("DELETE /partners/assistant/conversations/c2", server.takeRequest().let { "${it.method} ${it.path}" })
    }
}
