import SwiftUI

// MARK: - Create an order

/// One line while the order is being written: from the catalogue, or a
/// product made on the way (published in the store when the draft is saved).
struct LineDraft: Identifiable, Equatable {
  let id = UUID()
  var title: String
  var variantID: String?
  var isNewProduct: Bool { variantID == nil }
  var quantity: Int = 1
  /// Price per piece for this order. For a catalogue line it starts at the
  /// catalogue price; changing it changes this order only.
  var price: Double
}

/// (+) → Create an order. Who is buying (an existing customer, or a new
/// Individual or Business with company and GSTIN), what (from the store's
/// products or made on the way), at what price, and optionally where it
/// goes. Saved as a draft the seller can still change before turning it
/// into an order.
struct CreateOrderView: View {
  @Environment(\.dismiss) private var dismiss

  @State private var currency = "inr"
  @State private var storeID: String?
  @State private var storeMissing = false

  @State private var kind: CustomerKind = .individual
  @State private var existing: StoreCustomer?
  @State private var firstName = ""
  @State private var lastName = ""
  @State private var email = ""
  @State private var phone = ""
  @State private var company = ""
  @State private var gstin = ""

  @State private var lines: [LineDraft] = []
  @State private var showProductPicker = false
  @State private var showNewProduct = false
  @State private var showCustomerPicker = false

  @State private var addAddress = false
  @State private var address1 = ""
  @State private var address2 = ""
  @State private var city = ""
  @State private var state = ""
  @State private var postcode = ""
  @State private var note = ""

  @State private var saving = false
  @State private var errorText: String?
  @State private var created: DraftOrder?

