import Foundation

// The inventory-order API contract, mirrored from the backend
// (`apps/backend/src/api/partners/inventory-orders/`) and the partner-ui
// hooks (`apps/partner-ui/src/hooks/api/partner-inventory-orders.tsx`).
//
// The partner is the SUPPLIER here: they are commissioned to make/ship raw
// material (cloth, yarn, trim) and "complete" = record what was delivered,
// per line, with a delivery date and tracking number — the goods receipt
// the backend then receives against stock.

/// Lifecycle of an inventory order — the backend enum verbatim
/// (apps/backend/src/modules/inventory_orders/models/order.ts).
enum InventoryOrderStatus: String, Codable, CaseIterable {
  case pending = "Pending"
  case processing = "Processing"
  case readyForDelivery = "Ready for Delivery"
  case shipped = "Shipped"
  case delivered = "Delivered"
  case cancelled = "Cancelled"
  case partial = "Partial"

  var tint: String {
    switch self {
    case .pending: return "indigo"
    case .processing: return "orange"
    case .readyForDelivery: return "teal"
    case .shipped: return "blue"
    case .delivered: return "green"
    case .cancelled: return "gray"
    case .partial: return "orange"
    }
  }
}

/// One order line — these goods are cloth, yarn and trim, so quantity is a
/// REAL (metres/kilograms), not a count. `fulfilled` sums the line's
/// fulfillment records so the receipt can prefill what's already sent.
struct InventoryOrderLine: Codable, Identifiable, Hashable {
  let id: String
  var inventory_item_id: String?
  var quantity: Double
  var price: Double
  var extra_cost: Double?
  var metadata: [String: String]?
  var inventory_items: [InventoryItemSummary]?
  var line_fulfillments: [LineFulfillment]?

  /// The material's display name — raw-material name, else the inventory
  /// item's TITLE, else SKU. Items created from an order line (#2659) have a
  /// title and often no raw material or SKU; they all read "Material" before.
  var displayName: String {
    let item = inventory_items?.first
    if let name = item?.raw_materials?.first?.name, !name.isEmpty { return name }
    if let title = item?.title, !title.isEmpty { return title }
    if let sku = item?.sku, !sku.isEmpty { return sku }
    return "Material"
  }

  var fulfilled: Double {
    line_fulfillments?.reduce(0) { $0 + ($1.quantity ?? 0) } ?? 0
  }

  var outstanding: Double { max(quantity - fulfilled, 0) }
}

struct InventoryItemSummary: Codable, Hashable {
  var id: String?
  var sku: String?
  var title: String?
  var raw_materials: [RawMaterialSummary]?
}

struct RawMaterialSummary: Codable, Hashable {
  var id: String?
  var name: String?
}

struct LineFulfillment: Codable, Hashable {
  var id: String?
  var quantity: Double?
  var status: String?
}

/// The partner-side workflow state the commissioning flow tracks
/// (`partner_info` on the detail read).
struct InventoryOrderPartnerInfo: Codable, Hashable {
  var assigned_partner_id: String?
  var partner_name: String?
  var partner_status: String?
  var partner_started_at: Date?
  var partner_completed_at: Date?
  var delivery_date: Date?
  var tracking_number: String?
  var admin_notes: String?
  var workflow_tasks_count: Int?
}

/// An inventory order — the raw-material purchase the partner is
/// commissioned for. List and detail differ in which fields are populated;
/// everything the two disagree on is optional.
struct PartnerInventoryOrder: Codable, Identifiable, Hashable {
  let id: String
  var status: String
  var quantity: Double?
  var total_price: Double?
  var currency_code: String?
  var expected_delivery_date: Date?
  var order_date: Date?
  var is_sample: Bool?
  var order_lines: [InventoryOrderLine]?
  var partner_info: InventoryOrderPartnerInfo?
  /// Carrier shipments, newest first — detail read only.
  var shipments: [InventoryShipment]?
  /// The booking (not cancelled, not yet picked up) that stops another
  /// booking; nil when the partner may book. Detail read only.
  var open_booking: InventoryOpenBooking?
  /// #1752/#2659 — the partner's own proposal awaiting admin approval, if any.
  var pending_change: InventoryOrderPendingChange?
  var created_at: Date?
  var updated_at: Date?

