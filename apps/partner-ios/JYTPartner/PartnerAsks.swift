import Foundation

/// #3041 — "Waiting on you" (GET /partners/asks) and the bell
/// (GET /partners/notifications). The twin of Android's `PartnerAsks.kt`:
/// keep the two in step.

struct PartnerAsk: Decodable, Identifiable, Equatable {
  struct App: Decodable, Equatable {
    var screen: String = "web"
    var id: String?
  }

  let id: String
  let kind: String
  let title: String
  var line: String?
  var priority: String?
  var since: String?
  var due_at: String?
  var age_days: Int?
  var resource_type: String?
  var resource_id: String?
  var web_path: String?
  var app: App?
}

struct PartnerAsksResponse: Decodable {
  var asks: [PartnerAsk] = []
  var count: Int?
  /// Kinds the server could not read this time: the list may be short.
  var partial: [String]?
}

struct PartnerNotification: Decodable, Identifiable {
  let id: String
  var trigger_type: String?
  var resource_type: String?
  var resource_id: String?
  var created_at: String?
  var is_unread: Bool?
  /// Only the string values of `data` (title, description, url, ids).
  var data: [String: String] = [:]

  enum CodingKeys: String, CodingKey {
    case id, trigger_type, resource_type, resource_id, created_at, is_unread, data
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    trigger_type = try? c.decodeIfPresent(String.self, forKey: .trigger_type)
    resource_type = try? c.decodeIfPresent(String.self, forKey: .resource_type)
    resource_id = try? c.decodeIfPresent(String.self, forKey: .resource_id)
    created_at = try? c.decodeIfPresent(String.self, forKey: .created_at)
    is_unread = try? c.decodeIfPresent(Bool.self, forKey: .is_unread)
    if let raw = try? c.decodeIfPresent([String: LooseString].self, forKey: .data) {
      data = raw.compactMapValues(\.value)
    }
  }

  var title: String { nonBlank(data["title"]) ?? "Update" }
  var details: String? { nonBlank(data["description"]) }

  /// A routing key: the row's own columns first, then its `data`.
  func key(_ name: String) -> String? {
    switch name {
    case "resource_type": return nonBlank(resource_type) ?? nonBlank(data[name])
    case "resource_id": return nonBlank(resource_id) ?? nonBlank(data[name])
    default: return nonBlank(data[name])
    }
  }
}

/// A JSON value kept only when it is a string.
private struct LooseString: Decodable {
  let value: String?
  init(from decoder: Decoder) throws {
    value = try? decoder.singleValueContainer().decode(String.self)
  }
}

private func nonBlank(_ s: String?) -> String? {
  guard let s, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
  return s
}

struct PartnerNotificationListResponse: Decodable {
  var notifications: [PartnerNotification] = []
  var count: Int?
}

struct PartnerNotificationsUnread: Decodable {
  var unread_count: Int?
}

/// Where a tapped ask, bell row or push goes.
enum AppTarget: Hashable {
  case run(String)
  case task(String)
  case enquiry(String)
  case incomingDelivery(String)
  case inventoryOrder(String)
  /// The app has no screen for it: this partner-web path, in the browser.
  case web(String)
}

enum AskRouting {
  static let partnerWeb = "https://partner.jaalyantra.com"
  /// Home shows at most this many; the rest sit behind "See all".
  static let homeShown = 5

  /// The screen an ask opens: straight onto the thing to do.
  static func target(for ask: PartnerAsk) -> AppTarget {
    let path = ask.web_path ?? "/"
    guard let id = nonBlank(ask.app?.id) else { return .web(path) }
    switch ask.app?.screen {
    case "run": return .run(id)
    case "task": return .task(id)
    case "enquiry": return .enquiry(id)
    case "incoming_delivery": return .incomingDelivery(id)
    // inquiry, incoming_material, web, and any screen this build does not know.
    default: return .web(path)
    }
  }

  /// The screen a bell row or a push opens, from the keys the backend stamps
  /// (named ids first, then resource_type + resource_id, then its web url).
  /// nil = nothing to open.
  static func target(keys get: (String) -> String?) -> AppTarget? {
    func k(_ name: String) -> String? { nonBlank(get(name)) }
    if let id = k("incoming_delivery_id") { return .incomingDelivery(id) }
    if let id = k("inventory_order_id") { return .inventoryOrder(id) }
    if let id = k("production_run_id") { return .run(id) }
    if let rid = k("resource_id") {
      switch k("resource_type") {
      case "task": return .task(rid)
      case "quote_enquiry", "partner_quote_enquiry": return .enquiry(rid)
      case "design_inquiry":
        if let url = k("url"), url.hasPrefix("/") { return .web(url) }
        return .web("/inquiries/\(rid)")
      default: break
      }
    }
    // Only a portal path, never a stray absolute address.
    if let url = k("url"), url.hasPrefix("/") { return .web(url) }
    return nil
  }

  static func webURL(_ path: String) -> URL? {
    URL(string: partnerWeb + (path.hasPrefix("/") ? path : "/" + path))
  }

  /// The short time note on a row: Overdue / Due 3 Jan / Today / 4 days.
  static func whenLabel(_ ask: PartnerAsk, now: Date = Date(), timeZone: TimeZone = .current) -> String? {
    if let raw = ask.due_at, let due = parseDate(raw) {
      if due < now { return "Overdue" }
      let f = DateFormatter()
      f.locale = Locale(identifier: "en_GB")
      f.timeZone = timeZone
      f.dateFormat = "d MMM"
      return "Due " + f.string(from: due)
    }
    switch ask.age_days {
    case nil: return nil
    case 0: return "Today"
    case 1: return "1 day"
    case let d?: return "\(d) days"
    }
  }

  /// "3 things need you" — the line under the heading.
  static func countLine(_ n: Int) -> String? {
    n <= 0 ? nil : (n == 1 ? "1 thing needs you" : "\(n) things need you")
  }

  static func parseDate(_ raw: String) -> Date? {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let d = f.date(from: raw) { return d }
    f.formatOptions = [.withInternetDateTime]
    return f.date(from: raw)
  }

  /// "now", "3h", "2d", or the date.
  static func shortAgo(_ raw: String?, now: Date = Date()) -> String {
    guard let raw, let t = parseDate(raw) else { return "" }
    let mins = Int(now.timeIntervalSince(t) / 60)
    switch mins {
    case ..<1: return "now"
    case ..<60: return "\(mins)m"
    case ..<(60 * 24): return "\(mins / 60)h"
    case ..<(60 * 24 * 7): return "\(mins / (60 * 24))d"
    default:
      let f = DateFormatter()
      f.locale = Locale(identifier: "en_GB")
      f.dateFormat = "d MMM"
      return f.string(from: t)
    }
  }
}