  var body: some View {
    NavigationStack {
      JYTForm {
        if storeMissing {
          Section {
            Text("Set up your store first: orders are made in your store, with its prices and currency.")
              .foregroundStyle(.secondary)
          }
        }
        buyerSection
        itemsSection
        Section {
          Toggle("Add a delivery address", isOn: $addAddress)
          if addAddress {
            TextField("Address", text: $address1).textContentType(.streetAddressLine1)
            TextField("Address line 2 (optional)", text: $address2).textContentType(.streetAddressLine2)
            TextField("City", text: $city).textContentType(.addressCity)
            TextField("State", text: $state).textContentType(.addressState)
            TextField("PIN code", text: $postcode).textContentType(.postalCode).keyboardType(.numberPad)
          }
        } header: {
          Text("Ship to")
        } footer: {
          Text("You can add or change it later, before you ship.")
        }
        Section("Note (only you see it)") {
          TextField("e.g. Paid half in cash", text: $note, axis: .vertical)
        }
        if let errorText {
          Section { Text(errorText).foregroundStyle(.red).font(.footnote) }
        }
        if !lines.isEmpty {
          Section {
            HStack {
              Text("Items total").font(.headline)
              Spacer()
              Text(formatMoney(itemsTotal, currencyCode: currency)).font(.headline).monospacedDigit()
            }
          } footer: {
            Text("Tax is added by your store's region when the draft is saved.")
          }
        }
      }
      .scrollDismissesKeyboard(.interactively)
      .navigationTitle("New order")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          if saving { ProgressView() } else {
            Button("Save draft") { Task { await save() } }.disabled(!canSave)
          }
        }
      }
      .sheet(isPresented: $showProductPicker) {
        StoreProductPicker(storeID: storeID, currency: currency) { product, variant, price in
          let name = (product.variants?.count ?? 0) > 1 ? "\(product.title ?? "Product") · \(variant.title ?? "")" : (product.title ?? "Product")
          lines.append(LineDraft(title: name, variantID: variant.id, price: price ?? 0))
        }
      }
      .sheet(isPresented: $showNewProduct) {
        NewProductLineSheet(currency: currency) { title, price in
          lines.append(LineDraft(title: title, variantID: nil, price: price))
        }
        .presentationDetents([.medium])
      }
      .sheet(isPresented: $showCustomerPicker) {
        CustomerPickerSheet { picked in
          existing = picked
          kind = (picked.company_name?.isEmpty == false) ? .business : .individual
          company = picked.company_name ?? ""
        }
      }
      .navigationDestination(isPresented: Binding(
        get: { created != nil },
        set: { if !$0 { created = nil } }
      )) {
        if let draft = created {
          DraftOrderDetailView(draftID: draft.id, initial: draft, onDone: { dismiss() })
        }
      }
      .task { await loadStore() }
    }
  }

  // MARK: Sections

  private var buyerSection: some View {
    Section {
      Picker("Customer type", selection: $kind) {
        ForEach(CustomerKind.allCases) { Text($0.label).tag($0) }
      }
      .pickerStyle(.segmented)

      if let existing {
        HStack {
          VStack(alignment: .leading, spacing: 2) {
            Text(existing.displayName).font(.body.weight(.medium))
            if let email = existing.email { Text(email).font(.caption).foregroundStyle(.secondary) }
          }
          Spacer()
          Button("Change") { self.existing = nil }.font(.footnote)
        }
      } else {
        Button { showCustomerPicker = true } label: {
          Label("Pick one of your customers", systemImage: "person.crop.circle.badge.checkmark")
        }
        TextField("First name", text: $firstName).textContentType(.givenName)
        TextField("Last name", text: $lastName).textContentType(.familyName)
        TextField("Email", text: $email)
          .textContentType(.emailAddress)
          .keyboardType(.emailAddress)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
        TextField("Phone (optional)", text: $phone).textContentType(.telephoneNumber).keyboardType(.phonePad)
      }

      if kind == .business {
        TextField("Company name", text: $company).textContentType(.organizationName)
        TextField("GSTIN (optional)", text: $gstin)
          .textInputAutocapitalization(.characters)
          .autocorrectionDisabled()
      }
    } header: {
      Text("Customer")
    } footer: {
      if kind == .business {
        Text("The company name and GSTIN go on the invoice.")
      }
    }
  }

  private var itemsSection: some View {
    Section {
      ForEach($lines) { $line in
        VStack(alignment: .leading, spacing: 8) {
          HStack {
            Text(line.title).font(.body.weight(.medium)).lineLimit(2)
            if line.isNewProduct {
              PartnerBadge(label: "New product", tone: .action)
            }
          }
          HStack(spacing: 12) {
            Stepper(value: $line.quantity, in: 1...9999) {
              Text(verbatim: "Qty \(line.quantity)").monospacedDigit()
            }
            .fixedSize()
            Spacer()
            TextField("Price", value: $line.price, format: .number)
              .keyboardType(.decimalPad)
              .multilineTextAlignment(.trailing)
              .frame(maxWidth: 110)
              .textFieldStyle(.roundedBorder)
          }
        }
        .padding(.vertical, 2)
      }
      .onDelete { lines.remove(atOffsets: $0) }

      Button { showProductPicker = true } label: {
        Label("Add from your products", systemImage: "square.grid.2x2")
      }
      .disabled(storeID == nil)
      Button { showNewProduct = true } label: {
        Label("New product", systemImage: "plus.square.on.square")
      }
      .disabled(storeID == nil)
    } header: {
      Text("Items")
    } footer: {
      Text("Prices are per piece, for this order only. A new product is published in your store.")
    }
  }

  // MARK: Logic

  private var itemsTotal: Double { lines.reduce(0) { $0 + Double($1.quantity) * $1.price } }

  private var canSave: Bool {
    guard !saving, storeID != nil, !lines.isEmpty else { return false }
    if kind == .business && company.trimmingCharacters(in: .whitespaces).isEmpty { return false }
    if existing != nil { return true }
    return email.contains("@") && !firstName.trimmingCharacters(in: .whitespaces).isEmpty
  }

  private func trimmed(_ s: String) -> String? {
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    return t.isEmpty ? nil : t
  }

  @MainActor
  private func loadStore() async {
    guard storeID == nil else { return }
    do {
      let stores = try await PartnerAPI.shared.partnerStores()
      if let store = stores.first {
        storeID = store.id
        currency = store.defaultCurrency ?? "inr"
      } else {
        storeMissing = true
      }
    } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load your store."
    }
  }

  @MainActor
  private func save() async {
    saving = true
    errorText = nil
    defer { saving = false }
    var customer = DraftCustomerBody(type: kind.rawValue)
    if let existing {
      customer.id = existing.id
    } else {
      customer.email = trimmed(email)?.lowercased()
      customer.first_name = trimmed(firstName)
      customer.last_name = trimmed(lastName)
      customer.phone = trimmed(phone)
    }
    if kind == .business {
      customer.company_name = trimmed(company)
      customer.gstin = trimmed(gstin)?.uppercased()
    }
    let items = lines.map { line -> DraftItemBody in
      if let variant = line.variantID {
        return DraftItemBody(variant_id: variant, quantity: line.quantity, unit_price: line.price)
      }
      return DraftItemBody(new_product: .init(title: line.title, price: line.price), quantity: line.quantity)
    }
    var body = CreateDraftOrderBody(customer: customer, items: items)
    if addAddress, trimmed(address1) != nil {
      body.shipping_address = DraftAddressBody(
        address_1: trimmed(address1), address_2: trimmed(address2), city: trimmed(city),
        province: trimmed(state), postal_code: trimmed(postcode), phone: trimmed(phone))
    }
    body.note = trimmed(note)
    do {
      let draft = try await PartnerAPI.shared.createDraftOrder(body)
      NotificationCenter.default.post(name: .salesOrderDidChange, object: nil)
      created = draft
    } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't save the draft."
    }
  }
}

