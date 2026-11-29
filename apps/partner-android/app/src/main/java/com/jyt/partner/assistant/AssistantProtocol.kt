package com.jyt.partner.assistant

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * Everything the app sends to the assistant, byte-for-byte what partner web
 * sends (apps/partner-ui/src/routes/assistant/components/chat-thread.tsx,
 * src/lib/assistant-approval.ts, src/lib/assistant-mcp.ts).
 *
 * The approval path in one paragraph: a sensitive tool never runs from the
 * chat. The model's call comes back as a tool OUTPUT with
 * `requires_confirmation: true`; the app shows an approval card; Approve
 * re-issues the exact tool + arguments straight to POST /partners/mcp
 * (JSON-RPC `tools/call`) with `confirm: true` added — the model is not in
 * that call. The real result then replaces the tool part's output (so a
 * reopened chat never re-offers an action that already ran), the model's
 * now-stale "please confirm" prose after the card is dropped, and the result
 * goes back to the model as an ordinary user turn ([approvalNote]) so its
 * next words describe what actually happened. Reject writes a "Cancelled —
 * nothing ran." output and sends nothing.
 */
object AssistantProtocol {

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    /** The chat route caps `messages` at 60 (validators.ts); the server keeps
     *  only the recent turns anyway, so the oldest are left off rather than
     *  have the whole turn refused with a 400. */
    const val MAX_SENT_MESSAGES = 60

    /** Per message, as on the web. The backend enforces its own cap (10). */
    const val MAX_ATTACHMENTS = 8

    /** Marks the turn that carries an approved tool's result back to the model. */
    const val APPROVAL_NOTE_PREFIX = "[approved-tool-result]"
    private const val APPROVAL_NOTE_MAX_CHARS = 2000

    /**
     * Body for POST /partners/assistant/chat — the AI SDK transport's body as
     * the web's `prepareSendMessagesRequest` rebuilds it: `id` (the thread key
     * that ties uploads to turns), `messages`, `trigger`, `messageId`, and the
     * `attachments` held for this send.
     */
    fun chatRequestBody(
        threadKey: String,
        messages: List<ChatMessage>,
        trigger: String,
        messageId: String? = null,
        attachments: List<AssistantAttachment> = emptyList(),
    ): String = buildJsonObject {
        put("id", threadKey)
        put("messages", JsonArray(messages.takeLast(MAX_SENT_MESSAGES).map { it.toJson() }))
        put("trigger", trigger)
        messageId?.let { put("messageId", it) }
        if (attachments.isNotEmpty()) {
            put("attachments", JsonArray(attachments.map { it.toJson() }))
        }
    }.toString()

    /** Body for POST /partners/mcp — the approved tool, re-issued with `confirm: true`. */
    fun mcpToolCallBody(name: String, args: JsonObject?): String = buildJsonObject {
        put("jsonrpc", "2.0")
        put("id", 1)
        put("method", "tools/call")
        put("params", buildJsonObject {
            put("name", name)
            put("arguments", JsonObject((args ?: JsonObject(emptyMap())) + ("confirm" to kotlinx.serialization.json.JsonPrimitive(true))))
        })
    }.toString()

    /**
     * The tool's own result out of the MCP response. The endpoint answers
     * plain JSON-RPC, but may frame it as an SSE `data:` line; both are read.
     * Throws on a JSON-RPC error or a result with no text content.
     */
    fun parseMcpResult(body: String): JsonObject {
        val trimmed = body.trim()
        val rpcText = if (trimmed.startsWith("{")) trimmed else {
            trimmed.lines().reversed().firstOrNull { it.startsWith("data:") }?.removePrefix("data:")?.trim()
                ?: throw IllegalStateException("Unrecognized MCP response body")
        }
        val rpc = json.parseToJsonElement(rpcText).jsonObject
        (rpc["error"] as? JsonObject)?.let { err ->
            throw IllegalStateException(err.str("message") ?: "MCP JSON-RPC error")
        }
        val content = ((rpc["result"] as? JsonObject)?.get("content") as? JsonArray).orEmpty()
        val text = content.firstNotNullOfOrNull { c ->
            (c as? JsonObject)?.takeIf { it.str("type") == "text" }?.str("text")
        } ?: throw IllegalStateException("MCP tool returned no content")
        return json.parseToJsonElement(text).jsonObject
    }

