import SwiftUI

/// #3041 — "Waiting on you" on Home: the few things this partner has to do.
/// At most five rows; a tap opens the thing itself. Plain words, no badges.
/// Hidden until it has loaded once: Home never fails over it.
struct AsksSection: View {
  let result: PartnerAsksResponse?
  let open: (AppTarget) -> Void
  let seeAll: () -> Void

  var body: some View {
    if let result {
      Section {
        if result.asks.isEmpty {
          Text("Nothing is waiting on you. New jobs, payments and deliveries will show up here.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        } else {
          ForEach(result.asks.prefix(AskRouting.homeShown)) { ask in
            AskRow(ask: ask) { open(AskRouting.target(for: ask)) }
          }
        }
        if !(result.partial ?? []).isEmpty {
          Text("Some items could not be loaded just now. Pull down to try again.")
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      } header: {
        HStack {
          VStack(alignment: .leading, spacing: 2) {
            Text("Waiting on you").jytSectionHeading()
            if let line = AskRouting.countLine(result.asks.count) {
              Text(line).textCase(nil).font(.caption)
            }
          }
          Spacer()
          if result.asks.count > AskRouting.homeShown {
            Button("See all", action: seeAll)
              .font(.footnote.weight(.semibold))
              .textCase(nil)
          }
        }
      }
    }
  }
}

struct AskRow: View {
  let ask: PartnerAsk
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 12) {
        VStack(alignment: .leading, spacing: 2) {
          Text(ask.title).font(.subheadline.weight(.medium)).foregroundStyle(.primary)
          if let line = ask.line, !line.isEmpty {
            Text(line).font(.caption).foregroundStyle(.secondary).lineLimit(2)
          }
        }
        Spacer()
        if let when = AskRouting.whenLabel(ask) {
          Text(when).font(.caption).foregroundStyle(.secondary)
        }
        Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }
}

/// Every ask, for "See all".
struct AsksListView: View {
  let open: (AppTarget) -> Void
  @State private var result: PartnerAsksResponse?
  @State private var errorText: String?

  var body: some View {
    JYTList {
      if let result {
        if result.asks.isEmpty {
          EmptyListNote(
            title: "Nothing is waiting on you",
            message: "New jobs, payments and deliveries will show up here.")
        } else {
          ForEach(result.asks) { ask in
            AskRow(ask: ask) { open(AskRouting.target(for: ask)) }
          }
        }
      } else if let errorText {
        Text(errorText).foregroundStyle(.secondary)
      } else {
        HStack { Spacer(); ProgressView(); Spacer() }
      }
    }
    .jytListPage()
    .navigationTitle("Waiting on you")
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load() }
    .task { await load() }
  }

  private func load() async {
    do {
      result = try await PartnerAPI.shared.asks()
      errorText = nil
    } catch {
      if result == nil { errorText = "Couldn't load what is waiting on you. Pull down to try again." }
    }
  }
}

/// The bell on Home, with a dot while anything is unread.
struct NotificationsBell: View {
  let refreshKey: Int
  let action: () -> Void
  @State private var unread = 0

  var body: some View {
    Button(action: action) {
      Image(systemName: unread > 0 ? "bell.badge" : "bell")
    }
    .accessibilityLabel(unread > 0 ? "Notifications, \(unread) new" : "Notifications")
    .task(id: refreshKey) {
      if let n = try? await PartnerAPI.shared.unreadNotifications().unread_count { unread = n }
    }
  }
}

/// The bell: what JYT and the platform told this partner. Opening it marks
/// everything read (one last-seen time per partner, like partner web); the
/// rows that were new keep their dot for this visit.
struct NotificationsView: View {
  let open: (AppTarget) -> Void
  @State private var rows: [PartnerNotification]?
  @State private var errorText: String?

  var body: some View {
    JYTList {
      if let rows {
        if rows.isEmpty {
          EmptyListNote(
            title: "No notifications yet",
            message: "New jobs, payments and messages from JYT show up here.")
        } else {
          ForEach(rows) { n in
            let target = AskRouting.target(keys: n.key)
            Button { if let target { open(target) } } label: {
              HStack(alignment: .top, spacing: 10) {
                Circle()
                  .fill(n.is_unread == true ? JYTColor.link : Color.clear)
                  .frame(width: 8, height: 8)
                  .padding(.top, 6)
                VStack(alignment: .leading, spacing: 2) {
                  Text(n.title)
                    .font(.subheadline.weight(n.is_unread == true ? .semibold : .regular))
                    .foregroundStyle(.primary)
                  if let details = n.details {
                    Text(details).font(.caption).foregroundStyle(.secondary).lineLimit(3)
                  }
                }
                Spacer()
                Text(AskRouting.shortAgo(n.created_at)).font(.caption).foregroundStyle(.secondary)
              }
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(target == nil)
          }
        }
      } else if let errorText {
        Text(errorText).foregroundStyle(.secondary)
      } else {
        HStack { Spacer(); ProgressView(); Spacer() }
      }
    }
    .jytListPage()
    .navigationTitle("Notifications")
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load() }
    .task { await load() }
  }

  private func load() async {
    do {
      rows = try await PartnerAPI.shared.notifications().notifications
      errorText = nil
      // Still unread next time if this fails; nothing else depends on it.
      try? await PartnerAPI.shared.markNotificationsRead()
    } catch {
      if rows == nil { errorText = "Couldn't load your notifications. Pull down to try again." }
    }
  }
}

/// The app's own screen for a target. `.web` never gets here: it opens the
/// browser instead (`openTarget`).
struct AppTargetView: View {
  let target: AppTarget

  var body: some View {
    switch target {
    case .run(let id): RunDetailView(runID: id)
    case .task(let id): TaskDetailView(taskID: id)
    case .enquiry(let id): EnquiryDetailView(enquiryID: id, title: "Buying request")
    case .incomingDelivery(let id): IncomingDeliveryDetailView(deliveryID: id)
    case .inventoryOrder(let id): InventoryOrderDetailView(orderID: id)
    case .web(let path):
      // Unreachable in practice; a link rather than a blank screen.
      if let url = AskRouting.webURL(path) { Link("Open on the website", destination: url) }
    }
  }
}

/// A quiet empty state inside a List (iOS 16 has no ContentUnavailableView).
private struct EmptyListNote: View {
  let title: String
  let message: String

  var body: some View {
    VStack(spacing: 4) {
      Text(title).font(.subheadline.weight(.medium))
      Text(message).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, 24)
    .listRowBackground(Color.clear)
  }
}
