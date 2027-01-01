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
  /// An India Post parcel booked through JYT. Nil for every other hop.
  var courier_booking: RunCourierBooking?
  /// Where the parcel is, as the server reads the courier. Nil on a run no
  /// producer asked for, and from older servers.
  var parcel: RunParcel?

  /// JYT has still to confirm this India Post parcel: nothing is booked yet.
  var isWaitingForJYT: Bool {
    guard status != "cancelled" else { return false }
    return carrier_state == "waiting_confirm" || courier_booking?.state == "waiting_confirm"
  }

  /// The courier's own word when the server gives one, else the hop's.
  var statusText: String {
    if status == "cancelled" { return "Cancelled" }
    if isWaitingForJYT { return ParcelWords.waitingForJYT }
    if let words = parcel?.statusText { return words }
    switch status ?? "" {
    case "draft": return shipment == nil ? "Recorded" : "Booked"
    case "in_transit": return "On the way"
    case "delivered": return "Delivered"
    default: return (status ?? "").replacingOccurrences(of: "_", with: " ").capitalized
    }
  }

  /// What the sender does now with an India Post parcel: wait, or (once JYT
  /// confirmed) print, pack and keep it ready. Nil for other hops.
  var bookingNote: String? {
    guard status != "cancelled", status != "delivered" else { return nil }
    if isWaitingForJYT { return ParcelWords.waitingNote }
    guard courier_booking?.state == "confirmed",
          let day = ParcelWords.longDate(courier_booking?.pickup_date),
          ["sent", "not_sent", nil].contains(parcel?.state)
    else { return nil }
    return "Print the label, pack the parcel and keep it ready for the postman on \(day)."
  }

  /// Where to follow the parcel: https only.
  var trackingLink: URL? {
    ParcelWords.safeLink(parcel?.tracking_link) ?? ParcelWords.safeLink(shipment?.tracking_url)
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
  /// How a parcel can go by India Post through JYT; null when it cannot.
  var india_post: RunIndiaPostOffer?
}

/// An India Post parcel in JYT's account, as a partner may know it.
struct RunCourierBooking: Codable, Hashable {
  /// "waiting_confirm" | "confirmed" | "cancelled"
  var state: String?
  /// "YYYY-MM-DD"
  var pickup_date: String?
}

/// One reading of a parcel (backend `fullfilled_orders/lib/parcel.ts`).
struct RunParcel: Codable, Hashable {
  /// "not_sent" | "sent" | "on_the_way" | "out_for_delivery" |
  /// "delivered_not_counted" | "received" | "lost"
  var state: String?
  var carrier_name: String?
  var tracking_number: String?
  var tracking_link: String?
  /// False: the courier has told us nothing about this parcel yet.
  var tracking_available: Bool?

  var statusText: String? {
    ParcelWords.status(state: state, trackingNumber: tracking_number, trackingAvailable: tracking_available)
  }
}

/// When India Post can collect (`pickupOffer` in the backend).
struct RunIndiaPostOffer: Codable, Hashable {
  var first_date: String?
  var today_before: String?
  var windows: [String]?

  /// The portal's own two lines: with the postman's hours when known.
  var pickupHint: String {
    let hours = (windows ?? []).filter { !$0.isEmpty }
    return hours.isEmpty
      ? "The postman collects it from you."
      : "The postman collects it from you between \(hours.joined(separator: ", "))."
  }
}

/// The words every screen uses for a parcel, the same as the partner web
/// (`partner.designs.activity.parcel.*`, `partner.workOrders.indiaPost.*`).
enum ParcelWords {
  static let waitingForJYT = "Waiting for JYT to confirm"
  static let waitingNote = "It isn't booked yet, so please wait. We'll message you when it's time to print and pack."
  static let noTracking = "Tracking not available yet"

  static let states: [String: String] = [
    "not_sent": "Not sent yet",
    "sent": "Sent",
    "on_the_way": "On the way",
    "out_for_delivery": "Out for delivery",
    "delivered_not_counted": "Delivered, not counted in yet",
    "received": "Received",
    "lost": "Lost on the way",
  ]

  /// A parcel with a number the courier has said nothing about reads
  /// "Tracking not available yet", never a state we do not know.
  static func status(state: String?, trackingNumber: String?, trackingAvailable: Bool?) -> String? {
    guard let state, let words = states[state] else { return nil }
    let numbered = !(trackingNumber ?? "").trimmingCharacters(in: .whitespaces).isEmpty
    if numbered, trackingAvailable == false, state != "received", state != "lost" { return noTracking }
    return words
  }

  /// https only, and nothing that carries a login.
  static func safeLink(_ raw: String?) -> URL? {
    let text = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty, text.count <= 500,
          let parts = URLComponents(string: text),
          parts.scheme?.lowercased() == "https",
          !(parts.host ?? "").isEmpty,
          parts.user == nil, parts.password == nil
    else { return nil }
    return parts.url
  }

  /// "2027-01-05" → "5 January 2027"; nil when it is not a date.
  static func longDate(_ ymd: String?) -> String? {
    guard let ymd else { return nil }
    let parser = DateFormatter()
    parser.locale = Locale(identifier: "en_US_POSIX")
    parser.timeZone = TimeZone(identifier: "Asia/Kolkata")
    parser.dateFormat = "yyyy-MM-dd"
    parser.isLenient = false
    guard ymd.count == 10, let date = parser.date(from: ymd) else { return nil }
    let out = DateFormatter()
    out.locale = Locale(identifier: "en_IN")
    out.timeZone = parser.timeZone
    out.dateFormat = "d MMMM yyyy"
    return out.string(from: date)
  }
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
  /// courier needs one, and for India Post all three box sizes too.
  static func isPackageReady(
    carrier: String?, weightGrams: Int?, dimensions: InventoryShipmentDimensions? = nil
  ) -> Bool {
    if carrier == indiaPost {
      let sizes = [dimensions?.length, dimensions?.breadth, dimensions?.height]
      return (weightGrams ?? 0) > 0 && sizes.allSatisfy { ($0 ?? 0) > 0 }
    }
    guard needsWeight(carrier) else { return true }
    return (weightGrams ?? 0) > 0
  }

  static let indiaPost = "india_post"

  /// India Post goes through JYT's account, so it is offered only when the
  /// server says it can be (`india_post` on the transfers read), to a
  /// location with a complete address, and never to a customer. With no
  /// answer from the server (offline, older server) it is not offered.
  static func offersIndiaPost(offer: RunIndiaPostOffer?, sendTo: RunSendTo?) -> Bool {
    guard offer != nil, let sendTo else { return false }
    return sendTo.kind == "location" && sendTo.canBookCourier
  }

  /// The picker's list: the couriers booked at once, then India Post when offered.
  static func options(offer: RunIndiaPostOffer?, sendTo: RunSendTo?) -> [(id: String, label: String)] {
    var list = options
    if offersIndiaPost(offer: offer, sendTo: sendTo) {
      list.append((id: indiaPost, label: carrierLabel(indiaPost)))
    }
    return list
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
  /// "waiting_confirm": sent to JYT's India Post account, nothing booked yet.
  var booking_stage: String?

  var isWaitingForJYT: Bool { booking_stage == "waiting_confirm" }
}

struct CreateRunTransferResponse: Codable {
  var goods_transfer: CreatedRunTransfer
}
