package com.jyt.partner.ui

import com.jyt.partner.assistant.AssistantHandoff

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.jyt.partner.assistant.AssistantProtocol
import com.jyt.partner.assistant.AssistantViewModel
import com.jyt.partner.assistant.ChatMessage
import com.jyt.partner.assistant.ChatPart
import com.jyt.partner.assistant.MiniMarkdown
import com.jyt.partner.assistant.ToolData
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.coroutines.launch

private val SUGGESTIONS = listOf(
    "How many orders do I have this week?",
    "Which of my orders still need to be shipped?",
    "Show my payments",
    "What products am I selling?",
)

/**
 * The partner assistant — the same chat partner web has at /assistant, with
 * the same tools and the same approve-before-change cards. Styling comes
 * only from MaterialTheme (colour scheme, typography, shapes).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AssistantScreen(vm: AssistantViewModel = viewModel()) {
    val state by vm.state.collectAsState()
    var input by rememberSaveable { mutableStateOf("") }
    var showHistory by remember { mutableStateOf(false) }
    var showSource by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()

    LaunchedEffect(Unit) { vm.notices.collect { snackbar.showSnackbar(it) } }
    // A question from Home's ask bar: asked once, in a fresh chat.
    val handoff = AssistantHandoff.pending
    LaunchedEffect(handoff) {
        val ask = AssistantHandoff.take()?.trim()
        if (!ask.isNullOrEmpty()) {
            vm.newChat()
            vm.send(ask)
        }
    }
    // Leaving the screen cuts a reply in flight (what arrived is kept and saved).
    DisposableEffect(Unit) { onDispose { vm.stop() } }

    val capture = rememberMediaCapture(
        onMedia = { vm.attach(listOf(it)) },
        onError = { message -> scope.launch { snackbar.showSnackbar(message) } },
        onMultiple = { vm.attach(it) },
    )

    val lastLength = state.messages.lastOrNull()?.parts?.sumOf { (it as? ChatPart.Text)?.text?.length ?: 1 } ?: 0
    LaunchedEffect(state.messages.size, lastLength, state.status) {
        val count = listState.layoutInfo.totalItemsCount
        if (count > 0) listState.animateScrollToItem(count - 1)
    }

    Scaffold(
        contentWindowInsets = WindowInsets(0),
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            Column {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.width(8.dp))
                    Text("Assistant", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                    IconButton(onClick = { showHistory = true; vm.loadConversations() }) {
                        Icon(Icons.Filled.History, contentDescription = "Conversations")
                    }
                    IconButton(onClick = { vm.newChat(); input = "" }) {
                        Icon(Icons.Filled.Edit, contentDescription = "New chat")
                    }
                }
                HorizontalDivider()
            }
        },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize().imePadding()) {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                if (state.messages.isEmpty() && state.error == null) {
                    EmptyChat(onPick = { input = it })
                } else {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(state.messages, key = { it.id }) { m ->
                            MessageRow(
                                message = m,
                                state = state,
                                onApprove = { tool -> vm.approve(m.id, tool) },
                                onReject = { tool -> vm.reject(m.id, tool) },
                            )
                        }
                        if (state.busy) {
                            item(key = "working") {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        "Working…",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                        state.error?.let { err ->
                            item(key = "error") {
                                Column {
                                    Text(
                                        "Something went wrong. $err",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                    )
                                    Spacer(Modifier.height(6.dp))
                                    OutlinedButton(onClick = { vm.retry() }) {
                                        Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text("Retry")
                                    }
                                }
                            }
                        }
                    }
                }
                if (state.opening) {
                    Box(
                        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface.copy(alpha = 0.6f)),
                        contentAlignment = Alignment.Center,
                    ) { CircularProgressIndicator() }
                }
            }

            if (state.attachments.isNotEmpty()) {
                HorizontalDivider()
                LazyRow(
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(state.attachments, key = { it.url }) { a ->
                        Surface(
                            shape = MaterialTheme.shapes.small,
                            color = MaterialTheme.colorScheme.surfaceVariant,
                        ) {
                            Row(Modifier.padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                AsyncImage(
                                    model = a.url,
                                    contentDescription = a.name,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(36.dp).clip(MaterialTheme.shapes.extraSmall),
                                )
                                Text(
                                    a.name,
                                    style = MaterialTheme.typography.labelSmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.widthIn(max = 120.dp).padding(horizontal = 6.dp),
                                )
                                IconButton(onClick = { vm.removeAttachment(a.url) }, modifier = Modifier.size(28.dp)) {
                                    Icon(Icons.Filled.Close, contentDescription = "Remove ${a.name}", modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }

            HorizontalDivider()
            Row(
                modifier = Modifier.fillMaxWidth().padding(8.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                OutlinedTextField(
                    value = input,
                    onValueChange = { input = it },
                    placeholder = { Text("Ask the assistant…") },
                    maxLines = 5,
                    modifier = Modifier.weight(1f),
                )
                Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                    if (state.uploading) {
                        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    } else {
                        IconButton(
                            onClick = { showSource = true },
                            enabled = state.attachments.size < AssistantProtocol.MAX_ATTACHMENTS,
                        ) { Icon(Icons.Filled.AddPhotoAlternate, contentDescription = "Attach photos") }
                    }
                }
                if (state.busy) {
                    IconButton(onClick = { vm.stop() }) {
                        Icon(Icons.Filled.Stop, contentDescription = "Stop generating", tint = MaterialTheme.colorScheme.error)
                    }
                } else {
                    IconButton(
                        onClick = { vm.send(input); input = "" },
                        enabled = (input.isNotBlank() || state.attachments.isNotEmpty()) &&
                            state.approving.isEmpty() && !state.uploading,
                    ) { Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send message") }
                }
            }
        }
    }

    if (showSource) {
        MediaSourceSheet(capture = capture, onDismiss = { showSource = false }, multiple = true)
    }

    if (showHistory) {
        ModalBottomSheet(onDismissRequest = { showHistory = false }) {
            Column(Modifier.navigationBarsPadding().padding(bottom = 16.dp)) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Conversations", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    TextButton(onClick = { vm.newChat(); input = ""; showHistory = false }) { Text("New chat") }
                }
                when {
                    state.conversationsLoading -> Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                    state.conversations.isEmpty() -> Text(
                        "No conversations yet. Start a new chat to begin.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(24.dp),
                    )
                    else -> LazyColumn {
                        items(state.conversations, key = { it.id }) { c ->
                            ListItem(
                                headlineContent = { Text(c.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                trailingContent = {
                                    IconButton(onClick = { vm.delete(c.id) }) {
                                        Icon(Icons.Filled.Delete, contentDescription = "Delete conversation")
                                    }
                                },
                                tonalElevation = if (c.id == state.conversationId) 4.dp else 0.dp,
                                modifier = Modifier.clickable {
                                    vm.open(c.id)
                                    showHistory = false
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyChat(onPick: (String) -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(12.dp))
        Text(
            "I can look things up and do things for you — orders, shipments, payments, photos. " +
                "Anything that changes your data asks you to approve it first.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(16.dp))
        SUGGESTIONS.forEach { s ->
            AssistChip(onClick = { onPick(s) }, label = { Text(s) })
        }
    }
}

@Composable
private fun MessageRow(
    message: ChatMessage,
    state: AssistantViewModel.State,
    onApprove: (ChatPart.Tool) -> Unit,
    onReject: (ChatPart.Tool) -> Unit,
) {
    if (message.role == "user") {
        val approvedTool = AssistantProtocol.approvalNoteTool(message.text.trim())
        if (approvedTool != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(6.dp))
                Text(
                    "Approved · ${AssistantViewModel.toolLabel(approvedTool)}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            return
        }
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
            Surface(
                shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                modifier = Modifier.widthIn(max = 320.dp),
            ) {
                Text(message.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp))
            }
        }
        return
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        message.parts.forEach { part ->
            when (part) {
                is ChatPart.Reasoning -> if (part.text.isNotBlank()) ReasoningBlock(part.text)
                is ChatPart.Text -> if (part.text.isNotBlank()) {
                    Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                    ) {
                        MarkdownText(part.text, Modifier.padding(horizontal = 12.dp, vertical = 8.dp))
                    }
                }
                is ChatPart.Tool -> ToolCard(
                    tool = part,
                    approving = part.toolCallId in state.approving,
                    approvedHere = part.toolCallId in state.approvedHere,
                    canDecide = !state.busy && state.approving.isEmpty(),
                    onApprove = { onApprove(part) },
                    onReject = { onReject(part) },
                )
                else -> Unit
            }
        }
    }
}

@Composable
private fun ReasoningBlock(text: String) {
    var expanded by remember { mutableStateOf(false) }
    Column {
        Text(
            (if (expanded) "▼ " else "▶ ") + "Reasoning",
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.clickable { expanded = !expanded },
        )
        if (expanded) {
            Text(
                text,
                style = MaterialTheme.typography.bodySmall.copy(fontStyle = FontStyle.Italic),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 12.dp, top = 4.dp),
            )
        }
    }
}

/** One tool call: running → result, or the approval card for a sensitive one. */
@Composable
private fun ToolCard(
    tool: ChatPart.Tool,
    approving: Boolean,
    approvedHere: Boolean,
    canDecide: Boolean,
    onApprove: () -> Unit,
    onReject: () -> Unit,
) {
    val label = AssistantViewModel.toolLabel(tool.toolName)
    val colors = MaterialTheme.colorScheme

    if (tool.state != "output-available" && tool.state != "output-error") {
        ToolFrame {
            Row(verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
                Spacer(Modifier.width(8.dp))
                Text("Running $label…", style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            }
        }
        return
    }

    val out = tool.outputObject
    if (out?.flag("requires_confirmation") == true && !approvedHere) {
        Surface(
            shape = MaterialTheme.shapes.medium,
            color = colors.surfaceContainerHigh,
            border = BorderStroke(1.dp, colors.outline),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Warning, contentDescription = null, tint = colors.error, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Confirm: $label", style = MaterialTheme.typography.titleSmall)
                }
                out.text("warning")?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                }
                PlanSummary(out["plan"] as? JsonObject)
                if (!canDecide && !approving) {
                    Text(
                        "Wait for the reply to finish to approve.",
                        style = MaterialTheme.typography.labelSmall,
                        color = colors.onSurfaceVariant,
                    )
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    OutlinedButton(onClick = onReject, enabled = canDecide && !approving) { Text("Cancel") }
                    Spacer(Modifier.width(8.dp))
                    Button(onClick = onApprove, enabled = canDecide && !approving) {
                        if (approving) {
                            CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = colors.onPrimary)
                            Spacer(Modifier.width(8.dp))
                        }
                        Text("Approve & run")
                    }
                }
            }
        }
        return
    }

    if (out?.flag("cancelled") == true) {
        ToolFrame {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Close, contentDescription = null, modifier = Modifier.size(16.dp), tint = colors.onSurfaceVariant)
                Spacer(Modifier.width(6.dp))
                Text("Cancelled: $label — nothing ran.", style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            }
        }
        return
    }

    val failed = tool.state == "output-error" || out?.flag("ok") == false
    val dryRun = out?.flag("dry_run") == true
    val error = out?.text("error") ?: tool.errorText
    ToolFrame {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    if (failed) Icons.Filled.ErrorOutline else Icons.Filled.Check,
                    contentDescription = null,
                    modifier = Modifier.size(16.dp),
                    tint = if (failed) colors.error else colors.primary,
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    when {
                        dryRun -> "Preview"
                        failed -> "Failed: $label"
                        else -> label
                    },
                    style = MaterialTheme.typography.labelLarge,
                )
            }
            if (error != null && failed) {
                Text(error, style = MaterialTheme.typography.bodySmall, color = colors.error)
            }
            if (dryRun) PlanSummary(out?.get("plan") as? JsonObject)
            if (!failed && !dryRun) ToolData.summarize(out?.get("data"))?.let { ToolDataView(it) }
        }
    }
}

