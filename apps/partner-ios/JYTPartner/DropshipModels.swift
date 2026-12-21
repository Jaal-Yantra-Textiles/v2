import Foundation

// Drop-ship (#2745) on the product edit screen: the product ships from a
// supplier partner's warehouse straight to the buyer. Mirrors partner-ui's
// product "Ships from the maker" section. Android twin: models/DropshipModels.kt.

/// GET /partners/products/{id}/dropship → `{ dropship: state | null }`.
/// A server without the route answers 404: the section then hides.
struct DropshipStateResponse: Decodable {
  var dropship: DropshipState?
}

struct DropshipState: Decodable, Equatable {
  struct SupplierPay: Decodable, Equatable {
    /// "cut" | "fixed"
    var mode: String?
    var cut_percent: FlexibleDouble?
    var amount: FlexibleDouble?
  }
  var supplier_partner_id: String?
  var supplier_name: String?
  var location_id: String?
  var shipping_profile_id: String?
  var previous_shipping_profile_id: String?
  var enabled_at: String?
  var supplier_pay: SupplierPay?
}

/// POST /partners/products/{id}/dropship → the new state plus whether the
/// courier pickup at the supplier was registered.
struct DropshipEnableResponse: Decodable {
  struct Pickup: Decodable, Equatable {
    var registered: Bool?
    var name: String?
    var error: String?
  }
  var dropship: DropshipState?
  var pickup: Pickup?
}

/// GET /partners/dropship-makers?q= — who can drop-ship for this seller. A
/// seller without the producer plan gets `producer: false` and no makers.
struct DropshipMakersResponse: Decodable {
  struct Maker: Decodable, Identifiable, Hashable {
    struct Record: Decodable, Hashable {
      var shipped: Int?
      var avg_days_to_ship: FlexibleDouble?
    }
    let id: String
    var name: String?
    var city: String?
    var state: String?
    var tags: [String]?
    var record: Record?
  }
  var producer: Bool?
  var makers: [Maker]?
}

/// Pure rules + wording.
enum DropshipRules {
  static func isOn(_ s: DropshipState?) -> Bool {
    !(s?.supplier_partner_id ?? "").isEmpty
  }

  /// Show the section only when the route exists, and only to a producer —
  /// or to anyone already on drop-ship, so they can turn it off.
  static func showSection(routeExists: Bool, state: DropshipState?, producer: Bool) -> Bool {
    routeExists && (isOn(state) || producer)
  }

  static func shipsFromLine(_ s: DropshipState?) -> String {
    isOn(s) ? "Ships from \(s?.supplier_name ?? "the maker")" : "Ships from your warehouse"
  }

  static func onDetail(_ s: DropshipState) -> String {
    "\(s.supplier_name ?? "The maker") ships this straight to your buyer. Checkout quotes the courier from their workshop, and the label is booked for collection there."
  }

  static let offDetail = "Selling a maker's work? Let them ship it straight to your buyer. Checkout will quote the courier from their workshop."

  /// What turning it on changes, in plain words (the confirm step).
  static func confirmText(_ supplier: String) -> String {
    "\(supplier) will ship this product straight to your buyer. Checkout will quote the courier from \(supplier)'s pincode, \(supplier) books the courier and hands over the parcel, and the product moves to \(supplier)'s shipping profile. You can switch back to your own warehouse at any time."
  }

  /// The supplier written on the product when it was added for the seller,
  /// when that supplier is in the list.
  static func preselect(makers: [DropshipMakersResponse.Maker], metadata: [String: JSONValue]?) -> String? {
    guard case .string(let id)? = metadata?["supplier_partner_id"], !id.isEmpty else { return nil }
    return makers.contains { $0.id == id } ? id : nil
  }

  /// "Jaipur, Rajasthan"
  static func place(_ m: DropshipMakersResponse.Maker) -> String {
    [m.city, m.state].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
  }

  /// "12 parcels shipped for sellers · usually ships in about 2 days"
  static func recordLine(_ m: DropshipMakersResponse.Maker) -> String {
    let shipped = m.record?.shipped ?? 0
    if shipped == 0 { return "New to drop-ship" }
    let parcels = "\(shipped) parcel\(shipped == 1 ? "" : "s") shipped for sellers"
    guard let avg = m.record?.avg_days_to_ship?.value else { return parcels }
    let n = Int(avg.rounded())
    let days = avg < 1 ? "within a day" : "in about \(n) day\(n == 1 ? "" : "s")"
    return "\(parcels) · usually ships \(days)"
  }

