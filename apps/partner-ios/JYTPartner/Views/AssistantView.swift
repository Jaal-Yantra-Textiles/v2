import SwiftUI

// The partner assistant chat — the iOS counterpart of partner web's
// Assistant page and the Android AssistantScreen. Stateless chat endpoint,
// server-persisted history: after each finished turn the thread is written
// to a conversation (create on the first, PATCH after), as the web does, so
// the chat also appears in the partner web Assistant history.
//
// v1: text + reasoning streaming, compact tool rows. Not here yet: photo
// attachments, approving sensitive tools (the row says to approve on the
// web), the history list, rich tool cards.

// MARK: - View model

@MainActor
final class AssistantViewModel: ObservableObject {
  enum Status { case ready, submitted, streaming, error }

  @Published private(set) var messages: [ChatMessage] = []
  @Published private(set) var status: Status = .ready
  @Published private(set) var errorText: String?
  @Published private(set) var conversationId: String?
  /// Bumped on every visible change, so the list can follow the stream.
  @Published private(set) var revision = 0

  var busy: Bool { status == .submitted || status == .streaming }

  /// Sent as the chat body's `id` and stored as `metadata.thread_key` on the
  /// first save — ties this thread's uploads to its turns.
  private var threadKey = AssistantProtocol.newThreadKey()
  private var streamTask: Task<Void, Never>?
  private var stopped = false
  private var initialPromptSent = false

  /// The last thread saved, to skip a save that would change nothing.
  private var lastPersisted: Data?
  /// Saves run one after another, never two at once.
  private var persistTask: Task<Void, Never>?
  /// Bumped on New chat, so a turn or save still in flight for the old
  /// thread can't write into the new one.
  private var generation = 0

  /// The prompt the screen was opened with (e.g. the Home ask bar), sent
  /// once per screen however often the view re-renders.
  func sendInitialPrompt(_ prompt: String?) {
    guard !initialPromptSent else { return }
    initialPromptSent = true
    guard let prompt, !prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
    send(prompt)
  }

  func send(_ text: String) {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, !busy else { return }
    messages.append(.user(id: AssistantProtocol.newId(), text: trimmed))
    errorText = nil
    revision += 1
    runTurn(trigger: "submit-message")
  }

  /// The web's Retry → `regenerate()`: drop a trailing assistant reply and
  /// ask again.
  func retry() {
    guard !busy, let last = messages.last else { return }
    if last.role == "assistant" { messages.removeLast() }
    errorText = nil
    revision += 1
    runTurn(trigger: "regenerate-message")
  }

  /// Cut the stream; what already arrived stays and is saved.
  func stop() {
    guard busy else { return }
    stopped = true
    streamTask?.cancel()
  }

  func newChat() {
    stop()
    generation += 1
    streamTask = nil
    threadKey = AssistantProtocol.newThreadKey()
    lastPersisted = nil
    messages = []
    status = .ready
    errorText = nil
    conversationId = nil
    revision += 1
  }

  private func runTurn(trigger: String) {
    let history = messages
    let gen = generation
    let key = threadKey
    stopped = false
    status = .submitted

    streamTask = Task { [weak self] in
      guard let self else { return }
      let builder = AssistantMessageBuilder(messageId: AssistantProtocol.newId())

      let publish = { self.publish(builder, history: history, generation: gen) }

      do {
        let body = try AssistantProtocol.chatRequestBody(threadKey: key, messages: history, trigger: trigger)
        let lines = try await PartnerAPI.shared.assistantChatLines(body: body)
        var sse = SSEDecoder()
        var sawDone = false
        for try await line in lines {
          guard let payload = sse.feed(line), let chunk = UIChunk.parse(payload) else { continue }
          builder.apply(chunk)
          publish()
          if chunk.isDone { sawDone = true; break }
        }
        if !sawDone, let payload = sse.finish(), let chunk = UIChunk.parse(payload) {
          builder.apply(chunk)
        }
        if Task.isCancelled { builder.closeStreaming() }
        publish()
        guard gen == self.generation else { return }
        self.errorText = builder.errorText
        self.status = builder.errorText == nil ? .ready : .error
      } catch {
        guard gen == self.generation else { return }
        builder.closeStreaming()
        publish()
        if self.stopped || error is CancellationError || (error as? URLError)?.code == .cancelled {
          self.status = .ready
        } else {
          self.status = .error
          self.errorText = Self.describe(error)
        }
      }
      self.revision += 1
      self.persist()
    }
  }