  var statusEnum: InventoryOrderStatus? {
    InventoryOrderStatus(rawValue: status)
  }

  /// What the partner still owes on this order, summed over lines.
  var outstandingQuantity: Double {
    order_lines?.reduce(0) { $0 + $1.outstanding } ?? 0
  }
}

/// #1752/#2659 — a proposal the partner staged and an admin has not decided
/// yet. Nothing in it has touched the real lines.
struct InventoryOrderPendingChange: Codable, Hashable {
  var id: String
  var status: String?
  var proposed_lines: [ProposedOrderLine]?
  var submitted_at: Date?
}

/// A cloth the order does not list yet, named by the partner (#2659).
struct ProposedNewMaterial: Codable, Hashable {
  var name: String
  var color: String?
  var composition: String?
  var unit_of_measure: String?
}

/// One staged line. With `id` it edits/removes an existing line; without it,
/// it's a NEW item (`new_material`) the admin turns into inventory on approval.
struct ProposedOrderLine: Codable, Hashable {
  var id: String?
  var quantity: Double?
  var price: Double?
  var extra_cost: Double?
  var remove: Bool?
  var new_material: ProposedNewMaterial?
  var photos: [String]?
  /// Server handle for a new item; never sent by the app.
  var key: String?
}

/// `PUT /partners/inventory-orders/:id/order-lines` — the FULL desired line
/// set. Optionals encode as absent, so an edit never sends `key`.
struct ProposeOrderLinesBody: Encodable {
  struct Line: Encodable {
    var id: String?
    var quantity: Double?
    var price: Double?
    var extra_cost: Double?
    var remove: Bool?
    var new_material: ProposedNewMaterial?
    var photos: [String]?
  }
  var order_lines: [Line]
}

struct PartnerInventoryOrderListResponse: Codable {
  let inventory_orders: [PartnerInventoryOrder]
  let count: Int
  let limit: Int
  let offset: Int
}

/// `GET /partners/inventory-orders/:id/charges` — the applied charges and
/// what they make the order payable to (#1737). Folded server-side; the
/// direction of each row is the backend's, never re-derived here.
struct InventoryOrderChargesResponse: Codable {
  struct Charge: Codable, Identifiable, Hashable {
    let id: String
    let type: String
    let amount: Double
    var note: String?
    var direction: Int?
  }

  struct Totals: Codable, Hashable {
    var raises: Double?
    var lowers: Double?
    var net: Double?
  }

  var charges: [Charge]
  var totals: Totals?
  var goods_total: Double?
  var payable_ceiling: Double?
}

/// The complete (goods-receipt) payload —
/// `POST /partners/inventory-orders/:id/complete`.
struct CompleteInventoryOrderBody: Codable {
  struct Line: Codable {
    let order_line_id: String
    let quantity: Double
  }

  var notes: String?
  /// "YYYY-MM-DD" — the backend validator takes the date as a string.
  var deliveryDate: String?
  var trackingNumber: String?
  var lines: [Line]
}

// MARK: - Carrier shipments (#790)

