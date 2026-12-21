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
