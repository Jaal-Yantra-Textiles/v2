import Foundation

// The parcels of a design, read from its plan
// (`GET /partners/designs/:id/plan`, design owner only). Only the steps that
// carry a parcel are decoded; the rest of the plan stays on the web.

struct DesignPlanResponse: Codable {
  var plan: DesignPlan?
}

struct DesignPlan: Codable {
  var phases: [Phase]?

  struct Phase: Codable {
    /// "design" | "sample" | "full"
    var key: String?
    var steps: [Step]?
  }

  struct Step: Codable {
    var id: String?
    /// "fabric_courier" | "sample_courier" | "stage_courier" | "courier" …
    var key: String?
    var parcel: Parcel?
  }

  /// `boxOf` in the backend's `lib/design-plan.ts`: `carrier` is already a name.
  struct Parcel: Codable {
    var state: String?
    var carrier: String?
    var tracking_number: String?
    var tracking_url: String?
    var tracking_available: Bool?
  }

  /// Every parcel on the design, in the order of the plan.
  var parcels: [DesignParcelRow] {
    var rows: [DesignParcelRow] = []
    for phase in phases ?? [] {
      for step in phase.steps ?? [] {
        guard let parcel = step.parcel else { continue }
        let number = (parcel.tracking_number ?? "").trimmingCharacters(in: .whitespaces)
        rows.append(DesignParcelRow(
          id: step.id ?? "\(phase.key ?? "")-\(step.key ?? "")-\(rows.count)",
          title: DesignParcelRow.titles[step.key ?? ""] ?? "Parcel",
          phase: DesignParcelRow.phases[phase.key ?? ""],
          courier: carrierLabel(parcel.carrier),
          trackingNumber: number.isEmpty ? nil : number,
          link: ParcelWords.safeLink(parcel.tracking_url),
          status: ParcelWords.status(
            state: parcel.state, trackingNumber: number, trackingAvailable: parcel.tracking_available)
        ))
      }
    }
    return rows
  }
}

/// One parcel as the design screen shows it.
struct DesignParcelRow: Identifiable, Hashable {
  let id: String
  /// What this parcel is, in the partner web's words ("Send the sample to you").
  let title: String
  /// "Sample" | "Full order"; nil when the plan names neither.
  let phase: String?
  /// "India Post"; empty when no courier is named (handed over).
  let courier: String
  let trackingNumber: String?
  let link: URL?
  /// "Not sent yet", "On the way", "Tracking not available yet"…
  let status: String?

  /// "India Post · AWB 123", or nil when neither is known.
  var courierLine: String? {
    let parts = [courier.isEmpty ? nil : courier, trackingNumber.map { "AWB \($0)" }].compactMap { $0 }
    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }

  /// `partner.designs.activity.step.*`
  static let titles: [String: String] = [
    "fabric_courier": "Send the fabric to the maker",
    "sample_courier": "Send the sample to you",
    "stage_courier": "Send the pieces to the next maker",
    "courier": "Deliver to you",
  ]

  /// `partner.designs.activity.phase.*`
  static let phases: [String: String] = [
    "design": "Design",
    "sample": "Sample",
    "full": "Full order",
  ]
}
