import Foundation

// Advanced "Add a product": the same steps as partner web's create form
// (#2992) — Details → Organize → Options → Variants → (Inventory kits) →
// How it will sell — beside the quick "Add a product" form, which stays.
//
// PURE: the draft, the variant grid, shared-option linking and the create
// payload. The Android twin is models/AdvancedProductForm.kt.

// MARK: - Wire shapes the steps read

/// GET /partners/option-palettes — the shared (not exclusive) options.
struct OptionPalettesResponse: Decodable {
  struct Palette: Decodable, Hashable, Identifiable {
    struct Value: Decodable, Hashable, Identifiable {
      let id: String
      let value: String
      var hex: String?
      var custom: Bool?
    }
    let id: String
    let title: String
    var values: [Value]?
  }
  var palettes: [Palette]?
}

/// GET /partners/shipping-profiles. Only the top-level preview is read; it
/// is new with #2992 and absent on an older backend (then the box hides).
struct ShippingProfilesPreviewResponse: Decodable {
  struct Preview: Decodable, Equatable {
    var id: String?
    var name: String?
    /// "partner" | "house"
    var side: String?
    var visible: Bool?
  }
  var new_product_shipping_profile: Preview?
}

/// One pickable row for Organize: a type, collection, category or tag.
struct OrganizeChoice: Hashable, Identifiable {
  let id: String
  let label: String
}

struct ProductTypesResponse: Decodable {
  struct Row: Decodable { let id: String; var value: String? }
  var product_types: [Row]?
  var choices: [OrganizeChoice] { (product_types ?? []).map { .init(id: $0.id, label: $0.value ?? $0.id) } }
}

struct ProductCollectionsResponse: Decodable {
  struct Row: Decodable { let id: String; var title: String? }
  var collections: [Row]?
  var choices: [OrganizeChoice] { (collections ?? []).map { .init(id: $0.id, label: $0.title ?? $0.id) } }
}

struct ProductCategoriesResponse: Decodable {
  struct Row: Decodable { let id: String; var name: String? }
  var product_categories: [Row]?
  var choices: [OrganizeChoice] { (product_categories ?? []).map { .init(id: $0.id, label: $0.name ?? $0.id) } }
}

struct ProductTagsResponse: Decodable {
  struct Row: Decodable { let id: String; var value: String? }
  var product_tags: [Row]?
  var choices: [OrganizeChoice] { (product_tags ?? []).map { .init(id: $0.id, label: $0.value ?? $0.id) } }
}

/// GET /partners/inventory-items?include_products=true — kit pickers.
struct PartnerInventoryItemsResponse: Decodable {
  struct Item: Decodable, Hashable, Identifiable {
    let id: String
    var title: String?
    var sku: String?
    var stocked_quantity: FlexibleDouble?
    var reserved_quantity: FlexibleDouble?

    var label: String { title ?? sku ?? id }
  }
  var inventory_items: [Item]?

  /// Held minus reserved, by id: the kit "you can sell N" line.
  var itemStock: [String: ItemStock] {
    var out: [String: ItemStock] = [:]
    for item in inventory_items ?? [] {
      out[item.id] = ItemStock(
        title: item.label,
        available: (item.stocked_quantity?.value ?? 0) - (item.reserved_quantity?.value ?? 0))
    }
    return out
  }
}

// MARK: - The draft

struct OptionDraft: Equatable, Identifiable {
  var id = UUID()
  var title: String
  var values: [String]
  /// Set when added with "Use" from the shared options.
  var sharedID: String?
}

struct KitRowDraft: Equatable, Identifiable {
  var id = UUID()
  var itemID: String?
  var quantity: String = ""
}

struct VariantDraft: Equatable, Identifiable {
  /// The option values, in option order: what identifies the row.
  let key: [String]
  var title: String
  var options: [String: String]
  var shouldCreate = true
  var sku = ""
  /// In the store's currency, as typed.
  var price = ""
  var manageInventory = false
  var allowBackorder = false
  var inventoryKit = false
  var kit: [KitRowDraft] = []
  /// App only: starting stock, written to the partner's warehouse after save.
  var stock = ""

  var id: String { key.joined(separator: "\u{1F}") }
}

