import Foundation

// #2717 — a seller's own products on the phone: Home, the product list and
// the "Add a product" form behind the (+) button. A port of the Android
// app's ProductModels.kt / HomeModels.kt; keep the two in step.

// MARK: - Partner + store

/// GET /partners/details — the fields Home reads.
struct PartnerDetailsResponse: Decodable {
  struct Partner: Decodable {
    let id: String
    var name: String?
    var is_verified: Bool?
    var workspace_type: String?
    var metadata: [String: JSONValue]?

    var businessName: String? {
      if case .string(let s)? = metadata?["business_name"], !s.trimmingCharacters(in: .whitespaces).isEmpty {
        return s
      }
      return nil
    }
  }
  let partner: Partner
}

/// Just enough of an arbitrary JSON value to read a metadata string.
enum JSONValue: Decodable {
  case string(String)
  case other

  init(from decoder: Decoder) throws {
    let c = try decoder.singleValueContainer()
    if let s = try? c.decode(String.self) { self = .string(s) } else { self = .other }
  }
}

/// GET /partners/stores
struct PartnerStoresResponse: Decodable {
  struct SupportedCurrency: Decodable {
    let currency_code: String
    var is_default: Bool?
  }

  struct Store: Decodable, Identifiable {
    let id: String
    var name: String?
    var supported_currencies: [SupportedCurrency]?

    /// The store's own currency: Add product prices in it, the list shows it.
    var defaultCurrency: String? {
      let all = supported_currencies ?? []
      return (all.first { $0.is_default == true } ?? all.first)?.currency_code
    }
  }

  var stores: [Store]?
}

// MARK: - Products

/// GET /partners/stores/{id}/products
struct StoreProductListResponse: Decodable {
  var products: [StoreProduct]?
  var count: Int?

  /// The route returns products oldest first; a seller looks for the one
  /// they just added. ISO timestamps sort as text.
  var newestFirst: [StoreProduct] {
    (products ?? []).sorted { ($0.created_at ?? "") > ($1.created_at ?? "") }
  }
}

struct StoreProduct: Codable, Identifiable, Hashable {
  struct Price: Codable, Hashable {
    let amount: Double
    let currency_code: String
  }

  struct Variant: Codable, Hashable {
    let id: String
    var title: String?
    var prices: [Price]?
    /// Grams; wins over the product's weight (#2856 quote form).
    var weight: FlexibleDouble?
  }

  /// Grams. The quote form uses it for the courier price (#2856).
  var weight: FlexibleDouble?

  /// The price on file for `variantID` in `currencyCode`, or nil.
  func rateOnFile(variantID: String, currencyCode: String) -> Double? {
    (variants ?? []).first { $0.id == variantID }?.prices?
      .first { $0.currency_code.lowercased() == currencyCode.lowercased() }?
      .amount
  }

  let id: String
  var title: String?
  /// draft | proposed | published | rejected
  var status: String?
  var thumbnail: String?
  var variants: [Variant]?
  /// Kept as text: ISO timestamps sort correctly without a date parser.
  var created_at: String?

  /// The lowest price across sizes/colours, in `currencyCode` only. A variant
  /// carries ~10 auto-converted currencies: the lowest NUMBER across them is
  /// a pound price shown to a rupee store ("from £217.61", seen on Android).
  /// No price in that currency → nil, never another currency's figure.
  func fromPrice(currencyCode: String?) -> Price? {
    guard let code = currencyCode?.lowercased() else { return nil }
    return (variants ?? [])
      .flatMap { $0.prices ?? [] }
      .filter { $0.currency_code.lowercased() == code }
      .min { $0.amount < $1.amount }
  }

  /// "2 options"; empty for a one-variant product.
  var variantLine: String {
    let n = variants?.count ?? 0
    return n > 1 ? "\(n) options" : ""
  }

  /// What the status means for a seller, in plain words.
  var statusLabel: String {
    switch status {
    case "published": return "Live"
    case "draft": return "Draft"
    case "proposed": return "Waiting for review"
    case "rejected": return "Not approved"
    default: return status ?? ""
    }
  }
}

