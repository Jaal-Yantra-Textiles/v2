import Foundation

// "How it will sell": what a buyer will be able to do with each variant of a
// product that is still being created, from the create form's own state.
//
// A faithful port of partner-ui `src/lib/how-it-will-sell.ts` (#2992) and its
// en.json wording. Every sentence there was checked against a real local run
// (store API add to cart + completed orders), not assumed:
// - stock not tracked: always orderable, nothing reserved;
// - tracked, no backorder: the variant is created with 0 stock, so add to cart
//   is refused until stock is added, and again once stock reaches 0;
// - tracked + backorder: orderable at 0; stock goes below 0;
// - kit: one sale reserves `required_quantity` of each item; the store shows
//   floor(available / required) for sale;
// - kit ticked but no item picked: saved as an ordinary stock item of its own,
//   at 0, so it behaves like "tracked, no backorder";
// - a kit row with an item but no quantity is DROPPED on save;
// - two variants kitting the same item share it: a backorder on one can use up
//   the stock the other needs.
//
// Stock typed in the Variants step (#2992 "Stock" column): a tracked variant
// with N > 0 starts with N to sell ("inStock" / "backorderInStock"). The app
// writes it to the partner's own warehouse right after the product is saved,
// so it also works on a server without #2992's create-time stock.
//
// PURE. The Android twin is models/HowItWillSell.kt; keep the two in step.

enum SellStep: String, CaseIterable {
  case details, organize, options, variants, inventory

  /// en.json `products.create.howItSells.steps.*`
  var title: String {
    switch self {
    case .details: return "Details"
    case .organize: return "Organize"
    case .options: return "Options"
    case .variants: return "Variants"
    case .inventory: return "Inventory kits"
    }
  }
}

struct SellMsg: Equatable {
  let key: String
  var params: [String: String] = [:]
}

struct SellWarning: Equatable {
  let key: String
  var params: [String: String] = [:]
  let step: SellStep?
  var level = "warning"
}

/// One kit row as typed: the item picked (or not) and its quantity text.
struct SellKitRow: Equatable {
  var itemID: String?
  var requiredQuantity: String?
}

struct SellVariantInput: Equatable {
  var title: String
  var options: [String: String] = [:]
  var shouldCreate = true
  var manageInventory = false
  var allowBackorder = false
  var inventoryKit = false
  var inventory: [SellKitRow] = []
  /// Currency code (lower case) → the amount as typed.
  var prices: [String: String] = [:]
  /// App only: starting stock as typed. Empty = not set (starts at 0).
  var stockQuantity: String? = nil
}

/// The partner's stock of one item: what they hold minus what is reserved.
struct ItemStock: Equatable {
  let title: String
  let available: Double
}

struct VariantSale: Equatable {
  let title: String
  let options: [String: String]
  /// Price in the store's default currency, or nil when none is entered.
  let price: Double?
  let stock: SellMsg
  /// How many can be bought now; nil = no limit (not tracked or backorder).
  let available: Int?
  /// Add to cart works right after saving. nil = depends on stock we could not read.
  let canBuy: Bool?
}

enum HowItWillSell {
  /// JS `Number(v)` for what a form holds: blank → nil, junk → nil.
  static func num(_ raw: String?) -> Double? {
    guard let raw else { return nil }
    let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if t.isEmpty { return nil }
    guard let d = Double(t), d.isFinite else { return nil }
    return d
  }

  /// 12 → "12", 1.5 → "1.5" (how JS prints a number).
  static func plain(_ d: Double) -> String {
    if d == d.rounded(), abs(d) < 1e15 { return String(Int64(d)) }
    return String(d)
  }

  private struct KitRows {
    var valid: [(id: String, qty: Double)]
    var noQty: [SellKitRow]
  }

  private static func kitRows(_ v: SellVariantInput) -> KitRows {
    var valid: [(id: String, qty: Double)] = []
    var noQty: [SellKitRow] = []
    for r in v.inventory {
      guard let id = r.itemID, !id.isEmpty else { continue }
      let q = num(r.requiredQuantity) ?? 0
      if q > 0 { valid.append((id, q)) } else { noQty.append(r) }
    }
    return KitRows(valid: valid, noQty: noQty)
  }

