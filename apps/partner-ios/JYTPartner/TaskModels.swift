import Foundation

// The tasks assigned to this partner — the `/partners/assigned-tasks`
// surface the partner-ui's Tasks pages ride on. Subtasks are the same shape
// (a task row with a parent id). Mirrors the Android TaskModels.kt.
//
// The comment thread lives in `metadata.comments`; the comments route is the
// read-model the web reads too, so the detail screen prefers it and falls
// back to the embedded copy.

/// The trimmed production-run summary a task carries — enough for a
/// photographer to see which piece the shoot is for, without the maker.
struct TaskProductionRun: Codable, Identifiable, Hashable {
  let id: String
  var status: String?
  var run_type: String?
  var quantity: Int?
  var design_id: String?
  var design_name: String?
}

/// One message in a task's thread.
struct TaskComment: Codable, Identifiable, Hashable {
  let id: String
  var comment: String?
  var author_type: String?
  var author_name: String?
  var created_at: Date?
}

/// Free-form backend metadata — only the comment thread and the subtask
/// ordering are read. Decoding is lenient so an unexpected shape never
/// fails the whole task (the Android model does the same with runCatching).
struct TaskMetadata: Codable, Hashable {
  var comments: [TaskComment]?
  var order: LenientID?

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    comments = try? container.decodeIfPresent([TaskComment].self, forKey: .comments)
    order = try? container.decodeIfPresent(LenientID.self, forKey: .order)
  }
}

struct PartnerTask: Codable, Identifiable, Hashable {
  let id: String
  var title: String?
  var description: String?
  var priority: String?
  var status: String?
  var created_at: Date?
  var updated_at: Date?
  var completed_at: Date?
  var parent_task_id: String?
  var metadata: TaskMetadata?
  var subtasks: [PartnerTask]?
  var production_run: TaskProductionRun?
  /// What the task's cost is in, once someone said.
  var cost_currency: String?

  /// The embedded thread, used when the comments route isn't reachable.
  var metadataComments: [TaskComment] { metadata?.comments ?? [] }

  /// Subtasks in the order the team arranged them (`metadata.order`).
  var orderedSubtasks: [PartnerTask] {
    (subtasks ?? []).sorted { $0.subtaskOrder < $1.subtaskOrder }
  }

  private var subtaskOrder: Int {
    Int(metadata?.order?.value ?? "") ?? 0
  }
}

struct PartnerTaskListResponse: Codable {
  var tasks: [PartnerTask]?
  var count: Int?
}

struct PartnerTaskDetailResponse: Codable {
  let task: PartnerTask
}

/// accept / finish share this shape: the task as it stands + a message.
struct PartnerTaskActionResponse: Codable {
  var task: PartnerTask?
  var message: String?
}

struct TaskCommentsResponse: Codable {
  var comments: [TaskComment]?
  var count: Int?
}

struct AddTaskCommentBody: Codable {
  let comment: String
}

/// The finish route's optional cost — same fields the partner-ui's finish
/// drawer sends (actual_cost + its currency; cost_type stays null = total).
struct FinishTaskBody: Codable {
  var actual_cost: Double?
  var cost_type: String?
  var cost_currency: String?
}