    /** The user turn that hands an approved tool's result back to the model. */
    fun approvalNote(name: String, result: JsonElement?): String {
        var text = result?.toString() ?: "null"
        if (text.length > APPROVAL_NOTE_MAX_CHARS) {
            text = "${text.substring(0, APPROVAL_NOTE_MAX_CHARS)}… (truncated)"
        }
        return "$APPROVAL_NOTE_PREFIX I approved `$name` in the UI and it has ALREADY RUN. " +
            "Its result:\n$text\n" +
            "Do not ask for confirmation again and do not call it again — tell me what actually happened, based on this result."
    }

    /** The tool name carried by an approval-note turn, or null if it isn't one. */
    fun approvalNoteTool(text: String): String? {
        if (!text.startsWith(APPROVAL_NOTE_PREFIX)) return null
        return Regex("`([^`]+)`").find(text)?.groupValues?.get(1) ?: "the action"
    }

    /** Written into the tool part when the partner declines. */
    fun cancelledResult(name: String): JsonObject = buildJsonObject {
        put("ok", false)
        put("cancelled", true)
        put("tool", name)
        put("error", "Cancelled — nothing ran.")
    }

    /** The call went out but no answer came back — it may have run. */
    fun unknownOutcome(name: String, message: String?): JsonObject = buildJsonObject {
        put("ok", false)
        put("tool", name)
        put(
            "error",
            "Outcome unknown — the tool was submitted but the response did not arrive" +
                " (${message ?: "transport error"}). It may have already run. Do not retry it blindly; check the current state first.",
        )
    }

    enum class Decision { APPROVED, REJECTED }

    /**
     * Replace a tool call's output with the outcome of the partner's decision.
     * On approval the prose after the card is dropped (it asked for the
     * confirmation just given); prose before stays, and anything from a later
     * tool call on stays (a different action). Unchanged list when the call
     * isn't in it.
     */
    fun resolveToolPart(
        parts: List<ChatPart>,
        toolCallId: String,
        result: JsonElement,
        decision: Decision,
    ): List<ChatPart> {
        val idx = parts.indexOfFirst { it is ChatPart.Tool && it.toolCallId == toolCallId }
        if (idx == -1) return parts
        val next = parts.subList(0, idx).toMutableList()
        next += (parts[idx] as ChatPart.Tool).copy(output = result, state = "output-available")
        for (i in idx + 1 until parts.size) {
            val p = parts[i]
            val isProse = p is ChatPart.Text || p is ChatPart.Reasoning
            if (decision == Decision.APPROVED && isProse) continue
            next += parts.subList(i, parts.size)
            break
        }
        return next
    }

    /** First user message → conversation title, as the web derives it. */
    fun deriveTitle(messages: List<ChatMessage>): String {
        val text = messages.firstOrNull { it.role == "user" }?.text?.trim().orEmpty()
        if (text.isEmpty()) return "New chat"
        return if (text.length > 60) "${text.substring(0, 57)}…" else text
    }

    /** A fresh thread key, the web's `chat_<base36 time><random>` shape. */
    fun newThreadKey(nowMillis: Long = System.currentTimeMillis()): String =
        "chat_${nowMillis.toString(36)}${(0 until 6).map { "0123456789abcdefghijklmnopqrstuvwxyz".random() }.joinToString("")}"
}

/** A photo already uploaded to the partner's assistant folder. */
data class AssistantAttachment(
    val url: String,
    val name: String,
    val mimeType: String,
    val mediaId: String? = null,
) {
    fun toJson(): JsonObject = buildJsonObject {
        put("url", url)
        put("name", name)
        put("mime_type", mimeType)
        mediaId?.let { put("media_id", it) }
    }

    companion object {
        /** One row of the attachments route's `{attachments: [{media_id, name, type, url}]}`. */
        fun fromUploadJson(element: JsonElement): AssistantAttachment? {
            val obj = element as? JsonObject ?: return null
            val url = obj.str("url")?.takeIf { it.isNotBlank() } ?: return null
            return AssistantAttachment(
                url = url,
                name = obj.str("name") ?: "untitled",
                mimeType = obj.str("type") ?: "image/jpeg",
                mediaId = obj.str("media_id"),
            )
        }
    }
}

/** A row of the conversation history list. */
data class ConversationSummary(val id: String, val title: String, val updatedAt: String?)

/** One reopened conversation. */
data class StoredConversation(
    val id: String,
    val title: String,
    val messages: List<ChatMessage>,
    val threadKey: String?,
)