  /// One variant, as a buyer will meet it.
  static func describeVariantSale(_ v: SellVariantInput, currency: String, items: [String: ItemStock]) -> VariantSale {
    let price = num(v.prices[currency.lowercased()] ?? nil)
    func sale(_ stock: SellMsg, _ available: Int?, _ canBuy: Bool?) -> VariantSale {
      VariantSale(title: v.title, options: v.options, price: price, stock: stock, available: available, canBuy: canBuy)
    }
    let backorder = v.allowBackorder

    if !v.manageInventory {
      return sale(SellMsg(key: "notTracked"), nil, true)
    }

    let valid = kitRows(v).valid
    if v.inventoryKit && !valid.isEmpty {
      let uses = valid.map { "\(plain($0.qty)) × \(items[$0.id]?.title ?? $0.id)" }.joined(separator: ", ")
      let counts: [Int?] = valid.map { r in
        guard let item = items[r.id] else { return nil }
        return Int((max(item.available, 0) / r.qty).rounded(.down))
      }
      let known = counts.allSatisfy { $0 != nil }
      let canSell: Int? = known ? counts.compactMap { $0 }.min() : nil

      if backorder {
        return sale(SellMsg(key: "kitBackorder", params: ["uses": uses]), nil, true)
      }
      guard let canSell else {
        return sale(SellMsg(key: "kitUnknown", params: ["uses": uses]), nil, nil)
      }
      return sale(SellMsg(key: "kit", params: ["uses": uses, "count": String(canSell)]), canSell, canSell > 0)
    }

    if v.inventoryKit {
      return backorder
        ? sale(SellMsg(key: "kitEmptyBackorder"), nil, true)
        : sale(SellMsg(key: "kitEmpty"), 0, false)
    }

    // Stock typed at create (#2992): a whole number above 0 counts, else 0.
    let qty = num(v.stockQuantity)
    let held: Int = {
      guard let qty, qty > 0, qty == qty.rounded(), qty < 1e9 else { return 0 }
      return Int(qty)
    }()

    if backorder {
      return held > 0
        ? sale(SellMsg(key: "backorderInStock", params: ["count": String(held)]), nil, true)
        : sale(SellMsg(key: "backorder"), nil, true)
    }
    if held > 0 {
      return sale(SellMsg(key: "inStock", params: ["count": String(held)]), held, true)
    }
    return sale(SellMsg(key: "startsAtZero"), 0, false)
  }

  /// The warnings for the whole product, each pointing at the step that fixes it.
  static func productSaleWarnings(
    variants all: [SellVariantInput], currency: String, items: [String: ItemStock], hasPhoto: Bool
  ) -> [SellWarning] {
    let variants = all.filter { $0.shouldCreate }
    let sales = variants.map { describeVariantSale($0, currency: currency, items: items) }
    var warnings: [SellWarning] = []
    func names(_ list: [String]) -> String { list.joined(separator: ", ") }

    let atZero = sales.filter { $0.stock.key == "startsAtZero" || $0.stock.key == "kitEmpty" }
    if !atZero.isEmpty {
      warnings.append(SellWarning(
        key: "soldOutAtStart",
        params: ["names": names(atZero.map(\.title)), "count": String(atZero.count)],
        step: .variants))
    }

    let kitShort = sales.filter { $0.stock.key == "kit" && $0.available == 0 }
    if !kitShort.isEmpty {
      warnings.append(SellWarning(
        key: "kitTooLittleStock", params: ["names": names(kitShort.map(\.title))], step: .inventory))
    }

    let noPrice = sales.filter { $0.price == nil }
    if !noPrice.isEmpty {
      warnings.append(SellWarning(
        key: "noPrice",
        params: ["names": names(noPrice.map(\.title)), "currency": currency.uppercased()],
        step: .variants))
    }

    let kitEmpty = variants.filter { $0.manageInventory && $0.inventoryKit && kitRows($0).valid.isEmpty }
    if !kitEmpty.isEmpty {
      warnings.append(SellWarning(
        key: "kitNothingPicked", params: ["names": names(kitEmpty.map(\.title))], step: .inventory))
    }

    let kitNoQty = variants.filter { $0.manageInventory && $0.inventoryKit && !kitRows($0).noQty.isEmpty }
    if !kitNoQty.isEmpty {
      warnings.append(SellWarning(
        key: "kitNoQuantity", params: ["names": names(kitNoQty.map(\.title))], step: .inventory))
    }

    // Two variants on the same kit item, one with backorder and one without.
    // Insertion order kept, as a JS Map iterates.
    let kitted = variants.filter { $0.manageInventory && $0.inventoryKit }
    var order: [String] = []
    var byItem: [String: [SellVariantInput]] = [:]
    for v in kitted {
      for r in kitRows(v).valid {
        if byItem[r.id] == nil { order.append(r.id) }
        byItem[r.id, default: []].append(v)
      }
    }
    for itemID in order {
      let users = byItem[itemID] ?? []
      let withBackorder = users.filter(\.allowBackorder)
      let without = users.filter { !$0.allowBackorder }
      if !withBackorder.isEmpty && !without.isEmpty {
        warnings.append(SellWarning(
          key: "sharedKitBackorder",
          params: [
            "item": items[itemID]?.title ?? itemID,
            "backorder": names(withBackorder.map(\.title)),
            "others": names(without.map(\.title)),
          ],
          step: .variants))
      }
    }

    if !hasPhoto {
      warnings.append(SellWarning(key: "noPhoto", step: .details))
    }
    return warnings
  }

