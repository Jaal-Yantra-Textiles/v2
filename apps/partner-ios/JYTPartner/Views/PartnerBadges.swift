import SwiftUI

/// Shared badge tones for the individual-persona surfaces (tasks, folders,
/// payments) — the SwiftUI counterpart of the Android `BadgeTone`. The
/// colors follow the existing RunStatusBadge / DesignPartnerStatusBadge
/// vocabulary: waiting on you is indigo, under way warm, done green,
/// stopped neutral.
enum PartnerBadgeTone {
  case action
  case active
  case done
  case muted

  var tint: Color {
    switch self {
    case .action: return .indigo
    case .active: return .orange
    case .done: return .green
    case .muted: return .gray
    }
  }
}

struct PartnerBadge: View {
  let label: String
  let tone: PartnerBadgeTone

  var body: some View {
    Text(label)
      .font(.caption2.weight(.semibold))
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(tone.tint.opacity(0.15), in: Capsule())
      .foregroundStyle(tone.tint)
  }
}

/// A task's status: waiting on you (pending / assigned / incoming), under
/// way (accepted / in progress / finished), done, stopped.
struct TaskStatusBadge: View {
  let status: String

  private var tone: PartnerBadgeTone {
    switch status {
    case "pending", "assigned", "incoming": return .action
    case "accepted", "in_progress", "finished": return .active
    case "completed": return .done
    default: return .muted
    }
  }

  var body: some View {
    PartnerBadge(label: TaskStatus.label(status), tone: tone)
  }
}

enum TaskStatus {
  /// "in_progress" → "In progress" — the same label shape the other badges use.
  static func label(_ status: String) -> String {
    let spaced = status.replacingOccurrences(of: "_", with: " ")
    guard let first = spaced.first else { return spaced }
    return first.uppercased() + String(spaced.dropFirst())
  }
}

/// Draft waits on the partner; Pending / Under review are with us.
struct PaymentStatusBadge: View {
  let status: String

  private var tone: PartnerBadgeTone {
    switch status {
    case "Draft": return .action
    case "Approved", "Paid", "Completed": return .done
    case "Rejected", "Failed", "Cancelled": return .muted
    default: return .active
    }
  }

  var body: some View {
    PartnerBadge(
      label: status.replacingOccurrences(of: "_", with: " "),
      tone: tone)
  }
}

/// The empty-state block shared by the new screens, styled like
/// ContentEmptyView on the order/design lists.
struct PartnerContentEmpty: View {
  let icon: String
  let title: String
  let subtitle: String

  var body: some View {
    VStack(spacing: 10) {
      Image(systemName: icon)
        .font(.largeTitle)
        .foregroundStyle(.tertiary)
      Text(title).font(.headline)
      Text(subtitle)
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, 32)
  }
}

/// The failure block shared by the new screens, with a retry action.
struct PartnerContentError: View {
  let title: String
  let message: String
  let retry: () -> Void

  var body: some View {
    VStack(spacing: 10) {
      Image(systemName: "exclamationmark.triangle")
        .font(.largeTitle)
        .foregroundStyle(.red)
      Text(title).font(.headline)
      Text(message)
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
      Button("Retry", action: retry)
        .buttonStyle(.bordered)
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, 32)
  }
}
