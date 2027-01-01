import SwiftUI

/// "Send onwards" on a finished or completed run: where JYT said the goods
/// go (read-only), the action to send them there, and the hops so far.
/// With no destination set there is nothing to pick: the partner asks JYT.
struct RunSendOnwardsSection: View {
  let runID: String
  let sendTo: RunSendTo?

  @State private var transfers: [RunGoodsTransfer] = []
  /// How India Post can collect for this run; nil = not offered.
  @State private var indiaPost: RunIndiaPostOffer?
  @State private var showSheet = false

  /// Finished or completed, never cancelled.
  static func shows(for run: ProductionRun) -> Bool {
    guard run.status != "cancelled" else { return false }
    return run.finished_at != nil || run.status == "completed"
  }

  var body: some View {
    Section {
      if let sendTo {
        RunSendToAddress(sendTo: sendTo)
        if !sendTo.canBookCourier {
          Label(
            "A courier cannot be booked until JYT completes this address. You can still record sending it without a courier.",
            systemImage: "exclamationmark.triangle"
          )
          .font(.footnote)
          .foregroundStyle(.orange)
        }
        Button {
          showSheet = true
        } label: {
          Label("Send onwards", systemImage: "shippingbox")
        }
      } else {
        Label("Ask JYT where to send this", systemImage: "questionmark.circle")
          .foregroundStyle(.secondary)
      }
      ForEach(transfers) { transfer in
        RunTransferRow(transfer: transfer, sendTo: sendTo)
      }
    } header: {
      Text("Send onwards")
    } footer: {
      if sendTo == nil {
        Text("JYT has not set a destination for this work yet.")
      }
    }
    .task { await loadTransfers() }
    .sheet(isPresented: $showSheet) {
      if let sendTo {
        RunSendOnwardsSheet(runID: runID, sendTo: sendTo, indiaPost: indiaPost) {
          Task { await loadTransfers() }
        }
      }
    }
  }

  /// A failed read leaves the list as it was; the run itself still reads.
  @MainActor
  private func loadTransfers() async {
    if let page = try? await PartnerAPI.shared.runGoodsTransfersPage(runId: runID) {
      transfers = page.goods_transfers ?? []
      indiaPost = page.india_post
    }
  }
}

/// The destination as it goes on the parcel.
private struct RunSendToAddress: View {
  let sendTo: RunSendTo

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack {
        Text(sendTo.displayName).font(.body.weight(.medium))
        Spacer()
        Text(sendTo.isCustomer ? "Customer" : "Location")
          .font(.caption2)
          .padding(.horizontal, 6)
          .padding(.vertical, 2)
          .background(Color.gray.opacity(0.15), in: Capsule())
          .foregroundStyle(.secondary)
      }
      ForEach(sendTo.addressLines, id: \.self) { line in
        Text(line).font(.footnote).foregroundStyle(.secondary)
      }
      if let phone = sendTo.phone, !phone.isEmpty {
        Text(phone).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
      }
      Text("Set by JYT").font(.caption).foregroundStyle(.tertiary)
    }
  }
}

/// One parcel: what it is, where it stands, its courier and number, and a
/// link to follow it. Shared by a run's hops and a design's parcels.
struct ParcelRow: View {
  let title: String
  var caption: String?
  let status: String?
  let courierLine: String?
  let link: URL?
  var statusIsProblem = false
  var note: String?
  var labelLink: URL?

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack(alignment: .firstTextBaseline) {
        Text(title).font(.body)
        Spacer()
        if let status, !status.isEmpty {
          Text(status)
            .font(.caption)
            .multilineTextAlignment(.trailing)
            .foregroundStyle(statusIsProblem ? Color.red : Color.secondary)
        }
      }
      if let caption, !caption.isEmpty {
        Text(caption).font(.caption).foregroundStyle(.secondary)
      }
      if let courierLine, !courierLine.isEmpty {
        Text(courierLine)
          .font(.footnote)
          .monospaced()
          .foregroundStyle(.secondary)
          .textSelection(.enabled)
      }
      if let note, !note.isEmpty {
        Text(note).font(.caption).foregroundStyle(.secondary)
      }
      if let link {
        Link("Track", destination: link).font(.footnote)
      }
      if let labelLink {
        Link("Open label", destination: labelLink).font(.footnote)
      }
    }
    .padding(.vertical, 2)
  }
}

