import Foundation

// MARK: - Send a quote on a buying request (#2856)
//
// The pure rules behind the one-page quote form. A port of partner-ui's
// routes/orders/quote-create/components/enquiry-quote-form/enquiry-quote.ts
// (and the Android twin, models/EnquiryQuoteForm.kt), so the app and web send
// the same body for the same answers.
//
// The form keeps what the partner typed as TEXT; every number is read through
// `EnquiryQuoteRules.parseAmount`, where blank is "no value", never a zero.
//
// Foundation only, on purpose: it compiles on its own for the rule checks.

// MARK: Wire bodies (POST /partners/quotes/readiness, POST /partners/quotes)
// Optionals are left out of the JSON when nil (synthesized encodeIfPresent).

struct QuoteLineBody: Codable, Equatable {
  let variant_id: String
  var quantity: Int
  var position: Int?
  /// In the STORE's default currency, for this quote only.
  var override_unit_amount: Double?
  var unit_weight_grams: Int?
}

struct QuoteExtraBody: Codable, Equatable {
  let label: String
  /// In the QUOTE currency.
  let amount: Double
  /// order | piece | each
  let per: String
  var each_label: String?
}

struct QuoteReadinessBody: Codable, Equatable {
  let lines: [QuoteLineBody]
  let destination_country_code: String
  var destination_postal_code: String?
  var destination_city: String?
  let currency_code: String
  var freight_override_amount: Double?
}

/// The mint body. No `buyer_email`: with an `enquiry_id` the backend addresses
/// the quote to the producer. No terms (the partner's house default applies)
/// and no DDP promise from the app (`duties_prepaid` false).
struct MintQuoteBody: Codable, Equatable {
  let enquiry_id: String
  var recipient_company: String?
  var partner_note: String?
  let lines: [QuoteLineBody]
  let destination_country_code: String
  var destination_postal_code: String?
  var destination_city: String?
  let currency_code: String
  var ttl_days: Int = 14
  var freight_override_amount: Double?
  var freight_basis: String?
  var extras: [QuoteExtraBody]?
  var duties_prepaid: Bool = false
}

// MARK: Replies — lenient: every field optional, numbers as number or string

private func lenientDouble<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ key: K) -> Double? {
  if let d = try? c.decodeIfPresent(Double.self, forKey: key) { return d }
  if let s = try? c.decodeIfPresent(String.self, forKey: key) { return Double(s) }
  return nil
}

struct QuoteReadinessResponse: Decodable {
  var readiness: QuoteReadiness?
}

struct QuoteReadiness: Decodable, Equatable {
  struct Issue: Decodable, Equatable {
    var code: String?
    /// blocking | warning
    var severity: String?
    var message: String?
    var variant_id: String?
  }

  struct Freight: Decodable, Equatable {
    struct Chosen: Decodable, Equatable {
      var name: String?
      var amount: Double?
      var currency_code: String?

      enum CodingKeys: String, CodingKey { case name, amount, currency_code }

      init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try? c.decodeIfPresent(String.self, forKey: .name)
        amount = lenientDouble(c, .amount)
        currency_code = try? c.decodeIfPresent(String.self, forKey: .currency_code)
      }
    }

    var chosen: Chosen?
    var total_weight_grams: Double?
    var error: String?

    enum CodingKeys: String, CodingKey { case chosen, total_weight_grams, error }

    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      chosen = try? c.decodeIfPresent(Chosen.self, forKey: .chosen)
      total_weight_grams = lenientDouble(c, .total_weight_grams)
      error = try? c.decodeIfPresent(String.self, forKey: .error)
    }
  }

  var ready: Bool?
  var issues: [Issue]?
  var freight: Freight?

  var isReady: Bool { ready == true }
  var blockingIssues: [Issue] { (issues ?? []).filter { $0.severity == "blocking" } }
}

