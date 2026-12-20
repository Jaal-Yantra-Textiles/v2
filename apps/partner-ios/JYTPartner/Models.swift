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
  // #2948 — the one Orders list also holds rows that are not work orders.
  /// A design the partner made that is not on any order yet.
  case notOrdered = "not_ordered"
  /// Incoming delivery (goods JYT sends to the partner's warehouse).
  case onTheWay = "on_the_way"
  case received
  /// Ship for sellers (a drop-ship order for another seller).
  case new
  case labelBooked = "label_booked"
  case shipped
  case delivered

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
    case .notOrdered: return "Not ordered yet"
    case .onTheWay: return "On the way"
    case .received: return "Received"
    case .new: return "New"
    case .labelBooked: return "Label booked"
    case .shipped: return "Shipped"
    case .delivered: return "Delivered"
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
  /// #2948 — nil on the rows that are not numbered orders (a design not
  /// ordered yet, an incoming delivery, a drop-ship order).
  let display_id: Int?
  var status: String?
  var payment_status: String?
  var fulfillment_status: String?
  var email: String?
  /// nil on the rows that carry no money (see `display_id`).
  var total: Double?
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
  /// #2948 — the partner-web path the row opens, and its one-line title
  /// ("For <seller> · 3 pieces"), on the rows that are not orders.
  var link: String?
  var title: String?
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
/// #2948 — the Type filter on the one Orders list. The raw value is the
/// `?kind=` the list route takes.
enum OrderKind: String, CaseIterable, Identifiable {
  case retail, design, inventory
  case shipForSellers = "ship_for_sellers"
  case incoming
  var id: String { rawValue }

  var label: String {
    switch self {
    case .retail: return "Retail"
    case .design: return "Design"
    case .inventory: return "Inventory"
    case .shipForSellers: return "Ship for seller"
    case .incoming: return "Incoming"
    }
  }

  var filterLabel: String {
    switch self {
    case .retail: return "Retail"
    case .design: return "Design"
    case .inventory: return "Inventory"
    case .shipForSellers: return "Ship for sellers"
    case .incoming: return "Incoming deliveries"
    }
  }

  var icon: String {
    switch self {
    case .retail: return "bag"
    case .design: return "tshirt"
    case .inventory: return "shippingbox"
    case .shipForSellers: return "box.truck"
    case .incoming: return "arrow.down.to.line"
    }
  }