  /// The maker's pay as the web words it; the server default is a 20% cut.
  static func payLine(_ pay: DropshipState.SupplierPay?) -> String {
    if pay?.mode == "fixed", let amount = pay?.amount?.value {
      return "The maker is paid ₹\(HowItWillSell.plain(amount)) a piece."
    }
    let cut = pay?.cut_percent?.value.map(HowItWillSell.plain) ?? "20"
    return "You keep \(cut)% of the item price (before tax, after discounts); the maker is paid the rest."
  }

  /// Search box: name, place or what they make.
  static func filter(_ makers: [DropshipMakersResponse.Maker], query: String) -> [DropshipMakersResponse.Maker] {
    let q = query.trimmingCharacters(in: .whitespaces).lowercased()
    guard !q.isEmpty else { return makers }
    return makers.filter { m in
      ([m.name, m.city, m.state].compactMap { $0 } + (m.tags ?? [])).joined(separator: " ").lowercased().contains(q)
    }
  }
}

/// What the maker is paid for a drop-shipped piece, as the seller sets it.
/// The server's `SupplierPayRule` (lib/dropship-supplier-pay-rule.ts).
enum MakerPayRule: Equatable {
  /// The SELLER keeps this % of the item price; the maker is paid the rest.
  case cut(Double)
  /// The maker is paid this many rupees a piece, whatever the sale price.
  case fixed(Double)
}

/// The `supplier_pay` the server reads.
extension MakerPayRule: Encodable {
  private enum CodingKeys: String, CodingKey { case mode, cut_percent, amount }
  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    switch self {
    case .cut(let percent):
      try c.encode("cut", forKey: .mode)
      try c.encode(percent, forKey: .cut_percent)
    case .fixed(let amount):
      try c.encode("fixed", forKey: .mode)
      try c.encode(amount, forKey: .amount)
    }
  }
}

/// Changing the maker's pay from the app. Every limit and every word here is
/// partner-ui's (product-dropship-section.tsx) or the server's
/// (dropship-supplier-pay-rule.ts): the seller's cut is 15–20%, or a fixed
/// rupee price per piece above zero. The server checks again; these only
/// save a round trip. Android twin: `MakerPay` in models/DropshipModels.kt.
enum MakerPay {
  static let cutMin = 15.0
  static let cutMax = 20.0
  static let defaultCut = 20.0

  static let title = "Maker's pay"
  static let modeCut = "I keep a cut of the price"
  static let modeFixed = "Fixed price per piece"
  static let fixedPlaceholder = "₹ per piece"
  static let save = "Save maker's pay"
  static let paidWhen = "We pay the maker once the courier has the parcel."
  static let saved = "Maker's pay saved. Orders already accepted keep their old figure."
  static let cutProblem = "Your cut must be 15–20%."
  static let fixedProblem = "Enter the maker's price per piece."
  static let confirmTitle = "Change the maker's pay?"

  enum Read: Equatable {
    case ok(MakerPayRule)
    case bad(String)
  }

  private static func round2(_ n: Double) -> Double { (n * 100).rounded() / 100 }

  /// Digits with at most one dot; anything else is not a number here.
  private static func number(_ raw: String) -> Double? {
    let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    let digits = t.filter { $0.isASCII && $0.isNumber }
    guard !digits.isEmpty, t.filter({ $0 == "." }).count <= 1 else { return nil }
    guard t.allSatisfy({ ($0.isASCII && $0.isNumber) || $0 == "." }) else { return nil }
    guard let d = Double(t), d.isFinite else { return nil }
    return d
  }

  /// The rule the server works with for this product: what it stored when
  /// that is valid, its default 20% cut otherwise (`supplierPayRuleOf`).
  static func current(_ pay: DropshipState.SupplierPay?) -> MakerPayRule {
    let fallback = MakerPayRule.cut(defaultCut)
    switch pay?.mode {
    case "fixed":
      guard let amount = pay?.amount?.value.map(round2), amount > 0 else { return fallback }
      return .fixed(amount)
    case "cut", nil:
      guard let cut = pay?.cut_percent?.value else { return fallback }
      return cut < cutMin || cut > cutMax ? fallback : .cut(round2(cut))
    default:
      return fallback
    }
  }

  /// The typed boxes as a rule, or the web's message when they are not valid.
  static func read(fixed: Bool, cutText: String, amountText: String) -> Read {
    if fixed {
      guard let n = number(amountText.replacingOccurrences(of: ",", with: "")).map(round2), n > 0 else {
        return .bad(fixedProblem)
      }
      return .ok(.fixed(n))
    }
    guard let c = number(cutText), c >= cutMin, c <= cutMax else { return .bad(cutProblem) }
    return .ok(.cut(round2(c)))
  }

