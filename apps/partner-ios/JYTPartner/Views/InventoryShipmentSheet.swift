import SwiftUI

/// Book a carrier shipment (AWB + label) for an inventory order — the
/// mobile counterpart of the partner-ui inventory-order-create-shipment
/// drawer. Weight and size are optional (the backend falls back to the
/// order's defaults); "Get rates" lets the partner pick the courier instead
/// of leaving it to the carrier. On success the AWB/tracking is shown here
/// and the order reloads.
///
/// The carrier list comes from the server (falling back to Shiprocket and
/// Delhivery if it fails): "Get rates" shows only for carriers that quote,
/// the pickup date only for those that book a pickup. A manual carrier
/// (India Post) books nothing — the partner sends a request with optional
/// notes, our team books it, and the AWB and label appear on the order.
struct CreateInventoryShipmentSheet: View {
  let orderID: String
  var onDone: () -> Void

  @Environment(\.dismiss) private var dismiss

  private static let notesMax = 500

  @State private var carriers: [InventoryShipmentCarrier] = InventoryShipmentCarrier.fallback
  @State private var carrier = "shiprocket"
  @State private var notes = ""
  @State private var showRequestedAlert = false
  @State private var requestedAlertTitle = "Booking requested — we'll add the AWB here"
  @State private var weightKg = ""
  @State private var length = ""
  @State private var breadth = ""
  @State private var height = ""
  @State private var pickupDate = Self.tomorrow
  @State private var pickupTime = "14:00"
  @State private var declaredValue = ""
  @State private var ewayBill = ""

  @State private var rates: [InventoryShippingRate]?
  @State private var selectedCourierID: String?
  @State private var fetchingRates = false
  @State private var ratesError: String?

  @State private var submitting = false
  @State private var submitError: String?
  @State private var created: CreatedInventoryShipment?
  /// Set when the order already has an open booking: the sheet explains
  /// instead of offering a second booking.
  @State private var blockedMessage: String?

  private var selected: InventoryShipmentCarrier {
    carriers.first { $0.id == carrier }
      ?? InventoryShipmentCarrier.fallback.first { $0.id == carrier }
      ?? InventoryShipmentCarrier(id: carrier, label: nil, booking: "api", rates: false, pickup: false)
  }

  var body: some View {
    NavigationStack {
      Group {
        if let created {
          successView(created)
        } else if let blockedMessage {
          JYTForm {
            Section {
              Text(blockedMessage).font(.body.weight(.medium))
              Text("Its AWB, label and pickup are in the Shipments section of this order.")
                .font(.footnote).foregroundStyle(.secondary)
            }
          }
        } else {
          form
        }
      }
      .navigationTitle("Create shipment")
      .navigationBarTitleDisplayMode(.inline)
      .interactiveDismissDisabled(submitting)
      .toolbar {
        if created != nil || blockedMessage != nil {
          ToolbarItem(placement: .confirmationAction) {
            Button(created != nil ? "Done" : "Close") { dismiss() }.fontWeight(.semibold)
          }
        } else {
          ToolbarItem(placement: .cancellationAction) {
            Button("Cancel") { dismiss() }.disabled(submitting)
          }
          ToolbarItem(placement: .confirmationAction) {
            if submitting {
              ProgressView()
            } else {
              Button(selected.isManual ? "Request booking" : "Create") {
                Task { await submit() }
              }
              .fontWeight(.semibold)
              .disabled(fetchingRates)
            }
          }
        }
      }
      .task { await loadCarriers() }
      .alert(requestedAlertTitle, isPresented: $showRequestedAlert) {
        Button("OK") { dismiss() }
      }
    }
  }

  // MARK: - Form

