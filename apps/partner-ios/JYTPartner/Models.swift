import Foundation

// The partner API contract for design orders, mirrored from the backend
// (`GET /partners/orders?kind=design` — apps/backend/src/api/partners/orders/
// + workflows/orders/list-partner-orders.ts) and the partner-ui types
// (`apps/partner-ui/src/lib/work-status.ts`, `.../design-cell.tsx`).

/// One design of a work-order, as summarised by the partner orders list.
struct OrderDesignSummary: Codable, Identifiable, Hashable {
  let id: String
  var name: String?
  var thumbnail: String?
}

/// §5 work-progress vocabulary, unified on the `unified_order_status`
/// sidecar column. Same labels as the web UI.
enum WorkStatus: String, Codable {
  case assigned
  case accepted
  case inProgress = "in_progress"
  case partial
  case finished
  case completed
  case declined
  case cancelled

  var label: String {
    switch self {
    case .assigned: return "Assigned"
    case .accepted: return "Accepted"
    case .inProgress: return "In Progress"
    case .partial: return "Partial"
    case .finished: return "Finished"
    case .completed: return "Completed"
    case .declined: return "Declined"
    case .cancelled: return "Cancelled"
    }
  }
}

/// A row of the partner orders list (design kind). The LIST route enriches
/// rows with `designs` + `currency_code`; the DETAIL read (Medusa's admin
/// order shape) carries neither — it instead attaches `production_runs`
/// refs. Both decode into this one model; every field the two shapes
/// disagree on is optional.
struct PartnerOrder: Codable, Identifiable, Hashable {
  let id: String
  let display_id: Int
  var status: String
  var payment_status: String?
  var fulfillment_status: String?
  var email: String?
  var total: Double
  /// Present on LIST rows, absent on the detail read.
  var currency_code: String?
  var created_at: Date
  /// Design summary attached server-side to design-kind LIST rows.
  var designs: [OrderDesignSummary]?
  /// Line items (present on the order detail read).
  var items: [PartnerOrderItem]?
  /// Run refs attached by the detail read (`[{id}]`) — the matching
  /// production runs, fetched one by one for the runs section.
  var production_runs: [ProductionRunRef]?
  /// Work status (assigned → … → completed) off the sidecar column.
  var unified_order_status: UnifiedOrderStatus?
  /// How the order was built — "collated" = a bundle of designs (#2500).
  var unified_order_kind: UnifiedOrderKind?
  /// Read only for the pre-sidecar collated flag (see `isCollated`).
  var metadata: OrderMetadata?
  /// "retail" | "design" | "inventory", stamped by the list route so the
  /// one Orders list can label and filter rows. Absent on the detail read.
  var order_kind: String?
  /// An inventory work order's inventory order (`[{id}]`); opens its screen.
  var inventory_orders: [ProductionRunRef]?
  /// Sales orders: who bought, and where it goes. On both list and detail.
  var customer: OrderCustomer?
  var shipping_address: OrderAddress?
  /// Detail read only (Medusa's admin order shape).
  var subtotal: Double?
  var tax_total: Double?
  var shipping_total: Double?
  var discount_total: Double?

  var workStatus: WorkStatus? {
    unified_order_status?.partner_status.flatMap(WorkStatus.init(rawValue:))
  }
}

struct OrderCustomer: Codable, Hashable {
  var first_name: String?
  var last_name: String?
  var email: String?
  var phone: String?
  var company_name: String?

  var displayName: String? {
    let name = [first_name, last_name].compactMap { $0 }.joined(separator: " ")
      .trimmingCharacters(in: .whitespaces)
    return name.isEmpty ? nil : name
  }
}

struct OrderAddress: Codable, Hashable {
  var first_name: String?
  var last_name: String?
  var company: String?
  var address_1: String?
  var address_2: String?
  var city: String?
  var province: String?
  var postal_code: String?
  var country_code: String?
  var phone: String?

  var name: String? {
    let n = [first_name, last_name].compactMap { $0 }.joined(separator: " ")
      .trimmingCharacters(in: .whitespaces)
    return n.isEmpty ? nil : n
  }

  /// "Dharamshala, HP" — the short place a list row shows.
  var place: String? {
    let parts = [city, province].compactMap { $0?.trimmingCharacters(in: .whitespaces) }
      .filter { !$0.isEmpty }
    return parts.isEmpty ? nil : parts.joined(separator: ", ")
  }

  /// Every line, for the detail screen.
  var lines: [String] {
    let cityLine = [city, province, postal_code].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
    return [company, address_1, address_2, cityLine, country_code?.uppercased()]
      .compactMap { $0 }
      .filter { !$0.isEmpty }
  }
}

/// Which kind of order a row is, for the one Orders list. Falls back to the
/// row's own shape when an older server sends no `order_kind`.
enum OrderKind: String, CaseIterable, Identifiable {
  case retail, design, inventory
  var id: String { rawValue }

  var label: String {
    switch self {
    case .retail: return "Sale"
    case .design: return "Design"
    case .inventory: return "Inventory"
    }
  }