  /// Show the reply as far as it has arrived (skipped once New chat moved on).
  private func publish(_ builder: AssistantMessageBuilder, history: [ChatMessage], generation gen: Int) {
    let snap = builder.snapshot()
    guard gen == generation, !snap.parts.isEmpty else { return }
    messages = history + [snap]
    status = .streaming
    revision += 1
  }

  /// Save the thread after a finished (or stopped) turn — create with the
  /// thread key on the first save, PATCH after. A failed save is silent:
  /// the chat still works, the history just misses this turn.
  private func persist() {
    let previous = persistTask
    persistTask = Task { [weak self] in
      await previous?.value
      guard let self else { return }
      let gen = self.generation
      guard !self.messages.isEmpty, !self.busy else { return }
      let json = self.messages.map { $0.toJSON() }
      guard let snapshot = try? JSONSerialization.data(withJSONObject: json, options: [.sortedKeys]),
            snapshot != self.lastPersisted else { return }
      do {
        if let id = self.conversationId {
          try await PartnerAPI.shared.updateAssistantConversation(id: id, messages: json)
        } else {
          let id = try await PartnerAPI.shared.createAssistantConversation(
            title: AssistantProtocol.deriveTitle(self.messages), messages: json, threadKey: self.threadKey)
          if gen == self.generation { self.conversationId = id }
        }
        if gen == self.generation { self.lastPersisted = snapshot }
      } catch {
        // Non-fatal, as on web and Android.
      }
    }
  }

  private static func describe(_ error: Error) -> String {
    if error is URLError {
      return "Couldn't reach the server. Check your connection and retry."
    }
    return (error as? LocalizedError)?.errorDescription ?? "Something went wrong."
  }
}

// MARK: - Screen

/// The assistant chat. Push it inside a NavigationStack (it sets its own
/// title and toolbar); `initialPrompt`, when non-empty, is sent once as the
/// screen appears.
struct AssistantView: View {
  var initialPrompt: String? = nil

  @StateObject private var vm = AssistantViewModel()
  @State private var input = ""
  @FocusState private var composerFocused: Bool

  private static let suggestions = [
    "How many orders do I have this week?",
    "Which of my orders still need to be shipped?",
    "Show my payments",
    "What products am I selling?",
  ]

  var body: some View {
    VStack(spacing: 0) {
      ScrollViewReader { proxy in
        ScrollView {
          LazyVStack(alignment: .leading, spacing: 14) {
            if vm.messages.isEmpty {
              emptyState
            }
            ForEach(vm.messages) { message in
              AssistantMessageRow(message: message)
            }
            if vm.status == .submitted {
              HStack(spacing: 8) {
                ProgressView()
                Text("Thinking…").font(.footnote).foregroundStyle(.secondary)
              }
            }
            if vm.status == .error {
              errorRow
            }
            Color.clear.frame(height: 1).id("bottom")
          }
          .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: vm.revision) { _ in
          proxy.scrollTo("bottom", anchor: .bottom)
        }
      }
      Divider()
      composer
    }
    .navigationTitle("Assistant")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .primaryAction) {
        Button {
          vm.newChat()
          input = ""
        } label: {
          Label("New chat", systemImage: "square.and.pencil")
        }
        .disabled(vm.messages.isEmpty && !vm.busy)
      }
    }
    .task {
      vm.sendInitialPrompt(initialPrompt)
    }
  }

  private var emptyState: some View {
    VStack(alignment: .leading, spacing: 14) {
      Image(systemName: "sparkles")
        .font(.title2)
        .foregroundStyle(.secondary)
      Text("I can look things up and do things for you — orders, shipments, payments, photos. Anything that changes your data asks you to approve it first.")
        .font(.subheadline)
        .foregroundStyle(.secondary)
      ForEach(Self.suggestions, id: \.self) { s in
        Button {
          vm.send(s)
        } label: {
          Text(s)
            .font(.subheadline)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(Color(.secondarySystemBackground), in: Capsule())
        }
        .buttonStyle(.plain)
      }
    }
    .padding(.top, 24)
  }

  private var errorRow: some View {
    VStack(alignment: .leading, spacing: 8) {
      Label(vm.errorText ?? "Something went wrong.", systemImage: "exclamationmark.triangle.fill")
        .font(.footnote)
        .foregroundStyle(.red)
      Button("Retry") { vm.retry() }
        .font(.footnote.weight(.semibold))
    }
    .padding(12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Color.red.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
  }

  private var composer: some View {
    HStack(alignment: .bottom, spacing: 10) {
      TextField("Ask the assistant…", text: $input, axis: .vertical)
        .lineLimit(1...5)
        .focused($composerFocused)
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18))
      if vm.busy {
        Button {
          vm.stop()
        } label: {
          Image(systemName: "stop.circle.fill").font(.system(size: 30))
        }
        .accessibilityLabel("Stop")
      } else {
        Button {
          let text = input
          input = ""
          vm.send(text)
        } label: {
          Image(systemName: "arrow.up.circle.fill").font(.system(size: 30))
        }
        .disabled(input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        .accessibilityLabel("Send")
      }
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 8)
    .background(.bar)
  }
}