/// Money in the store's currency, the Indian way for rupees (₹1,00,000).
/// INR is grouped by hand so it never depends on the phone's region.
func formatMoney(_ amount: Double, currencyCode: String) -> String {
  let code = currencyCode.uppercased()
  let whole = amount.truncatingRemainder(dividingBy: 1) == 0
  if code == "INR" {
    let rupees = Int64(abs(amount).rounded(.down))
    let digits = String(rupees)
    var grouped = digits
    if digits.count > 3 {
      let head = String(digits.dropLast(3))
      let tail = String(digits.suffix(3))
      var pairs: [String] = []
      var rest = head
      while rest.count > 2 {
        pairs.insert(String(rest.suffix(2)), at: 0)
        rest = String(rest.dropLast(2))
      }
      if !rest.isEmpty { pairs.insert(rest, at: 0) }
      grouped = pairs.joined(separator: ",") + "," + tail
    }
    let paise = whole ? "" : String(format: ".%02d", Int(((abs(amount) - Double(rupees)) * 100).rounded()))
    return (amount < 0 ? "-" : "") + "₹" + grouped + paise
  }
  let f = NumberFormatter()
  f.numberStyle = .currency
  f.locale = Locale(identifier: "en_US")
  f.currencyCode = code
  f.minimumFractionDigits = whole ? 0 : 2
  f.maximumFractionDigits = whole ? 0 : 2
  return f.string(from: NSNumber(value: amount)) ?? "\(code) \(String(format: "%.2f", amount))"
}

// MARK: - Create

/// POST /partners/stores/{id}/products/quick — one price, one variant. The
/// server prices it in the store's currency, publishes it and seeds the
/// stock at the store's warehouse. Its schema is strict: no other keys.
struct QuickProductBody: Encodable, Equatable {
  let title: String
  var description: String?
  var thumbnail: String?
  var images: [String]
  /// Major units: 28000 is ₹28,000.
  let price: Double
  var stock_quantity: Int?
}

/// POST /partners/stores/{id}/products — one variant per size/colour
/// combination, all at one price, never out of stock.
struct OptionsProductBody: Encodable, Equatable {
  struct Image: Encodable, Equatable { let url: String }
  struct Option: Encodable, Equatable {
    let title: String
    let values: [String]
  }
  struct Variant: Encodable, Equatable {
    let title: String
    let options: [String: String]
    let prices: [StoreProduct.Price]
    /// No stock count per option from the phone: always sellable.
    var manage_inventory = false
  }

  let title: String
  var description: String?
  var status = "published"
  var thumbnail: String?
  var images: [Image]
  let options: [Option]
  let variants: [Variant]
}

extension StoreProduct.Price: Equatable {}

struct CreateProductResponse: Decodable {
  let product: StoreProduct
}

/// What the seller typed, before any photo is uploaded.
struct ProductDraft {
  var title = ""
  var price = ""
  var description = ""
  var stock = ""
  var sizes = ""
  var colours = ""
}

enum ProductRequest: Equatable {
  case invalid(String)
  case quick(QuickProductBody)
  case withOptions(OptionsProductBody)
}

enum AddProductForm {
  static let size = "Size"
  static let colour = "Colour"
  /// Medusa needs an option even for a one-variant product; the web uses these.
  static let defaultOption = "Default option"
  static let defaultValue = "Default option value"

  /// "S, M, L" → [S, M, L]; blanks and repeats dropped, order kept.
  static func splitValues(_ raw: String) -> [String] {
    var seen = Set<String>()
    return raw
      .split(whereSeparator: { $0 == "," || $0 == "\n" })
      .map { $0.trimmingCharacters(in: .whitespaces) }
      .filter { !$0.isEmpty && seen.insert($0.lowercased()).inserted }
  }

  /// "28,000" or "₹ 28000.50" → 28000 / 28000.5; nil when not a price.
  static func parsePrice(_ raw: String) -> Double? {
    let cleaned = raw.filter { $0.isASCII && ($0.isNumber || $0 == ".") }
    guard !cleaned.isEmpty, cleaned.filter({ $0 == "." }).count <= 1 else { return nil }
    return Double(cleaned)
  }

