import Foundation

// The partner assistant's wire format and message model, ported from the
// Android app (partner-android/.../assistant/{AssistantProtocol,
// UiMessageStream,ChatModels}.kt), which in turn mirrors partner web's
// ChatThread (apps/partner-ui/src/routes/assistant/components/chat-thread.tsx).
//
// POST /partners/assistant/chat answers with the AI SDK v5 "UI message
// stream" (`pipeUIMessageStreamToResponse`): Server-Sent Events, one
// `data: <json>` line per chunk, a blank line between events, `data: [DONE]`
// last, and an SSE comment (`: keep-alive`) every 15 s while a slow tool runs.
//
// Messages keep the AI SDK "UI message" shape ({id, role, parts}) so a chat
// saved from the phone opens on the web and the other way round. JSON is
// held as Foundation objects (JSONSerialization), not Codable, so tool
// inputs/outputs and parts this app doesn't draw round-trip verbatim.

// MARK: - Message model

struct ChatMessage: Identifiable {
  let id: String
  let role: String
  var parts: [ChatPart]

  /// The message's text parts, joined.
  var text: String {
    parts.compactMap { part -> String? in
      if case .text(let t, _) = part { return t }
      return nil
    }.joined(separator: " ")
  }

  static func user(id: String, text: String) -> ChatMessage {
    ChatMessage(id: id, role: "user", parts: [.text(text, state: nil)])
  }

  func toJSON() -> [String: Any] {
    ["id": id, "role": role, "parts": parts.map { $0.toJSON() }]
  }

  /// A stored/sent UI message. Nil when it has no role.
  static func fromJSON(_ value: Any?, fallbackId: () -> String) -> ChatMessage? {
    guard let obj = value as? [String: Any], let role = obj["role"] as? String else { return nil }
    let parts: [ChatPart]
    if let raw = obj["parts"] as? [Any] {
      parts = raw.compactMap(ChatPart.fromJSON)
    } else if let content = obj["content"] as? String {
      parts = [.text(content, state: nil)]
    } else {
      parts = []
    }
    return ChatMessage(id: (obj["id"] as? String) ?? fallbackId(), role: role, parts: parts)
  }
}

/// One tool call. `state` is the AI SDK's: `input-streaming`,
/// `input-available`, `output-available`, `output-error`. Stored as
/// `tool-<name>`, or `dynamic-tool` when it came in that way.
struct ToolCallPart {
  var toolCallId: String
  var toolName: String
  var state: String
  var input: Any?
  var output: Any?
  var errorText: String?
  var dynamic: Bool = false

  var outputObject: [String: Any]? { output as? [String: Any] }

  enum Phase: Equatable { case running, done, failed, needsApproval }

  /// What the compact row shows. A tool that answered `{ok:false, error}`
  /// failed even though the call itself completed; a sensitive tool answers
  /// `requires_confirmation: true` and waits for an approval this app
  /// doesn't offer yet.
  var phase: Phase {
    switch state {
    case "output-error": return .failed
    case "output-available":
      if outputObject?["requires_confirmation"] as? Bool == true { return .needsApproval }
      if outputObject?["ok"] as? Bool == false { return .failed }
      return .done
    default: return .running
    }
  }

  /// The error to show under a failed row.
  var failureText: String? {
    if let errorText, !errorText.isEmpty { return errorText }
    return outputObject?["error"] as? String
  }

  func toJSON() -> [String: Any] {
    var o: [String: Any] = ["toolCallId": toolCallId, "state": state]
    if dynamic {
      o["type"] = "dynamic-tool"
      o["toolName"] = toolName
    } else {
      o["type"] = "tool-\(toolName)"
    }
    if let input { o["input"] = input }
    if let output { o["output"] = output }
    if let errorText { o["errorText"] = errorText }
    return o
  }
}

enum ChatPart {
  case text(String, state: String?)
  case reasoning(String, state: String?)
  /// The AI SDK's marker between model steps; never drawn.
  case stepStart
  case tool(ToolCallPart)
  /// A part this app doesn't draw (file, source, data-*) — kept verbatim so
  /// saving never drops what the web put there.
  case other([String: Any])