/// A carrier shipment booked for the order — the `shipments` rows the
/// partner detail read returns, newest first (fullfilled_orders module,
/// models/inventory_shipment.ts).
struct InventoryShipment: Codable, Identifiable, Hashable {
  let id: String
  var carrier: String?
  var awb: String?
  var tracking_number: String?
  var tracking_url: String?
  var label_url: String?
  /// created → pickup_scheduled → picked_up → in_transit →
  /// out_for_delivery → delivered (or rto / cancelled).
  var status: String?
  /// "YYYY-MM-DD".
  var pickup_scheduled_date: String?
  /// Backend: false when "Book pickup" cannot work for this carrier (DTDC,
  /// India Post). Missing on older servers = allowed.
  var pickup_supported: Bool?
  var created_at: String?
  /// Only `manual_booking.requested_at` is read; the rest is ignored.
  var metadata: InventoryShipmentMetadata?
  /// Where a waiting India Post request stands: "booking" (our bot is
  /// booking it now), "awaiting_label" (booked; the team is fetching the
  /// label) or "requested" (the team books it by hand). Nil when not
  /// waiting, or from an older server. The only bot detail partners see.
  var booking_stage: String?

  /// A booked India Post parcel (AWB in hand, not cancelled). India Post
  /// does not collect, so the partner drops it at a post office.
  var isBookedIndiaPost: Bool {
    guard (carrier ?? "").lowercased() == "india_post" else { return false }
    let s = (status ?? "").lowercased()
    if s == "booking_pending" || s == "cancelled" { return false }
    return !((awb ?? tracking_number) ?? "").isEmpty
  }

  /// A manual-carrier request (India Post) our team has yet to book — no
  /// AWB, no label, no pickup. Staff fill those in and it becomes `created`.
  var isBookingPending: Bool { (status ?? "").lowercased() == "booking_pending" }

  /// When the booking was requested: `metadata.manual_booking.requested_at`,
  /// else the row's `created_at`.
  var bookingRequestedAt: String? {
    let requested = metadata?.manual_booking?.requested_at
    if let requested, !requested.isEmpty { return requested }
    return created_at
  }
}

/// The slice of a shipment's free-form `metadata` the app reads. Decoded
/// leniently: an unexpected shape yields nil instead of failing the whole
/// order detail.
struct InventoryShipmentMetadata: Codable, Hashable {
  struct ManualBooking: Codable, Hashable {
    var requested_at: String?

    init(requested_at: String? = nil) { self.requested_at = requested_at }

    init(from decoder: Decoder) throws {
      let c = try? decoder.container(keyedBy: CodingKeys.self)
      requested_at = (try? c?.decodeIfPresent(String.self, forKey: .requested_at)) ?? nil
    }
  }

  var manual_booking: ManualBooking?

  init(manual_booking: ManualBooking? = nil) { self.manual_booking = manual_booking }

  init(from decoder: Decoder) throws {
    let c = try? decoder.container(keyedBy: CodingKeys.self)
    manual_booking = (try? c?.decodeIfPresent(ManualBooking.self, forKey: .manual_booking)) ?? nil
  }
}

/// Shown under a booked India Post shipment.
let indiaPostDropOffHint = "Print the label and drop the parcel at your post office. India Post doesn't pick up."

/// The note under a "Booking requested" row, chosen by `booking_stage`.
/// A missing or unknown stage (older servers) reads as "requested".
/// Mirrors partner-ui `bookingPendingNoteKey` in `lib/carrier-label.ts`.
func bookingPendingNote(stage: String?, carrierName: String) -> String {
  switch (stage ?? "").lowercased() {
  case "booking":
    return "Booking with India Post. This takes about a minute."
  case "awaiting_label":
    return "Booked with India Post. The AWB and label will appear here soon."
  default:
    return "We're booking this with \(carrierName). The AWB and label will appear here."
  }
}

/// Human name for a carrier id stored on a shipment row ("india_post" →
/// "India Post"); unknown ids are title-cased so a new backend carrier never
/// shows as a raw snake_case id. Mirrors partner-ui `lib/carrier-label.ts`.
func carrierLabel(_ id: String?) -> String {
  let key = (id ?? "").trimmingCharacters(in: .whitespaces).lowercased()
  if key.isEmpty { return "" }
  let known = [
    "shiprocket": "Shiprocket",
    "delhivery": "Delhivery",
    "dtdc": "DTDC",
    "india_post": "India Post",
  ]
  if let label = known[key] { return label }
  return key
    .split(whereSeparator: { $0 == "_" || $0 == "-" || $0 == " " })
    .map { $0.prefix(1).uppercased() + $0.dropFirst() }
    .joined(separator: " ")
}

