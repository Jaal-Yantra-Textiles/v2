import Foundation

// Open an existing product and edit it: title, description, status, photos,
// and per variant price(s), SKU, managed inventory, backorder and the stock at
// the partner's own warehouse.
//
// 🔴 A variant price save REPLACES every price on the variant (Medusa's
// price-set upsert drops what is not sent). So the app never sends a partial
// set: it re-reads the variant just before saving and sends EVERY price back,
// changing only the amounts the partner edited (`VariantPriceSave`).
//
// Every decoded field is optional: the shipped apps decode every row, and an
// older or newer backend must never make a product fail to open.
//
// PURE rules + wire shapes. The Android twin is models/ProductEditModels.kt.

/// GET /partners/stores/{id}/products/{productId}
struct ProductDetailResponse: Decodable {
  let product: ProductDetail
}

/// GET /partners/stores/{id}/products/{productId}/variants/{variantId}
struct VariantDetailResponse: Decodable {
  let variant: ProductVariantDetail
}

struct ProductDetail: Decodable, Identifiable {
  struct Image: Decodable, Hashable {
    var id: String?
    let url: String
  }

  struct Option: Decodable, Hashable {
    struct Value: Decodable, Hashable {
      var id: String?
      var value: String?
    }
    var id: String?
    var title: String?
    var values: [Value]?
  }

  struct Named: Decodable, Hashable {
    var id: String?
    var title: String?
    var value: String?
  }

  let id: String
  var title: String?
  var subtitle: String?
  var description: String?
  /// draft | proposed | published | rejected
  var status: String?
  var thumbnail: String?
  var handle: String?
  var images: [Image]?
  var options: [Option]?
  var variants: [ProductVariantDetail]?
  var collection: Named?
  var type: Named?
  var tags: [Named]?
  /// `supplier_partner_id` here preselects the drop-ship supplier.
  var metadata: [String: JSONValue]?
}

struct ProductVariantDetail: Decodable, Identifiable, Hashable {
  struct OptionValue: Decodable, Hashable {
    struct Option: Decodable, Hashable { var title: String? }
    var value: String?
    var option_id: String?
    var option: Option?
  }

  struct InventoryLink: Decodable, Hashable {
    struct Item: Decodable, Hashable {
      var id: String?
      var title: String?
      var sku: String?
    }
    var inventory_item_id: String?
    var required_quantity: FlexibleDouble?
    var inventory: Item?
  }

  let id: String
  var title: String?
  var sku: String?
  var manage_inventory: Bool?
  var allow_backorder: Bool?
  /// Aggregated at the store's warehouse by the route; may be absent.
  var inventory_quantity: FlexibleDouble?
  var prices: [VariantPrice]?
  var options: [OptionValue]?
  var inventory_items: [InventoryLink]?

  /// "Size: M · Colour: Red"; empty when the only option is the default one.
  var optionLine: String {
    (options ?? []).compactMap { ov -> String? in
      guard let value = ov.value, value != AddProductForm.defaultValue else { return nil }
      if let title = ov.option?.title, !title.isEmpty { return "\(title): \(value)" }
      return value
    }.joined(separator: " · ")
  }
}

/// One price as the partner routes return it (`remapVariantResponse`).
struct VariantPrice: Decodable, Hashable {
  var id: String?
  let amount: Double
  let currency_code: String
  /// e.g. `{ "region_id": "reg_…" }` for a region price; empty for a plain one.
  var rules: [String: String]?
  var min_quantity: FlexibleDouble?
  var max_quantity: FlexibleDouble?
  /// Set when the price was auto-converted from the store currency (FX).
  var hasFxMeta: Bool
  /// A rule the app could not read as text (Medusa's rule values are text,
  /// so not expected). Such a price cannot be sent back as it was, so the
  /// app does not save this variant's prices at all (`canSave`).
  var rulesUnreadable = false