private struct RunTransferRow: View {
  let transfer: RunGoodsTransfer
  let sendTo: RunSendTo?

  var body: some View {
    ParcelRow(
      title: title,
      status: transfer.statusText,
      courierLine: courierLine,
      link: transfer.trackingLink,
      statusIsProblem: transfer.status == "cancelled",
      note: transfer.bookingNote,
      labelLink: ParcelWords.safeLink(transfer.shipment?.label_url))
  }

  /// "India Post · AWB 123"; a hop with no courier says so.
  private var courierLine: String {
    guard let shipment = transfer.shipment else {
      return transfer.isWaitingForJYT ? carrierLabel(RunSendOnwardsCarriers.indiaPost) : "No courier"
    }
    let number = [shipment.awb, shipment.tracking_number]
      .compactMap { $0 }.first { !$0.isEmpty }
    return [
      shipment.carrier.map { carrierLabel($0) }.flatMap { $0.isEmpty ? nil : $0 },
      number.map { "AWB \($0)" },
    ].compactMap { $0 }.joined(separator: " · ")
  }

  private var title: String {
    let to = transfer.destinationText(sendTo: sendTo)
    guard let qty = transfer.quantity?.value else { return to }
    return "\(ProfitShareSheet.quantity(qty)) × to \(to)"
  }
}

/// Weight and size, then either book a courier or record the hop without
/// one. The destination is the one JYT set; it is not sent, the server
/// uses the run's own.
struct RunSendOnwardsSheet: View {
  let runID: String
  let sendTo: RunSendTo
  /// India Post through JYT, when the server offers it for this run.
  var indiaPost: RunIndiaPostOffer?
  var onDone: () -> Void

  @Environment(\.dismiss) private var dismiss

  /// "" = record without a courier.
  private static let noCourier = ""
  private var carriers: [(id: String, label: String)] {
    RunSendOnwardsCarriers.options(offer: indiaPost, sendTo: sendTo)
  }
  /// India Post is not booked from here: the parcel is sent to JYT, who confirm it.
  private var byIndiaPost: Bool { carrier == RunSendOnwardsCarriers.indiaPost }
  private var dimensions: InventoryShipmentDimensions {
    InventoryShipmentDimensions(
      length: positive(length), breadth: positive(breadth), height: positive(height))
  }

  @State private var carrier = RunSendOnwardsSheet.noCourier
  @State private var weightKg = ""
  @State private var length = ""
  @State private var breadth = ""
  @State private var height = ""
  @State private var notes = ""
  @State private var submitting = false
  @State private var submitError: String?
  @State private var created: CreatedRunTransfer?

  private var booking: Bool { carrier != Self.noCourier }
  private var weightGrams: Int? { positive(weightKg).map { Int(($0 * 1000).rounded()) } }
  private var weightRequired: Bool { booking && RunSendOnwardsCarriers.needsWeight(carrier) }
  private var packageReady: Bool {
    RunSendOnwardsCarriers.isPackageReady(
      carrier: booking ? carrier : nil, weightGrams: weightGrams, dimensions: dimensions)
  }

  var body: some View {
    NavigationStack {
      Group {
        if let created {
          successView(created)
        } else {
          form
        }
      }
      .navigationTitle("Send onwards")
      .navigationBarTitleDisplayMode(.inline)
      .interactiveDismissDisabled(submitting)
      .toolbar {
        if created != nil {
          ToolbarItem(placement: .confirmationAction) {
            Button("Done") { dismiss() }.fontWeight(.semibold)
          }
        } else {
          ToolbarItem(placement: .cancellationAction) {
            Button("Cancel") { dismiss() }.disabled(submitting)
          }
          ToolbarItem(placement: .confirmationAction) {
            if submitting {
              ProgressView()
            } else {
              Button(byIndiaPost ? "Send to JYT" : booking ? "Book" : "Record") {
                Task { await submit() }
              }
              .fontWeight(.semibold)
              .disabled(!packageReady)
            }
          }
        }
      }
    }
  }

