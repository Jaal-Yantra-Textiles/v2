import Foundation

// MARK: - Buying requests (#2856)
//
// A producer asks JYT to source something; invited suppliers quote on it.
// The iOS twin of partner-ui's hooks/api/partner-enquiries.tsx and
// routes/orders/common/enquiry-helpers.ts. The server scopes every read to
// the signed-in partner (one store): role=buyer is what I asked for,
// role=supplier is what I was invited to quote on (my own row only).
//
// Amounts decode through FlexibleDouble: a big-number column can arrive as a
// JSON number or a string.

enum EnquiryRole: String, CaseIterable, Identifiable, Hashable {
  case buyer, supplier
  var id: String { rawValue }
  var tabTitle: String { self == .buyer ? "Your requests" : "Sent to you" }
  var subtitle: String {
    switch self {
    case .buyer:
      return "What you asked JYT to source. Suppliers send their quotes here, and you accept and pay the one you want."
    case .supplier:
      return "Producers looking for what you make. Send a quote from your own store, or decline."
    }
  }
}

struct EnquiryPartnerRef: Codable, Hashable {
  let id: String
  var name: String?
  var handle: String?
}

struct EnquirySupplier: Codable, Hashable, Identifiable {
  let id: String
  let supplier_partner_id: String
  var supplier_partner: EnquiryPartnerRef?
  /// invited | quoted | declined
  let status: String
  var quote_id: String?
}

struct EnquiryQuoteLine: Codable, Hashable {
  let variant_id: String
  var product_id: String?
  var title: String?
  var thumbnail: String?
  var quantity: FlexibleDouble?
  var quoted_unit_amount: FlexibleDouble?
  var quoted_subtotal: FlexibleDouble?
}

struct EnquiryQuoteTax: Codable, Hashable {
  let status: String
  var total: FlexibleDouble?
  var inclusive: Bool?
}

struct EnquiryQuotePayment: Codable, Hashable {
  /// storefront | jyt_link
  var via: String?
  var order_id: String?
  var link_sent_at: Date?
}

struct EnquiryQuote: Codable, Hashable, Identifiable {
  let id: String
  let partner_id: String
  var supplier_name: String?
  let status: String
  var status_effective: String?
  var currency_code: String?
  var quoted_subtotal: FlexibleDouble?
  var quoted_freight: FlexibleDouble?
  var quoted_landed_total: FlexibleDouble?
  var tax: EnquiryQuoteTax?
  var gross_total: FlexibleDouble?
  var expires_at: Date?
  var accepted_cart_id: String?
  var payment: EnquiryQuotePayment?
  var lines: [EnquiryQuoteLine]?
  /// producer | customer. "customer" = emailed to the producer's own customer,
  /// who accepts and pays from that email. Absent on an older backend.
  var addressed_to: String?
  var sent_to_name: String?
  var sent_to_email: String?
  /// First time the link was opened; nil = not opened yet. Kept as a string so
  /// a date format change can never fail the whole decode.
  var viewed_at: String?

  var currency: String { currency_code ?? "inr" }

  var isToCustomer: Bool { addressed_to == "customer" }

  /// "Sent to Richa · opened" / "Accepted by Richa".
  var customerStatusLine: String {
    let who = (sent_to_name?.trimmingCharacters(in: .whitespaces)).flatMap { $0.isEmpty ? nil : $0 } ?? "your customer"
    if accepted_cart_id != nil { return "Accepted by \(who)" }
    return viewed_at != nil ? "Sent to \(who) · opened" : "Sent to \(who) · not opened yet"
  }

  /// The server's `status_effective` wins; otherwise status + expiry, with
  /// `<=` like the server.
  func effectiveStatus(now: Date = Date()) -> String {
    if let s = status_effective, !s.isEmpty { return s }
    if status != "active" { return status }
    if let expires_at, expires_at <= now { return "expired" }
    return "active"
  }

  /// Can the producer still press "Accept & pay"? Never on a quote sent to
  /// their customer: she accepts from her email (the server refuses it too).
  func canAccept(now: Date = Date()) -> Bool {
    !isToCustomer && accepted_cart_id == nil && effectiveStatus(now: now) == "active"
  }

  func money(_ value: FlexibleDouble?) -> String {
    guard let v = value?.value else { return "—" }
    return formatMoney(v, currencyCode: currency)
  }