  enum CodingKeys: String, CodingKey {
    case id, amount, currency_code, rules, min_quantity, max_quantity, fx_price_meta
  }

  init(id: String?, amount: Double, currency_code: String, rules: [String: String]? = nil,
       min_quantity: FlexibleDouble? = nil, max_quantity: FlexibleDouble? = nil, hasFxMeta: Bool = false) {
    self.id = id
    self.amount = amount
    self.currency_code = currency_code
    self.rules = rules
    self.min_quantity = min_quantity
    self.max_quantity = max_quantity
    self.hasFxMeta = hasFxMeta
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try? c.decodeIfPresent(String.self, forKey: .id)
    // No readable amount: shown as 0 but never sent back (a made-up 0 would
    // overwrite a real price), so it blocks a price save like an odd rule.
    let flexible = (try? c.decodeIfPresent(FlexibleDouble.self, forKey: .amount)) ?? nil
    amount = flexible?.value ?? 0
    if flexible?.value == nil { rulesUnreadable = true }
    currency_code = try c.decode(String.self, forKey: .currency_code)
    // Rule values are text in Medusa; a number or true/false is kept as text.
    // Anything else marks the price unreadable instead of failing the product.
    if let raw = try? c.decodeIfPresent([String: RuleValue].self, forKey: .rules) {
      var out: [String: String] = [:]
      for (k, v) in raw {
        if let text = v.text { out[k] = text } else { rulesUnreadable = true }
      }
      rules = out
    } else {
      rules = nil
      if (try? c.decodeNil(forKey: .rules)) == false { rulesUnreadable = true }
    }
    min_quantity = (try? c.decodeIfPresent(FlexibleDouble.self, forKey: .min_quantity)) ?? nil
    max_quantity = (try? c.decodeIfPresent(FlexibleDouble.self, forKey: .max_quantity)) ?? nil
    hasFxMeta = (try? c.decodeNil(forKey: .fx_price_meta)) == false
  }

  /// A rule value as text: string, number or true/false; nil for anything else.
  private struct RuleValue: Decodable {
    let text: String?
    init(from decoder: Decoder) throws {
      let c = try decoder.singleValueContainer()
      if let s = try? c.decode(String.self) {
        text = s
      } else if let b = try? c.decode(Bool.self) {
        text = b ? "true" : "false"
      } else if let d = try? c.decode(Double.self) {
        text = HowItWillSell.plain(d)
      } else {
        text = nil
      }
    }
  }

  /// A plain price: one currency, no region rule, no quantity tier. Only
  /// these are edited in the app; the rest go back exactly as read.
  var isPlain: Bool {
    !rulesUnreadable && (rules ?? [:]).isEmpty && min_quantity?.value == nil && max_quantity?.value == nil
  }
}

/// A price as sent back on save. `id` keeps the row; `rules` keep a region
/// price a region price.
struct VariantPriceInput: Encodable, Equatable {
  var id: String?
  let currency_code: String
  let amount: Double
  var rules: [String: String]?
  var min_quantity: Double?
  var max_quantity: Double?
}

enum VariantPriceSave {
  /// False when any price on file could not be read in full: sending the set
  /// back would change that price, so the app refuses to save prices.
  static func canSave(_ fresh: [VariantPrice]) -> Bool { !fresh.contains { $0.rulesUnreadable } }

  /// The variant route does not return the FX markers; the product route
  /// does. Carry them onto the fresh prices by price id, so an auto-converted
  /// price the partner changes still has its marker removed.
  static func withFxMarkers(fresh: [VariantPrice], from product: [VariantPrice]) -> [VariantPrice] {
    let fx = Set(product.filter(\.hasFxMeta).compactMap(\.id))
    return fresh.map { p in
      var p = p
      if let id = p.id, fx.contains(id) { p.hasFxMeta = true }
      return p
    }
  }

