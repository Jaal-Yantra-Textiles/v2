import Foundation

// MARK: - Add a material to a run or a design

// The partner (or maker) adds a material they are using: one picked from
// the catalog, or their OWN material — on their shelf, not in our catalog
// yet. Routes (apps/backend/src/api/partners):
//   GET  inventory-items/raw-materials?q=&limit=&offset=
//   POST production-runs/:id/materials
//   POST designs/:designId/materials   (only designs the partner owns)
// Body: EITHER `inventory_item_id` OR `material`, never both
// (inventory-items/raw-materials/validators.ts).
//
// The partner's price is recorded as PENDING. It changes no cost and no
// payment until an admin approves it.

/// The units the backend accepts for a local material.
enum MaterialUnit: String, CaseIterable, Identifiable {
  case meter = "Meter"
  case yard = "Yard"
  case kilogram = "Kilogram"
  case gram = "Gram"
  case piece = "Piece"
  case roll = "Roll"
  case other = "Other"

  var id: String { rawValue }
}

/// A new local material, as the route reads it. Every optional is left out
/// of the JSON when nil (synthesised `encodeIfPresent`); `LocalMaterialDraft`
/// turns blank fields into nil, so an empty field is never sent as "".
struct LocalMaterialInput: Encodable, Equatable {
  var name: String
  var description: String?
  var composition: String?
  var material_type: String?
  var color: String?
  var unit_of_measure: String?
  var width: String?
  var weight: String?
  var grade: String?
  var specifications: [String: String]?
  var price_per_unit: Double?
  var currency: String?
  var quantity_on_hand: Double?
  var photos: [String]?
}

/// Where the material comes from — the two cases the route accepts. An enum
/// so a body can never carry both (or neither).
enum MaterialSource: Equatable {
  case catalog(inventoryItemID: String)
  case local(LocalMaterialInput)
}

/// `POST .../materials` body.
struct AddMaterialBody: Encodable, Equatable {
  var source: MaterialSource
  /// Decimal on purpose: metres of cloth are fractional.
  var planned_quantity: Double?
  var note: String?

  private enum CodingKeys: String, CodingKey {
    case inventory_item_id, material, planned_quantity, note
  }

  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    switch source {
    case .catalog(let id):
      try c.encode(id, forKey: .inventory_item_id)
    case .local(let material):
      try c.encode(material, forKey: .material)
    }
    try c.encodeIfPresent(planned_quantity, forKey: .planned_quantity)
    try c.encodeIfPresent(note, forKey: .note)
  }
}

/// The run route's reply. Read leniently — the screen refetches the run
/// anyway, this only shapes the confirmation line.
struct AddRunMaterialResponse: Decodable {
  var inventory_item_id: String?
  var material_created: Bool?
  var added_to_design: Bool?
  var added_to_run: Bool?
  var materials: [RunMaterialAllocation]?
  var materials_constrained: Bool?
}

/// The design route's reply — only the flags; the design is refetched.
struct AddDesignMaterialResponse: Decodable {
  var inventory_item_id: String?
  var material_created: Bool?
  var added_to_design: Bool?
}

// MARK: - Form state

/// One free-form spec row, e.g. "GSM" = "120".
struct SpecRow: Identifiable, Equatable {
  let id = UUID()
  var key: String = ""
  var value: String = ""
}

/// What the "My own material" form holds, as typed. `input()` turns it into
/// the request: trims every field, drops blank ones, parses numbers.
struct LocalMaterialDraft: Equatable {
  var name = ""
  var materialType = ""
  var description = ""
  var composition = ""
  var color = ""
  var unit: MaterialUnit?
  var width = ""
  var weight = ""
  var grade = ""
  var specs: [SpecRow] = []
  var priceText = ""
  /// Empty until the sheet fills in the store's currency.
  var currency = ""
  var quantityOnHandText = ""

  /// Why the draft can't be sent yet, or nil when it can.
  var problem: String? {
    if Self.clean(name) == nil { return "Give the material a name." }
    if !priceText.isBlank, Self.nonNegative(priceText) == nil {
      return "Enter the price as a number, like 120 or 85.50."
    }
    if !quantityOnHandText.isBlank, Self.nonNegative(quantityOnHandText) == nil {
      return "Enter how much you have as a number, like 12.5."
    }
    let code = currency.trimmingCharacters(in: .whitespaces)
    if !code.isEmpty, code.count != 3 {
      return "Currency is a 3-letter code, like INR."
    }
    if Self.nonNegative(priceText) != nil, code.isEmpty { return "Say which currency the price is in, like INR." }
    return nil
  }

  /// The request body's `material`, or nil while `problem` is set.
  func input(photos: [String] = []) -> LocalMaterialInput? {
    guard problem == nil, let name = Self.clean(name) else { return nil }
    var specifications: [String: String] = [:]
    for row in specs {
      if let key = Self.clean(row.key), let value = Self.clean(row.value) {
        specifications[key] = value
      }
    }
    let price = Self.nonNegative(priceText)
    return LocalMaterialInput(
      name: name,
      description: Self.clean(description),
      composition: Self.clean(composition),
      material_type: Self.clean(materialType),
      color: Self.clean(color),
      unit_of_measure: unit?.rawValue,
      width: Self.clean(width),
      weight: Self.clean(weight),
      grade: Self.clean(grade),
      specifications: specifications.isEmpty ? nil : specifications,
      price_per_unit: price,
      // A currency only matters next to a price.
      currency: price == nil ? nil : Self.clean(currency)?.lowercased(),
      quantity_on_hand: Self.nonNegative(quantityOnHandText),
      photos: photos.isEmpty ? nil : photos
    )
  }