/// Only the new quote's id is read; the one-time token is not kept.
struct MintQuoteResponse: Decodable {
  struct Minted: Decodable { var id: String? }
  var quote: Minted?
}

// MARK: Form state

/// One line of the basket: a variant from the partner's own store.
struct QuoteFormLine: Equatable, Identifiable {
  var id = UUID()
  var productId = ""
  var variantId = ""
  var quantity = ""
  /// Price per piece for this quote, store currency. Blank = rate on file.
  var price = ""
  /// Weight of one piece in grams, only when the catalogue has none.
  var weightGrams = ""
}

enum ExtraPer: String, CaseIterable, Identifiable {
  case order, piece, each
  var id: String { rawValue }
  var label: String {
    switch self {
    case .order: return "Whole order"
    case .piece: return "A piece"
    case .each: return "Each"
    }
  }
}

/// One optional extra the producer can tick when they accept.
struct QuoteFormExtra: Equatable, Identifiable {
  var id = UUID()
  var label = ""
  var amount = ""
  var per: ExtraPer = .piece
  var eachLabel = ""
}

enum FreightMode: Equatable { case auto, hand }

struct EnquiryQuoteFormState: Equatable {
  var enquiryId: String
  var recipientCompany: String?
  var lines: [QuoteFormLine] = [QuoteFormLine()]
  /// ISO-2, lower case.
  var destinationCountryCode = "in"
  var destinationPostalCode = ""
  var destinationCity = ""
  var currencyCode = "inr"
  var freightMode: FreightMode = .auto
  var freightAmount = ""
  var freightBasis = ""
  var readyInDays = ""
  var partnerNote = ""
  var extras: [QuoteFormExtra] = []
  var ttlDays = 14
}

/// What the catalogue knows about a picked variant.
struct QuoteLineInfo: Equatable {
  var weightKnown: Bool
  /// False when the piece has no price on file (a draft from photos).
  var priceKnown: Bool
  var title: String
}

enum QuoteMissing: Equatable {
  case product
  case quantity
  case price(String)
  case weight(String)
  case destination
  case freight
  case extra(index: Int, label: String)
}

struct QuoteSummaryLine: Equatable {
  var variantId: String
  var title: String
  var quantity: Int
  /// Store currency; nil when there is no price yet.
  var unit: Double?
  var subtotal: Double?
}

struct QuoteTotals: Equatable {
  var lines: [QuoteSummaryLine]
  /// Every line has a price.
  var goodsKnown: Bool
  var goodsTotal: Double
  /// Goods + freight, only when both are known and in one currency.
  var total: Double?
}

// MARK: Rules

enum EnquiryQuoteRules {
  static let maxExtras = 10

  /// Text → number. Blank or unreadable is nil; "1,200" reads as 1200.
  static func parseAmount(_ raw: String?) -> Double? {
    let s = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      .replacingOccurrences(of: ",", with: "")
    guard !s.isEmpty, let d = Double(s), d.isFinite else { return nil }
    return d
  }

  private static func positive(_ v: Double?) -> Double? {
    guard let v, v.isFinite, v > 0 else { return nil }
    return v
  }