  /// Check the form and shape the request. `photoURLs` are already
  /// uploaded; call once with none to check BEFORE uploading anything.
  static func build(_ draft: ProductDraft, currencyCode: String?, photoURLs: [String]) -> ProductRequest {
    let title = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !title.isEmpty else { return .invalid("Give the product a name.") }
    guard let price = parsePrice(draft.price) else { return .invalid("Enter the price, for example 2500.") }
    guard price > 0 else { return .invalid("The price must be more than zero.") }
    let trimmedDescription = draft.description.trimmingCharacters(in: .whitespacesAndNewlines)
    let description = trimmedDescription.isEmpty ? nil : trimmedDescription

    let sizes = splitValues(draft.sizes)
    let colours = splitValues(draft.colours)
    let stock = draft.stock.trimmingCharacters(in: .whitespaces)

    if sizes.isEmpty && colours.isEmpty && !stock.isEmpty {
      // A stock count: the quick route tracks stock and seeds it.
      guard let qty = Int(stock) else { return .invalid("Stock must be a whole number, for example 10.") }
      guard qty >= 0 else { return .invalid("Stock can't be below zero.") }
      return .quick(QuickProductBody(
        title: title, description: description, thumbnail: photoURLs.first,
        images: photoURLs, price: price, stock_quantity: qty))
    }

    guard let currency = currencyCode?.lowercased() else {
      return .invalid("Your store has no currency set. Set one on the web portal first.")
    }
    if sizes.count * max(colours.count, 1) > 100 {
      return .invalid("That makes more than 100 combinations. List fewer sizes or colours.")
    }

    // 🔴 No stock count → always sellable (made to order). Through the quick
    // route an empty box was 0 in stock: a product nobody could buy.
    var options: [OptionsProductBody.Option] = []
    if !sizes.isEmpty { options.append(.init(title: size, values: sizes)) }
    if !colours.isEmpty { options.append(.init(title: colour, values: colours)) }
    let single = options.isEmpty
    if single { options.append(.init(title: defaultOption, values: [defaultValue])) }

    // Every combination: S/Red, S/Blue, M/Red …
    let combos = options.reduce([[String: String]()]) { acc, option in
      acc.flatMap { partial in option.values.map { partial.merging([option.title: $0]) { $1 } } }
    }
    let variants = combos.map { combo in
      OptionsProductBody.Variant(
        title: single ? title : options.map { combo[$0.title] ?? "" }.joined(separator: " / "),
        options: combo,
        prices: [StoreProduct.Price(amount: price, currency_code: currency)])
    }
    return .withOptions(OptionsProductBody(
      title: title, description: description, thumbnail: photoURLs.first,
      images: photoURLs.map { .init(url: $0) }, options: options, variants: variants))
  }
}

// MARK: - Home

struct StartStep: Identifiable, Equatable {
  enum Key: String { case account, store, verify, firstProduct }
  let key: Key
  let title: String
  let done: Bool
  var id: String { key.rawValue }
}

enum HomeRules {
  /// Partner web's Getting started plus the step a seller wants next: a
  /// first product. An artisan (individual) has no store or catalogue.
  static func startSteps(workspaceType: String?, isVerified: Bool, hasStore: Bool, productCount: Int) -> [StartStep] {
    let individual = workspaceType == "individual"
    var steps = [StartStep(key: .account, title: "Create your account", done: true)]
    if !individual { steps.append(.init(key: .store, title: "Set up your store", done: hasStore)) }
    steps.append(.init(key: .verify, title: "Get verified by JYT", done: isVerified))
    if !individual { steps.append(.init(key: .firstProduct, title: "Add your first product", done: productCount > 0)) }
    return steps
  }

  /// Hide the card once every step is done: it is a start, not a fixture.
  static func showChecklist(_ steps: [StartStep]) -> Bool { steps.contains { !$0.done } }

  /// Remembered per partner once the checklist was seen complete, so a
  /// later load that can't reach the server never brings it back.
  private static func dismissedKey(_ partnerID: String) -> String { "home.checklistDone.\(partnerID)" }

  static func checklistDismissed(partnerID: String?, defaults: UserDefaults = .standard) -> Bool {
    guard let partnerID else { return false }
    return defaults.bool(forKey: dismissedKey(partnerID))
  }

  static func dismissChecklist(partnerID: String?, defaults: UserDefaults = .standard) {
    guard let partnerID else { return }
    defaults.set(true, forKey: dismissedKey(partnerID))
  }

  /// The store's name first, as partner web greets.
  static func greetingName(_ candidates: String?...) -> String? {
    candidates
      .compactMap { $0?.trimmingCharacters(in: .whitespaces) }
      .first { !$0.isEmpty }
  }
}