  func toJSON() -> [String: Any] {
    switch self {
    case .text(let t, let state):
      var o: [String: Any] = ["type": "text", "text": t]
      if let state { o["state"] = state }
      return o
    case .reasoning(let t, let state):
      var o: [String: Any] = ["type": "reasoning", "text": t]
      if let state { o["state"] = state }
      return o
    case .stepStart:
      return ["type": "step-start"]
    case .tool(let tool):
      return tool.toJSON()
    case .other(let raw):
      return raw
    }
  }

  static func fromJSON(_ value: Any) -> ChatPart? {
    guard let obj = value as? [String: Any], let type = obj["type"] as? String else { return nil }
    switch type {
    case "text": return .text((obj["text"] as? String) ?? "", state: obj["state"] as? String)
    case "reasoning": return .reasoning((obj["text"] as? String) ?? "", state: obj["state"] as? String)
    case "step-start": return .stepStart
    default:
      if type == "dynamic-tool" || type.hasPrefix("tool-") {
        let dynamic = type == "dynamic-tool"
        return .tool(ToolCallPart(
          toolCallId: (obj["toolCallId"] as? String) ?? "",
          toolName: dynamic ? ((obj["toolName"] as? String) ?? "tool") : String(type.dropFirst(5)),
          state: (obj["state"] as? String) ?? "output-available",
          input: obj["input"],
          output: obj["output"],
          errorText: obj["errorText"] as? String,
          dynamic: dynamic))
      }
      return .other(obj)
    }
  }
}

// MARK: - Stream chunks

/// One UI-message-stream chunk. Types are the ones the AI SDK's own
/// `uiMessageChunkSchema` accepts (ai@5); anything else is `.unknown` and
/// ignored, the way a newer server field should be.
enum UIChunk {
  case start(messageId: String?)
  case startStep
  case finishStep
  case textStart(id: String)
  case textDelta(id: String, delta: String)
  case textEnd(id: String)
  case reasoningStart(id: String)
  case reasoningDelta(id: String, delta: String)
  case reasoningEnd(id: String)
  case toolInputStart(toolCallId: String, toolName: String)
  case toolInputDelta(toolCallId: String, delta: String)
  case toolInputAvailable(toolCallId: String, toolName: String, input: Any?)
  case toolInputError(toolCallId: String, toolName: String, input: Any?, errorText: String)
  case toolOutputAvailable(toolCallId: String, output: Any?)
  case toolOutputError(toolCallId: String, errorText: String)
  /// The server hit an error mid-turn (provider failure, tool crash).
  case error(String)
  case finish(reason: String?)
  case abort
  /// `data: [DONE]` — the last event on the wire.
  case done
  case unknown(String)

  var isDone: Bool {
    if case .done = self { return true }
    return false
  }

  /// One chunk from one SSE `data:` payload; nil when it isn't JSON at all.
  static func parse(_ payload: String) -> UIChunk? {
    let trimmed = payload.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed == "[DONE]" { return .done }
    guard let data = trimmed.data(using: .utf8),
          let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let type = obj["type"] as? String else { return nil }
    func s(_ key: String) -> String { (obj[key] as? String) ?? "" }
    switch type {
    case "start": return .start(messageId: obj["messageId"] as? String)
    case "start-step": return .startStep
    case "finish-step": return .finishStep
    case "text-start": return .textStart(id: s("id"))
    case "text-delta": return .textDelta(id: s("id"), delta: s("delta"))
    case "text-end": return .textEnd(id: s("id"))
    case "reasoning-start": return .reasoningStart(id: s("id"))
    case "reasoning-delta": return .reasoningDelta(id: s("id"), delta: s("delta"))
    case "reasoning-end": return .reasoningEnd(id: s("id"))
    case "tool-input-start": return .toolInputStart(toolCallId: s("toolCallId"), toolName: s("toolName"))
    case "tool-input-delta": return .toolInputDelta(toolCallId: s("toolCallId"), delta: s("inputTextDelta"))
    case "tool-input-available":
      return .toolInputAvailable(toolCallId: s("toolCallId"), toolName: s("toolName"), input: obj["input"])
    case "tool-input-error":
      return .toolInputError(toolCallId: s("toolCallId"), toolName: s("toolName"), input: obj["input"], errorText: s("errorText"))
    case "tool-output-available": return .toolOutputAvailable(toolCallId: s("toolCallId"), output: obj["output"])
    case "tool-output-error": return .toolOutputError(toolCallId: s("toolCallId"), errorText: s("errorText"))
    case "error": return .error((obj["errorText"] as? String) ?? "Something went wrong.")
    case "finish": return .finish(reason: obj["finishReason"] as? String)
    case "abort": return .abort
    default: return .unknown(type)
    }
  }
}