// MARK: - Pickers

/// The store's products; a product with sizes/colours asks which one.
struct StoreProductPicker: View {
  let storeID: String?
  let currency: String
  let onPick: (StoreProduct, StoreProduct.Variant, Double?) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var products: [StoreProduct] = []
  @State private var search = ""
  @State private var loading = true
  @State private var errorText: String?

  private var shown: [StoreProduct] {
    let q = search.trimmingCharacters(in: .whitespaces).lowercased()
    let live = products.filter { $0.status != "rejected" }
    return q.isEmpty ? live : live.filter { ($0.title ?? "").lowercased().contains(q) }
  }

  var body: some View {
    NavigationStack {
      JYTList {
        if let errorText { Text(errorText).foregroundStyle(.red) }
        ForEach(shown) { product in
          let variants = product.variants ?? []
          if variants.count > 1 {
            DisclosureGroup {
              ForEach(variants, id: \.id) { variant in
                Button { pick(product, variant) } label: {
                  HStack {
                    Text(variant.title ?? "Option")
                    Spacer()
                    Text(price(variant).map { formatMoney($0, currencyCode: currency) } ?? "")
                      .foregroundStyle(.secondary)
                  }
                }
              }
            } label: {
              ProductRow(product: product, currencyCode: currency)
            }
          } else if let variant = variants.first {
            Button { pick(product, variant) } label: { ProductRow(product: product, currencyCode: currency) }
              .buttonStyle(.plain)
          }
        }
      }
      .overlay { if loading { ProgressView() } }
      .searchable(text: $search, prompt: "Search products")
      .navigationTitle("Your products")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
      .task { await load() }
    }
  }

  private func price(_ variant: StoreProduct.Variant) -> Double? {
    (variant.prices ?? []).first { $0.currency_code.lowercased() == currency.lowercased() }?.amount
  }

  private func pick(_ product: StoreProduct, _ variant: StoreProduct.Variant) {
    onPick(product, variant, price(variant))
    dismiss()
  }

