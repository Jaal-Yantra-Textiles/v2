import Foundation

// Partner payments: what they've asked to be paid for (payment submissions),
// what has been paid out (internal payments), and the completed runs they
// can still claim. Contract: apps/backend/src/api/partners/payment-submissions/**
// and api/partners/[id]/payments. Mirrors the Android PaymentModels.kt.

struct PaymentSubmissionItem: Codable, Identifiable, Hashable {
  var id: String?
  var source_type: String?
  var design_id: String?
  var design_name: String?
  var task_name: String?
  var inventory_order_id: String?
  var inventory_order_name: String?
  var amount: Double?
  var quantity: Double?
  var unit_amount: Double?
  var production_run_ids: [String]?

  var label: String {
    if let name = design_name, !name.isEmpty { return name }
    if let name = task_name, !name.isEmpty { return name }
    if let name = inventory_order_name, !name.isEmpty { return name }
    if let id = inventory_order_id, !id.isEmpty { return id }
    return "Item"
  }
}

struct PaymentSubmission: Codable, Identifiable, Hashable {
  let id: String
  /// Draft | Pending | Under_Review | Approved | Rejected | Paid
  var status: String?
  var total_amount: Double?
  var currency: String?
  var submitted_at: Date?
  var reviewed_at: Date?
  var paid_at: Date?
  var rejection_reason: String?
  var notes: String?
  var created_at: Date?
  var items: [PaymentSubmissionItem]?
  /// The money already reached the partner. A request paid outside the app is
  /// LINKED to its payment and never settled on purpose (settling records the
  /// money twice), so its status stays Pending/Draft. Absent from older servers.
  var paid_in_full: Bool?
  var paid_amount: Double?

  private var paidOutside: Bool { paid_in_full == true && status != "Rejected" }
  var isDraft: Bool { status == "Draft" && !paidOutside }
  var isPaid: Bool { status == "Paid" || paidOutside }
  var amount: Double { total_amount ?? 0 }
  /// The status to SHOW: a request whose money arrived reads Paid.
  var displayStatus: String? { paidOutside ? "Paid" : status }
  var statusText: String { displayStatus ?? "—" }
  var statusLabel: String { statusText.replacingOccurrences(of: "_", with: " ") }
  var itemList: [PaymentSubmissionItem] { items ?? [] }

  func claimsRun(_ runId: String) -> Bool {
    itemList.contains { ($0.production_run_ids ?? []).contains(runId) }
  }
}

struct PaymentSubmissionListResponse: Codable {
  var payment_submissions: [PaymentSubmission]?
  var count: Int?
}

struct PaymentSubmissionResponse: Codable {
  let payment_submission: PaymentSubmission
}

struct PayableRun: Codable, Identifiable, Hashable {
  var run_id: String
  var design_id: String
  var design_name: String?
  var completed_at: Date?
  var payable_quantity: Double?
  var unit_amount: Double?
  var unit_is_derived: Bool?
  var amount: Double?
  /// What the run is paid in. Absent on older servers.
  var currency_code: String?
  /// clear | partly_billed | unknown | billed
  var billing_status: String?
  var design_has_open_submission: Bool?

  var id: String { run_id }
  var quantity: Double { payable_quantity ?? 0 }
  var rate: Double { unit_amount ?? 0 }
  var total: Double { amount ?? 0 }
  var derived: Bool { unit_is_derived == true }
}

struct PayableRunsResponse: Codable {
  var payable_runs: [PayableRun]?
}

/// A payout made to the partner (internal_payments).
struct PartnerPayment: Codable, Identifiable, Hashable {
  let id: String
  var amount: Double?
  var status: String?
  var payment_type: String?
  var payment_date: Date?
  var currency_code: String?
  var created_at: Date?
}

struct PartnerPaymentsResponse: Codable {
  var payments: [PartnerPayment]?
  var count: Int?
}

struct RateBand: Codable, Hashable {
  var quantity: Double
  var unit_amount: Double
}

/// POST /partners/payment-submissions — runs only from the app; nil fields
/// are omitted by the synthesized encoder.
struct CreatePaymentSubmissionBody: Codable {
  var design_ids: [String]
  var notes: String?
  var production_run_ids: [String: [String]]?
  var quantities: [String: Double]?
  var unit_amounts: [String: Double]?
  var cost_overrides: [String: Double]?
  var rate_breakdown: [String: [RateBand]]?
}

struct SubmitPaymentBody: Codable {
  var notes: String?
}

