package com.jyt.partner.assistant

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.PartnerException
import com.jyt.partner.ui.readPart
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import okhttp3.Call
import java.util.UUID

/**
 * The partner assistant chat — the Android counterpart of partner web's
 * ChatThread + Assistant page. Stateless chat endpoint, server-persisted
 * history: the thread is written back to a conversation after each completed
 * turn (create on the first, then PATCH), exactly as the web does, so the
 * same conversation opens on either.
 */
class AssistantViewModel(application: Application) : AndroidViewModel(application) {

    enum class Status { READY, SUBMITTED, STREAMING, ERROR }

    data class State(
        val messages: List<ChatMessage> = emptyList(),
        val status: Status = Status.READY,
        val error: String? = null,
        /** Photos uploaded and held for the next send. */
        val attachments: List<AssistantAttachment> = emptyList(),
        val uploading: Boolean = false,
        val conversationId: String? = null,
        val conversations: List<ConversationSummary> = emptyList(),
        val conversationsLoading: Boolean = false,
        val opening: Boolean = false,
        /** Tool calls whose approval is running right now. */
        val approving: Set<String> = emptySet(),
        /** Tool calls approved in this session (the card closes even if the
         *  result asks again, as on the web). */
        val approvedHere: Set<String> = emptySet(),
    ) {
        val busy: Boolean get() = status == Status.SUBMITTED || status == Status.STREAMING
    }

    private val api = PartnerApi.get(application)
    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state

