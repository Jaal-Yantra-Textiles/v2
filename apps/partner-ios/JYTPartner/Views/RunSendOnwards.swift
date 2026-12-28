import SwiftUI

/// "Send onwards" on a finished or completed run: where JYT said the goods
/// go (read-only), the action to send them there, and the hops so far.
/// With no destination set there is nothing to pick: the partner asks JYT.
struct RunSendOnwardsSection: View {
  let runID: String
  let sendTo: RunSendTo?

  @State private var transfers: [RunGoodsTransfer] = []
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
        RunSendOnwardsSheet(runID: runID, sendTo: sendTo) {
          Task { await loadTransfers() }
        }
      }
    }
  }

  /// A failed read leaves the list as it was; the run itself still reads.
  @MainActor
  private func loadTransfers() async {
    if let list = try? await PartnerAPI.shared.runGoodsTransfers(runId: runID) {
      transfers = list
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

private struct RunTransferRow: View {
  let transfer: RunGoodsTransfer
  let sendTo: RunSendTo?

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack {
        Text(title).font(.body)
        Spacer()
        Text(transfer.statusText)
          .font(.caption)
          .foregroundStyle(transfer.status == "cancelled" ? Color.red : Color.secondary)
      }
      if let shipment = transfer.shipment {
        let number = shipment.awb ?? shipment.tracking_number
        Text(
          [shipment.carrier.map { carrierLabel($0) }, number.map { "AWB \($0)" }]
            .compactMap { $0 }.joined(separator: " · ")
        )
        .font(.footnote)
        .monospaced()
        .foregroundStyle(.secondary)
        .textSelection(.enabled)
        if let link = shipment.tracking_url.flatMap(URL.init(string:)) {
          Link("Track shipment", destination: link).font(.footnote)
        }
        if let link = shipment.label_url.flatMap(URL.init(string:)) {
          Link("Open label", destination: link).font(.footnote)
        }
      } else {
        Text("No courier").font(.footnote).foregroundStyle(.secondary)
      }
    }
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
  var onDone: () -> Void

  @Environment(\.dismiss) private var dismiss

  /// "" = record without a courier.
  private static let noCourier = ""
  private static let carriers = RunSendOnwardsCarriers.options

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
    RunSendOnwardsCarriers.isPackageReady(carrier: booking ? carrier : nil, weightGrams: weightGrams)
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
              Button(booking ? "Book" : "Record") {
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
            ForEach(Self.carriers, id: \.id) { Text("Book \($0.label)").tag($0.id) }
          }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      } header: {
        Text("Courier")
      } footer: {
        if !sendTo.canBookCourier {
          Text("A courier cannot be booked until JYT completes this address (missing \((sendTo.missing ?? []).joined(separator: ", "))).")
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
        if weightRequired {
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
          transfer.awb?.isEmpty == false ? "Courier booked" : "Recorded, no courier booked",
          systemImage: "checkmark.circle.fill"
        )
        .foregroundStyle(.green)
        .font(.headline)
      }
      if let awb = transfer.awb, !awb.isEmpty {
        Section("Tracking") {
          if let carrier = transfer.carrier, !carrier.isEmpty {
            LabeledContent("Courier", value: carrierLabel(carrier))
          }
          LabeledContent("AWB") {
            Text(awb).monospaced().textSelection(.enabled)
          }
          if let link = transfer.tracking_url.flatMap(URL.init(string:)) {
            Link("Track shipment", destination: link)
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
    let dims = InventoryShipmentDimensions(
      length: positive(length), breadth: positive(breadth), height: positive(height))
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