  /// #2858: a quote shows its GST and the total the producer pays. Inclusive
  /// prices already hold the GST, so they read "included" and are never added
  /// again. With no GST worked out, say the payment adds it.
  var gstLine: (label: String, value: String, total: String?) {
    let gross = gross_total?.value != nil ? money(gross_total) : nil
    switch tax?.status {
    case "zero_rated_export": return ("GST", "None (export)", gross ?? "—")
    case "not_applicable": return ("GST", "Not applicable", gross ?? "—")
    case "calculated":
      if let t = tax?.total, t.value != nil, let gross {
        return tax?.inclusive == true
          ? ("GST (included)", money(t), gross)
          : ("GST", "+ \(money(t))", gross)
      }
    default: break
    }
    return ("GST", "Added when you pay", nil)
  }

  /// What the producer agrees to pay; without a GST figure, GST comes on top.
  var payTotal: String { gstLine.total ?? "\(money(quoted_landed_total)) + GST" }
}

struct PartnerEnquiry: Codable, Hashable, Identifiable {
  let id: String
  let buyer_partner_id: String
  var buyer_partner: EnquiryPartnerRef?
  let title: String
  var details: String?
  var quantity: FlexibleDouble?
  /// ISO-2, lower case.
  var destination_country_code: String?
  /// The producer's own customer the goods are for.
  var for_customer_name: String?
  /// Set = suppliers' quotes go to this customer, who pays the supplier
  /// directly. Nil = they go to the producer. All optional: older backends.
  var for_customer_email: String?
  var for_customer_phone: String?
  var ship_to_address_1: String?
  var ship_to_city: String?
  var ship_to_postal_code: String?
  /// producer | customer — the server's reading of the above.
  var quotes_go_to: String?

  /// Quotes on this request go to the producer's customer, not the producer.
  var quotesGoToCustomer: Bool {
    if let g = quotes_go_to { return g == "customer" }
    return !(for_customer_email?.trimmingCharacters(in: .whitespaces).isEmpty ?? true)
  }
  /// open | closed | cancelled
  let status: String
  var created_by_type: String?
  var created_at: Date?
  var updated_at: Date?
  /// As a supplier this holds only MY row.
  var suppliers: [EnquirySupplier]?
  /// Only on the buyer's read.
  var quotes: [EnquiryQuote]?

  /// "Qty 5 · to IN"
  var summaryLine: String {
    var parts: [String] = []
    if let q = quantity?.value { parts.append("Qty \(enquiryQuantityText(q))") }
    if let c = destination_country_code, !c.isEmpty { parts.append("to \(c.uppercased())") }
    return parts.joined(separator: " · ")
  }

  /// The supplier's own row: the server returns only mine, so the first.
  var mySupplierRow: EnquirySupplier? { suppliers?.first }

  var acceptedQuote: EnquiryQuote? { quotes?.first { $0.accepted_cart_id != nil } }

  /// The lowest landed total among quotes that still stand, compared only
  /// within one currency (lowest across INR and USD means nothing).
  func bestQuote(now: Date = Date()) -> BestQuote {
    let priced = (quotes ?? []).filter {
      $0.quoted_landed_total?.value != nil && $0.effectiveStatus(now: now) == "active"
    }
    guard !priced.isEmpty else { return .none }
    if Set(priced.map { $0.currency.lowercased() }).count > 1 { return .mixedCurrencies }
    let best = priced.min { ($0.quoted_landed_total?.value ?? 0) < ($1.quoted_landed_total?.value ?? 0) }!
    return .best(quoteID: best.id, label: best.money(best.quoted_landed_total))
  }
}

enum BestQuote: Equatable {
  case none
  case mixedCurrencies
  case best(quoteID: String, label: String)
}

struct PartnerEnquiryListResponse: Codable {
  let enquiries: [PartnerEnquiry]
  let count: Int
  var limit: Int?
  var offset: Int?
}

struct PartnerEnquiryDetailResponse: Codable {
  let enquiry: PartnerEnquiry
  let role: String
}

struct AcceptEnquiryQuoteResponse: Codable {
  var checkout_url: String?
  var payment_via: String?
}

func enquiryQuantityText(_ q: Double) -> String {
  let r = (q * 1000).rounded() / 1000
  return r == r.rounded() ? String(Int(r)) : String(r)
}

/// A supplier row's status in partner web's words. `forBuyer`: the producer
/// looking at who JYT asked ("Waiting for a quote"); otherwise the supplier
/// looking at their own row ("Waiting for your quote").
func enquirySupplierStatusLabel(_ status: String, forBuyer: Bool = false) -> String {
  switch status {
  case "invited": return forBuyer ? "Waiting for a quote" : "Waiting for your quote"
  case "quoted": return "Quoted"
  case "declined": return "Declined"
  default: return status.capitalized
  }
}