  static func of(_ order: PartnerOrder) -> OrderKind {
    // The rows that are not orders carry their own kind (#2948).
    switch order.order_kind {
    case "dropship": return .shipForSellers
    case "incoming": return .incoming
    case "design_draft": return .design
    default: break
    }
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

// MARK: - Partner role (#2942)

/// What this partner does, read by the server from its records
/// (GET /partners/role-signals). A partner can be several things at once.
struct PartnerRoleSignals: Decodable, Equatable {
  var producer: Bool = false
  var maker: Bool = false
  var sells_direct: Bool = false
  var dropship_listed: Bool = false
  var has_design_work: Bool = false

  init(producer: Bool = false, maker: Bool = false, sells_direct: Bool = false,
       dropship_listed: Bool = false, has_design_work: Bool = false) {
    self.producer = producer
    self.maker = maker
    self.sells_direct = sells_direct
    self.dropship_listed = dropship_listed
    self.has_design_work = has_design_work
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    producer = try c.decodeIfPresent(Bool.self, forKey: .producer) ?? false
    maker = try c.decodeIfPresent(Bool.self, forKey: .maker) ?? false
    sells_direct = try c.decodeIfPresent(Bool.self, forKey: .sells_direct) ?? false
    dropship_listed = try c.decodeIfPresent(Bool.self, forKey: .dropship_listed) ?? false
    has_design_work = try c.decodeIfPresent(Bool.self, forKey: .has_design_work) ?? false
  }

  private enum CodingKeys: String, CodingKey {
    case producer, maker, sells_direct, dropship_listed, has_design_work
  }
}

struct PartnerRoleSignalsResponse: Decodable {
  let signals: PartnerRoleSignals
}

/// partner-ui's Orders tabs, in its order.
enum PartnerOrdersTab: String, CaseIterable {
  case all, design, inventory, shipForSellers, quotes, buyingRequests
}

enum CreateOrderChoice: String, CaseIterable {
  case inventory, quote, draft, design
}

/// #2942 — the ONE rule set for the Orders area, a port of partner-ui's
/// `src/lib/partner-role.ts` (keep the two in step; Android has the same in
/// PartnerRoleRules). Nil signals (still loading, or the call failed) show
/// everything. "Show all" reveals the rest; the thing the partner is on
/// always stays.
///
///   Orders tab        shown to
///   All, Inventory    everyone
///   Design            producer or maker (or has design work)
///   Ship for sellers  drop-ship maker
///   Quotes            maker or own store
///   Buying requests   producer or maker
///
///   Create order →    shown to
///   Inventory order   producer or own store
///   Quote             maker or own store
///   Draft order       own store
///   New design        whoever sees the Design tab
enum PartnerRole {
  /// Where the "Show all" switch is remembered.
  static let showAllKey = "jyt_orders_show_all"

  /// Has done nothing yet (not producer, maker, own store, or design work):
  /// sees everything, since starting a design or buying material is how a
  /// partner gets a role. dropship_listed is a default flag, not activity.
  static func isNewPartner(_ s: PartnerRoleSignals) -> Bool {
    !s.producer && !s.maker && !s.sells_direct && !s.has_design_work
  }

  static func ordersTabFits(_ tab: PartnerOrdersTab, _ s: PartnerRoleSignals?) -> Bool {
    guard let s, !isNewPartner(s) else { return true }
    switch tab {
    case .all, .inventory: return true
    case .design: return s.producer || s.maker || s.has_design_work
    case .shipForSellers: return s.dropship_listed
    case .quotes: return s.maker || s.sells_direct
    case .buyingRequests: return s.producer || s.maker
    }
  }

  static func createChoiceFits(_ choice: CreateOrderChoice, _ s: PartnerRoleSignals?) -> Bool {
    guard let s, !isNewPartner(s) else { return true }
    switch choice {
    case .inventory: return s.producer || s.sells_direct
    case .quote: return s.maker || s.sells_direct
    case .draft: return s.sells_direct
    case .design: return ordersTabFits(.design, s)
    }
  }

  static func visibleOrdersTabs(_ s: PartnerRoleSignals?, showAll: Bool = false,
                                current: PartnerOrdersTab? = nil) -> [PartnerOrdersTab] {
    PartnerOrdersTab.allCases.filter { showAll || $0 == current || ordersTabFits($0, s) }
  }

  static func visibleCreateChoices(_ s: PartnerRoleSignals?, showAll: Bool = false) -> [CreateOrderChoice] {
    CreateOrderChoice.allCases.filter { showAll || createChoiceFits($0, s) }
  }

  /// True when "Show all" would reveal a tab or a create choice.
  static func hasHiddenOrdersTabs(_ s: PartnerRoleSignals?) -> Bool {
    PartnerOrdersTab.allCases.contains { !ordersTabFits($0, s) }
      || CreateOrderChoice.allCases.contains { !createChoiceFits($0, s) }
  }

  // The app filters one list by kind instead of partner web's tabs. Design
  // and Inventory are the web tabs of the same name. Sales (store and
  // drop-ship orders) have no web tab of their own; they fit a partner with
  // its own store or one listed to ship for other sellers.
  static func orderKindFits(_ kind: OrderKind, _ s: PartnerRoleSignals?) -> Bool {
    guard let s, !isNewPartner(s) else { return true }
    switch kind {
    // Founder 2026-12-20: Retail is shown to every partner.
    case .retail: return true
    case .design: return ordersTabFits(.design, s)
    case .inventory: return ordersTabFits(.inventory, s)
    case .shipForSellers: return ordersTabFits(.shipForSellers, s)
    // Goods JYT sends to the partner's warehouse for production: everyone.
    case .incoming: return true
    }
  }

  static func visibleOrderKinds(_ s: PartnerRoleSignals?, showAll: Bool = false,
                                current: OrderKind? = nil) -> [OrderKind] {
    OrderKind.allCases.filter { showAll || $0 == current || orderKindFits($0, s) }
  }

  /// "Show all" is worth offering: a tab, a create choice or a kind is hidden.
  static func canReveal(_ s: PartnerRoleSignals?) -> Bool {
    hasHiddenOrdersTabs(s) || OrderKind.allCases.contains { !orderKindFits($0, s) }
  }
}