  /// Trimmed text, or nil when blank.
  static func clean(_ text: String) -> String? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.isEmpty ? nil : trimmed
  }

  /// A number ≥ 0 ("12,5" reads as 12.5), or nil.
  static func nonNegative(_ text: String) -> Double? {
    guard let value = parse(text), value >= 0 else { return nil }
    return value
  }

  /// A number > 0, or nil — the planned quantity.
  static func positive(_ text: String) -> Double? {
    guard let value = parse(text), value > 0 else { return nil }
    return value
  }

  private static func parse(_ text: String) -> Double? {
    let normalized = text
      .trimmingCharacters(in: .whitespaces)
      .replacingOccurrences(of: ",", with: ".")
    guard let value = Double(normalized), value.isFinite else { return nil }
    return value
  }
}

private extension String {
  var isBlank: Bool { trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
}

// MARK: - Catalog

/// One row of `GET partners/inventory-items/raw-materials` — a raw material
/// ↔ inventory item link. The partner's own local materials are included;
/// other partners' are not.
struct CatalogMaterialRow: Codable, Hashable, Identifiable {
  var inventory_item_id: String?
  var inventory_item: CatalogInventoryItem?
  var raw_materials: CatalogRawMaterial?

  var itemID: String? {
    let id = inventory_item_id ?? inventory_item?.id
    return (id ?? "").isEmpty ? nil : id
  }

  var id: String { itemID ?? UUID().uuidString }

  var displayName: String {
    raw_materials?.name ?? inventory_item?.title ?? inventory_item?.sku ?? "Material"
  }

  /// Colour · composition · width · unit — what tells two cloths apart.
  var detailLine: String {
    let rm = raw_materials
    return [rm?.color, rm?.composition, rm?.width, rm?.unit_of_measure, inventory_item?.sku]
      .compactMap { $0 }
      .filter { !$0.isEmpty }
      .joined(separator: "  ·  ")
  }

  /// One of the partner's own local materials.
  var isLocal: Bool {
    raw_materials?.metadata?.source == "partner_local"
      || inventory_item?.metadata?.source == "partner_local"
  }

  /// The partner's price on it is still waiting for approval.
  var pricePending: Bool {
    raw_materials?.metadata?.partner_price?.status == "pending"
  }
}

struct CatalogInventoryItem: Codable, Hashable {
  var id: String?
  var title: String?
  var sku: String?
  var metadata: LocalMaterialMetadata?

  private enum Keys: String, CodingKey { case id, title, sku, metadata }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    id = try? c.decodeIfPresent(String.self, forKey: .id)
    title = try? c.decodeIfPresent(String.self, forKey: .title)
    sku = try? c.decodeIfPresent(String.self, forKey: .sku)
    metadata = try? c.decodeIfPresent(LocalMaterialMetadata.self, forKey: .metadata)
  }
}

/// The raw material's descriptive fields. Each read on its own `try?`: a
/// number where a string is expected must not drop the row.
struct CatalogRawMaterial: Codable, Hashable {
  var id: String?
  var name: String?
  var color: String?
  var unit_of_measure: String?
  var composition: String?
  var width: String?
  var weight: String?
  var grade: String?
  var metadata: LocalMaterialMetadata?

  private enum Keys: String, CodingKey {
    case id, name, color, unit_of_measure, composition, width, weight, grade, metadata
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    func text(_ key: Keys) -> String? {
      if let s = try? c.decodeIfPresent(String.self, forKey: key) { return s }
      if let d = try? c.decodeIfPresent(Double.self, forKey: key) {
        return d.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(d)) : String(d)
      }
      return nil
    }
    id = text(.id)
    name = text(.name)
    color = text(.color)
    unit_of_measure = text(.unit_of_measure)
    composition = text(.composition)
    width = text(.width)
    weight = text(.weight)
    grade = text(.grade)
    metadata = try? c.decodeIfPresent(LocalMaterialMetadata.self, forKey: .metadata)
  }
}

/// The slice of `metadata` that marks a partner's local material
/// (lib/partner-local-materials.ts: source "partner_local", partner_price).
struct LocalMaterialMetadata: Codable, Hashable {
  struct PartnerPrice: Codable, Hashable {
    var status: String?
  }

  var source: String?
  var partner_price: PartnerPrice?

  private enum Keys: String, CodingKey { case source, partner_price }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    source = try? c.decodeIfPresent(String.self, forKey: .source)
    partner_price = try? c.decodeIfPresent(PartnerPrice.self, forKey: .partner_price)
  }
}

struct CatalogMaterialListResponse: Codable {
  var inventory_items: LenientArray<CatalogMaterialRow>
  var count: Int?
  var offset: Int?
  var limit: Int?
}
