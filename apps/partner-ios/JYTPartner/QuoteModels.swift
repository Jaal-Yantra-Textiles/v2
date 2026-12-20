import Foundation

// MARK: - Quotes (#1389, apps #2948)
//
// The iOS twin of partner-ui's hooks/api/partner-quotes.tsx: the B2B quotes
// this partner sent (Orders › Quotes & requests › Quotes).
//
// 🔴 Shipped apps decode every list row. Every field here is optional and
// decoded with `try?`, so one odd row (no buyer, no total, a date in a shape
// we don't know) shows dashes instead of failing the whole list.
// Amounts decode through FlexibleDouble: a big-number column can arrive as a
// JSON number or a string.

/// Decode a key without ever throwing: missing, null or the wrong shape → nil.
private extension KeyedDecodingContainer {
  func soft<T: Decodable>(_ type: T.Type, _ key: Key) -> T? {
    (try? decodeIfPresent(type, forKey: key)) ?? nil
  }
}

struct PartnerQuoteLine: Decodable, Hashable, Identifiable {
  let id: String
  var variant_id: String?
  var product_id: String?
  var quantity: Double?
  var position: Double?
  var quoted_unit_amount: FlexibleDouble?
  var quoted_subtotal: FlexibleDouble?
  var note: String?

  enum CodingKeys: String, CodingKey {
    case id, variant_id, product_id, quantity, position, quoted_unit_amount, quoted_subtotal, note
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    variant_id = c.soft(String.self, .variant_id)
    product_id = c.soft(String.self, .product_id)
    quantity = c.soft(FlexibleDouble.self, .quantity)?.value
    position = c.soft(FlexibleDouble.self, .position)?.value
    quoted_unit_amount = c.soft(FlexibleDouble.self, .quoted_unit_amount)
    quoted_subtotal = c.soft(FlexibleDouble.self, .quoted_subtotal)
    note = c.soft(String.self, .note)
    id = c.soft(String.self, .id) ?? UUID().uuidString
  }
}

/// What the buyer still owes on an accepted quote (#1439 S11).
struct PartnerQuotePaymentSchedule: Decodable, Hashable {
  var currency_code: String?
  var total_due: FlexibleDouble?
  var deposit_pct: FlexibleDouble?
  var deposit_amount: FlexibleDouble?
  /// pending | paid | failed | waived
  var deposit_status: String?
  var balance_amount: FlexibleDouble?
  /// not_due | due | paid | failed | waived
  var balance_status: String?
  /// payu | stripe | manual
  var rail: String?

  enum CodingKeys: String, CodingKey {
    case currency_code, total_due, deposit_pct, deposit_amount, deposit_status
    case balance_amount, balance_status, rail
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    currency_code = c.soft(String.self, .currency_code)
    total_due = c.soft(FlexibleDouble.self, .total_due)
    deposit_pct = c.soft(FlexibleDouble.self, .deposit_pct)
    deposit_amount = c.soft(FlexibleDouble.self, .deposit_amount)
    deposit_status = c.soft(String.self, .deposit_status)
    balance_amount = c.soft(FlexibleDouble.self, .balance_amount)
    balance_status = c.soft(String.self, .balance_status)
    rail = c.soft(String.self, .rail)
  }

  var railLabel: String {
    switch rail {
    case "payu": return "PayU"
    case "stripe": return "Stripe"
    case "manual": return "Off-platform"
    case let r?: return r
    case nil: return "—"
    }
  }
}

struct PartnerQuoteEvent: Decodable, Hashable, Identifiable {
  let id: String
  var type: String?
  /// partner | admin | buyer | system
  var actor_type: String?
  var message: String?
  var created_at: Date?

  enum CodingKeys: String, CodingKey { case id, type, actor_type, message, created_at }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = c.soft(String.self, .id) ?? UUID().uuidString
    type = c.soft(String.self, .type)
    actor_type = c.soft(String.self, .actor_type)
    message = c.soft(String.self, .message)
    created_at = c.soft(Date.self, .created_at)
  }

  /// Web's ACTOR_LABEL: an admin-minted quote must never look like yours.
  var actorLabel: String {
    switch actor_type {
    case "partner": return "You"
    case "admin": return "Admin"
    case "buyer": return "Buyer"
    case "system": return "System"
    case let a?: return a.capitalized
    case nil: return "—"
    }
  }
}

struct PartnerQuote: Decodable, Hashable, Identifiable {
  let id: String
  var status: String?
  var status_effective: String?
  var recipient_name: String?
  var recipient_company: String?
  var email_sent_to: String?
  var partner_note: String?
  var currency_code: String?
  var destination_country_code: String?
  var destination_postal_code: String?
  var destination_city: String?
  var quoted_subtotal: FlexibleDouble?
  var quoted_freight: FlexibleDouble?
  /// estimated | manual
  var quoted_freight_source: String?
  var quoted_freight_basis: String?
  var quoted_landed_total: FlexibleDouble?
  var quoted_tax_total: FlexibleDouble?
  var quoted_tax_inclusive: Bool?
  var quoted_tax_status: String?
  var quoted_tax_reason: String?
  /// Null = no terms named (platform default applies) — NOT the same as 0.
  var deposit_pct: FlexibleDouble?
  var accepted_at: Date?
  var accepted_cart_id: String?
  var expires_at: Date?
  var view_count: Double?
  var last_viewed_at: Date?
  var created_at: Date?
  var lines: [PartnerQuoteLine]?
  /// Detail read only.
  var events: [PartnerQuoteEvent]?
  /// Detail read only, and only once accepted.
  var payment_schedule: PartnerQuotePaymentSchedule?