/// The web create screen's money rules (partner-ui payment-submission-create.tsx
/// + lib/payment-submission-money.ts), ported for runs. The app never lets a
/// partner type a rate or quantity, so every "hasTypedRate" there is false here.
enum PaymentClaim {
  static func cents(_ value: Double) -> Double {
    (value * 100).rounded() / 100
  }

  /// Why a run can't be picked, or nil. `partly_billed` is NOT a block (#1596).
  static func blockedReason(_ run: PayableRun) -> String? {
    if run.billing_status == "billed" { return "Already paid" }
    if run.design_has_open_submission == true {
      return "This design is already in an open request"
    }
    return nil
  }

  /// An agreed TOTAL already billed against: only a typed price can bill the rest.
  static func needsTypedPrice(_ run: PayableRun) -> Bool {
    run.derived && run.billing_status == "partly_billed"
  }

  private static func billsVerbatimTotal(_ run: PayableRun) -> Bool {
    run.derived && run.billing_status != "partly_billed"
  }

  /// What this run bills (runLineAmount with no typed rate).
  static func lineAmount(_ run: PayableRun) -> Double {
    if needsTypedPrice(run) { return 0 }
    if billsVerbatimTotal(run) { return run.total }
    return cents(run.quantity * run.rate)
  }

  /// Selectable in the app: not blocked, and bills something without a typed price.
  static func canClaim(_ run: PayableRun) -> Bool {
    blockedReason(run) == nil && lineAmount(run) > 0 && run.quantity > 0
  }

  /// One request is one sum of money, so its runs share a currency.
  static func sameCurrency(_ run: PayableRun, as chosen: [PayableRun]) -> Bool {
    chosen.allSatisfy { currencyCode($0.currency_code) == currencyCode(run.currency_code) }
  }

  /// Merges equal rates, sorted by rate; nil under two distinct rates.
  static func rateBands(_ entries: [RateBand]) -> [RateBand]? {
    var byRate: [Double: Double] = [:]
    for entry in entries where entry.quantity > 0 && entry.unit_amount > 0 {
      byRate[entry.unit_amount, default: 0] += entry.quantity
    }
    guard byRate.count >= 2 else { return nil }
    return byRate.sorted { $0.key < $1.key }
      .map { RateBand(quantity: cents($0.value), unit_amount: $0.key) }
  }

  /// One line per DESIGN: runs of a design collapse, quantities summed. A
  /// total-priced design goes on `cost_overrides` (never `unit_amounts`,
  /// which the server would multiply); one rate on `unit_amounts`; mixed
  /// rates as `rate_breakdown` bands instead of the total, never both.
  static func build(_ selected: [PayableRun], notes: String?) -> CreatePaymentSubmissionBody {
    var runIDs: [String: [String]] = [:]
    var designOrder: [String] = []
    var quantities: [String: Double] = [:]
    var totals: [String: Double] = [:]
    var rates: [String: Set<Double>] = [:]
    var priced: [String: [RateBand]] = [:]
    var verbatim = Set<String>()

    for run in selected {
      let design = run.design_id
      if runIDs[design] == nil { designOrder.append(design) }
      runIDs[design, default: []].append(run.run_id)
      quantities[design, default: 0] += run.quantity
      totals[design, default: 0] += lineAmount(run)
      rates[design, default: []].insert(run.rate)
      priced[design, default: []].append(
        RateBand(quantity: run.quantity, unit_amount: run.rate))
      if billsVerbatimTotal(run) { verbatim.insert(design) }
    }

    var unitAmounts: [String: Double] = [:]
    var costOverrides: [String: Double] = [:]
    var breakdown: [String: [RateBand]] = [:]
    for design in designOrder {
      let distinct = rates[design] ?? []
      if verbatim.contains(design) {
        costOverrides[design] = cents(totals[design] ?? 0)
      } else if distinct.count == 1 {
        unitAmounts[design] = distinct.first
      } else if let bands = rateBands(priced[design] ?? []) {
        breakdown[design] = bands
      } else {
        costOverrides[design] = cents(totals[design] ?? 0)
      }
    }

    let trimmed = notes?.trimmingCharacters(in: .whitespacesAndNewlines)
    return CreatePaymentSubmissionBody(
      design_ids: designOrder,
      notes: (trimmed?.isEmpty == false) ? trimmed : nil,
      production_run_ids: runIDs.isEmpty ? nil : runIDs,
      quantities: quantities.isEmpty ? nil : quantities,
      unit_amounts: unitAmounts.isEmpty ? nil : unitAmounts,
      cost_overrides: costOverrides.isEmpty ? nil : costOverrides,
      rate_breakdown: breakdown.isEmpty ? nil : breakdown
    )
  }
}