  /// The web's one-line description of a rule.
  static func describe(_ rule: MakerPayRule) -> String {
    switch rule {
    case .fixed(let amount):
      return "The maker is paid ₹\(HowItWillSell.plain(amount)) a piece."
    case .cut(let percent):
      return "You keep \(HowItWillSell.plain(percent))% of the item price (before tax, after discounts); the maker is paid the rest."
    }
  }

  /// Same rule, to the paisa: the read-back check and "nothing changed".
  static func same(_ a: MakerPayRule, _ b: MakerPayRule) -> Bool {
    switch (a, b) {
    case (.cut(let x), .cut(let y)): return round2(x) == round2(y)
    case (.fixed(let x), .fixed(let y)): return round2(x) == round2(y)
    default: return false
    }
  }

  /// The price the worked example uses: the first variant's first plain
  /// price above zero, the store currency first. Nil when there is none.
  static func examplePrice(_ variantPrices: [[VariantPrice]], storeCurrency: String?) -> VariantPrice? {
    for prices in variantPrices {
      if let p = VariantPriceSave.editableRows(prices, storeCurrency: storeCurrency).first(where: { $0.amount > 0 }) {
        return p
      }
    }
    return nil
  }

  /// A worked example in the product's own price. The sum is the server's
  /// (`supplierPayForLine`): the maker gets the item price less the seller's
  /// cut, or the fixed rupees. "Before fees": JYT's store fee comes off the
  /// seller's share later and is not shown here, as on the web.
  static func example(_ rule: MakerPayRule, price: Double?, currencyCode: String?) -> String? {
    guard let price, price > 0, let code = currencyCode, !code.isEmpty else { return nil }
    let sale = "On a \(formatMoney(price, currencyCode: code)) sale (before tax, no discount)"
    let inr = code.lowercased() == "inr"
    switch rule {
    case .cut(let percent):
      let maker = round2(price * (1 - percent / 100))
      let keep = round2(price - maker)
      let line = "\(sale) the maker gets \(formatMoney(maker, currencyCode: code)), you keep \(formatMoney(keep, currencyCode: code)) before fees."
      return inr ? line : "\(line) The maker is paid in rupees at the day's exchange rate."
    case .fixed(let amount):
      let maker = formatMoney(amount, currencyCode: "inr")
      if !inr {
        return "The maker gets \(maker) a piece whatever the sale price. Your price is in \(code.uppercased()), so what you keep depends on the day's exchange rate."
      }
      let keep = round2(price - amount)
      return keep >= 0
        ? "\(sale) the maker gets \(maker), you keep \(formatMoney(keep, currencyCode: "inr")) before fees."
        : "\(sale) the maker gets \(maker). That is \(formatMoney(-keep, currencyCode: "inr")) more than the sale, so you lose money on each piece."
    }
  }

  /// The confirm step, in plain words. Orders the maker already accepted
  /// keep their figure: the server locks it at accept / label.
  static func confirmText(maker: String, rule: MakerPayRule) -> String {
    let what: String
    switch rule {
    case .fixed(let amount):
      what = "\(maker) will be paid ₹\(HowItWillSell.plain(amount)) a piece."
    case .cut(let percent):
      what = "You will keep \(HowItWillSell.plain(percent))% of the item price (before tax, after discounts) and \(maker) is paid the rest."
    }
    return "\(what) This applies to orders the maker has not accepted yet. Orders already accepted keep their old figure. \(paidWhen)"
  }

  /// Read fresh just before saving: nil when the product still ships from
  /// the maker the sheet was opened for, else why nothing is saved.
  static func freshProblem(shownSupplierID: String?, fresh: DropshipState?) -> String? {
    guard DropshipRules.isOn(fresh) else {
      return "This product no longer ships from a maker, so there is no maker's pay to change. Nothing was saved."
    }
    if fresh?.supplier_partner_id != shownSupplierID {
      return "This product now ships from \(fresh?.supplier_name ?? "another maker"). Close this and open it again to set their pay. Nothing was saved."
    }
    return nil
  }

  /// After the save, from the server's own state: nil when it holds the
  /// rule that was sent, else what to tell the seller.
  static func readBackProblem(sent: MakerPayRule, back: DropshipState?) -> String? {
    guard DropshipRules.isOn(back) else {
      return "Reading it back shows the product no longer ships from a maker. Open the product again to check."
    }
    let now = current(back?.supplier_pay)
    return same(sent, now) ? nil : "Reading it back shows a different figure: \(describe(now)) Open the product again to check."
  }
}
