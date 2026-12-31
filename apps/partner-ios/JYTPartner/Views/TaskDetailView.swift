import SwiftUI

/// One assigned task: the same detail the partner-ui shows — status and
/// priority, the run it is for, its subtasks (each completable), a comment
/// thread with us, and the accept/finish moves in the bottom bar. Mirrors
/// the Android TaskDetailScreen.
struct TaskDetailView: View {
  let taskID: String

  @State private var task: PartnerTask?
  @State private var comments: [TaskComment] = []
  @State private var loading = true
  @State private var errorText: String?
  @State private var actionError: String?
  @State private var acting = false
  @State private var showFinish = false
  @State private var finishCost = ""
  /// What a cost typed here is in: the task's own currency, else the store's.
  @State private var costCurrency = "INR"
  @State private var newComment = ""

  private static let date: DateFormatter = {
    let f = DateFormatter()
    f.dateFormat = "MMM d, yyyy"
    return f
  }()

  /// Which subtask statuses the complete route accepts.
  private static let actionableSubtaskStatuses: Set<String> =
    ["pending", "assigned", "in_progress", "accepted"]

  var body: some View {
    Group {
      if loading && task == nil {
        ProgressView()
          .controlSize(.large)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else if let task {
        detail(task)
      } else {
        ScrollView {
          PartnerContentError(
            title: "Couldn't load this task",
            message: errorText ?? ""
          ) { Task { await load() } }
        }
      }
    }
    .jytPage()
    .navigationTitle("Task")
    .navigationBarTitleDisplayMode(.inline)
    .safeAreaInset(edge: .bottom) {
      if let task, canAccept(task) || canFinish(task) {
        actionBar(task)
      }
    }
    .task { await load() }
    .alert("Finish task", isPresented: $showFinish) {
      TextField("Actual cost in \(costCurrency) (optional)", text: $finishCost)
        .keyboardType(.decimalPad)
      Button("Finish") { finish() }
      Button("Cancel", role: .cancel) { finishCost = "" }
    } message: {
      Text("This will mark the task as finished. The cost is in \(costCurrency) and is used when you submit it for payment.")
    }
    .alert("Couldn't do that", isPresented: Binding(
      get: { actionError != nil },
      set: { if !$0 { actionError = nil } }
    )) {
      Button("OK") { actionError = nil }
    } message: {
      Text(actionError ?? "")
    }
  }

  // MARK: - Sections

  @ViewBuilder
  private func detail(_ task: PartnerTask) -> some View {
    JYTList {
      Section {
        VStack(alignment: .leading, spacing: 6) {
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(task.title ?? "Task")
              .font(.title3.weight(.semibold))
            Spacer(minLength: 8)
            if let status = task.status {
              TaskStatusBadge(status: status)
            }
          }
          if let priority = task.priority {
            Text("Priority: \(TaskStatus.label(priority.lowercased()))")
              .font(.footnote)
              .foregroundStyle(.secondary)
          }
          if let run = task.production_run {
            Text(runSummary(run))
              .font(.footnote.weight(.medium))
          }
        }
        .padding(.vertical, 2)
      }

      if let description = task.description,
         !description.trimmingCharacters(in: .whitespaces).isEmpty {
        Section("Description") {
          Text(description)
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
      }

      if !task.orderedSubtasks.isEmpty {
        Section("Subtasks") {
          ForEach(task.orderedSubtasks) { subtask in
            subtaskRow(subtask)
          }
        }
      }

      Section("Comments") {
        if comments.isEmpty {
          Text("No comments yet. Write to the JYT team here.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        } else {
          ForEach(comments) { comment in
            commentRow(comment)
          }
        }
        HStack(spacing: 8) {
          TextField("Add a comment", text: $newComment, axis: .vertical)
            .lineLimit(1...3)
            .textFieldStyle(.roundedBorder)
          Button {
            sendComment()
          } label: {
            if acting {
              ProgressView()
            } else {
              Image(systemName: "paperplane.fill")
            }
          }
          .disabled(newComment.trimmingCharacters(in: .whitespaces).isEmpty || acting)
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .refreshable { await load() }
  }

  private func subtaskRow(_ subtask: PartnerTask) -> some View {
    let status = subtask.status ?? ""
    let done = status == "completed" || status == "finished"
    let actionable = !done && Self.actionableSubtaskStatuses.contains(status)
    return VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        VStack(alignment: .leading, spacing: 2) {
          Text(subtask.title ?? "Subtask")
            .font(.subheadline.weight(done ? .regular : .medium))
            .foregroundStyle(done ? Color.secondary : Color.primary)
          if let description = subtask.description,
             !description.trimmingCharacters(in: .whitespaces).isEmpty {
            Text(description)
              .font(.caption)
              .foregroundStyle(.secondary)
          }
        }
        Spacer(minLength: 8)
        TaskStatusBadge(status: status)
      }
      if actionable {
        Button {
          act { try await PartnerAPI.shared.completeTaskSubtask(
            taskId: taskID, subtaskId: subtask.id) }
        } label: {
          Label("Mark done", systemImage: "checkmark.circle")
            .font(.footnote)
        }
        .buttonStyle(.borderless)
        .disabled(acting)
      }
    }
    .padding(.vertical, 2)
  }

  private func commentRow(_ comment: TaskComment) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack {
        Text(authorLabel(comment))
          .font(.caption.weight(.semibold))
        Spacer()
        if let created = comment.created_at {
          Text(Self.date.string(from: created))
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      }
      Text(comment.comment ?? "")
        .font(.footnote)
    }
  }

  @ViewBuilder
  private func actionBar(_ task: PartnerTask) -> some View {
    VStack(spacing: 0) {
      Divider()
      Button {
        if canAccept(task) {
          act { _ = try await PartnerAPI.shared.acceptTask(taskId: taskID) }
        } else {
          finishCost = ""
          showFinish = true
        }
      } label: {
        Text(acting
             ? "Working…"
             : (canAccept(task) ? "Accept task" : "Finish task"))
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(.jytProminent)
      .controlSize(.large)
      .disabled(acting)
      .padding(16)
    }
    .background(.bar)
  }

  // MARK: - Helpers

  private func runSummary(_ run: TaskProductionRun) -> String {
    var parts = ["For: \(run.design_name ?? run.id)"]
    if let quantity = run.quantity { parts.append("\(quantity) pieces") }
    if let type = run.run_type {
      parts.append(type.replacingOccurrences(of: "_", with: " "))
    }
    return parts.joined(separator: " · ")
  }

  private func authorLabel(_ comment: TaskComment) -> String {
    switch comment.author_type {
    case "admin": return "JYT"
    case "partner": return "You"
    default: return comment.author_name ?? "Someone"
    }
  }

  private func canAccept(_ task: PartnerTask) -> Bool {
    ["pending", "assigned", "incoming"].contains(task.status ?? "")
  }

  private func canFinish(_ task: PartnerTask) -> Bool {
    ["accepted", "in_progress", "finished"].contains(task.status ?? "")
  }

  // MARK: - Data

  private func load() async {
    if task == nil { loading = true }
    do {
      let api = PartnerAPI.shared
      task = try await api.assignedTask(taskId: taskID)
      // The thread lives in metadata; the comments route is the read-model
      // the web reads too. Fall back to the embedded copy.
      if let remote = try? await api.taskComments(taskId: taskID).comments {
        comments = remote
      } else {
        comments = task?.metadataComments ?? []
      }
      errorText = nil
      if let own = currencyCode(task?.cost_currency) {
        costCurrency = own
      } else {
        costCurrency = await api.newAmountCurrency()
      }
    } catch {
      if task == nil { errorText = error.localizedDescription }
    }
    loading = false
  }

  private func act(_ block: @escaping () async throws -> Void) {
    guard !acting else { return }
    acting = true
    Task {
      do {
        try await block()
        await load()
      } catch {
        actionError = error.localizedDescription
      }
      acting = false
    }
  }

  private func finish() {
    let value = Double(finishCost.replacingOccurrences(of: ",", with: "."))
    let cost = (value ?? 0) > 0 ? value : nil
    finishCost = ""
    act { _ = try await PartnerAPI.shared.finishTask(taskId: taskID, actualCost: cost, currency: costCurrency) }
  }

  private func sendComment() {
    let text = newComment.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return }
    newComment = ""
    act { _ = try await PartnerAPI.shared.addTaskComment(taskId: taskID, comment: text) }
  }
}