  private var form: some View {
    JYTForm {
      Section("Send to") {
        RunSendToAddress(sendTo: sendTo)
      }

      Section {
        Picker("Courier", selection: $carrier) {
          Text("Record without courier").tag(Self.noCourier)
          if sendTo.canBookCourier {
            ForEach(carriers, id: \.id) { option in
              Text(option.id == RunSendOnwardsCarriers.indiaPost ? option.label : "Book \(option.label)")
                .tag(option.id)
            }
          }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      } header: {
        Text("Courier")
      } footer: {
        if !sendTo.canBookCourier {
          Text("A courier cannot be booked until JYT completes this address (missing \((sendTo.missing ?? []).joined(separator: ", "))).")
        } else if byIndiaPost {
          Text([
            "JYT books this parcel with India Post. The tracking number shows here once it is booked. Keep the parcel packed.",
            (indiaPost ?? RunIndiaPostOffer()).pickupHint,
            "If it's your own parcel, the cost comes off your JYT balance when JYT confirms it.",
          ].joined(separator: "\n\n"))
        } else if booking {
          Text("Booking creates the AWB and label from your registered pickup address.")
        } else {
          Text("Use this when you send it yourself or hand it over. Nothing is booked.")
        }
      }

      Section {
        LabeledContent("Weight (kg)") { numberField("0.5", text: $weightKg) }
        LabeledContent("Length (cm)") { numberField("10", text: $length) }
        LabeledContent("Breadth (cm)") { numberField("10", text: $breadth) }
        LabeledContent("Height (cm)") { numberField("10", text: $height) }
      } header: {
        Text("Package")
      } footer: {
        if byIndiaPost {
          Text("India Post needs the weight and all three box sizes.")
        } else if weightRequired {
          Text("DTDC needs the parcel's weight. Size is optional.")
        } else {
          Text("Optional. Leave the weight blank to use 0.5 kg.")
        }
      }

      Section("Notes") {
        TextField("Optional", text: $notes, axis: .vertical)
          .lineLimit(2...4)
      }

      if let submitError {
        Section {
          Label(submitError, systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(.red)
        }
      }
    }
  }

  private func successView(_ transfer: CreatedRunTransfer) -> some View {
    JYTList {
      Section {
        Label(
          transfer.isWaitingForJYT
            ? "Sent. Waiting for JYT to confirm."
            : transfer.awb?.isEmpty == false ? "Courier booked" : "Recorded, no courier booked",
          systemImage: transfer.isWaitingForJYT ? "clock" : "checkmark.circle.fill"
        )
        .foregroundStyle(transfer.isWaitingForJYT ? Color.secondary : Color.green)
        .font(.headline)
        if transfer.isWaitingForJYT {
          Text(ParcelWords.waitingNote).font(.footnote).foregroundStyle(.secondary)
        }
      }
      if let awb = transfer.awb, !awb.isEmpty {
        Section("Tracking") {
          if let carrier = transfer.carrier, !carrier.isEmpty {
            LabeledContent("Courier", value: carrierLabel(carrier))
          }
          LabeledContent("AWB") {
            Text(awb).monospaced().textSelection(.enabled)
          }
          if let link = ParcelWords.safeLink(transfer.tracking_url) {
            Link("Track", destination: link)
          }
          if let link = transfer.label_url.flatMap(URL.init(string:)) {
            Link("Open label", destination: link)
          }
        }
      }
    }
  }

  private func numberField(_ placeholder: String, text: Binding<String>) -> some View {
    TextField(placeholder, text: text)
      .keyboardType(.decimalPad)
      .multilineTextAlignment(.trailing)
      .frame(maxWidth: 110)
  }

  private func positive(_ text: String) -> Double? {
    let value = Double(text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "."))
    return (value ?? 0) > 0 ? value : nil
  }

  @MainActor
  private func submit() async {
    submitting = true
    submitError = nil
    defer { submitting = false }
    let dims = dimensions
    let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
    let body = CreateRunTransferBody(
      carrier: booking ? carrier : nil,
      weight_grams: weightGrams,
      dimensions_cm: dims.isEmpty ? nil : dims,
      notes: trimmedNotes.isEmpty ? nil : trimmedNotes)
    do {
      created = try await PartnerAPI.shared.createRunGoodsTransfer(runId: runID, body: body)
      NotificationCenter.default.post(name: .runDidMutate, object: nil)
      onDone()
    } catch {
      submitError = (error as? LocalizedError)?.errorDescription
        ?? "Couldn't send this onwards."
    }
  }
}
