import SwiftUI

/// The tasks assigned to this partner — the individual persona's home, the
/// same `/partners/assigned-tasks` list the partner-ui shows: parent tasks
/// plus still-actionable subtasks, each with the run it is for. Mirrors the
/// Android TasksScreen.
struct TasksView: View {
  @State private var tasks: [PartnerTask] = []
  @State private var loading = true
  @State private var errorText: String?
  @State private var showDone = false

  /// completed/cancelled are hidden by default, like the partner-ui's
  /// EXCLUDED_TASK_STATUSES.
  private static let doneStatuses: Set<String> = ["completed", "cancelled"]

  private var visible: [PartnerTask] {
    showDone
      ? tasks
      : tasks.filter { !Self.doneStatuses.contains($0.status ?? "") }
  }

  var body: some View {
    NavigationStack {
      JYTList {
        if let errorText, tasks.isEmpty {
          Section {
            PartnerContentError(
              title: "Couldn't load tasks",
              message: errorText
            ) { Task { await load() } }
          }
        } else if visible.isEmpty && !loading {
          Section {
            PartnerContentEmpty(
              icon: "checklist",
              title: showDone ? "No tasks" : "Nothing to do",
              subtitle: "Work the JYT team assigns to you shows up here.")
          }
        } else {
          Section {
            ForEach(visible) { task in
              NavigationLink {
                TaskDetailView(taskID: task.id)
              } label: {
                TaskRow(task: task)
              }
            }
          }
        }
      }
      .listStyle(.insetGrouped)
      .jytListPage()
      .navigationTitle("Tasks")
      .toolbar {
        ToolbarItem(placement: .navigationBarTrailing) {
          Button(showDone ? "All" : "Active") { showDone.toggle() }
            .font(.subheadline.weight(.semibold))
        }
      }
      .overlay {
        if loading && tasks.isEmpty && errorText == nil {
          ProgressView().controlSize(.large)
        }
      }
      .refreshable { await load() }
      .task { await load() }
    }
  }

  private func load() async {
    if tasks.isEmpty { loading = true }
    do {
      tasks = try await PartnerAPI.shared.assignedTasks().tasks ?? []
      errorText = nil
    } catch {
      if tasks.isEmpty { errorText = error.localizedDescription }
    }
    loading = false
  }
}

private struct TaskRow: View {
  let task: PartnerTask

  private static let date: DateFormatter = {
    let f = DateFormatter()
    f.dateFormat = "MMM d, yyyy"
    return f
  }()

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(task.title ?? "Task")
          .font(.body.weight(.semibold))
          .lineLimit(1)
        Spacer(minLength: 8)
        if let status = task.status {
          TaskStatusBadge(status: status)
        }
      }
      if let description = task.description,
         !description.trimmingCharacters(in: .whitespaces).isEmpty {
        Text(description)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(2)
      }
      HStack(spacing: 20) {
        if let priority = task.priority {
          stat("Priority", value: priority)
        }
        if let design = task.production_run?.design_name {
          stat("For", value: design)
        }
        if let updated = task.updated_at {
          stat("Updated", value: Self.date.string(from: updated))
        }
      }
    }
    .padding(.vertical, 2)
  }

  private func stat(_ label: String, value: String) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(label)
        .font(.caption2)
        .foregroundStyle(.secondary)
      Text(value)
        .font(.caption.weight(.medium))
        .lineLimit(1)
    }
  }
}