@Composable
private fun ToolFrame(content: @Composable () -> Unit) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) { Box(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) { content() } }
}

@Composable
private fun PlanSummary(plan: JsonObject?) {
    plan ?: return
    val method = plan.text("method").orEmpty().uppercase()
    val path = plan.text("path").orEmpty()
    val body = plan["body"]?.toString()?.let { if (it.length > 600) it.take(600) + "…" else it }
    Text(
        buildString {
            append("$method $path".trim())
            if (body != null && body != "null") append("\n").append(body)
        },
        style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun ToolDataView(view: ToolData.View) {
    val colors = MaterialTheme.colorScheme
    when (view) {
        is ToolData.View.Rows -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            view.rows.forEach { row ->
                Surface(shape = MaterialTheme.shapes.small, color = colors.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(8.dp)) {
                        row.forEachIndexed { i, f ->
                            if (i == 0) {
                                Text(f.value, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            } else {
                                FieldLine(f)
                            }
                        }
                    }
                }
            }
            Text(
                (if (view.total == 1) "1 result" else "${view.total} results") +
                    if (view.total > view.shown) " · showing first ${view.shown}" else "",
                style = MaterialTheme.typography.labelSmall,
                color = colors.onSurfaceVariant,
            )
        }
        is ToolData.View.Fields -> Column {
            view.fields.forEach { FieldLine(it) }
            view.nested.forEach {
                Text(it, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun FieldLine(f: ToolData.Field) {
    Row {
        Text(
            f.label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.width(110.dp),
        )
        Text(
            f.value,
            style = if (f.isStatus) MaterialTheme.typography.labelMedium else MaterialTheme.typography.bodySmall,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Assistant prose with the little markdown it writes (bold, lists, links, code). */
@Composable
private fun MarkdownText(content: String, modifier: Modifier = Modifier) {
    val blocks = remember(content) { MiniMarkdown.parse(content) }
    val colors = MaterialTheme.colorScheme
    val linkStyle = TextLinkStyles(SpanStyle(color = colors.primary, textDecoration = TextDecoration.Underline))
    val codeStyle = SpanStyle(fontFamily = FontFamily.Monospace, background = colors.surfaceContainerHighest)
    fun annotate(spans: List<MiniMarkdown.Span>): AnnotatedString = buildAnnotatedString {
        spans.forEach { s ->
            val style = SpanStyle(
                fontWeight = if (s.bold) FontWeight.SemiBold else null,
                fontStyle = if (s.italic) FontStyle.Italic else null,
            ).let { if (s.code) it.merge(codeStyle) else it }
            if (s.url != null) {
                withLink(LinkAnnotation.Url(s.url, linkStyle)) { withStyle(style) { append(s.text) } }
            } else {
                withStyle(style) { append(s.text) }
            }
        }
    }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        blocks.forEach { block ->
            when (block) {
                is MiniMarkdown.Block.Paragraph -> Text(annotate(block.spans), style = MaterialTheme.typography.bodyMedium)
                is MiniMarkdown.Block.Heading -> Text(
                    annotate(block.spans),
                    style = if (block.level <= 2) MaterialTheme.typography.titleMedium else MaterialTheme.typography.titleSmall,
                )
                is MiniMarkdown.Block.Bullets -> Column {
                    block.items.forEach { item ->
                        Row {
                            Text("•  ", style = MaterialTheme.typography.bodyMedium)
                            Text(annotate(item), style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
                is MiniMarkdown.Block.Numbered -> Column {
                    block.items.forEachIndexed { i, item ->
                        Row {
                            Text("${block.start + i}.  ", style = MaterialTheme.typography.bodyMedium)
                            Text(annotate(item), style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
                is MiniMarkdown.Block.Code -> Surface(
                    shape = MaterialTheme.shapes.small,
                    color = colors.surfaceContainerHighest,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        block.text,
                        style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace),
                        modifier = Modifier.padding(8.dp),
                    )
                }
            }
        }
    }
}

private fun JsonObject.flag(key: String): Boolean? =
    (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toBooleanStrictOrNull()

private fun JsonObject.text(key: String): String? =
    (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
