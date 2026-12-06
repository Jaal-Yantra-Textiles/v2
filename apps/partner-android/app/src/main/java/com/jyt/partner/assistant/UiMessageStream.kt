package com.jyt.partner.assistant

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import okio.BufferedSource

/**
 * The partner assistant's wire format: the AI SDK v5 "UI message stream" that
 * POST /partners/assistant/chat writes with `pipeUIMessageStreamToResponse`.
 *
 * It is Server-Sent Events. Each event is one `data: <json>` line followed by
 * a blank line; the JSON is one chunk (`{"type":"text-delta","id":"t1","delta":"Hi"}`).
 * The stream ends with `data: [DONE]`. The backend also writes an SSE comment
 * (`: keep-alive`) every 15 s so proxies don't cut a slow tool call — those
 * are skipped here.
 *
 * Chunk types are the ones the AI SDK's own `uiMessageChunkSchema` accepts
 * (ai@5.0.x); anything else is kept as [UiChunk.Unknown] and ignored, the same
 * way a newer server field would be.
 */
sealed interface UiChunk {
    data class Start(val messageId: String?) : UiChunk
    data object StartStep : UiChunk
    data object FinishStep : UiChunk
    data class TextStart(val id: String) : UiChunk
    data class TextDelta(val id: String, val delta: String) : UiChunk
    data class TextEnd(val id: String) : UiChunk
    data class ReasoningStart(val id: String) : UiChunk
    data class ReasoningDelta(val id: String, val delta: String) : UiChunk
    data class ReasoningEnd(val id: String) : UiChunk
    data class ToolInputStart(val toolCallId: String, val toolName: String) : UiChunk
    data class ToolInputDelta(val toolCallId: String, val inputTextDelta: String) : UiChunk
    data class ToolInputAvailable(val toolCallId: String, val toolName: String, val input: JsonElement?) : UiChunk
    data class ToolInputError(val toolCallId: String, val toolName: String, val input: JsonElement?, val errorText: String) : UiChunk
    data class ToolOutputAvailable(val toolCallId: String, val output: JsonElement?) : UiChunk
    data class ToolOutputError(val toolCallId: String, val errorText: String) : UiChunk
    /** The server hit an error mid-turn (provider failure, tool crash). */
    data class Error(val errorText: String) : UiChunk
    data class Finish(val finishReason: String?) : UiChunk
    data object Abort : UiChunk
    /** `data: [DONE]` — the last event on the wire. */
    data object Done : UiChunk
    data class Unknown(val type: String) : UiChunk
}

object UiMessageStream {

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    /** One chunk from one SSE `data:` payload; null when it isn't JSON at all. */
    fun parseChunk(data: String): UiChunk? {
        val trimmed = data.trim()
        if (trimmed == "[DONE]") return UiChunk.Done
        val obj = runCatching { json.parseToJsonElement(trimmed).jsonObject }.getOrNull() ?: return null
        fun s(key: String): String? = (obj[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
        fun req(key: String): String = s(key) ?: ""
        return when (val type = s("type") ?: return null) {
            "start" -> UiChunk.Start(s("messageId"))
            "start-step" -> UiChunk.StartStep
            "finish-step" -> UiChunk.FinishStep
            "text-start" -> UiChunk.TextStart(req("id"))
            "text-delta" -> UiChunk.TextDelta(req("id"), req("delta"))
            "text-end" -> UiChunk.TextEnd(req("id"))
            "reasoning-start" -> UiChunk.ReasoningStart(req("id"))
            "reasoning-delta" -> UiChunk.ReasoningDelta(req("id"), req("delta"))
            "reasoning-end" -> UiChunk.ReasoningEnd(req("id"))
            "tool-input-start" -> UiChunk.ToolInputStart(req("toolCallId"), req("toolName"))
            "tool-input-delta" -> UiChunk.ToolInputDelta(req("toolCallId"), req("inputTextDelta"))
            "tool-input-available" -> UiChunk.ToolInputAvailable(req("toolCallId"), req("toolName"), obj["input"])
            "tool-input-error" -> UiChunk.ToolInputError(req("toolCallId"), req("toolName"), obj["input"], req("errorText"))
            "tool-output-available" -> UiChunk.ToolOutputAvailable(req("toolCallId"), obj["output"])
            "tool-output-error" -> UiChunk.ToolOutputError(req("toolCallId"), req("errorText"))
            "error" -> UiChunk.Error(s("errorText") ?: "Something went wrong.")
            "finish" -> UiChunk.Finish(s("finishReason"))
            "abort" -> UiChunk.Abort
            else -> UiChunk.Unknown(type)
        }
    }

    /**
     * Read SSE events off [source] until `[DONE]` or end of stream, handing
     * each chunk to [onChunk]. Multi-line `data:` fields are joined with `\n`
     * per the SSE spec; comment lines (`:`) and other fields are ignored.
     * Blocking — call it off the main thread. Cancel the OkHttp call to stop it.
     */
    fun read(source: BufferedSource, onChunk: (UiChunk) -> Unit) {
        val data = StringBuilder()
        var hasData = false
        fun dispatch(): Boolean {
            if (!hasData) return false
            val chunk = parseChunk(data.toString())
            data.setLength(0)
            hasData = false
            if (chunk != null) {
                onChunk(chunk)
                if (chunk == UiChunk.Done) return true
            }
            return false
        }
        while (true) {
            val line = source.readUtf8Line() ?: break
            if (line.isEmpty()) {
                if (dispatch()) return
                continue
            }
            if (line.startsWith(":")) continue
            val field = line.substringBefore(':')
            var value = if (line.contains(':')) line.substringAfter(':') else ""
            if (value.startsWith(" ")) value = value.substring(1)
            if (field == "data") {
                if (hasData) data.append('\n')
                data.append(value)
                hasData = true
            }
        }
        // A stream cut without the trailing blank line still delivers its last event.
        dispatch()
    }
}