  @MainActor
  private func load() async {
    defer { loading = false }
    guard let storeID else { return }
    do {
      products = try await PartnerAPI.shared.storeProducts(storeID: storeID).newestFirst
    } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load your products."
    }
  }
}

/// A product made on the way: a name and a price. Published in the store
/// when the draft is saved.
struct NewProductLineSheet: View {
  let currency: String
  let onAdd: (String, Double) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var title = ""
  @State private var price: Double?

  var body: some View {
    NavigationStack {
      JYTForm {
        Section {
          TextField("Name, e.g. Custom kurta", text: $title)
          TextField("Price per piece (\(currency.uppercased()))", value: $price, format: .number)
            .keyboardType(.decimalPad)
        } footer: {
          Text("It's added to your store as a new product at this price, and can be sold again later.")
        }
      }
      .navigationTitle("New product")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Add") {
            onAdd(title.trimmingCharacters(in: .whitespaces), price ?? 0)
            dismiss()
          }
          .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || (price ?? -1) < 0)
        }
      }
    }
  }
}

/// The store's customers, searchable.
struct CustomerPickerSheet: View {
  let onPick: (StoreCustomer) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var customers: [StoreCustomer] = []
  @State private var search = ""
  @State private var loading = true

  var body: some View {
    NavigationStack {
      List(customers) { customer in
        Button {
          onPick(customer)
          dismiss()
        } label: {
          VStack(alignment: .leading, spacing: 2) {
            Text(customer.displayName).foregroundStyle(.primary)
            if let email = customer.email { Text(email).font(.caption).foregroundStyle(.secondary) }
          }
        }
      }
      .jytListPage()
      .overlay {
        if loading { ProgressView() } else if customers.isEmpty {
          Text(search.isEmpty ? "No customers yet" : "No match").foregroundStyle(.secondary)
        }
      }
      .searchable(text: $search, prompt: "Name, email, company or phone")
      .onSubmit(of: .search) { Task { await load() } }
      .onChange(of: search) { if $0.isEmpty { Task { await load() } } }
      .navigationTitle("Your customers")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
      .task { await load() }
    }
  }

  @MainActor
  private func load() async {
    loading = true
    defer { loading = false }
    customers = (try? await PartnerAPI.shared.storeCustomers(query: search)) ?? []
  }
}

// MARK: - The draft

/// A saved draft: still changeable. Change quantities and prices, add
/// lines, then turn it into an order (or throw it away).
struct DraftOrderDetailView: View {
  let draftID: String
  var initial: DraftOrder?
  /// Called when the flow is finished (deleted, or opened as an order) in a sheet.
  var onDone: (() -> Void)?

  @Environment(\.dismiss) private var dismiss
  @State private var draft: DraftOrder?
  @State private var edits: [String: (quantity: Int, price: Double)] = [:]
  @State private var busy = false
  @State private var errorText: String?
  @State private var confirmConvert = false
  @State private var confirmDelete = false
  @State private var showProductPicker = false
  @State private var showNewProduct = false
  @State private var storeID: String?
  @State private var convertedOrderID: String?

  private var shown: DraftOrder? { draft ?? initial }
  private var currency: String { shown?.currency_code ?? "inr" }

