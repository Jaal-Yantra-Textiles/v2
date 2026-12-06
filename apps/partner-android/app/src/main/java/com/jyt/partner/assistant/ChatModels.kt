package com.jyt.partner.assistant

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * A chat message in the AI SDK "UI message" shape — `{id, role, parts}` — the
 * same objects partner web sends to the chat route and stores in a
 * conversation. Keeping the shape identical is what lets a conversation
 * started on the phone be reopened on the web and the other way round.
 */
data class ChatMessage(
    val id: String,
    val role: String,
    val parts: List<ChatPart>,
) {
    val text: String get() = parts.filterIsInstance<ChatPart.Text>().joinToString(" ") { it.text }

    fun toJson(): JsonObject = buildJsonObject {
        put("id", id)
        put("role", role)
        put("parts", JsonArray(parts.map { it.toJson() }))
    }

    companion object {
        fun user(id: String, text: String) = ChatMessage(id, "user", listOf(ChatPart.Text(text, state = null)))

        /** Read a stored/sent UI message. Null when it has no role. */
        fun fromJson(element: JsonElement?, fallbackId: () -> String): ChatMessage? {
            val obj = element as? JsonObject ?: return null
            val role = obj.str("role") ?: return null
            val parts = (obj["parts"] as? JsonArray)?.mapNotNull { ChatPart.fromJson(it) }
                ?: obj.str("content")?.let { listOf(ChatPart.Text(it, state = null)) }
                ?: emptyList()
            return ChatMessage(obj.str("id") ?: fallbackId(), role, parts)
        }
    }
}

sealed interface ChatPart {
    fun toJson(): JsonObject

    data class Text(val text: String, val state: String? = "done") : ChatPart {
        override fun toJson() = buildJsonObject {
            put("type", "text")
            put("text", text)
            state?.let { put("state", it) }
        }
    }

    data class Reasoning(val text: String, val state: String? = "done") : ChatPart {
        override fun toJson() = buildJsonObject {
            put("type", "reasoning")
            put("text", text)
            state?.let { put("state", it) }
        }
    }

    /** The AI SDK's marker between model steps; never rendered. */
    data object StepStart : ChatPart {
        override fun toJson() = buildJsonObject { put("type", "step-start") }
    }

    /**
     * One tool call. [state] is the AI SDK's: `input-streaming`,
     * `input-available`, `output-available`, `output-error`. Stored as
     * `tool-<name>` (or `dynamic-tool` when it came in that way).
     */
    data class Tool(
        val toolCallId: String,
        val toolName: String,
        val state: String,
        val input: JsonElement? = null,
        val output: JsonElement? = null,
        val errorText: String? = null,
        val dynamic: Boolean = false,
    ) : ChatPart {
        val outputObject: JsonObject? get() = output as? JsonObject

        override fun toJson() = buildJsonObject {
            if (dynamic) {
                put("type", "dynamic-tool")
                put("toolName", toolName)
            } else {
                put("type", "tool-$toolName")
            }
            put("toolCallId", toolCallId)
            put("state", state)
            input?.let { put("input", it) }
            output?.let { put("output", it) }
            errorText?.let { put("errorText", it) }
        }
    }

    /** A part this app doesn't draw (file, source, data-*) — kept verbatim so
     *  saving a conversation never drops what the web put there. */
    data class Other(val raw: JsonObject) : ChatPart {
        override fun toJson() = raw
    }

    companion object {
        fun fromJson(element: JsonElement): ChatPart? {
            val obj = element as? JsonObject ?: return null
            val type = obj.str("type") ?: return null
            return when {
                type == "text" -> Text(obj.str("text") ?: "", obj.str("state"))
                type == "reasoning" -> Reasoning(obj.str("text") ?: "", obj.str("state"))
                type == "step-start" -> StepStart
                type == "dynamic-tool" || type.startsWith("tool-") -> Tool(
                    toolCallId = obj.str("toolCallId") ?: "",
                    toolName = if (type == "dynamic-tool") obj.str("toolName") ?: "tool" else type.removePrefix("tool-"),
                    state = obj.str("state") ?: "output-available",
                    input = obj["input"],
                    output = obj["output"],
                    errorText = obj.str("errorText"),
                    dynamic = type == "dynamic-tool",
                )
                else -> Other(obj)
            }
        }
    }
}