/// SSE framing: feed it lines (without the newline); it hands back an
/// event's `data` payload when the blank line that ends the event arrives.
/// Multi-line `data:` fields join with "\n" per the SSE spec; comment lines
/// (`:`) and other fields are skipped. Call `finish()` at end of stream so a
/// last event cut before its blank line is still delivered.
struct SSEDecoder {
  private var data = ""
  private var hasData = false

  mutating func feed(_ rawLine: String) -> String? {
    let line = rawLine.hasSuffix("\r") ? String(rawLine.dropLast()) : rawLine
    if line.isEmpty { return dispatch() }
    if line.hasPrefix(":") { return nil }
    let field: Substring
    var value: Substring
    if let colon = line.firstIndex(of: ":") {
      field = line[..<colon]
      value = line[line.index(after: colon)...]
      if value.hasPrefix(" ") { value = value.dropFirst() }
    } else {
      field = Substring(line)
      value = ""
    }
    if field == "data" {
      if hasData { data += "\n" }
      data += value
      hasData = true
    }
    return nil
  }

  mutating func finish() -> String? { dispatch() }

  private mutating func dispatch() -> String? {
    guard hasData else { return nil }
    let out = data
    data = ""
    hasData = false
    return out
  }
}

/// Folds stream chunks into the assistant message, the way the AI SDK's
/// `processUIMessageStream` does for `useChat` on the web: text/reasoning
/// deltas append to the part their `id` opened, tool chunks walk one part
/// through its states, `start-step` drops a step marker. Main-actor use only.
final class AssistantMessageBuilder {
  private(set) var messageId: String
  private var parts: [ChatPart] = []
  private var textIndex: [String: Int] = [:]
  private var reasoningIndex: [String: Int] = [:]

  /// The server's error text, when the stream carried an `error` chunk.
  private(set) var errorText: String?
  private(set) var finished = false

  init(messageId: String) {
    self.messageId = messageId
  }

  func snapshot() -> ChatMessage {
    ChatMessage(id: messageId, role: "assistant", parts: parts)
  }

  func apply(_ chunk: UIChunk) {
    switch chunk {
    case .start(let id):
      if let id, !id.isEmpty { messageId = id }
    case .startStep:
      parts.append(.stepStart)
    case .textStart(let id):
      textIndex[id] = parts.count
      parts.append(.text("", state: "streaming"))
    case .textDelta(let id, let delta):
      let i = textIndex[id] ?? {
        textIndex[id] = parts.count
        parts.append(.text("", state: "streaming"))
        return parts.count - 1
      }()
      if case .text(let t, let state) = parts[i] { parts[i] = .text(t + delta, state: state) }
    case .textEnd(let id):
      if let i = textIndex[id], case .text(let t, _) = parts[i] { parts[i] = .text(t, state: "done") }
    case .reasoningStart(let id):
      reasoningIndex[id] = parts.count
      parts.append(.reasoning("", state: "streaming"))
    case .reasoningDelta(let id, let delta):
      let i = reasoningIndex[id] ?? {
        reasoningIndex[id] = parts.count
        parts.append(.reasoning("", state: "streaming"))
        return parts.count - 1
      }()
      if case .reasoning(let t, let state) = parts[i] { parts[i] = .reasoning(t + delta, state: state) }
    case .reasoningEnd(let id):
      if let i = reasoningIndex[id], case .reasoning(let t, _) = parts[i] { parts[i] = .reasoning(t, state: "done") }
    case .toolInputStart(let callId, let name):
      upsertTool(callId, name) { $0.state = "input-streaming" }
    case .toolInputDelta:
      break // the partial argument text isn't shown
    case .toolInputAvailable(let callId, let name, let input):
      upsertTool(callId, name) { $0.state = "input-available"; $0.input = input }
    case .toolInputError(let callId, let name, let input, let errorText):
      upsertTool(callId, name) { $0.state = "output-error"; $0.input = input; $0.errorText = errorText }
    case .toolOutputAvailable(let callId, let output):
      upsertTool(callId, nil) { $0.state = "output-available"; $0.output = output }
    case .toolOutputError(let callId, let errorText):
      upsertTool(callId, nil) { $0.state = "output-error"; $0.errorText = errorText }
    case .error(let text):
      errorText = text
    case .finish, .done:
      finished = true
      closeStreaming()
    case .abort:
      closeStreaming()
    case .finishStep, .unknown:
      break
    }
  }

