import Foundation

// Sending a finished run's goods onwards: where JYT said they go
// (`production_run.send_to`) and the hops recorded so far
// (`/partners/production-runs/:id/transfers`).

/// Where JYT said this run's goods go: one of our locations, or a customer
/// (then this is the shipping label only). Absent or null = not said yet.
/// Decoding never throws: an odd shape reads as empty fields, so it cannot
/// stop a run (or a list of runs) from loading.
struct RunSendTo: Codable, Hashable {
  /// "location" | "customer"
  var kind: String?
  var name: String?
  /// "City 176215"
  var summary: String?
  var location_id: String?
  var address_1: String?
  var address_2: String?
  var city: String?
  var province: String?
  var postal_code: String?
  var country_code: String?
  var phone: String?
  /// What a courier booking still needs ("pincode", "phone"…).
  var missing: [String]?

  enum CodingKeys: String, CodingKey {
    case kind, name, summary, location_id, address_1, address_2, city
    case province, postal_code, country_code, phone, missing
  }

  init(
    kind: String? = nil, name: String? = nil, summary: String? = nil,
    location_id: String? = nil, address_1: String? = nil, address_2: String? = nil,
    city: String? = nil, province: String? = nil, postal_code: String? = nil,
    country_code: String? = nil, phone: String? = nil, missing: [String]? = nil
  ) {
    self.kind = kind; self.name = name; self.summary = summary
    self.location_id = location_id; self.address_1 = address_1; self.address_2 = address_2
    self.city = city; self.province = province; self.postal_code = postal_code
    self.country_code = country_code; self.phone = phone; self.missing = missing
  }

  init(from decoder: Decoder) throws {
    guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
    func text(_ key: CodingKeys) -> String? {
      (try? c.decodeIfPresent(String.self, forKey: key)) ?? nil
    }
    kind = text(.kind)
    name = text(.name)
    summary = text(.summary)
    location_id = text(.location_id)
    address_1 = text(.address_1)
    address_2 = text(.address_2)
    city = text(.city)
    province = text(.province)
    postal_code = text(.postal_code)
    country_code = text(.country_code)
    phone = text(.phone)
    missing = (try? c.decodeIfPresent([String].self, forKey: .missing)) ?? nil
  }

  var isCustomer: Bool { kind == "customer" }

  /// The name on the parcel, with a plain fallback.
  var displayName: String {
    if let name, !name.isEmpty { return name }
    return isCustomer ? "Customer" : "JYT location"
  }

  /// Street lines, then "City, State Pincode"; empty lines dropped.
  var addressLines: [String] {
    let cityLine = [
      [city, province].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", "),
      postal_code ?? "",
    ].filter { !$0.isEmpty }.joined(separator: " ")
    return [address_1 ?? "", address_2 ?? "", cityLine].filter { !$0.isEmpty }
  }

  /// A courier can only be booked to a complete address.
  var canBookCourier: Bool { (missing ?? []).isEmpty }
}

/// One hop of a run's goods. Every field but the id optional: an odd row
/// must not hide the others.
struct RunGoodsTransfer: Codable, Identifiable, Hashable {
  struct Shipment: Codable, Hashable {
    var carrier: String?
    var awb: String?
    var tracking_number: String?
    var tracking_url: String?
    var label_url: String?
    var status: String?
  }

  let id: String
  var quantity: FlexibleDouble?
  var to_location_id: String?
  /// Set on the customer leg (no location then).
  var to_order_id: String?
  var reason: String?
  /// "draft" | "in_transit" | "delivered" | "cancelled"
  var status: String?
  /// "not_booked" | "booked" | "unresolved"
  var carrier_state: String?
  var shipment: Shipment?

  var statusText: String {
    switch status ?? "" {
    case "draft": return shipment == nil ? "Recorded" : "Booked"
    case "in_transit": return "On the way"
    case "delivered": return "Delivered"
    case "cancelled": return "Cancelled"
    default: return (status ?? "").replacingOccurrences(of: "_", with: " ").capitalized
    }
  }

  /// Where this hop went, named from the run's destination when it is the
  /// same place.
  func destinationText(sendTo: RunSendTo?) -> String {
    if to_location_id == nil, to_order_id != nil { return "Customer" }
    if let sendTo, !sendTo.isCustomer, sendTo.location_id == to_location_id {
      return sendTo.displayName
    }
    return "Another location"
  }
}

struct RunGoodsTransfersResponse: Codable {
  var goods_transfers: [RunGoodsTransfer]?
}

/// The couriers a run's goods can be booked on from "Send onwards", and the
/// rules the sheet applies. Kept out of the view so they can be tested.
enum RunSendOnwardsCarriers {
  /// Carrier ids the transfers route books with, in the order offered.
  static let ids: [String] = ["dtdc", "delhivery", "shiprocket"]

  /// (id, label) pairs for the picker: "DTDC", "Delhivery", "Shiprocket".
  static var options: [(id: String, label: String)] {
    ids.map { ($0, carrierLabel($0)) }
  }

  /// DTDC books on the weight entered (the server would otherwise assume a
  /// default), so a DTDC booking needs one.
  static func needsWeight(_ carrier: String?) -> Bool { carrier == "dtdc" }

  /// Whether the package is ready for `carrier`: a weight above 0 when the
  /// courier needs one.
  static func isPackageReady(carrier: String?, weightGrams: Int?) -> Bool {
    guard needsWeight(carrier) else { return true }
    return (weightGrams ?? 0) > 0
  }
}

/// `POST .../transfers`. No destination is sent: the server uses the one JYT
/// set on the run. No carrier = the hop is recorded without a booking.
struct CreateRunTransferBody: Codable {
  var carrier: String?
  var weight_grams: Int?
  var dimensions_cm: InventoryShipmentDimensions?
  var notes: String?
}

struct CreatedRunTransfer: Codable, Hashable {
  var transfer_id: String?
  var status: String?
  var carrier: String?
  var awb: String?
  var tracking_url: String?
  var label_url: String?
}

struct CreateRunTransferResponse: Codable {
  var goods_transfer: CreatedRunTransfer
}