  var body: some View {
    JYTList {
      if let d = shown {
        Section {
          HStack {
            PartnerBadge(label: "Draft", tone: .action)
            if d.isBusiness { PartnerBadge(label: "Business", tone: .muted) }
            Spacer()
            if let total = d.total {
              Text(formatMoney(total, currencyCode: currency)).font(.headline).monospacedDigit()
            }
          }
        } footer: {
          Text("Nothing is charged until you turn this into an order and take payment.")
        }

        Section("Customer") {
          Text(d.buyerName).font(.body.weight(.medium))
          if let gstin = d.metadata?.gstin { LabeledContent("GSTIN", value: gstin) }
          if let email = d.email { LabeledContent("Email", value: email) }
          if let lines = d.shipping_address?.lines, !lines.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
              Text("Ship to").font(.caption).foregroundStyle(.secondary)
              ForEach(lines, id: \.self) { Text($0).font(.subheadline) }
            }
          }
        }

        Section {
          ForEach(d.items ?? []) { line in
            lineRow(line)
          }
          Button { showProductPicker = true } label: { Label("Add from your products", systemImage: "square.grid.2x2") }
          Button { showNewProduct = true } label: { Label("New product", systemImage: "plus.square.on.square") }
          if !edits.isEmpty {
            Button { Task { await saveEdits() } } label: {
              Label("Save changes", systemImage: "checkmark.circle.fill").font(.body.weight(.semibold))
            }
          }
        } header: {
          Text("Items")
        } footer: {
          Text("Set a quantity to 0 to remove a line.")
        }

        Section("Payment") {
          if let v = d.subtotal { money("Items", v) }
          if let v = d.tax_total, v > 0 { money("Tax", v) }
          if let v = d.total {
            HStack {
              Text("Total").font(.body.weight(.semibold))
              Spacer()
              Text(formatMoney(v, currencyCode: currency)).font(.body.weight(.semibold)).monospacedDigit()
            }
          }
        }

        if let errorText {
          Section { Text(errorText).foregroundStyle(.red).font(.footnote) }
        }

        Section {
          Button { confirmConvert = true } label: {
            Label("Turn into an order", systemImage: "checkmark.seal")
              .font(.body.weight(.semibold))
          }
          .disabled(busy || !edits.isEmpty || (d.items ?? []).isEmpty)
          Button(role: .destructive) { confirmDelete = true } label: {
            Label("Delete draft", systemImage: "trash")
          }
          .disabled(busy)
        } footer: {
          Text("Once it's an order you can send a payment link or mark it paid, then ship it.")
        }
      } else {
        HStack { Spacer(); ProgressView(); Spacer() }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle(Text(verbatim: shown?.display_id.map { "Draft #\($0)" } ?? "Draft"))
    .navigationBarTitleDisplayMode(.inline)
    .disabled(busy)
    .overlay { if busy { ProgressView().controlSize(.large) } }
    .toolbar {
      if onDone != nil {
        ToolbarItem(placement: .confirmationAction) { Button("Done") { onDone?() } }
      }
    }
    .confirmationDialog("Turn this draft into an order?", isPresented: $confirmConvert, titleVisibility: .visible) {
      Button("Turn into an order") { Task { await convert() } }
    } message: {
      Text("Stock is set aside for tracked products. You can't change the items after this.")
    }
    .confirmationDialog("Delete this draft?", isPresented: $confirmDelete, titleVisibility: .visible) {
      Button("Delete draft", role: .destructive) { Task { await delete() } }
    } message: {
      Text("Products you made for it stay in your store.")
    }
    .sheet(isPresented: $showProductPicker) {
      StoreProductPicker(storeID: storeID, currency: currency) { _, variant, price in
        Task { await add(DraftItemBody(variant_id: variant.id, quantity: 1, unit_price: price)) }
      }
    }
    .sheet(isPresented: $showNewProduct) {
      NewProductLineSheet(currency: currency) { title, price in
        Task { await add(DraftItemBody(new_product: .init(title: title, price: price), quantity: 1)) }
      }
      .presentationDetents([.medium])
    }
    .navigationDestination(isPresented: Binding(
      get: { convertedOrderID != nil },
      set: { if !$0 { convertedOrderID = nil } }
    )) {
      if let id = convertedOrderID, let d = shown {
        SalesOrderDetailView(orderID: id, listRow: PartnerOrder(
          id: id, display_id: d.display_id ?? 0, status: "pending", total: d.total ?? 0,
          currency_code: d.currency_code, created_at: d.created_at ?? Date()))
      }
    }
    .refreshable { await load() }
    .task {
      await load()
      storeID = (try? await PartnerAPI.shared.partnerStores())?.first?.id
    }
  }