  /// Mark any still-streaming text/reasoning as done (finish, abort, Stop).
  func closeStreaming() {
    for i in parts.indices {
      switch parts[i] {
      case .text(let t, "streaming"): parts[i] = .text(t, state: "done")
      case .reasoning(let t, "streaming"): parts[i] = .reasoning(t, state: "done")
      default: break
      }
    }
  }

  private func upsertTool(_ callId: String, _ name: String?, _ change: (inout ToolCallPart) -> Void) {
    if let i = parts.firstIndex(where: {
      if case .tool(let t) = $0 { return t.toolCallId == callId }
      return false
    }), case .tool(var t) = parts[i] {
      change(&t)
      parts[i] = .tool(t)
    } else {
      var t = ToolCallPart(toolCallId: callId, toolName: name ?? "tool", state: "input-streaming")
      change(&t)
      parts.append(.tool(t))
    }
  }
}

// MARK: - Request bodies

enum AssistantProtocol {
  /// The chat route caps `messages` at 60 (validators.ts); the oldest are
  /// left off rather than have the whole turn refused with a 400.
  static let maxSentMessages = 60

  /// Marks the turn that carries an approved tool's result back to the
  /// model (written by web/Android approvals; shown as a pill here).
  static let approvalNotePrefix = "[approved-tool-result]"

  /// Body for POST /partners/assistant/chat — what the web transport sends:
  /// `id` (the thread key that ties uploads to turns), `messages`, `trigger`.
  static func chatRequestBody(threadKey: String, messages: [ChatMessage], trigger: String) throws -> Data {
    let body: [String: Any] = [
      "id": threadKey,
      "messages": messages.suffix(maxSentMessages).map { $0.toJSON() },
      "trigger": trigger,
    ]
    return try JSONSerialization.data(withJSONObject: body)
  }

  /// First user message → conversation title, as the web derives it.
  static func deriveTitle(_ messages: [ChatMessage]) -> String {
    let text = messages.first { $0.role == "user" }?.text
      .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if text.isEmpty { return "New chat" }
    return text.count > 60 ? String(text.prefix(57)) + "…" : text
  }

  /// A fresh thread key, the web's `chat_<base36 time><random>` shape.
  static func newThreadKey(now: Date = Date()) -> String {
    let millis = Int64(now.timeIntervalSince1970 * 1000)
    let alphabet = Array("0123456789abcdefghijklmnopqrstuvwxyz")
    let suffix = String((0..<6).map { _ in alphabet.randomElement()! })
    return "chat_" + String(millis, radix: 36) + suffix
  }

  /// The tool name carried by an approval-note turn, or nil.
  static func approvalNoteTool(_ text: String) -> String? {
    guard text.hasPrefix(approvalNotePrefix) else { return nil }
    if let open = text.firstIndex(of: "`") {
      let rest = text[text.index(after: open)...]
      if let close = rest.firstIndex(of: "`") { return String(rest[..<close]) }
    }
    return "the action"
  }

