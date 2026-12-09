import Foundation

// Partner plan, monthly bills and billing offers (#2732), plus the seller
// terms status. Contracts: apps/backend/src/api/partners/subscription,
// partners/billing, partners/details (`terms`) and partners/terms/accept.
// The wording mirrors the web plan page
// (apps/partner-ui/src/routes/settings/plan/components/monthly-bills.tsx).

// MARK: - Seller terms

struct SellerTermsStatus: Codable, Hashable {
  /// "seller" | "supply" — only the supply block carries it today.
  var kind: String?
  /// Supply terms only: whether they apply to this partner at all.
  var applies: Bool?
  var current_version: String
  var url: String
  var accepted_version: String?
  var accepted_at: String?
  var needs_acceptance: Bool
}

/// GET /partners/details — only the `terms` (seller and maker) and
/// `supply_terms` (making and supplying for JYT) blocks are read here.
/// Older servers omit `supply_terms`.
struct PartnerDetailsTermsResponse: Codable {
  var terms: SellerTermsStatus?
  var supply_terms: SellerTermsStatus?

  enum CodingKeys: String, CodingKey { case terms, supply_terms }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    terms = try c.decodeIfPresent(SellerTermsStatus.self, forKey: .terms)
    // A malformed supply block must not break the seller check.
    supply_terms = try? c.decodeIfPresent(SellerTermsStatus.self, forKey: .supply_terms)
  }
}

/// POST /partners/terms/accept reply.
struct TermsAcceptResponse: Codable {
  var terms: SellerTermsStatus
}

// MARK: - Subscription

/// Reads a JSON number or a numeric string (Medusa big-number columns can
/// serialise either way).
private func decodeLenientDouble<K: CodingKey>(
  _ container: KeyedDecodingContainer<K>, _ key: K
) throws -> Double? {
  if let value = try? container.decodeIfPresent(Double.self, forKey: key) {
    return value
  }
  if let text = try? container.decodeIfPresent(String.self, forKey: key) {
    return Double(text)
  }
  return nil
}

struct PartnerPlan: Codable, Hashable {
  var name: String?
  var price: Double?
  var currency_code: String?
  /// "monthly" | "yearly"
  var interval: String?

  enum CodingKeys: String, CodingKey { case name, price, currency_code, interval }

  init(name: String?, price: Double?, currency_code: String?, interval: String?) {
    self.name = name
    self.price = price
    self.currency_code = currency_code
    self.interval = interval
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    name = try? c.decodeIfPresent(String.self, forKey: .name)
    price = try decodeLenientDouble(c, .price)
    currency_code = try? c.decodeIfPresent(String.self, forKey: .currency_code)
    interval = try? c.decodeIfPresent(String.self, forKey: .interval)
  }
}

struct PartnerSubscription: Codable, Hashable {
  var status: String?
  var current_period_end: Date?
  var plan: PartnerPlan?
}

struct PartnerSubscriptionResponse: Codable {
  var subscription: PartnerSubscription?
}

// MARK: - Bills and offers

struct PartnerBillLine: Codable, Hashable {
  /// "plan" | "fee" | "discount"
  var type: String
  var label: String
  var amount: Double
}

struct PartnerBill: Codable, Identifiable, Hashable {
  let id: String
  var period_start: Date
  var period_end: Date?
  var currency_code: String?
  /// "open" | "paid"
  var status: String
  var plan_amount: Double
  var fees_amount: Double
  var discount_amount: Double
  var deducted_amount: Double
  var amount_due: Double
  var lines: [PartnerBillLine]?
  var pay_url: String?
  var sent_at: Date?
  var paid_at: Date?

  var isPaid: Bool { status == "paid" }
  var total: Double { PlanBilling.billTotal(self) }
}

struct PartnerBillingOffer: Codable, Identifiable, Hashable {
  let id: String
  /// "free_plan_months" | "fees_percent_off" | "fixed_off"
  var kind: String
  var value: Double
  var remaining: Double?
  /// "active" | "used"
  var status: String
  var reason: String?
  var expires_at: Date?
}

struct PartnerBillingResponse: Codable {
  var bills: [PartnerBill]?
  var offers: [PartnerBillingOffer]?
}

// MARK: - Pure helpers

/// Formatting for the Plan & billing screen. Pure, so the wording matches
/// the web page and can be tested without a view.
enum PlanBilling {
  static let changePlanURL = URL(string: "https://partner.jaalyantra.com/settings/plan")!

  /// "₹1,23,456" for INR (en-IN grouping); fractions only when present.
  static func money(_ amount: Double, _ currency: String? = "inr") -> String {
    let f = NumberFormatter()
    f.numberStyle = .currency
    f.locale = Locale(identifier: "en_IN")
    f.currencyCode = (currency ?? "inr").uppercased()
    let whole = amount.rounded() == amount
    f.minimumFractionDigits = whole ? 0 : 2
    f.maximumFractionDigits = whole ? 0 : 2
    return f.string(from: NSNumber(value: amount)) ?? "\(amount)"
  }

  /// "Free", or "₹999/month" / "₹10,000/year".
  static func planPrice(_ plan: PartnerPlan) -> String {
    let price = plan.price ?? 0
    if price == 0 { return "Free" }
    let per = plan.interval == "yearly" ? "/year" : "/month"
    return money(price, plan.currency_code) + per
  }

  private static func count(_ value: Double) -> String {
    value.rounded() == value ? String(Int(value)) : String(value)
  }

  static func offerText(_ o: PartnerBillingOffer) -> String {
    switch o.kind {
    case "free_plan_months":
      let left = o.remaining ?? o.value
      return o.status == "active"
        ? "\(count(left)) free plan month\(left == 1 ? "" : "s") left"
        : "\(count(o.value)) free plan month\(o.value == 1 ? "" : "s"), used"
    case "fees_percent_off":
      var text = "\(count(o.value))% off the commission"
      if let remaining = o.remaining, o.status == "active" {
        text += " on your next \(count(remaining)) bill\(remaining == 1 ? "" : "s")"
      }
      return text
    default:
      return "\(money(o.value)) off \(o.status == "active" ? "your next bill" : "a bill")"
    }
  }

  static let utc = TimeZone(identifier: "UTC")!

  /// "December 2026" — the bill's month, read in UTC (periods start at
  /// 00:00 UTC on the 1st).
  static func monthTitle(_ periodStart: Date) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_GB")
    f.timeZone = utc
    f.dateFormat = "MMMM yyyy"
    return f.string(from: periodStart)
  }

  /// A bill is due 14 days after it is sent (lib/partner-bill-payment.ts).
  static func dueDate(sentAt: Date?) -> Date? {
    sentAt.map { $0.addingTimeInterval(14 * 24 * 60 * 60) }
  }

  /// "15 January".
  static func dayMonth(_ date: Date, timeZone: TimeZone = .current) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_GB")
    f.timeZone = timeZone
    f.dateFormat = "d MMMM"
    return f.string(from: date)
  }

  /// "15 January 2027" — for the plan renewal date.
  static func longDate(_ date: Date, timeZone: TimeZone = .current) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_GB")
    f.timeZone = timeZone
    f.dateFormat = "d MMMM yyyy"
    return f.string(from: date)
  }

  static func billTotal(_ bill: PartnerBill) -> Double {
    bill.plan_amount + bill.fees_amount - bill.discount_amount
  }

  /// "− ₹50" for a discount line, "₹50" otherwise.
  static func lineAmount(_ line: PartnerBillLine, _ currency: String?) -> String {
    let text = money(line.amount, currency)
    return line.type == "discount" ? "− " + text : text
  }
}