  private func lineRow(_ line: DraftLine) -> some View {
    let edit = edits[line.id]
    let quantity = edit?.quantity ?? line.quantity
    let price = edit?.price ?? line.unit_price ?? 0
    return VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 10) {
        DesignThumb(name: line.title, thumbnail: line.thumbnail, size: 40)
        VStack(alignment: .leading, spacing: 2) {
          Text(line.title ?? "Item").lineLimit(2)
          if let sub = line.subtitle, !sub.isEmpty { Text(sub).font(.caption).foregroundStyle(.secondary) }
        }
        Spacer()
        Text(formatMoney(Double(quantity) * price, currencyCode: currency)).monospacedDigit()
          .foregroundStyle(quantity == 0 ? .secondary : .primary)
      }
      HStack {
        Stepper(value: Binding(
          get: { quantity },
          set: { edits[line.id] = (quantity: $0, price: price) }
        ), in: 0...9999) {
          Text(verbatim: quantity == 0 ? "Remove" : "Qty \(quantity)").monospacedDigit()
            .foregroundStyle(quantity == 0 ? .red : .primary)
        }
        .fixedSize()
        Spacer()
        TextField("Price", value: Binding(
          get: { price },
          set: { edits[line.id] = (quantity: quantity, price: $0) }
        ), format: .number)
          .keyboardType(.decimalPad)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 110)
          .textFieldStyle(.roundedBorder)
      }
    }
    .padding(.vertical, 2)
  }

  private func money(_ label: String, _ value: Double) -> some View {
    HStack {
      Text(label).foregroundStyle(.secondary)
      Spacer()
      Text(formatMoney(value, currencyCode: currency)).monospacedDigit()
    }
  }

  @MainActor
  private func load() async {
    do {
      draft = try await PartnerAPI.shared.draftOrder(id: draftID)
      errorText = nil
    } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load this draft."
    }
  }

  @MainActor
  private func run(_ work: () async throws -> Void) async {
    busy = true
    errorText = nil
    defer { busy = false }
    do { try await work() } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "That didn't work. Try again."
    }
  }

  @MainActor
  private func saveEdits() async {
    let lines = Dictionary(uniqueKeysWithValues: (shown?.items ?? []).map { ($0.id, $0) })
    let updates = edits.compactMap { id, e -> EditDraftItemsBody.Update? in
      guard let line = lines[id] else { return nil }
      let priceChanged = abs((line.unit_price ?? 0) - e.price) > 0.0001
      return .init(id: id, quantity: e.quantity, unit_price: priceChanged ? e.price : nil)
    }
    await run {
      draft = try await PartnerAPI.shared.editDraftItems(id: draftID, EditDraftItemsBody(update: updates))
      edits = [:]
      NotificationCenter.default.post(name: .salesOrderDidChange, object: nil)
    }
  }

  @MainActor
  private func add(_ item: DraftItemBody) async {
    await run {
      draft = try await PartnerAPI.shared.editDraftItems(id: draftID, EditDraftItemsBody(add: [item]))
      NotificationCenter.default.post(name: .salesOrderDidChange, object: nil)
    }
  }

  @MainActor
  private func convert() async {
    await run {
      let converted = try await PartnerAPI.shared.convertDraftOrder(id: draftID)
      NotificationCenter.default.post(name: .salesOrderDidChange, object: nil)
      convertedOrderID = converted.order.id
    }
  }

  @MainActor
  private func delete() async {
    await run {
      try await PartnerAPI.shared.deleteDraftOrder(id: draftID)
      NotificationCenter.default.post(name: .salesOrderDidChange, object: nil)
      if let onDone { onDone() } else { dismiss() }
    }
  }
}

// MARK: - Taking payment and shipping (on a sales order)