  /// Every price on the variant, as read FRESH just before saving, with the
  /// partner's edits (currency code → new amount) applied to the plain
  /// price of that currency. Nothing read is ever left out; a currency the
  /// variant had no plain price in is added.
  static func prices(fresh: [VariantPrice], edits: [String: Double]) -> [VariantPriceInput] {
    var used = Set<String>()
    var out: [VariantPriceInput] = fresh.map { p in
      let code = p.currency_code.lowercased()
      var amount = p.amount
      if p.isPlain, !used.contains(code), let edit = edits[code] {
        amount = edit
        used.insert(code)
      }
      let rules = (p.rules ?? [:]).isEmpty ? nil : p.rules
      return VariantPriceInput(
        id: p.id, currency_code: p.currency_code, amount: amount, rules: rules,
        min_quantity: p.min_quantity?.value, max_quantity: p.max_quantity?.value)
    }
    for code in edits.keys.sorted() where !used.contains(code) {
      if let amount = edits[code] {
        out.append(VariantPriceInput(id: nil, currency_code: code, amount: amount))
      }
    }
    return out
  }

  /// Auto-converted prices the partner just changed by hand: their FX marker
  /// is removed so the daily re-rate leaves them alone (as partner web does).
  static func fxToDetach(fresh: [VariantPrice], edits: [String: Double]) -> [String] {
    var used = Set<String>()
    var out: [String] = []
    for p in fresh {
      let code = p.currency_code.lowercased()
      guard p.isPlain, !used.contains(code), let edit = edits[code] else { continue }
      used.insert(code)
      if p.hasFxMeta, let id = p.id, edit != p.amount { out.append(id) }
    }
    return out
  }

  /// The plain prices to show as editable rows, store currency first.
  static func editableRows(_ prices: [VariantPrice], storeCurrency: String?) -> [VariantPrice] {
    var seen = Set<String>()
    let plain = prices.filter { $0.isPlain && seen.insert($0.currency_code.lowercased()).inserted }
    let store = storeCurrency?.lowercased()
    return plain.sorted { a, b in
      let aa = a.currency_code.lowercased() == store, bb = b.currency_code.lowercased() == store
      if aa != bb { return aa }
      return a.currency_code < b.currency_code
    }
  }
}

/// POST /partners/stores/{id}/products/{productId}/variants/{variantId}
struct VariantUpdateBody: Encodable, Equatable {
  var title: String?
  /// Explicit null clears it.
  var sku: String?
  let manage_inventory: Bool
  let allow_backorder: Bool
  let prices: [VariantPriceInput]

  enum CodingKeys: String, CodingKey { case title, sku, manage_inventory, allow_backorder, prices }

  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encodeIfPresent(title, forKey: .title)
    try c.encode(sku, forKey: .sku)
    try c.encode(manage_inventory, forKey: .manage_inventory)
    try c.encode(allow_backorder, forKey: .allow_backorder)
    try c.encode(prices, forKey: .prices)
  }
}

/// What the stock box of a variant can do.
enum VariantStockTarget: Equatable {
  /// Stock not tracked: always sellable, nothing to count.
  case notTracked
  /// Tracked, one stock item of its own: its level is edited here.
  case item(String)
  /// Made from other stock items (a kit): edited where those items live.
  case kit
  /// Tracked but no stock item linked yet.
  case noItem

  static func of(_ v: ProductVariantDetail) -> VariantStockTarget {
    guard v.manage_inventory == true else { return .notTracked }
    let links = (v.inventory_items ?? []).filter { ($0.inventory_item_id ?? $0.inventory?.id) != nil }
    guard !links.isEmpty else { return .noItem }
    if links.count == 1, let link = links.first {
      let qty = link.required_quantity?.value ?? 1
      if qty == 1, let id = link.inventory_item_id ?? link.inventory?.id { return .item(id) }
    }
    return .kit
  }
}

