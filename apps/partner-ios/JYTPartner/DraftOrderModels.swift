import Foundation

// Partner draft orders (#2717 follow-up), mirrored from the backend
// (apps/backend/src/api/partners/draft-orders + lib/partner-draft-orders.ts):
// a seller builds an order for a buyer, converts it, then takes payment.

/// A draft line as Medusa returns it.
struct DraftLine: Codable, Identifiable, Hashable {
  let id: String
  var title: String?
  var subtitle: String?
  var thumbnail: String?
  var variant_id: String?
  var product_id: String?
  var quantity: Int
  var unit_price: Double?
  var total: Double?
}

struct DraftOrderMetadata: Codable, Hashable {
  var customer_type: String?
  var company_name: String?
  var gstin: String?
  var note: String?
}

struct DraftOrder: Codable, Identifiable, Hashable {
  let id: String
  var display_id: Int?
  var status: String?
  var email: String?
  var currency_code: String?
  var created_at: Date?
  var total: Double?
  var subtotal: Double?
  var tax_total: Double?
  var shipping_total: Double?
  var customer: OrderCustomer?
  var shipping_address: OrderAddress?
  var items: [DraftLine]?
  var metadata: DraftOrderMetadata?

  var isBusiness: Bool { metadata?.customer_type == "business" }

  var buyerName: String {
    metadata?.company_name.flatMap { $0.isEmpty ? nil : $0 }
      ?? customer?.displayName
      ?? shipping_address?.name
      ?? email
      ?? "Customer"
  }
}

struct DraftOrderResponse: Codable {
  let draft_order: DraftOrder
}

// MARK: - Requests

enum CustomerKind: String, CaseIterable, Identifiable, Codable {
  case individual, business
  var id: String { rawValue }
  var label: String { self == .business ? "Business" : "Individual" }
}

struct DraftCustomerBody: Encodable, Equatable {
  var id: String?
  var type: String?
  var email: String?
  var first_name: String?
  var last_name: String?
  var phone: String?
  var company_name: String?
  var gstin: String?
}

struct DraftAddressBody: Encodable, Equatable {
  var address_1: String?
  var address_2: String?
  var city: String?
  var province: String?
  var postal_code: String?
  var country_code: String?
  var phone: String?
}

/// One line to add: from the catalogue (`variant_id`) or made on the way
/// (`new_product`). Encodes to exactly one of the two shapes the server takes.
struct DraftItemBody: Encodable, Equatable {
  struct NewProduct: Encodable, Equatable {
    let title: String
    let price: Double
  }
  var variant_id: String?
  var new_product: NewProduct?
  let quantity: Int
  var unit_price: Double?
}

struct CreateDraftOrderBody: Encodable {
  let customer: DraftCustomerBody
  let items: [DraftItemBody]
  var shipping_address: DraftAddressBody?
  var note: String?
}

struct EditDraftItemsBody: Encodable {
  struct Update: Encodable {
    let id: String
    var quantity: Int?
    var unit_price: Double?
  }
  var add: [DraftItemBody]?
  var update: [Update]?
}

struct ConvertedOrder: Codable {
  struct Ref: Codable { let id: String; var display_id: Int? }
  let order: Ref
}

/// POST /partners/orders/:id/payment-link
struct PaymentLinkResult: Codable {
  var sent: Bool?
  var preview: Bool?
  var to: String?
  var amount_due: String?
  var pay_url: String?
  var payment_collection_id: String?
}

/// POST /partners/orders/:id/mark-paid
struct MarkPaidResult: Codable {
  var preview: Bool?
  var amount: Double?
  var currency_code: String?
  var marked_paid: Bool?
}

/// A customer of the store, for the picker.
struct StoreCustomer: Codable, Identifiable, Hashable {
  let id: String
  var email: String?
  var first_name: String?
  var last_name: String?
  var phone: String?
  var company_name: String?

  var displayName: String {
    let name = [first_name, last_name].compactMap { $0 }.joined(separator: " ")
      .trimmingCharacters(in: .whitespaces)
    if let company = company_name, !company.isEmpty { return name.isEmpty ? company : "\(name) · \(company)" }
    return name.isEmpty ? (email ?? "Customer") : name
  }
}

struct StoreCustomerList: Codable {
  var customers: [StoreCustomer]?
}

/// GET /partners/orders/:id/shipping-options
struct OrderShippingOption: Codable, Identifiable, Hashable {
  let id: String
  var name: String?
  var provider_id: String?
  /// A courier the platform books on fulfilment (not "manual").
  var booksCourier: Bool {
    guard let p = provider_id?.lowercased() else { return false }
    return !p.contains("manual")
  }
}

struct OrderShippingOptionList: Codable {
  var shipping_options: [OrderShippingOption]?
}

/// POST /partners/orders/:id/fulfillments answers `{ order: <the new
/// FULFILMENT> }`: the key says order, the value is core's FulfillmentDTO.
struct FulfilledOrder: Codable {
  struct Fulfillment: Codable { let id: String }
  let order: Fulfillment
}