// MARK: - Rows

private struct AssistantMessageRow: View {
  let message: ChatMessage

  var body: some View {
    if message.role == "user" {
      let text = message.text.trimmingCharacters(in: .whitespacesAndNewlines)
      if let tool = AssistantProtocol.approvalNoteTool(text) {
        Label("Approved · \(AssistantProtocol.toolLabel(tool))", systemImage: "checkmark")
          .font(.caption)
          .foregroundStyle(.secondary)
      } else {
        HStack {
          Spacer(minLength: 48)
          Text(text)
            .font(.body)
            .foregroundStyle(.white)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(Color.accentColor, in: RoundedRectangle(cornerRadius: 16))
            .textSelection(.enabled)
        }
      }
    } else {
      VStack(alignment: .leading, spacing: 8) {
        ForEach(Array(message.parts.enumerated()), id: \.offset) { _, part in
          switch part {
          case .text(let text, _):
            if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
              MarkdownText(source: text)
            }
          case .reasoning(let text, let state):
            if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
              ReasoningRow(text: text, streaming: state == "streaming")
            }
          case .tool(let tool):
            ToolCallRow(tool: tool)
          case .stepStart, .other:
            EmptyView()
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

private struct ReasoningRow: View {
  let text: String
  let streaming: Bool
  @State private var expanded = false

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Button {
        expanded.toggle()
      } label: {
        HStack(spacing: 4) {
          Image(systemName: expanded ? "chevron.down" : "chevron.right")
            .font(.caption2.weight(.semibold))
          Text(streaming ? "Thinking…" : "Thought")
            .font(.caption)
        }
        .foregroundStyle(.secondary)
      }
      .buttonStyle(.plain)
      if expanded {
        Text(text)
          .font(.footnote.italic())
          .foregroundStyle(.secondary)
          .padding(.leading, 14)
          .textSelection(.enabled)
      }
    }
  }
}

/// One tool call, compact: its name and whether it is running, done or
/// failed. Rich result cards come later.
private struct ToolCallRow: View {
  let tool: ToolCallPart

  var body: some View {
    let label = AssistantProtocol.toolLabel(tool.toolName)
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        switch tool.phase {
        case .running:
          ProgressView().controlSize(.small)
          Text("Running \(label)…")
        case .done:
          Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
          Text(label)
        case .failed:
          Image(systemName: "xmark.octagon.fill").foregroundStyle(.red)
          Text("\(label) failed")
        case .needsApproval:
          Image(systemName: "hand.raised.fill").foregroundStyle(.orange)
          Text("\(label) needs your approval")
        }
      }
      .font(.footnote)
      if tool.phase == .failed, let failure = tool.failureText, !failure.isEmpty {
        Text(failure)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(3)
      }
      if tool.phase == .needsApproval {
        Text("Approving actions isn't in the app yet — open this chat in the web Assistant to approve it.")
          .font(.caption)
          .foregroundStyle(.secondary)
      }
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 7)
    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
  }
}

/// The assistant's markdown: blocks split by MiniMarkdown, inline styling
/// by AttributedString (links open in the browser).
private struct MarkdownText: View {
  let source: String

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      ForEach(Array(MiniMarkdown.parse(source).enumerated()), id: \.offset) { _, block in
        switch block {
        case .paragraph(let text):
          Text(MiniMarkdown.inline(text))
        case .heading(let level, let text):
          Text(MiniMarkdown.inline(text))
            .font(level <= 2 ? .headline : .subheadline.weight(.semibold))
        case .bullets(let items):
          VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
              HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("•")
                Text(MiniMarkdown.inline(item))
              }
            }
          }
        case .numbered(let start, let items):
          VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(items.enumerated()), id: \.offset) { i, item in
              HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("\(start + i).").monospacedDigit()
                Text(MiniMarkdown.inline(item))
              }
            }
          }
        case .code(let code):
          ScrollView(.horizontal, showsIndicators: false) {
            Text(code)
              .font(.system(.footnote, design: .monospaced))
              .padding(10)
          }
          .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 8))
        }
      }
    }
    .font(.body)
    .textSelection(.enabled)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