  private var form: some View {
    JYTForm {
      Section {
        Picker("Carrier", selection: $carrier) {
          ForEach(carriers) { Text($0.displayName).tag($0.id) }
        }
        .pickerStyle(.menu)
        .onChange(of: carrier) { _ in
          // A different carrier: the courier, its rates and the pickup date
          // belonged to the old one.
          rates = nil
          selectedCourierID = nil
          ratesError = nil
          pickupDate = Self.tomorrow
          submitError = nil
        }
        if selected.id == "india_post" {
          Label {
            Text("We book India Post for you (Speed Post). You'll drop the parcel at your post office once the label is ready.")
          } icon: {
            Image(systemName: "info.circle")
          }
          .font(.footnote)
          .foregroundStyle(.secondary)
        } else if selected.isManual {
          Label {
            Text("\(selected.displayName) is booked by our team. Send the details and we'll book it; the AWB and label will appear on this order, usually within a day.")
          } icon: {
            Image(systemName: "info.circle")
          }
          .font(.footnote)
          .foregroundStyle(.secondary)
        }
      } header: {
        Text("Carrier")
      } footer: {
        Text("Uses your registered pickup address. Weight and size are optional — leave them blank to use the order's defaults.")
      }

      Section("Package") {
        LabeledContent("Weight (kg)") { numberField("0.5", text: $weightKg) }
        LabeledContent("Length (cm)") { numberField("10", text: $length) }
        LabeledContent("Breadth (cm)") { numberField("10", text: $breadth) }
        LabeledContent("Height (cm)") { numberField("10", text: $height) }
      }

      if selected.supportsRates {
        courierSection
      }

      if selected.supportsPickup {
        Section("Pickup") {
          DatePicker(
            "Pickup date",
            selection: $pickupDate,
            in: Calendar.current.startOfDay(for: Date())...,
            displayedComponents: .date
          )
          Picker("Pickup time", selection: $pickupTime) {
            ForEach(inventoryPickupTimes, id: \.self) { Text($0).tag($0) }
          }
          .pickerStyle(.segmented)
        }
      }

      if !selected.isManual {
        Section {
          LabeledContent("Declared value (₹)") { numberField("Order total", text: $declaredValue) }
        } footer: {
          Text("Optional. Leave blank to declare the order total.")
        }
        Section {
          LabeledContent("E-way bill number") {
            TextField("12 digits", text: $ewayBill)
              .keyboardType(.numberPad)
              .multilineTextAlignment(.trailing)
              .frame(maxWidth: 160)
          }
        } footer: {
          Text("Needed when the parcel is worth more than ₹50,000. Or lower the declared value to ₹50,000 or less.")
        }
      }

      if selected.isManual {
        Section {
          TextField(
            "Optional — anything our team should know (parcel contents, timing…)",
            text: $notes, axis: .vertical
          )
          .lineLimit(3...6)
          .onChange(of: notes) { value in
            if value.count > Self.notesMax { notes = String(value.prefix(Self.notesMax)) }
          }
        } header: {
          Text("Notes")
        }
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

  private var courierSection: some View {
      Section {
        Button {
          Task { await fetchRates() }
        } label: {
          HStack {
            Label("Get rates", systemImage: "indianrupeesign.circle")
            Spacer()
            if fetchingRates { ProgressView() }
          }
        }
        .disabled(fetchingRates || submitting)

        if let rates {
          if rates.isEmpty {
            Text("No couriers available for this route.")
              .font(.footnote).foregroundStyle(.secondary)
          } else {
            ForEach(rates) { rate in
              rateRow(rate)
            }
          }
        }
        if let ratesError {
          Text(ratesError).font(.footnote).foregroundStyle(.red)
        }
      } header: {
        Text("Courier")
      } footer: {
        Text("Optional — get rates to choose a courier, or leave it for the carrier to assign.")
      }
  }

  private func numberField(_ placeholder: String, text: Binding<String>) -> some View {
    TextField(placeholder, text: text)
      .keyboardType(.decimalPad)
      .multilineTextAlignment(.trailing)
      .frame(maxWidth: 110)
  }

  private func rateRow(_ rate: InventoryShippingRate) -> some View {
    let id = rate.courier_id?.value
    let selected = id != nil && id == selectedCourierID
    return Button {
      selectedCourierID = id
    } label: {
      HStack(alignment: .firstTextBaseline) {
        Image(systemName: selected ? "largecircle.fill.circle" : "circle")
          .foregroundStyle(selected ? Color.accentColor : Color.secondary)
        VStack(alignment: .leading, spacing: 2) {
          Text(rate.courier_name ?? "Courier")
            .foregroundStyle(.primary)
          HStack(spacing: 6) {
            if let days = rate.estimated_days, days > 0 {
              Text("\(CompletionSplit.format(days)) day\(days == 1 ? "" : "s")")
            }
            if rate.is_recommended == true {
              Text("Recommended").foregroundStyle(.teal)
            }
          }
          .font(.caption)
          .foregroundStyle(.secondary)
        }
        Spacer()
        Text(CompleteRunSheet.money(rate.amount, rate.currency_code?.uppercased() ?? "INR"))
          .foregroundStyle(.primary)
      }
    }
    .buttonStyle(.borderless)
    .disabled(id == nil)
  }

  // MARK: - Success

  private func successView(_ shipment: CreatedInventoryShipment) -> some View {
    JYTList {
      Section {
        Label("Shipment created", systemImage: "checkmark.circle.fill")
          .foregroundStyle(.green)
          .font(.headline)
      }
      Section("Tracking") {
        if let awb = shipment.awb, !awb.isEmpty {
          LabeledContent("AWB") {
            Text(awb).monospaced().textSelection(.enabled)
          }
        }
        if let tracking = shipment.tracking_number, !tracking.isEmpty, tracking != shipment.awb {
          LabeledContent("Tracking number") {
            Text(tracking).monospaced().textSelection(.enabled)
          }
        }
        if let pickup = shipment.pickup?.scheduled_date, !pickup.isEmpty {
          LabeledContent("Pickup booked", value: "\(pickup) at \(pickupTime)")
        } else if let reason = shipment.pickup_error {
          Label("Pickup not booked: \(reason). Book it below.", systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(.red)
        }
        if let link = shipment.tracking_url.flatMap(URL.init(string:)) {
          Link("Track shipment", destination: link)
        }
        if shipment.shipment_id == nil, let link = shipment.label_url.flatMap(URL.init(string:)) {
          Link("Open label", destination: link)
        }
      }
      if let shipmentID = shipment.shipment_id {
        Section("Label and pickup") {
          InventoryShipmentActions(
            orderID: orderID,
            shipmentID: shipmentID,
            hasPickup: !(shipment.pickup?.scheduled_date ?? "").isEmpty,
            canBookPickup: selected.supportsPickup)
        }
      }
    }
  }

  // MARK: - Requests

  private func positive(_ text: String) -> Double? {
    let value = Double(text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "."))
    return (value ?? 0) > 0 ? value : nil
  }

  private var weightGrams: Int? {
    positive(weightKg).map { Int(($0 * 1000).rounded()) }
  }

  private var dimensions: InventoryShipmentDimensions? {
    let dims = InventoryShipmentDimensions(
      length: positive(length), breadth: positive(breadth), height: positive(height))
    return dims.isEmpty ? nil : dims
  }

  /// The server's carrier list; on failure (or an empty list) the fallback
  /// stays, so the sheet still works against an older backend.
  @MainActor
  private func loadCarriers() async {
    guard let options = try? await PartnerAPI.shared.inventoryOrderShipmentOptions(id: orderID) else { return }
    blockedMessage = options.blockedMessage
    let list = options.carriers
    guard !list.isEmpty else { return }
    carriers = list
    if !list.contains(where: { $0.id == carrier }), let first = list.first {
      carrier = first.id
    }
  }

  @MainActor
  private func fetchRates() async {
    fetchingRates = true
    ratesError = nil
    defer { fetchingRates = false }
    do {
      let response = try await PartnerAPI.shared.inventoryOrderShippingRates(
        id: orderID, carrier: carrier,
        weightGrams: weightGrams, dimensions: dimensions)
      let sorted = response.rates.sorted { $0.amount < $1.amount }
      rates = sorted
      selectedCourierID = (sorted.first { $0.is_recommended == true } ?? sorted.first)?
        .courier_id?.value
    } catch {
      rates = nil
      selectedCourierID = nil
      ratesError = (error as? LocalizedError)?.errorDescription
        ?? "Couldn't fetch courier rates."
    }
  }

  @MainActor
  private func submit() async {
    submitting = true
    submitError = nil
    defer { submitting = false }
    let carrier = selected
    let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedEwayBill = ewayBill.trimmingCharacters(in: .whitespacesAndNewlines)
    do {
      let body: CreateInventoryShipmentBody
      if carrier.isManual {
        body = CreateInventoryShipmentBody(
          carrier: carrier.id,
          weight_grams: weightGrams,
          dimensions_cm: dimensions,
          notes: trimmedNotes.isEmpty ? nil : String(trimmedNotes.prefix(Self.notesMax)))
      } else {
        body = CreateInventoryShipmentBody(
          carrier: carrier.id,
          weight_grams: weightGrams,
          dimensions_cm: dimensions,
          preferred_courier_id: carrier.supportsRates ? selectedCourierID : nil,
          pickup_date: carrier.supportsPickup ? Self.ymd.string(from: pickupDate) : nil,
          pickup_time: carrier.supportsPickup ? pickupTime : nil,
          declared_value: positive(declaredValue),
          eway_bill: trimmedEwayBill.isEmpty ? nil : trimmedEwayBill)
      }
      let shipment = try await PartnerAPI.shared.createInventoryOrderShipment(id: orderID, body: body)
      NotificationCenter.default.post(name: .inventoryOrderDidMutate, object: nil)
      onDone()
      if carrier.isManual || shipment.pending == true || shipment.status == "booking_pending" {
        // Nothing is booked yet, so there is no AWB or label to show.
        requestedAlertTitle = shipment.booking_stage == "booking"
          ? "Booking with India Post — the AWB and label will appear here"
          : "Booking requested — we'll add the AWB here"
        showRequestedAlert = true
      } else {
        created = shipment
      }
    } catch {
      // The backend's message as is — it names what to fix (no pickup
      // registered, no pincode, an India Post request already open, a
      // declared value above ₹50,000 with no e-way bill, …).
      submitError = (error as? LocalizedError)?.errorDescription
        ?? "Couldn't create the shipment."
    }
  }

  private static var tomorrow: Date {
    let today = Calendar.current.startOfDay(for: Date())
    return Calendar.current.date(byAdding: .day, value: 1, to: today) ?? today
  }

  private static let ymd: DateFormatter = {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.calendar = Calendar(identifier: .gregorian)
    f.dateFormat = "yyyy-MM-dd"
    return f
  }()
}
