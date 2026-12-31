import Foundation

/// Money on work: what a job pays, what an order costs, what was paid out.
///
/// 🔴 An amount is shown in the currency ITS OWN record names. A record that
/// names none shows the plain number: putting ₹ (or the store's currency) in
/// front of it would say something nobody told us.
func recordMoney(_ amount: Double, _ code: String?) -> String {
  if let code = currencyCode(code) { return formatMoney(amount, currencyCode: code) }
  let f = NumberFormatter()
  f.numberStyle = .decimal
  f.locale = Locale(identifier: "en_IN")
  f.maximumFractionDigits = 2
  return f.string(from: NSNumber(value: amount)) ?? "\(amount)"
}

/// "inr" → "INR"; nil for nothing, blanks, or something that is not a code.
func currencyCode(_ raw: String?) -> String? {
  let code = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
  return code.count == 3 && code.allSatisfy { $0.isASCII && $0.isLetter } ? code : nil
}

/// What a maker can expect for an open job: the agreed price, or an estimate
/// from past work or a rate card. Absent on older servers. Reads leniently,
/// so an odd shape means "no estimate", never "couldn't load this run".
struct ExpectedPay: Codable, Hashable {
  /// "agreed" | "estimate"
  var kind: String?
  var amount: Double?
  /// Set when the estimate is a range.
  var amount_max: Double?
  /// `amount` is the most it could be (a rate card), not what to expect.
  var amount_is_max: Bool?
  var currency_code: String?
  var basis_text: String?

  init(kind: String?, amount: Double?, amount_max: Double? = nil, amount_is_max: Bool? = nil, currency_code: String?, basis_text: String? = nil) {
    self.kind = kind
    self.amount = amount
    self.amount_max = amount_max
    self.amount_is_max = amount_is_max
    self.currency_code = currency_code
    self.basis_text = basis_text
  }

  private enum CodingKeys: String, CodingKey { case kind, amount, amount_max, amount_is_max, currency_code, basis_text }

  init(from decoder: Decoder) throws {
    let c = try? decoder.container(keyedBy: CodingKeys.self)
    kind = try? c?.decodeIfPresent(String.self, forKey: .kind)
    amount = try? c?.decodeIfPresent(Double.self, forKey: .amount)
    amount_max = try? c?.decodeIfPresent(Double.self, forKey: .amount_max)
    amount_is_max = try? c?.decodeIfPresent(Bool.self, forKey: .amount_is_max)
    currency_code = try? c?.decodeIfPresent(String.self, forKey: .currency_code)
    basis_text = try? c?.decodeIfPresent(String.self, forKey: .basis_text)
  }

  var isEstimate: Bool { kind != "agreed" }

  /// "₹4,000", "₹4,000 – ₹5,000" for a range, "Up to ₹4,000" for a rate card. nil when it says nothing.
  var text: String? {
    guard let amount, amount > 0, currencyCode(currency_code) != nil else { return nil }
    let low = recordMoney(amount, currency_code)
    if amount_is_max == true { return "Up to \(low)" }
    guard let amount_max, amount_max > amount else { return low }
    return "\(low) – \(recordMoney(amount_max, currency_code))"
  }

  /// For a narrow row, where a range would be cut off: "From ₹4,000".
  var shortText: String? {
    guard let text, let amount else { return nil }
    if amount_is_max == true { return text }
    let low = recordMoney(amount, currency_code)
    return text == low ? low : "From \(low)"
  }

  /// The small line under it. An estimate always says it is not the final price.
  var note: String? {
    let basis = basis_text.flatMap { $0.isEmpty ? nil : $0 }
    guard isEstimate else { return basis }
    return [basis, "The final price is not agreed yet."].compactMap { $0 }.joined(separator: ". ")
  }
}

/// The one money line an order shows.
struct OrderMoney: Equatable {
  var label: String
  /// The label with Hindi beside it, where there is room for it.
  var longLabel: String
  var value: String
  /// What a narrow list row shows, when it differs from `value`.
  var short: String?
  var note: String?

  var rowValue: String { short ?? value }
}

extension PartnerOrder {
  /// The price once there is one; before that the agreed or estimated pay;
  /// else says there is no price. A design job never reads "Total ₹0".
  var moneyLine: OrderMoney {
    if let total, total > 0 || !isDesignJob {
      return OrderMoney(label: "Total", longLabel: "Total", value: recordMoney(total, currency_code))
    }
    if let pay = expected_pay, let text = pay.text {
      return pay.isEstimate
        ? OrderMoney(label: "Estimated pay", longLabel: "Estimated pay · अनुमानित कमाई", value: text, short: pay.shortText, note: pay.note)
        : OrderMoney(label: "Agreed pay", longLabel: "Agreed pay · तय कमाई", value: text, short: pay.shortText, note: pay.note)
    }
    return OrderMoney(label: "Total", longLabel: "Total", value: status == "canceled" ? "—" : "Price not set yet")
  }

  private var isDesignJob: Bool { order_kind == "design" || unified_order_status != nil }
}