  private static func trimmed(_ s: String?) -> String {
    (s ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func nonEmpty(_ s: String?) -> String? {
    let t = trimmed(s)
    return t.isEmpty ? nil : t
  }

  /// The web's rule for offering "Make a quote": I am an invited supplier,
  /// the request is open and I have not declined.
  static func canQuote(role: String?, status: String, mySupplierStatus: String?) -> Bool {
    guard role == "supplier", status == "open", let mine = mySupplierStatus else { return false }
    return mine != "declined"
  }

  /// The form a buying request opens with: its quantity, ship-to and the
  /// producer as the company. The price is never prefilled.
  static func initialForm(
    enquiryId: String,
    producerName: String?,
    quantity: Double?,
    destinationCountryCode: String?,
    shipToCity: String?,
    shipToPostalCode: String?,
    currencyCode: String?
  ) -> EnquiryQuoteFormState {
    var line = QuoteFormLine()
    if let quantity { line.quantity = plainNumber(quantity) }
    return EnquiryQuoteFormState(
      enquiryId: enquiryId,
      recipientCompany: nonEmpty(producerName),
      lines: [line],
      destinationCountryCode: nonEmpty(destinationCountryCode)?.lowercased() ?? "in",
      destinationPostalCode: shipToPostalCode ?? "",
      destinationCity: shipToCity ?? "",
      currencyCode: (currencyCode ?? "inr").lowercased()
    )
  }

  static func plainNumber(_ v: Double) -> String {
    v == v.rounded() && abs(v) < 1e15 ? String(Int64(v)) : String(v)
  }

  /// Whether the quote crosses a border. A known origin decides it; an
  /// unknown one is not "domestic", except an India destination quoted in
  /// rupees (every store that quotes INR to India dispatches from India).
  static func isDomesticLane(origin: String?, destination: String?, currency: String?) -> Bool {
    let o = trimmed(origin).uppercased()
    let d = trimmed(destination).uppercased()
    if d.isEmpty { return false }
    if !o.isEmpty { return o == d }
    return d == "IN" && trimmed(currency).lowercased() == "inr"
  }

  /// The note with "Ready in N days." appended; blank days leave it alone.
  static func appendReadyIn(_ note: String?, days: Double?) -> String {
    let base = trimmed(note)
    guard let d = positive(days) else { return base }
    let n = Int(d.rounded())
    let sentence = "Ready in \(n) \(n == 1 ? "day" : "days")."
    return base.isEmpty ? sentence : "\(base)\n\n\(sentence)"
  }

  /// What the catalogue already knows about a variant's weight, or nil.
  static func catalogueWeight(variant: Double?, product: Double?) -> Double? {
    positive(variant) ?? positive(product)
  }

  /// The lines both calls send. A blank or zero quantity is "not in this
  /// basket" — dropped, never sent as a zero. A blank price is "rate on
  /// file", never a zero. The same variant twice is merged.
  static func buildQuoteLines(_ lines: [QuoteFormLine]) -> [QuoteLineBody] {
    var out: [QuoteLineBody] = []
    for line in lines {
      guard !line.variantId.isEmpty, let qty = positive(parseAmount(line.quantity)) else { continue }
      if let i = out.firstIndex(where: { $0.variant_id == line.variantId }) {
        out[i].quantity += Int(qty.rounded())
        continue
      }
      out.append(QuoteLineBody(
        variant_id: line.variantId,
        quantity: Int(qty.rounded()),
        position: out.count,
        override_unit_amount: positive(parseAmount(line.price)),
        unit_weight_grams: positive(parseAmount(line.weightGrams)).map { Int($0.rounded()) }
      ))
    }
    return out
  }

  /// Freight typed by hand is sent ONLY in hand mode.
  static func handFreight(_ form: EnquiryQuoteFormState) -> Double? {
    form.freightMode == .hand ? positive(parseAmount(form.freightAmount)) : nil
  }

  static func buildReadinessBody(_ form: EnquiryQuoteFormState) -> QuoteReadinessBody {
    QuoteReadinessBody(
      // The typed price reaches the check too: a piece with no price on file
      // is priced by it, and without it the check refuses the line.
      lines: buildQuoteLines(form.lines).map { var l = $0; l.position = nil; return l },
      destination_country_code: trimmed(form.destinationCountryCode).lowercased(),
      destination_postal_code: nonEmpty(form.destinationPostalCode),
      destination_city: nonEmpty(form.destinationCity),
      currency_code: form.currencyCode.lowercased(),
      freight_override_amount: handFreight(form)
    )
  }

  private static func isBlankExtra(_ x: QuoteFormExtra) -> Bool {
    trimmed(x.label).isEmpty && parseAmount(x.amount) == nil && trimmed(x.eachLabel).isEmpty
  }

  /// Fully blank rows are dropped; `each_label` goes only with "each".
  static func buildExtras(_ extras: [QuoteFormExtra]) -> [QuoteExtraBody] {
    var out: [QuoteExtraBody] = []
    for x in extras where !isBlankExtra(x) {
      let label = trimmed(x.label)
      let each = trimmed(x.eachLabel)
      guard !label.isEmpty, let amount = positive(parseAmount(x.amount)) else { continue }
      if x.per == .each && each.isEmpty { continue }
      out.append(QuoteExtraBody(
        label: label, amount: amount, per: x.per.rawValue,
        each_label: x.per == .each ? each : nil
      ))
    }
    return Array(out.prefix(maxExtras))
  }

  /// Started-but-incomplete extra rows: a label with no price, or "each" with
  /// no name. They stop the send, not the courier price.
  static func extrasNeeded(_ extras: [QuoteFormExtra]) -> [QuoteMissing] {
    extras.enumerated().compactMap { index, x in
      if isBlankExtra(x) { return nil }
      let label = trimmed(x.label)
      let incomplete = label.isEmpty
        || positive(parseAmount(x.amount)) == nil
        || (x.per == .each && trimmed(x.eachLabel).isEmpty)
      return incomplete ? .extra(index: index, label: label) : nil
    }
  }

  /// "a colour" / "for the whole order" / "a piece".
  static func extraPerPhrase(_ per: ExtraPer, eachLabel: String?) -> String {
    switch per {
    case .order: return "for the whole order"
    case .piece: return "a piece"
    case .each: return nonEmpty(eachLabel).map { "a \($0)" } ?? "each"
    }
  }

  static func buildMintBody(_ form: EnquiryQuoteFormState) -> MintQuoteBody {
    let freight = handFreight(form)
    let note = appendReadyIn(form.partnerNote, days: parseAmount(form.readyInDays))
    let extras = buildExtras(form.extras)
    return MintQuoteBody(
      enquiry_id: form.enquiryId,
      recipient_company: nonEmpty(form.recipientCompany),
      partner_note: note.isEmpty ? nil : note,
      lines: buildQuoteLines(form.lines),
      destination_country_code: trimmed(form.destinationCountryCode).lowercased(),
      destination_postal_code: nonEmpty(form.destinationPostalCode),
      destination_city: nonEmpty(form.destinationCity),
      currency_code: form.currencyCode.lowercased(),
      ttl_days: form.ttlDays,
      // An amount and where it came from travel together, or not at all.
      freight_override_amount: freight,
      freight_basis: freight != nil ? nonEmpty(form.freightBasis) : nil,
      extras: extras.isEmpty ? nil : extras,
      duties_prepaid: false
    )
  }

  /// A country, and a postcode or city to rate against.
  static func isDestinationComplete(_ form: EnquiryQuoteFormState) -> Bool {
    trimmed(form.destinationCountryCode).count == 2
      && (nonEmpty(form.destinationPostalCode) != nil || nonEmpty(form.destinationCity) != nil)
  }

  /// What still stops the quote, in the order the page asks.
  static func stillNeeded(
    _ form: EnquiryQuoteFormState,
    lineInfo: (String) -> QuoteLineInfo
  ) -> [QuoteMissing] {
    var missing: [QuoteMissing] = []
    let picked = form.lines.filter { !$0.variantId.isEmpty }
    if picked.isEmpty {
      missing.append(.product)
    } else if !picked.contains(where: { positive(parseAmount($0.quantity)) != nil }) {
      missing.append(.quantity)
    }
    for line in picked where positive(parseAmount(line.quantity)) != nil {
      let info = lineInfo(line.variantId)
      if !info.priceKnown && positive(parseAmount(line.price)) == nil {
        missing.append(.price(info.title))
      }
      if !info.weightKnown && positive(parseAmount(line.weightGrams)) == nil {
        missing.append(.weight(info.title))
      }
    }
    if !isDestinationComplete(form) { missing.append(.destination) }
    if form.freightMode == .hand && positive(parseAmount(form.freightAmount)) == nil {
      missing.append(.freight)
    }
    return missing
  }

  /// One missing item, in plain words.
  static func missingLabel(_ m: QuoteMissing) -> String {
    switch m {
    case .product: return "a product"
    case .quantity: return "a quantity"
    case .price(let t): return "your price for \(t.isEmpty ? "the piece" : t)"
    case .weight(let t): return "weight of one \(t.isEmpty ? "piece" : t)"
    case .destination: return "ship-to postcode or city"
    case .freight: return "the freight amount"
    case .extra(_, let label):
      return label.isEmpty ? "a name for each extra" : "price and unit for the extra \"\(label)\""
    }
  }

  /// "Still needed: …" — empty when the quote can be sent.
  static func stillNeededText(
    _ missing: [QuoteMissing],
    extrasMissing: [QuoteMissing],
    hasBlockingIssues: Bool
  ) -> String {
    (missing.map(missingLabel) + extrasMissing.map(missingLabel)
      + (hasBlockingIssues ? ["fix the delivery problems above"] : []))
      .joined(separator: ", ")
  }

  /// Goods in the store currency; freight added only when it is in the same one.
  static func totals(
    _ form: EnquiryQuoteFormState,
    lineInfo: (String) -> QuoteLineInfo,
    rateOnFile: (String) -> Double?,
    freightAmount: Double?,
    freightCurrency: String?,
    storeCurrency: String
  ) -> QuoteTotals {
    let lines = buildQuoteLines(form.lines).map { l -> QuoteSummaryLine in
      let unit = l.override_unit_amount ?? rateOnFile(l.variant_id)
      return QuoteSummaryLine(
        variantId: l.variant_id,
        title: lineInfo(l.variant_id).title,
        quantity: l.quantity,
        unit: unit,
        subtotal: unit.map { $0 * Double(l.quantity) }
      )
    }
    let known = !lines.isEmpty && lines.allSatisfy { $0.subtotal != nil }
    let goods = lines.reduce(0) { $0 + ($1.subtotal ?? 0) }
    let same = freightCurrency?.lowercased() == storeCurrency.lowercased()
    let total: Double? = (known && same) ? freightAmount.map { goods + $0 } : nil
    return QuoteTotals(lines: lines, goodsKnown: known, goodsTotal: goods, total: total)
  }

  /// The app sends no terms, so the house default applies.
  static func defaultTermsSummary(ttlDays: Int = 14) -> String {
    "30% deposit · balance when the goods ship · quote valid \(ttlDays) \(ttlDays == 1 ? "day" : "days")"
  }

  private static let stopWords: Set<String> = [
    "with", "from", "that", "this", "pieces", "piece", "ready", "style", "made", "order",
  ]

  private static func words(_ s: String?) -> Set<String> {
    let parts = (s ?? "").lowercased().split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }
    return Set(parts.map(String.init)
      .filter { $0.count >= 4 && !stopWords.contains($0) }
      .map { $0.hasSuffix("s") ? String($0.dropLast()) : $0 })
  }

  /// The one item whose title shares the most words with the request title —
  /// nil on no overlap or a tie.
  static func matchByTitle<P>(_ requestTitle: String?, _ items: [P], title: (P) -> String?) -> P? {
    let wanted = words(requestTitle)
    if wanted.isEmpty { return nil }
    var best: P?
    var bestScore = 0
    var tie = false
    for p in items {
      let score = words(title(p)).filter { wanted.contains($0) }.count
      if score > bestScore {
        best = p; bestScore = score; tie = false
      } else if score > 0 && score == bestScore {
        tie = true
      }
    }
    return bestScore > 0 && !tie ? best : nil
  }
}