/// GET /partners/inventory-items/{id}/levels — only the partner's own location.
struct InventoryLevelsResponse: Decodable {
  struct Level: Decodable, Hashable {
    var id: String?
    let location_id: String
    var stocked_quantity: FlexibleDouble?
    var reserved_quantity: FlexibleDouble?
    var available_quantity: FlexibleDouble?
  }
  var inventory_levels: [Level]?
}

/// POST /partners/stores/{id}/products/{productId}
struct ProductUpdateBody: Encodable, Equatable {
  struct Image: Encodable, Equatable {
    var id: String?
    let url: String
  }
  let title: String
  let description: String
  var subtitle: String?
  var status: String?
  var thumbnail: String?
  /// Only sent when photos changed: existing ones keep their id.
  var images: [Image]?
}

enum ProductEditRules {
  /// The partner flips only between Draft and Live. A product waiting for
  /// review (or not approved) keeps its status: changing it here would skip
  /// JYT's review.
  static func statusChoices(_ status: String?) -> [String] {
    switch status {
    case "draft", "published": return ["draft", "published"]
    default: return []
    }
  }

  static func statusLabel(_ status: String) -> String {
    switch status {
    case "published": return "Live"
    case "draft": return "Draft"
    case "proposed": return "Waiting for review"
    case "rejected": return "Not approved"
    default: return status
    }
  }

  /// "", "12" → nil / 12; junk and negatives are a message.
  static func parseStock(_ raw: String) -> Result<Int?, StockError> {
    let t = raw.trimmingCharacters(in: .whitespaces)
    if t.isEmpty { return .success(nil) }
    guard let n = Int(t) else { return .failure(.notWhole) }
    guard n >= 0 else { return .failure(.negative) }
    return .success(n)
  }

  enum StockError: Error, Equatable {
    case notWhole, negative
    var message: String {
      switch self {
      case .notWhole: return "Stock must be a whole number, for example 10."
      case .negative: return "Stock can't be below zero."
      }
    }
  }

  /// Check the product fields before saving.
  static func productProblem(title: String) -> String? {
    title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Give the product a name." : nil
  }

  /// Parse each edited price box; a blank box leaves that price as it is.
  static func priceEdits(_ boxes: [String: String]) -> Result<[String: Double], FormProblem> {
    var out: [String: Double] = [:]
    for code in boxes.keys.sorted() {
      let t = (boxes[code] ?? "").trimmingCharacters(in: .whitespaces)
      if t.isEmpty { continue }
      guard let amount = AddProductForm.parsePrice(t) else {
        return .failure(FormProblem("Enter the \(code.uppercased()) price as a number, for example 2500."))
      }
      guard amount > 0 else { return .failure(FormProblem("The \(code.uppercased()) price must be more than zero.")) }
      out[code.lowercased()] = amount
    }
    return .success(out)
  }

  struct FormProblem: Error, Equatable {
    let message: String
    init(_ message: String) { self.message = message }
  }

  /// The photo list to save: existing photos keep their id, new ones are
  /// added, and the first is the thumbnail.
  static func images(existing: [ProductDetail.Image], keptURLs: [String], newURLs: [String]) -> [ProductUpdateBody.Image] {
    let byURL = Dictionary(existing.map { ($0.url, $0.id) }, uniquingKeysWith: { a, _ in a })
    let kept = keptURLs.map { ProductUpdateBody.Image(id: byURL[$0] ?? nil, url: $0) }
    return kept + newURLs.map { ProductUpdateBody.Image(id: nil, url: $0) }
  }
}

/// A product's photos as the edit screen starts with them: the thumbnail
/// first, then every image, without repeats.
extension ProductDetail {
  var photoURLs: [String] {
    var seen = Set<String>()
    var out: [String] = []
    for url in [thumbnail].compactMap({ $0 }) + (images ?? []).map(\.url) where !url.isEmpty {
      if seen.insert(url).inserted { out.append(url) }
    }
    return out
  }
}