struct AdvancedProductDraft: Equatable {
  var title = ""
  var subtitle = ""
  var description = ""
  var typeID: String?
  var collectionID: String?
  var categoryIDs: [String] = []
  var tagIDs: [String] = []
  var options: [OptionDraft] = []
  var variants: [VariantDraft] = AdvancedProductForm.regenerate(options: [], productTitle: "", keeping: [])
}

/// How the shared option was matched: the payload links it by id.
struct SharedOption: Equatable {
  struct Value: Equatable { let id: String; let value: String }
  let id: String
  let title: String
  let values: [Value]
}

enum PayloadOption: Encodable, Equatable {
  case own(title: String, values: [String])
  case linked(id: String, valueIDs: [String])

  private enum Keys: String, CodingKey { case title, values, id, value_ids }
  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Keys.self)
    switch self {
    case .own(let title, let values):
      try c.encode(title, forKey: .title)
      try c.encode(values, forKey: .values)
    case .linked(let id, let valueIDs):
      try c.encode(id, forKey: .id)
      try c.encode(valueIDs, forKey: .value_ids)
    }
  }
}

/// POST /partners/stores/{id}/products (the full create body).
struct AdvancedProductBody: Encodable, Equatable {
  struct IDRef: Encodable, Equatable { let id: String }
  struct Image: Encodable, Equatable { let url: String }
  struct KitItem: Encodable, Equatable {
    let inventory_item_id: String
    let required_quantity: Double
  }
  struct Variant: Encodable, Equatable {
    let title: String
    let options: [String: String]
    var sku: String?
    let manage_inventory: Bool
    let allow_backorder: Bool
    let prices: [StoreProduct.Price]
    var inventory_items: [KitItem]?
  }

  let title: String
  var subtitle: String?
  var description: String?
  let status: String
  var thumbnail: String?
  var images: [Image]
  var type_id: String?
  var collection_id: String?
  var categories: [IDRef]
  var tags: [IDRef]?
  let options: [PayloadOption]
  let variants: [Variant]
}

enum AdvancedProductForm {
  static let maxVariants = 100