internal fun JsonObject.str(key: String): String? =
    (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

internal fun JsonObject.bool(key: String): Boolean? =
    (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toBooleanStrictOrNull()

/**
 * Folds stream chunks into the assistant message, the way the AI SDK's
 * `processUIMessageStream` does for `useChat` on the web: text/reasoning
 * deltas append to the part their `id` opened, tool chunks walk one part
 * through its states, `start-step` drops a step marker. Not thread-safe —
 * feed it from one thread and publish [snapshot].
 */
class AssistantMessageBuilder(private var messageId: String) {
    private val parts = mutableListOf<ChatPart>()
    private val textIndex = mutableMapOf<String, Int>()
    private val reasoningIndex = mutableMapOf<String, Int>()
    private val toolInputText = mutableMapOf<String, StringBuilder>()

    /** The server's error text, when the stream carried an `error` chunk. */
    var errorText: String? = null
        private set
    var finished: Boolean = false
        private set

    val id: String get() = messageId

    fun snapshot(): ChatMessage = ChatMessage(messageId, "assistant", parts.toList())

    fun apply(chunk: UiChunk) {
        when (chunk) {
            is UiChunk.Start -> chunk.messageId?.takeIf { it.isNotBlank() }?.let { messageId = it }
            UiChunk.StartStep -> parts += ChatPart.StepStart
            is UiChunk.TextStart -> {
                textIndex[chunk.id] = parts.size
                parts += ChatPart.Text("", state = "streaming")
            }
            is UiChunk.TextDelta -> {
                val i = textIndex[chunk.id] ?: parts.size.also {
                    textIndex[chunk.id] = it
                    parts += ChatPart.Text("", state = "streaming")
                }
                val p = parts[i] as ChatPart.Text
                parts[i] = p.copy(text = p.text + chunk.delta)
            }
            is UiChunk.TextEnd -> textIndex[chunk.id]?.let { i ->
                parts[i] = (parts[i] as ChatPart.Text).copy(state = "done")
            }
            is UiChunk.ReasoningStart -> {
                reasoningIndex[chunk.id] = parts.size
                parts += ChatPart.Reasoning("", state = "streaming")
            }
            is UiChunk.ReasoningDelta -> {
                val i = reasoningIndex[chunk.id] ?: parts.size.also {
                    reasoningIndex[chunk.id] = it
                    parts += ChatPart.Reasoning("", state = "streaming")
                }
                val p = parts[i] as ChatPart.Reasoning
                parts[i] = p.copy(text = p.text + chunk.delta)
            }
            is UiChunk.ReasoningEnd -> reasoningIndex[chunk.id]?.let { i ->
                parts[i] = (parts[i] as ChatPart.Reasoning).copy(state = "done")
            }
            is UiChunk.ToolInputStart -> {
                toolInputText[chunk.toolCallId] = StringBuilder()
                upsertTool(chunk.toolCallId, chunk.toolName) { it.copy(state = "input-streaming") }
            }
            is UiChunk.ToolInputDelta -> toolInputText[chunk.toolCallId]?.append(chunk.inputTextDelta)
            is UiChunk.ToolInputAvailable ->
                upsertTool(chunk.toolCallId, chunk.toolName) { it.copy(state = "input-available", input = chunk.input) }
            is UiChunk.ToolInputError ->
                upsertTool(chunk.toolCallId, chunk.toolName) {
                    it.copy(state = "output-error", input = chunk.input, errorText = chunk.errorText)
                }
            is UiChunk.ToolOutputAvailable ->
                upsertTool(chunk.toolCallId, null) { it.copy(state = "output-available", output = chunk.output) }
            is UiChunk.ToolOutputError ->
                upsertTool(chunk.toolCallId, null) { it.copy(state = "output-error", errorText = chunk.errorText) }
            is UiChunk.Error -> errorText = chunk.errorText
            is UiChunk.Finish, UiChunk.Done -> {
                finished = true
                closeStreamingText()
            }
            UiChunk.Abort -> closeStreamingText()
            UiChunk.FinishStep, is UiChunk.Unknown -> Unit
        }
    }

    private fun closeStreamingText() {
        for (i in parts.indices) {
            when (val p = parts[i]) {
                is ChatPart.Text -> if (p.state == "streaming") parts[i] = p.copy(state = "done")
                is ChatPart.Reasoning -> if (p.state == "streaming") parts[i] = p.copy(state = "done")
                else -> Unit
            }
        }
    }

    private fun upsertTool(toolCallId: String, toolName: String?, change: (ChatPart.Tool) -> ChatPart.Tool) {
        val i = parts.indexOfFirst { it is ChatPart.Tool && it.toolCallId == toolCallId }
        if (i >= 0) {
            parts[i] = change(parts[i] as ChatPart.Tool)
        } else {
            parts += change(ChatPart.Tool(toolCallId, toolName ?: "tool", state = "input-streaming"))
        }
    }
}