/// The money and delivery actions under a sales order: a payment link
/// (shared by the seller, or emailed), "paid outside" (cash / UPI / bank),
/// and shipping. Each money action shows the amount first.
struct SalesOrderActions: View {
  let order: PartnerOrder
  let onChanged: () async -> Void

  @State private var busy = false
  @State private var errorText: String?
  @State private var pendingLink: (amount: String, email: Bool)?
  @State private var pendingPaid: String?
  @State private var shareURL: URL?
  @State private var emailedTo: String?
  @State private var showShip = false

  private var paid: Bool { ["captured", "completed"].contains(order.payment_status ?? "") }
  private var shipped: Bool {
    ["shipped", "partially_shipped", "delivered", "partially_delivered"].contains(order.fulfillment_status ?? "")
  }

  var body: some View {
    Section {
      if !paid {
        Button { Task { await previewLink(email: false) } } label: {
          Label("Share a payment link", systemImage: "link")
        }
        Button { Task { await previewLink(email: true) } } label: {
          Label("Email a payment link", systemImage: "envelope")
        }
        Button { Task { await previewPaid() } } label: {
          Label("Mark as paid (cash, UPI, bank)", systemImage: "indianrupeesign.circle")
        }
      }
      if !shipped {
        Button { showShip = true } label: {
          Label("Ship this order", systemImage: "shippingbox")
        }
      }
      if let emailedTo {
        Text("Payment link emailed to \(emailedTo).").font(.footnote).foregroundStyle(.secondary)
      }
      if let errorText {
        Text(errorText).font(.footnote).foregroundStyle(.red)
      }
    } header: {
      Text("Next steps")
    } footer: {
      if !paid {
        Text("The buyer pays the whole amount still owed, tax included.")
      }
    }
    .disabled(busy)
    .confirmationDialog(
      pendingLink.map { "Ask for \($0.amount)?" } ?? "",
      isPresented: Binding(get: { pendingLink != nil }, set: { if !$0 { pendingLink = nil } }),
      titleVisibility: .visible
    ) {
      if let p = pendingLink {
        Button(p.email ? "Email the link" : "Make the link") { Task { await makeLink(email: p.email) } }
      }
    } message: {
      Text("The buyer opens the link and pays online. Asking again reuses the same link.")
    }
    .confirmationDialog(
      pendingPaid.map { "Record \($0) as paid?" } ?? "",
      isPresented: Binding(get: { pendingPaid != nil }, set: { if !$0 { pendingPaid = nil } }),
      titleVisibility: .visible
    ) {
      Button("Mark as paid") { Task { await markPaid() } }
    } message: {
      Text("Only if you have received the money. This can't be undone from the app.")
    }
    .sheet(isPresented: Binding(get: { shareURL != nil }, set: { if !$0 { shareURL = nil } })) {
      if let shareURL {
        VStack(spacing: 16) {
          Image(systemName: "link.circle.fill").font(.system(size: 44)).foregroundStyle(Color.accentColor)
          Text("Payment link ready").font(.title3.weight(.semibold))
          Text(shareURL.absoluteString).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
            .multilineTextAlignment(.center)
          ShareLink(item: shareURL, message: Text("Here is the link to pay for your order")) {
            Label("Share", systemImage: "square.and.arrow.up")
          }
          .buttonStyle(.borderedProminent)
        }
        .padding(28)
        .presentationDetents([.medium])
      }
    }
    .sheet(isPresented: $showShip) {
      ShipOrderSheet(order: order) { await onChanged() }
    }
  }