  enum CodingKeys: String, CodingKey {
    case id, status, status_effective, recipient_name, recipient_company, email_sent_to
    case partner_note, currency_code, destination_country_code, destination_postal_code
    case destination_city, quoted_subtotal, quoted_freight, quoted_freight_source
    case quoted_freight_basis, quoted_landed_total, quoted_tax_total, quoted_tax_inclusive
    case quoted_tax_status, quoted_tax_reason, deposit_pct, accepted_at, accepted_cart_id
    case expires_at, view_count, last_viewed_at, created_at, lines, events, payment_schedule
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = c.soft(String.self, .id) ?? UUID().uuidString
    status = c.soft(String.self, .status)
    status_effective = c.soft(String.self, .status_effective)
    recipient_name = c.soft(String.self, .recipient_name)
    recipient_company = c.soft(String.self, .recipient_company)
    email_sent_to = c.soft(String.self, .email_sent_to)
    partner_note = c.soft(String.self, .partner_note)
    currency_code = c.soft(String.self, .currency_code)
    destination_country_code = c.soft(String.self, .destination_country_code)
    destination_postal_code = c.soft(String.self, .destination_postal_code)
    destination_city = c.soft(String.self, .destination_city)
    quoted_subtotal = c.soft(FlexibleDouble.self, .quoted_subtotal)
    quoted_freight = c.soft(FlexibleDouble.self, .quoted_freight)
    quoted_freight_source = c.soft(String.self, .quoted_freight_source)
    quoted_freight_basis = c.soft(String.self, .quoted_freight_basis)
    quoted_landed_total = c.soft(FlexibleDouble.self, .quoted_landed_total)
    quoted_tax_total = c.soft(FlexibleDouble.self, .quoted_tax_total)
    quoted_tax_inclusive = c.soft(Bool.self, .quoted_tax_inclusive)
    quoted_tax_status = c.soft(String.self, .quoted_tax_status)
    quoted_tax_reason = c.soft(String.self, .quoted_tax_reason)
    deposit_pct = c.soft(FlexibleDouble.self, .deposit_pct)
    accepted_at = c.soft(Date.self, .accepted_at)
    accepted_cart_id = c.soft(String.self, .accepted_cart_id)
    expires_at = c.soft(Date.self, .expires_at)
    view_count = c.soft(FlexibleDouble.self, .view_count)?.value
    last_viewed_at = c.soft(Date.self, .last_viewed_at)
    created_at = c.soft(Date.self, .created_at)
    lines = c.soft([PartnerQuoteLine].self, .lines)
    events = c.soft([PartnerQuoteEvent].self, .events)
    payment_schedule = c.soft(PartnerQuotePaymentSchedule.self, .payment_schedule)
  }

  var currency: String { currency_code ?? "inr" }

  /// Web's heading: company, else name, else "Quote".
  var buyerTitle: String {
    for s in [recipient_company, recipient_name] {
      if let s, !s.trimmingCharacters(in: .whitespaces).isEmpty { return s }
    }
    return "Quote"
  }

  /// The server's `status_effective` wins; otherwise status + expiry with
  /// `<=`, like the server (#1510).
  func effectiveStatus(now: Date = Date()) -> String {
    if let s = status_effective, !s.isEmpty { return s }
    let stored = status ?? "active"
    if stored != "active" { return stored }
    if let expires_at, expires_at <= now { return "expired" }
    return "active"
  }

  var isAccepted: Bool { accepted_at != nil }

  /// Web offers Withdraw only on an active, unaccepted quote.
  var canRevoke: Bool { effectiveStatus() == "active" && !isAccepted }

  /// "1 line · 12 units", as web's Items column.
  var itemsLine: String {
    let rows = lines ?? []
    let units = rows.reduce(0) { $0 + ($1.quantity ?? 0) }
    let u = units.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(units)) : String(units)
    return rows.count == 1 ? "1 line · \(u) units" : "\(rows.count) lines · \(u) units"
  }

  /// Web's Viewed column: "Not opened" / "1 view" / "3 views".
  var viewedLine: String {
    let n = Int(view_count ?? 0)
    if n == 0 { return "Not opened" }
    return n == 1 ? "1 view" : "\(n) views"
  }

  func money(_ value: FlexibleDouble?) -> String {
    guard let v = value?.value else { return "—" }
    return formatMoney(v, currencyCode: currency)
  }

  /// Web: null deposit = "Default (30%)", 0 = "0%".
  var depositTerms: String {
    guard let p = deposit_pct?.value else { return "Default (30%)" }
    return p.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(p))%" : "\(p)%"
  }

  var destinationLine: String {
    var s = (destination_country_code ?? "").uppercased()
    if let p = destination_postal_code, !p.isEmpty { s += s.isEmpty ? p : " \(p)" }
    return s.isEmpty ? "—" : s
  }
}

struct PartnerQuoteListResponse: Decodable {
  let quotes: [PartnerQuote]
  let count: Int

  enum CodingKeys: String, CodingKey { case quotes, count }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    // Decode row by row: a row that cannot decode at all is skipped, never
    // the whole page.
    var rows: [PartnerQuote] = []
    if var arr = try? c.nestedUnkeyedContainer(forKey: .quotes) {
      while !arr.isAtEnd {
        if (try? arr.decodeNil()) == true { continue }
        if let q = try? arr.decode(PartnerQuote.self) {
          rows.append(q)
        } else {
          _ = try? arr.decode(SkipRow.self)
        }
      }
    }
    quotes = rows
    count = c.soft(Int.self, .count) ?? rows.count
  }

  /// Advances past a row that failed to decode.
  /// Its init reads nothing, so it always succeeds and the cursor moves on.
  private struct SkipRow: Decodable {
    init(from decoder: Decoder) throws {}
  }
}

struct PartnerQuoteDetailResponse: Decodable {
  let quote: PartnerQuote
}