  private static func norm(_ s: String?) -> String {
    (s ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
  }

  /// Option rows that count: a title and at least one value.
  static func usableOptions(_ options: [OptionDraft]) -> [OptionDraft] {
    options.filter { !$0.title.trimmingCharacters(in: .whitespaces).isEmpty && !$0.values.isEmpty }
  }

  /// Every combination of the options, keeping what the partner already
  /// typed on a row that still exists. No options → one default variant.
  static func regenerate(options: [OptionDraft], productTitle: String, keeping old: [VariantDraft]) -> [VariantDraft] {
    let usable = usableOptions(options)
    if usable.isEmpty {
      let key = [AddProductForm.defaultValue]
      var v = old.first { $0.key == key } ?? VariantDraft(
        key: key, title: productTitle,
        options: [AddProductForm.defaultOption: AddProductForm.defaultValue])
      v.title = productTitle
      return [v]
    }
    let combos = usable.reduce([[String]()]) { acc, option in
      acc.flatMap { partial in option.values.map { partial + [$0] } }
    }
    return combos.map { combo in
      var options: [String: String] = [:]
      for (i, o) in usable.enumerated() { options[o.title] = combo[i] }
      if var existing = old.first(where: { $0.key == combo }) {
        existing.options = options
        return existing
      }
      return VariantDraft(key: combo, title: combo.joined(separator: " / "), options: options)
    }
  }

  static func combinationCount(_ options: [OptionDraft]) -> Int {
    usableOptions(options).reduce(1) { $0 * max($1.values.count, 1) }
  }

  /// "S, M, L" typed for an own option → its values (blanks, repeats dropped).
  static func ownValues(_ raw: String) -> [String] { AddProductForm.splitValues(raw) }

  /// A shared option a title names, or nil for the partner's own.
  static func findShared(_ title: String?, in shared: [SharedOption]) -> SharedOption? {
    let n = norm(title)
    guard !n.isEmpty else { return nil }
    return shared.first { norm($0.title) == n }
  }

  /// Port of partner-ui `linkSharedOptions`: an option is LINKED to the
  /// shared one (by id, with only the picked values) when EVERY value is on
  /// it; otherwise sent as typed, so nothing is dropped. Variant keys are
  /// renamed to the shared option's own spelling.
  static func linkSharedOptions(
    _ options: [(title: String, values: [String])],
    variants: [[String: String]],
    shared: [SharedOption]
  ) -> (options: [PayloadOption], variants: [[String: String]]) {
    var linked: [String: SharedOption] = [:]
    let payload: [PayloadOption] = options.filter { !$0.title.isEmpty }.map { option in
      guard let match = findShared(option.title, in: shared) else {
        return .own(title: option.title, values: option.values)
      }
      let ids = option.values.map { v in match.values.first { norm($0.value) == norm(v) }?.id }
      if ids.isEmpty || ids.contains(where: { $0 == nil }) {
        return .own(title: option.title, values: option.values)
      }
      linked[option.title] = match
      return .linked(id: match.id, valueIDs: ids.compactMap { $0 })
    }
    let outVariants = variants.map { options -> [String: String] in
      var next: [String: String] = [:]
      for (title, value) in options {
        guard let match = linked[title] else { next[title] = value; continue }
        next[match.title] = match.values.first { norm($0.value) == norm(value) }?.value ?? value
      }
      return next
    }
    return (payload, outVariants)
  }

  /// What blocks saving, in plain words; empty when it can be saved.
  static func stillNeeded(_ draft: AdvancedProductDraft) -> [String] {
    var out: [String] = []
    if draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      out.append("Give the product a name (Details).")
    }
    for o in draft.options where !o.title.trimmingCharacters(in: .whitespaces).isEmpty && o.values.isEmpty {
      out.append(o.sharedID != nil
        ? "Pick at least one \(o.title) value (Options)."
        : "Add at least one value to \(o.title) (Options).")
    }
    if draft.options.contains(where: { $0.title.trimmingCharacters(in: .whitespaces).isEmpty && !$0.values.isEmpty }) {
      out.append("Give every option a name (Options).")
    }
    let titles = draft.options.map { norm($0.title) }.filter { !$0.isEmpty }
    if Set(titles).count != titles.count { out.append("Two options have the same name (Options).") }
    if combinationCount(draft.options) > maxVariants {
      out.append("That makes more than \(maxVariants) variants. Use fewer values (Options).")
    }
    let chosen = draft.variants.filter(\.shouldCreate)
    if chosen.isEmpty { out.append("Pick at least one variant to sell (Variants).") }
    for v in chosen {
      let p = v.price.trimmingCharacters(in: .whitespaces)
      if !p.isEmpty && AddProductForm.parsePrice(p) == nil {
        out.append("\(v.title): the price is not a number (Variants).")
      }
      if v.manageInventory && !v.inventoryKit {
        if case .failure(let e) = ProductEditRules.parseStock(v.stock) {
          out.append("\(v.title): \(e.message) (Variants)")
        }
      }
    }
    return out
  }

  /// The form as the "How it will sell" step reads it.
  static func sellInputs(_ draft: AdvancedProductDraft, currency: String) -> [SellVariantInput] {
    draft.variants.map { v in
      SellVariantInput(
        title: v.title,
        options: v.options,
        shouldCreate: v.shouldCreate,
        manageInventory: v.manageInventory,
        allowBackorder: v.allowBackorder,
        inventoryKit: v.inventoryKit,
        inventory: v.kit.map { SellKitRow(itemID: $0.itemID, requiredQuantity: $0.quantity) },
        prices: [currency.lowercased(): v.price.replacingOccurrences(of: ",", with: "")],
        stockQuantity: v.manageInventory && !v.inventoryKit ? v.stock : nil)
    }
  }

  /// Whether the Inventory kits step is shown: only when a variant asks.
  static func needsKitStep(_ draft: AdvancedProductDraft) -> Bool {
    draft.variants.contains { $0.shouldCreate && $0.manageInventory && $0.inventoryKit }
  }