  static func toolLabel(_ name: String) -> String {
    let spaced = name.replacingOccurrences(of: "_", with: " ")
    return spaced.prefix(1).uppercased() + spaced.dropFirst()
  }

  static func newId() -> String {
    String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(16))
  }
}

// MARK: - Markdown

/// The little markdown the assistant writes — headings, bold, italic,
/// inline code, fenced code, bullet and numbered lists, links. Blocks are
/// split here; inline styling is left to `AttributedString(markdown:)`.
/// Anything else stays plain text, which is how an unsupported construct
/// should fail on a phone.
enum MiniMarkdown {
  enum Block: Equatable {
    case paragraph(String)
    case heading(level: Int, text: String)
    case bullets([String])
    case numbered(start: Int, items: [String])
    case code(String)
  }

  private static let bulletRe = try! NSRegularExpression(pattern: #"^\s*[-*+]\s+(.*)$"#)
  private static let numberRe = try! NSRegularExpression(pattern: #"^\s*(\d+)[.)]\s+(.*)$"#)
  private static let headingRe = try! NSRegularExpression(pattern: #"^(#{1,6})\s+(.*)$"#)
  private static let bareURLRe = try! NSRegularExpression(
    pattern: #"(?<![(<\[])\bhttps?://[^\s)<>\]]*[^\s)<>\].,;:!?]"#)

  private static func groups(_ re: NSRegularExpression, _ line: String) -> [String]? {
    let ns = line as NSString
    guard let m = re.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) else { return nil }
    return (1..<m.numberOfRanges).map {
      let r = m.range(at: $0)
      return r.location == NSNotFound ? "" : ns.substring(with: r)
    }
  }

  static func parse(_ source: String) -> [Block] {
    var blocks: [Block] = []
    let lines = source.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    var paragraph: [String] = []
    func flush() {
      if !paragraph.isEmpty {
        blocks.append(.paragraph(paragraph.joined(separator: "\n")))
        paragraph.removeAll()
      }
    }
    var i = 0
    while i < lines.count {
      let line = lines[i]
      if line.trimmingCharacters(in: .whitespaces).hasPrefix("```") {
        flush()
        var code: [String] = []
        i += 1
        while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
          code.append(lines[i])
          i += 1
        }
        blocks.append(.code(code.joined(separator: "\n")))
        i += 1
        continue
      }
      if line.trimmingCharacters(in: .whitespaces).isEmpty {
        flush()
        i += 1
        continue
      }
      if let g = groups(headingRe, line) {
        flush()
        blocks.append(.heading(level: g[0].count, text: g[1].trimmingCharacters(in: .whitespaces)))
        i += 1
        continue
      }
      if groups(bulletRe, line) != nil {
        flush()
        var items: [String] = []
        while i < lines.count, let g = groups(bulletRe, lines[i]) {
          items.append(g[0])
          i += 1
        }
        blocks.append(.bullets(items))
        continue
      }
      if let first = groups(numberRe, line) {
        flush()
        var items: [String] = []
        while i < lines.count, let g = groups(numberRe, lines[i]) {
          items.append(g[1])
          i += 1
        }
        blocks.append(.numbered(start: Int(first[0]) ?? 1, items: items))
        continue
      }
      paragraph.append(line)
      i += 1
    }
    flush()
    return blocks
  }

  /// Inline markdown → styled text: **bold**, *italic*, `code`, [text](url),
  /// and bare https:// links (wrapped as autolinks first). Falls back to the
  /// plain string if the parser refuses it.
  static func inline(_ text: String) -> AttributedString {
    let ns = text as NSString
    let linked = bareURLRe.stringByReplacingMatches(
      in: text, range: NSRange(location: 0, length: ns.length), withTemplate: "<$0>")
    let options = AttributedString.MarkdownParsingOptions(
      interpretedSyntax: .inlineOnlyPreservingWhitespace,
      failurePolicy: .returnPartiallyParsedIfPossible)
    return (try? AttributedString(markdown: linked, options: options)) ?? AttributedString(text)
  }
}