/// One carrier from `GET .../shipment-carriers`. `booking` is "api" (booked
/// by the server, AWB returned) or "manual" (our team books it, e.g. India
/// Post); `rates` / `pickup` say whether "Get rates" and a pickup date apply.
struct InventoryShipmentCarrier: Codable, Hashable, Identifiable {
  let id: String
  var label: String?
  var booking: String?
  var rates: Bool?
  var pickup: Bool?

  var displayName: String {
    if let label, !label.isEmpty { return label }
    return carrierLabel(id)
  }
  var isManual: Bool { booking == "manual" }
  var supportsRates: Bool { rates == true }
  var supportsPickup: Bool { pickup == true }

  /// Offered while the list loads or if it fails — the two carriers this
  /// screen had before the list came from the server.
  static let fallback: [InventoryShipmentCarrier] = [
    InventoryShipmentCarrier(id: "shiprocket", label: "Shiprocket", booking: "api", rates: true, pickup: true),
    InventoryShipmentCarrier(id: "delhivery", label: "Delhivery", booking: "api", rates: false, pickup: true),
  ]
}

/// A booking on the order that is not cancelled and not yet picked up. While
/// one exists the partner cannot book another (the server answers 409).
struct InventoryOpenBooking: Codable, Hashable {
  var id: String
  var carrier: String?
  var awb: String?
  var status: String?

  /// Fallback wording when the server sends no message.
  var message: String {
    let name = carrierLabel(carrier ?? "")
    let ref = (awb?.isEmpty == false) ? " (AWB \(awb!))" : ""
    return "This order already has an open \(name.isEmpty ? "courier" : name) booking\(ref). Cancel it before booking another shipment."
  }
}

struct InventoryShipmentCarriersResponse: Codable {
  var carriers: [InventoryShipmentCarrier]
  var open_booking: InventoryOpenBooking?
  var open_booking_message: String?

  /// What to show instead of the form, or nil when booking is allowed.
  var blockedMessage: String? {
    guard let open_booking else { return nil }
    return open_booking_message ?? open_booking.message
  }
}

/// A string or a number in JSON — Shiprocket courier ids arrive as either.
struct LenientID: Codable, Hashable {
  let value: String

  init(_ value: String) { self.value = value }

  init(from decoder: Decoder) throws {
    let c = try decoder.singleValueContainer()
    if let s = try? c.decode(String.self) {
      value = s
    } else if let i = try? c.decode(Int.self) {
      value = String(i)
    } else if let d = try? c.decode(Double.self) {
      value = CompletionSplit.format(d)
    } else {
      value = ""
    }
  }

  func encode(to encoder: Encoder) throws {
    var c = encoder.singleValueContainer()
    try c.encode(value)
  }
}

/// One courier option from `GET .../shiprocket-rates`.
struct InventoryShippingRate: Codable, Hashable, Identifiable {
  var courier_id: LenientID?
  var courier_name: String?
  var amount: Double
  var currency_code: String?
  var estimated_days: Double?
  var is_recommended: Bool?

  var id: String { courier_id?.value ?? courier_name ?? "\(amount)" }
}

struct InventoryShippingRatesResponse: Codable {
  var origin_pincode: String?
  var destination_pincode: String?
  var weight_grams: Double?
  var cod: Bool?
  var rates: [InventoryShippingRate]
}

struct InventoryShipmentDimensions: Codable, Hashable {
  var length: Double?
  var breadth: Double?
  var height: Double?

  var isEmpty: Bool { length == nil && breadth == nil && height == nil }
}