  @MainActor
  private func guarded(_ work: () async throws -> Void) async {
    busy = true
    errorText = nil
    defer { busy = false }
    do { try await work() } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "That didn't work. Try again."
    }
  }

  private func previewLink(email: Bool) async {
    await guarded {
      let p = try await PartnerAPI.shared.orderPaymentLink(orderID: order.id, preview: true)
      pendingLink = (amount: p.amount_due ?? "the amount owed", email: email)
    }
  }

  private func makeLink(email: Bool) async {
    await guarded {
      let r = try await PartnerAPI.shared.orderPaymentLink(orderID: order.id, preview: false, sendEmail: email)
      if email { emailedTo = r.to }
      if let url = r.pay_url.flatMap(URL.init(string:)), !email { shareURL = url }
      await onChanged()
    }
  }

  private func previewPaid() async {
    await guarded {
      let p = try await PartnerAPI.shared.markOrderPaid(orderID: order.id, preview: true)
      pendingPaid = formatMoney(p.amount ?? 0, currencyCode: p.currency_code ?? order.currency_code ?? "inr")
    }
  }

  private func markPaid() async {
    await guarded {
      _ = try await PartnerAPI.shared.markOrderPaid(orderID: order.id, preview: false)
      NotificationCenter.default.post(name: .salesOrderDidChange, object: nil)
      await onChanged()
    }
  }
}

/// Pack the whole order on one of the store's shipping options and mark it
/// shipped, with a tracking number if there is one. A courier option books
/// the pickup itself, so it says so before anything happens.
struct ShipOrderSheet: View {
  let order: PartnerOrder
  let onShipped: () async -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var options: [OrderShippingOption] = []
  @State private var optionID: String?
  @State private var tracking = ""
  @State private var loading = true
  @State private var busy = false
  @State private var errorText: String?

  private var chosen: OrderShippingOption? { options.first { $0.id == optionID } }

  var body: some View {
    NavigationStack {
      JYTForm {
        Section {
          if loading {
            ProgressView()
          } else if options.isEmpty {
            Text("Your store has no shipping option for this address. Add one on partner web, under Settings → Locations.")
              .foregroundStyle(.secondary)
          } else {
            Picker("Ship with", selection: $optionID) {
              ForEach(options) { Text($0.name ?? "Option").tag(Optional($0.id)) }
            }
            .pickerStyle(.inline)
            .labelsHidden()
          }
        } header: {
          Text("How it goes")
        } footer: {
          if chosen?.booksCourier == true {
            Text("⚠️ This option books a courier pickup when you tap Ship. Pick your own delivery option if you're sending it yourself.")
              .foregroundStyle(.orange)
          }
        }
        Section {
          TextField("Tracking number (optional)", text: $tracking)
            .textInputAutocapitalization(.characters)
            .autocorrectionDisabled()
        } footer: {
          let pieces = (order.items ?? []).reduce(0) { $0 + $1.quantity }
          if pieces > 0 { Text("All \(pieces) pieces go in one parcel.") }
        }
        if let errorText {
          Section { Text(errorText).foregroundStyle(.red).font(.footnote) }
        }
      }
      .navigationTitle("Ship order")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          if busy { ProgressView() } else {
            Button("Ship") { Task { await ship() } }.disabled(optionID == nil || (order.items ?? []).isEmpty)
          }
        }
      }
      .task { await load() }
    }
  }

  @MainActor
  private func load() async {
    defer { loading = false }
    do {
      options = try await PartnerAPI.shared.orderShippingOptions(orderID: order.id)
      optionID = options.first { !$0.booksCourier }?.id ?? options.first?.id
    } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load shipping options."
    }
  }

  @MainActor
  private func ship() async {
    busy = true
    errorText = nil
    defer { busy = false }
    do {
      try await PartnerAPI.shared.shipWholeOrder(
        orderID: order.id,
        items: (order.items ?? []).map { (id: $0.id, quantity: $0.quantity) },
        shippingOptionID: optionID,
        trackingNumber: tracking,
        trackingURL: nil)
      NotificationCenter.default.post(name: .salesOrderDidChange, object: nil)
      await onShipped()
      dismiss()
    } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't ship this order."
    }
  }
}