  /// The create body. `photoURLs` are already uploaded, first = thumbnail.
  static func body(
    _ draft: AdvancedProductDraft, currency: String, photoURLs: [String], publish: Bool, shared: [SharedOption]
  ) -> AdvancedProductBody {
    let title = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
    let usable = usableOptions(draft.options)
    let optionPairs: [(title: String, values: [String])]
    if usable.isEmpty {
      optionPairs = [(AddProductForm.defaultOption, [AddProductForm.defaultValue])]
    } else {
      optionPairs = usable.map { ($0.title.trimmingCharacters(in: .whitespaces), $0.values) }
    }
    let chosen = regenerate(options: draft.options, productTitle: title, keeping: draft.variants).filter(\.shouldCreate)
    // Trimmed titles as variant keys, to match the options sent.
    let variantOptions = chosen.map { v -> [String: String] in
      var o: [String: String] = [:]
      for (k, value) in v.options { o[k.trimmingCharacters(in: .whitespaces)] = value }
      return o
    }
    let linked = linkSharedOptions(optionPairs, variants: variantOptions, shared: shared)

    let variants = zip(chosen, linked.variants).map { v, options -> AdvancedProductBody.Variant in
      let isKit = v.manageInventory && v.inventoryKit
      let kit: [AdvancedProductBody.KitItem] = isKit ? v.kit.compactMap { row in
        guard let id = row.itemID, !id.isEmpty, let q = HowItWillSell.num(row.quantity), q > 0 else { return nil }
        return .init(inventory_item_id: id, required_quantity: q)
      } : []
      let sku = v.sku.trimmingCharacters(in: .whitespaces)
      let price = AddProductForm.parsePrice(v.price)
      let fallbackTitle = options.values.sorted().joined(separator: " / ")
      return AdvancedProductBody.Variant(
        title: v.title.isEmpty ? (title.isEmpty ? fallbackTitle : title) : v.title,
        options: options,
        sku: sku.isEmpty ? nil : sku,
        manage_inventory: v.manageInventory,
        allow_backorder: v.allowBackorder,
        prices: price.map { [StoreProduct.Price(amount: $0, currency_code: currency.lowercased())] } ?? [],
        // Only a kit sends rows: empty → Medusa makes the variant its own item.
        inventory_items: kit.isEmpty ? nil : kit)
    }

    func trimmedOrNil(_ s: String) -> String? {
      let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
      return t.isEmpty ? nil : t
    }
    return AdvancedProductBody(
      title: title,
      subtitle: trimmedOrNil(draft.subtitle),
      description: trimmedOrNil(draft.description),
      status: publish ? "published" : "draft",
      thumbnail: photoURLs.first,
      images: photoURLs.map { .init(url: $0) },
      type_id: draft.typeID,
      collection_id: draft.collectionID,
      categories: draft.categoryIDs.map { .init(id: $0) },
      tags: draft.tagIDs.isEmpty ? nil : draft.tagIDs.map { .init(id: $0) },
      options: linked.options,
      variants: variants)
  }

  /// Starting stock to write after the product exists: variant title →
  /// quantity, for tracked, non-kit variants with a number typed.
  static func startingStock(_ draft: AdvancedProductDraft) -> [String: Int] {
    var out: [String: Int] = [:]
    for v in draft.variants where v.shouldCreate && v.manageInventory && !v.inventoryKit {
      if case .success(let n?) = ProductEditRules.parseStock(v.stock), n > 0 { out[v.title] = n }
    }
    return out
  }

  /// The shipping profile box, in the web's words; nil = hide the box
  /// (an older backend that does not send the preview).
  static func shippingProfileText(_ p: ShippingProfilesPreviewResponse.Preview?) -> (title: String, detail: String)? {
    guard let p else { return nil }
    if p.side == "house" {
      return ("Shipped by Jaal Yantra", "Your products sell on the main store, so they use our shipping.")
    }
    if p.id == nil {
      return ("Partner Shipping Profile",
              "You do not have a shipping profile yet. It is made for you when you save this product. Nothing to choose here.")
    }
    return (p.name ?? "Partner Shipping Profile",
            "Every new product uses this profile, so your shipping options work for it at checkout.")
  }

  /// "How it will sell" → "Where it sells" shipping line.
  static func shippingLine(_ p: ShippingProfilesPreviewResponse.Preview?) -> String {
    guard let p else { return HowItWillSell.shippingPending }
    if p.side == "house" { return HowItWillSell.shipping("Jaal Yantra") }
    if p.id != nil { return HowItWillSell.shipping(p.name ?? "Partner Shipping Profile") }
    return HowItWillSell.shippingPending
  }
}

extension SharedOption {
  init(_ p: OptionPalettesResponse.Palette) {
    self.init(id: p.id, title: p.title, values: (p.values ?? []).map { .init(id: $0.id, value: $0.value) })
  }
}