    private val _notices = MutableSharedFlow<String>(extraBufferCapacity = 4, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    /** One-line toasts (the web's `toast.*`). */
    val notices: SharedFlow<String> = _notices.asSharedFlow()

    /** Ties this thread's uploads to its chat turns — sent as both the chat
     *  body's `id` and the upload's `conversation_id`, stored as
     *  `metadata.thread_key` on the first save. */
    private var threadKey: String = AssistantProtocol.newThreadKey()

    @Volatile private var activeCall: Call? = null
    private var streamJob: Job? = null
    @Volatile private var stopped = false

    private val persistMutex = Mutex()
    private var lastPersisted: String = ""
    /** Bumped on New chat / open, so a save still in flight for the old
     *  thread can't stamp its id on the new one. */
    private var generation = 0

    init {
        loadConversations()
    }

    // ── Sending ─────────────────────────────────────────────────────────

    fun send(text: String) {
        val s = _state.value
        if ((text.isBlank() && s.attachments.isEmpty()) || s.busy || s.approving.isNotEmpty()) return
        val pending = s.attachments
        // A message carrying only photos is a complete turn ("here are three more").
        val message = ChatMessage.user(newId(), text.trim().ifEmpty { "I've shared some photos." })
        _state.update { it.copy(messages = it.messages + message, attachments = emptyList(), error = null) }
        runTurn(trigger = "submit-message", attachments = pending)
    }

    /** The web's Retry → `regenerate()`: drop a trailing assistant reply and
     *  ask again with trigger `regenerate-message`. */
    fun retry() {
        val s = _state.value
        if (s.busy || s.approving.isNotEmpty()) return
        val last = s.messages.lastOrNull() ?: return
        val history = if (last.role == "assistant") s.messages.dropLast(1) else s.messages
        _state.update { it.copy(messages = history, error = null) }
        runTurn(trigger = "regenerate-message", attachments = emptyList())
    }

    fun stop() {
        if (!_state.value.busy) return
        stopped = true
        activeCall?.cancel()
        streamJob?.cancel()
    }

    private fun runTurn(trigger: String, attachments: List<AssistantAttachment>) {
        val history = _state.value.messages
        val body = AssistantProtocol.chatRequestBody(threadKey, history, trigger, null, attachments)
        val builder = AssistantMessageBuilder(newId())
        stopped = false
        _state.update { it.copy(status = Status.SUBMITTED, error = null) }

        streamJob = viewModelScope.launch {
            try {
                val response = api.openAssistantChat(body) { activeCall = it }
                withContext(Dispatchers.IO) {
                    response.use { r ->
                        val source = r.body?.source() ?: throw PartnerException.InvalidResponse
                        UiMessageStream.read(source) { chunk ->
                            builder.apply(chunk)
                            val snapshot = builder.snapshot()
                            if (snapshot.parts.isNotEmpty()) {
                                _state.update { it.copy(messages = history + snapshot, status = Status.STREAMING) }
                            }
                        }
                    }
                }
                val error = builder.errorText
                _state.update {
                    it.copy(status = if (error != null) Status.ERROR else Status.READY, error = error)
                }
            } catch (e: CancellationException) {
                _state.update { it.copy(status = Status.READY) }
                throw e
            } catch (e: Exception) {
                if (stopped) {
                    _state.update { it.copy(status = Status.READY) }
                } else {
                    _state.update { it.copy(status = Status.ERROR, error = describe(e)) }
                }
            } finally {
                activeCall = null
            }
            persist()
        }.also { job ->
            // Stop: the stream was cut by the partner — keep what arrived, save it.
            job.invokeOnCompletion { cause -> if (cause is CancellationException && stopped) persist() }
        }
    }

    // ── Approvals ───────────────────────────────────────────────────────

    /** Approve & run: the exact tool + arguments the model proposed, straight
     *  to POST /partners/mcp with `confirm: true`; then hand the real result
     *  back to the model as a user turn. */
    fun approve(messageId: String, tool: ChatPart.Tool) {
        val s = _state.value
        if (s.busy || tool.toolCallId in s.approving) return
        _state.update { it.copy(approving = it.approving + tool.toolCallId) }
        viewModelScope.launch {
            val label = toolLabel(tool.toolName)
            val result: JsonObject = try {
                api.runAssistantTool(tool.toolName, tool.input as? JsonObject).also { r ->
                    if (r.bool("ok") != false) _notices.tryEmit("Done: $label")
                    else _notices.tryEmit(r.str("error") ?: "Could not run $label")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // The POST may have run server-side even though the answer never
                // came back: the outcome is UNKNOWN, and the card closes all the
                // same — a live Approve button here is the double-run shape.
                _notices.tryEmit(e.message ?: "Could not run $label")
                AssistantProtocol.unknownOutcome(tool.toolName, e.message)
            }
            _state.update { st ->
                st.copy(
                    approving = st.approving - tool.toolCallId,
                    approvedHere = st.approvedHere + tool.toolCallId,
                    messages = st.messages.map { m ->
                        if (m.id == messageId) m.copy(
                            parts = AssistantProtocol.resolveToolPart(m.parts, tool.toolCallId, result, AssistantProtocol.Decision.APPROVED)
                        ) else m
                    },
                )
            }
            val note = ChatMessage.user(newId(), AssistantProtocol.approvalNote(tool.toolName, result))
            _state.update { it.copy(messages = it.messages + note, error = null) }
            runTurn(trigger = "submit-message", attachments = emptyList())
        }
    }

    /** Cancel: record "Cancelled — nothing ran." on the call and save it, so a
     *  reopened chat never offers it again. Nothing is sent to the model. */
    fun reject(messageId: String, tool: ChatPart.Tool) {
        val result = AssistantProtocol.cancelledResult(tool.toolName)
        _state.update { st ->
            st.copy(messages = st.messages.map { m ->
                if (m.id == messageId) m.copy(
                    parts = AssistantProtocol.resolveToolPart(m.parts, tool.toolCallId, result, AssistantProtocol.Decision.REJECTED)
                ) else m
            })
        }
        persist()
    }

    // ── Photos ──────────────────────────────────────────────────────────

    fun attach(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val room = AssistantProtocol.MAX_ATTACHMENTS - _state.value.attachments.size
        if (room <= 0) {
            _notices.tryEmit("You can attach up to ${AssistantProtocol.MAX_ATTACHMENTS} photos per message.")
            return
        }
        if (uris.size > room) {
            _notices.tryEmit("Only the first $room photo(s) were attached — the limit is ${AssistantProtocol.MAX_ATTACHMENTS} per message.")
        }
        val key = threadKey
        _state.update { it.copy(uploading = true) }
        viewModelScope.launch {
            try {
                val parts = uris.take(room).mapNotNull { uri ->
                    val part = readPart(getApplication(), uri)
                    when {
                        part == null -> null
                        !part.mimeType.startsWith("image/") -> {
                            _notices.tryEmit("${part.filename} isn't an image.")
                            null
                        }
                        part.bytes.size > MAX_ATTACHMENT_BYTES -> {
                            _notices.tryEmit("${part.filename} is too large (max 15MB).")
                            null
                        }
                        else -> part
                    }
                }
                if (parts.isNotEmpty()) {
                    val uploaded = api.uploadAssistantAttachments(parts, key)
                    if (key == threadKey) _state.update { it.copy(attachments = it.attachments + uploaded) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _notices.tryEmit("Could not attach: ${e.message ?: "upload failed"}")
            } finally {
                _state.update { it.copy(uploading = false) }
            }
        }
    }

    fun removeAttachment(url: String) {
        _state.update { it.copy(attachments = it.attachments.filterNot { a -> a.url == url }) }
    }

    // ── History ─────────────────────────────────────────────────────────

    fun loadConversations() {
        _state.update { it.copy(conversationsLoading = it.conversations.isEmpty()) }
        viewModelScope.launch {
            try {
                val list = api.assistantConversations()
                _state.update { it.copy(conversations = list) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // The list is a convenience; the chat works without it.
            } finally {
                _state.update { it.copy(conversationsLoading = false) }
            }
        }
    }

    fun newChat() {
        stop()
        generation++
        threadKey = AssistantProtocol.newThreadKey()
        lastPersisted = ""
        _state.update {
            State(conversations = it.conversations)
        }
    }

    fun open(id: String) {
        if (id == _state.value.conversationId) return
        stop()
        _state.update { it.copy(opening = true) }
        viewModelScope.launch {
            try {
                val conv = api.assistantConversation(id)
                generation++
                threadKey = conv.threadKey ?: AssistantProtocol.newThreadKey()
                lastPersisted = snapshotOf(conv.messages)
                _state.update {
                    State(
                        messages = conv.messages,
                        conversationId = conv.id,
                        conversations = it.conversations,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _notices.tryEmit("Could not open that conversation")
            } finally {
                _state.update { it.copy(opening = false) }
            }
        }
    }

    fun delete(id: String) {
        viewModelScope.launch {
            try {
                api.deleteAssistantConversation(id)
                if (id == _state.value.conversationId) newChat()
                _state.update { it.copy(conversations = it.conversations.filterNot { c -> c.id == id }) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _notices.tryEmit("Could not delete conversation")
            }
        }
    }

    /** Save the thread after a completed turn — create on the first save
     *  (with the thread key), PATCH after. Non-fatal on failure. */
    private fun persist() {
        viewModelScope.launch {
            persistMutex.withLock {
                val gen = generation
                val s = _state.value
                if (s.messages.isEmpty() || s.busy) return@withLock
                val snapshot = snapshotOf(s.messages)
                if (snapshot == lastPersisted) return@withLock
                try {
                    val existing = s.conversationId
                    if (existing != null) {
                        api.updateAssistantConversation(existing, s.messages)
                    } else {
                        val id = api.createAssistantConversation(
                            AssistantProtocol.deriveTitle(s.messages), s.messages, threadKey,
                        )
                        if (gen == generation) _state.update { it.copy(conversationId = id) }
                    }
                    if (gen == generation) lastPersisted = snapshot
                    loadConversations()
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    // History just didn't save this turn; the chat still works.
                }
            }
        }
    }

    override fun onCleared() {
        stopped = true
        activeCall?.cancel()
    }

    private fun snapshotOf(messages: List<ChatMessage>): String =
        JsonArray(messages.map { it.toJson() }).toString()

    private fun describe(e: Exception): String = when (e) {
        is PartnerException -> e.message ?: "Something went wrong."
        is java.io.IOException -> "Couldn't reach the server. Check your connection and retry."
        else -> e.message ?: "Something went wrong."
    }

    companion object {
        private const val MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024

        fun newId(): String = UUID.randomUUID().toString().replace("-", "").take(16)

        fun toolLabel(name: String): String = name.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }
}