  var filterLabel: String {
    switch self {
    case .retail: return "Sales"
    case .design: return "Design orders"
    case .inventory: return "Inventory orders"
    }
  }

  var icon: String {
    switch self {
    case .retail: return "bag"
    case .design: return "tshirt"
    case .inventory: return "shippingbox"
    }
  }

  static func of(_ order: PartnerOrder) -> OrderKind {
    if let raw = order.order_kind, let kind = OrderKind(rawValue: raw) { return kind }
    if !(order.inventory_orders ?? []).isEmpty { return .inventory }
    if order.unified_order_status != nil || !(order.designs ?? []).isEmpty { return .design }
    return .retail
  }
}

/// A sales order's money and delivery state, in words a seller uses.
enum SalesOrderStatus {
  static func payment(_ status: String?) -> (String, PartnerBadgeTone) {
    switch status {
    case "captured", "completed": return ("Paid", .done)
    case "partially_captured": return ("Part paid", .active)
    case "authorized", "partially_authorized": return ("Authorised", .active)
    case "refunded": return ("Refunded", .muted)
    case "partially_refunded": return ("Part refunded", .muted)
    case "canceled": return ("Cancelled", .muted)
    case "requires_action": return ("Needs action", .action)
    default: return ("Not paid", .action)
    }
  }

  static func fulfillment(_ status: String?) -> (String, PartnerBadgeTone) {
    switch status {
    case "delivered": return ("Delivered", .done)
    case "partially_delivered": return ("Part delivered", .active)
    case "shipped": return ("Shipped", .active)
    case "partially_shipped": return ("Part shipped", .active)
    case "fulfilled": return ("Packed", .active)
    case "partially_fulfilled": return ("Part packed", .active)
    case "canceled": return ("Cancelled", .muted)
    default: return ("To ship", .action)
    }
  }
}

struct ProductionRunRef: Codable, Identifiable, Hashable {
  let id: String
}

struct UnifiedOrderStatus: Codable, Hashable {
  var partner_status: String?
}

struct PartnerOrderItem: Codable, Hashable, Identifiable {
  let id: String
  var title: String?
  var subtitle: String?
  var thumbnail: String?
  var quantity: Int
  var total: Double
  /// On a bundle's lines: the design and run the line belongs to.
  var metadata: OrderLineMetadata?
}

struct PartnerOrderListResponse: Codable {
  let orders: [PartnerOrder]
  let count: Int
  let offset: Int
  let limit: Int
}

/// `GET /partners/me` — `{admin, partner_id, workspace_type}` per the
/// backend route (apps/backend/src/api/partners/me/route.ts). The admin is
/// the signed-in user; the partner record itself is addressed by id.
struct PartnerMe: Codable {
  struct Admin: Codable {
    let id: String
    var email: String
    var first_name: String?
    var last_name: String?
    var role: String?
  }
  var admin: Admin?
  var partner_id: String?
  /// The partner's persona ("seller" | "manufacturer" | "individual" |
  /// "designer") — drives which tabs the app shows, the same field the
  /// partner-ui's resolveWorkspaceType routes on.
  var workspace_type: String?

  /// An individual (model, freelancer…) sees tasks and shared folders
  /// instead of the commerce tabs.
  var isIndividualPersona: Bool { workspace_type == "individual" }

  /// "E2E Partner" from first/last name, falling back to the email.
  var displayName: String {
    let first = admin?.first_name ?? ""
    let last = admin?.last_name ?? ""
    let joined = "\(first) \(last)"
      .trimmingCharacters(in: .whitespaces)
    return joined.isEmpty ? (admin?.email ?? "Partner") : joined
  }
}

enum PartnerError: LocalizedError {
  case invalidResponse
  case decoding(String)
  case http(status: Int, message: String)
  /// The email login refused the credentials. Only the login call maps a
  /// 401 to this — on a data screen a 401 means the session, not a password.
  case invalidCredentials
  /// The token was refused and could not be refreshed; AuthStore signs out.
  case sessionExpired

  static let sessionExpiredMessage = "Your session expired, please sign in again."

  var errorDescription: String? {
    switch self {
    case .invalidResponse:
      return "The server sent an unexpected response."
    case .decoding(let detail):
      return "The server sent an unexpected response (\(detail))."
    case .invalidCredentials:
      return "Invalid email or password."
    case .sessionExpired:
      return Self.sessionExpiredMessage
    case .http(let status, let message):
      return message.isEmpty ? "Request failed (HTTP \(status))." : message
    }
  }

  /// A 401 — the server refused who we are (not a validation error).
  var isUnauthorized: Bool {
    switch self {
    case .sessionExpired: return true
    case .http(let status, _): return status == 401
    default: return false
    }
  }
}

/// Currency formatting in the order's own currency — Medusa v2 stores
/// prices in major units, so the raw value formats directly.
extension NumberFormatter {
  func string(_ amount: Double, code: String) -> String {
    currencyCode = code.uppercased()
    return string(from: NSNumber(value: amount)) ?? "N/A"
  }
}