/// `POST .../shipment` — everything optional except the carrier; the
/// backend falls back to the order's defaults for weight/size.
struct CreateInventoryShipmentBody: Codable {
  var carrier: String
  var weight_grams: Int?
  var dimensions_cm: InventoryShipmentDimensions?
  var preferred_courier_id: String?
  /// "YYYY-MM-DD".
  var pickup_date: String?
  /// "HH:mm" — Delhivery won't book a pickup without one (server default 14:00).
  var pickup_time: String?
  /// For manual carriers (India Post): anything our team should know. Max 500.
  var notes: String?
  /// Rupees, > 0. Left out, the server declares the order total.
  var declared_value: Double?
  /// 12 digits (spaces/dashes stripped server-side). Required by the server
  /// when the parcel is declared above ₹50,000.
  var eway_bill: String?
}

/// The workflow's result (create-inventory-order-shipment.ts): the
/// provider's shipment refs plus the scheduled pickup, if one was booked.
struct CreatedInventoryShipment: Codable, Hashable {
  struct Pickup: Codable, Hashable {
    var scheduled_date: String?
  }
  var awb: String?
  var tracking_number: String?
  var tracking_url: String?
  var label_url: String?
  var pickup: Pickup?
  /// The shipment row id — fetch a fresh label or book the pickup later with it.
  var shipment_id: String?
  /// Why the requested pickup was NOT booked, in the carrier's words.
  var pickup_error: String?
  /// Manual carriers (India Post) return the requested row instead:
  /// `{ id, carrier, status: "booking_pending", awb: null, pending: true }`.
  var id: String?
  var carrier: String?
  var status: String?
  var pending: Bool?
  /// "booking" when our India Post bot took the request, else "requested".
  var booking_stage: String?
}

/// GET …/shipments/:id/label — a fresh link (Delhivery's PDF lasts 24 hours).
struct InventoryShipmentLabel: Codable {
  var label_url: String?
  var format: String?
  var expires_in_hours: Int?
}

struct BookInventoryPickupBody: Codable {
  var pickup_date: String
  var pickup_time: String
}

struct InventoryPickupBooking: Codable {
  var scheduled: Bool
  var pickup_date: String?
  var pickup_time: String?
  /// The carrier's reason when it refused.
  var reason: String?
}

struct BookInventoryPickupResponse: Codable {
  let pickup: InventoryPickupBooking
}

struct CreateInventoryShipmentResponse: Codable {
  let shipment: CreatedInventoryShipment
}

// MARK: - Incoming deliveries (#2286)

// Goods delivered TO this partner's warehouse, whoever supplies them.
// Deliberately no prices. Shapes mirror
// apps/backend/src/api/partners/lib/incoming-deliveries.ts.

struct IncomingDeliveryLine: Codable, Identifiable, Hashable {
  let id: String
  var name: String?
  var unit: String?
  var ordered: Double
  var received: Double
  var outstanding: Double
}

struct IncomingDelivery: Codable, Identifiable, Hashable {
  let id: String
  var status: String
  var order_date: Date?
  var expected_delivery_date: Date?
  var is_sample: Bool?
  /// The supplier's warehouse name — the only "who sends this" there is.
  var from: String?
  /// Free metadata on the backend, so it may be a number.
  var invoice_number: LenientID?
  var lines: [IncomingDeliveryLine]
  var outstanding: Double
  var fully_received: Bool?
  var can_confirm: Bool?
  /// "not_dispatched" | "fully_received" | null.
  var cannot_confirm_reason: String?
  var created_at: Date?

  var statusEnum: InventoryOrderStatus? { InventoryOrderStatus(rawValue: status) }
}

struct IncomingDeliveriesResponse: Codable {
  let incoming_deliveries: [IncomingDelivery]
  var count: Int?
  /// The partner's home warehouse; null = none linked.
  var location_id: String?
}

/// `POST /partners/incoming-deliveries/:orderId/receive`.
struct ReceiveIncomingBody: Codable {
  struct Line: Codable {
    let order_line_id: String
    let quantity: Double
  }
  var lines: [Line]
  var notes: String?
}