  // MARK: - Wording (en.json `products.create.howItSells`)

  static let header = "How it will sell"
  static let intro = "This is what a buyer will see and be able to do. Nothing to fill in here: go back to any step to change it."
  static let previewHeader = "Shop preview"
  static let previewNote = "A simple preview. Your shop's real page looks a little different."
  static let addToCart = "Add to cart"
  static let soldOut = "Sold out"
  static let noPriceShort = "No price"
  static let noPhoto = "No photo"
  static let variantsHeader = "Each variant"
  static let warningsHeader = "Check before you save"
  static let allGood = "Nothing to fix. Each variant can be sold as it is."
  static let whereHeader = "Where it sells"
  static let noChannels = "Sold in: your store's default sales channel"
  static let shippingPending = "Ships with: your partner shipping profile (made when you save)"
  static let draftOrPublish = "Save as draft: buyers cannot see it yet. Publish: it shows in your store straight away."

  static func fixIt(_ step: SellStep) -> String { "Fix in \(step.title)" }
  static func shipping(_ profile: String) -> String { "Ships with: \(profile)" }

  static func fill(_ template: String, _ params: [String: String]) -> String {
    params.reduce(template) { $0.replacingOccurrences(of: "{{\($1.key)}}", with: $1.value) }
  }

  static let stockTemplates: [String: String] = [
    "notTracked": "Always available: stock is not tracked.",
    "startsAtZero": "Sold out: stock is 0. Type how many you have in the Stock box, or add stock after saving.",
    "backorder": "Can be ordered when stock is 0 (made to order). Stock can go below 0.",
    "kit": "Each sale uses {{uses}}. You can sell {{count}} with what you hold now.",
    "kitUnknown": "Each sale uses {{uses}}.",
    "kitBackorder": "Each sale uses {{uses}}. Can still be ordered when that runs out (made to order).",
    "kitEmpty": "Kit ticked but no items picked: it gets its own stock item at 0, so it is sold out until you add stock.",
    "kitEmptyBackorder": "Kit ticked but no items picked: it gets its own stock item. Can be ordered at 0 stock.",
    "inStock": "{{count}} in stock. Sold out when it reaches 0.",
    "backorderInStock": "{{count}} in stock. Can still be ordered at 0 (made to order); stock can go below 0.",
  ]

  static let warningTemplates: [String: String] = [
    // The web says "Stock column"; the app has a Stock box per variant.
    "soldOutAtStart": "{{names}} will show Sold out: stock is counted and is 0. Type how many you have in the Stock box on Variants. Made to order? Tick Allow backorder instead.",
    "kitTooLittleStock": "{{names}}: you do not hold enough of the kit item for one sale, so it shows Sold out.",
    "noPrice": "{{names}} has no {{currency}} price. Buyers in your store cannot add it to the cart without one.",
    "kitNothingPicked": "{{names}}: Has inventory kit is ticked but no item is picked. It will get its own stock item at 0 instead.",
    "kitNoQuantity": "{{names}}: a kit item has no quantity. An item without a quantity is left out when you save.",
    "sharedKitBackorder": "{{backorder}} and {{others}} use the same {{item}}. {{backorder}} can be ordered past your stock, which can leave {{others}} sold out.",
    "noPhoto": "No photo yet. Products with a photo sell much better.",
  ]

  static func stockText(_ m: SellMsg) -> String { fill(stockTemplates[m.key] ?? m.key, m.params) }
  static func warningText(_ w: SellWarning) -> String { fill(warningTemplates[w.key] ?? w.key, w.params) }

  /// The badge a variant gets: Add to cart, No price or Sold out.
  static func badge(_ s: VariantSale) -> (text: String, buyable: Bool) {
    let buyable = s.price != nil && s.canBuy != false
    if buyable { return (addToCart, true) }
    return (s.price == nil ? noPriceShort : soldOut, false)
  }
}
