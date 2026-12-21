import PhotosUI
import SwiftUI

/// Open one of the seller's products and edit it: photos, name, text, Draft /
/// Live, and per variant price(s), SKU, stock tracking, backorder and the
/// stock at their own warehouse. Pushed from the product list. The Android
/// twin is ProductEditScreen.kt.
struct ProductEditView: View {
  let storeID: String
  let productID: String
  let currencyCode: String?

  @State private var product: ProductDetail?
  @State private var loadError: String?

  @State private var title = ""
  @State private var subtitle = ""
  @State private var description = ""
  @State private var status = ""
  /// Photos already on the product, in order (first = thumbnail).
  @State private var keptPhotos: [String] = []
  @State private var newPhotos: [MediaFilePick] = []
  @State private var uploaded: [Int: String] = [:]
  @State private var pickerItems: [PhotosPickerItem] = []
  @State private var saving = false
  @State private var formError: String?
  @State private var savedNote: String?
  @State private var editing: ProductVariantDetail?
  @FocusState private var focused: Bool

  var body: some View {
    Form {
      if let product {
        photosSection
        Section {
          TextField("Name", text: $title).focused($focused)
          TextField("Subtitle (optional)", text: $subtitle).focused($focused)
          TextField("Description: fabric, size, how it is made", text: $description, axis: .vertical)
            .lineLimit(3...8)
            .focused($focused)
        } header: { Text("Details") }

        Section {
          let choices = ProductEditRules.statusChoices(product.status)
          if choices.isEmpty {
            LabeledContent("Status", value: ProductEditRules.statusLabel(product.status ?? ""))
          } else {
            Picker("Status", selection: $status) {
              ForEach(choices, id: \.self) { Text(ProductEditRules.statusLabel($0)).tag($0) }
            }
            .pickerStyle(.segmented)
          }
        } header: {
          Text("Status")
        } footer: {
          Text(ProductEditRules.statusChoices(product.status).isEmpty
            ? "This product is with JYT for review, so its status can't be changed here."
            : "Draft: buyers cannot see it. Live: it shows in your store.")
        }

        Section {
          Button {
            Task { await saveProduct() }
          } label: {
            HStack {
              Text("Save product").fontWeight(.semibold)
              Spacer()
              if saving { ProgressView() }
            }
          }
          .disabled(saving)
          if let formError { Text(formError).foregroundStyle(.red) }
          if let savedNote { Text(savedNote).foregroundStyle(.secondary) }
        }

        DropshipSection(
          productID: product.id, metadata: product.metadata,
          examplePrice: MakerPay.examplePrice(
            (product.variants ?? []).map { $0.prices ?? [] }, storeCurrency: currencyCode))

        Section {
          ForEach(product.variants ?? []) { variant in
            Button { editing = variant } label: {
              VariantSummaryRow(variant: variant, currencyCode: currencyCode)
            }
            .buttonStyle(.plain)
          }
        } header: {
          Text("Variants")
        } footer: {
          Text("Tap a variant to change its price, SKU or stock.")
        }
      } else if let loadError {
        VStack(spacing: 8) {
          Text("Couldn't open this product").font(.headline)
          Text(loadError).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
          Button("Try again") { Task { await load() } }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
      } else {
        HStack { Spacer(); ProgressView(); Spacer() }.listRowBackground(Color.clear)
      }
    }
    .navigationTitle(product?.title ?? "Product")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItemGroup(placement: .keyboard) {
        Spacer()
        Button("Done") { focused = false }
      }
    }
    .refreshable { await load() }
    .task { if product == nil { await load() } }
    .onChange(of: pickerItems) { items in addPicked(items) }
    .sheet(item: $editing) { variant in
      VariantEditSheet(
        storeID: storeID, productID: productID, variant: variant, currencyCode: currencyCode
      ) {
        Task { await load() }
      }
    }
  }

  private var photosSection: some View {
    Section {
      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 10) {
          ForEach(Array(keptPhotos.enumerated()), id: \.offset) { index, url in
            RemotePhotoTile(url: url) { keptPhotos.remove(at: index) }
          }
          ForEach(Array(newPhotos.enumerated()), id: \.offset) { index, pick in
            PhotoTile(pick: pick) {
              newPhotos.remove(at: index)
              uploaded = [:]
            }
          }
          PhotosPicker(selection: $pickerItems, maxSelectionCount: 8, matching: .images) {
            VStack(spacing: 6) {
              Image(systemName: "camera").font(.title3)
              Text("Add photos").font(.footnote.weight(.medium))
            }
            .frame(width: 96, height: 96)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
          }
          .accessibilityLabel("Add photos")
        }
        .padding(.vertical, 4)
      }
      .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
    } header: {
      Text("Photos")
    } footer: {
      Text("The first photo is the one buyers see first. Photo changes are saved with Save product.")
    }
  }

  private var photosChanged: Bool {
    !newPhotos.isEmpty || keptPhotos != (product?.photoURLs ?? [])
  }

  private func addPicked(_ items: [PhotosPickerItem]) {
    guard !items.isEmpty else { return }
    Task { @MainActor in
      for item in items {
        if let pick = await MediaLoader.load(item) { newPhotos.append(pick) }
      }
      pickerItems = []
    }
  }

  @MainActor
  private func load() async {
    loadError = nil
    do {
      let p = try await PartnerAPI.shared.storeProduct(storeID: storeID, productID: productID)
      product = p
      title = p.title ?? ""
      subtitle = p.subtitle ?? ""
      description = p.description ?? ""
      status = p.status ?? ""
      keptPhotos = p.photoURLs
      newPhotos = []
      uploaded = [:]
    } catch {
      loadError = (error as? LocalizedError)?.errorDescription ?? "Check your connection and try again."
    }
  }

  @MainActor
  private func saveProduct() async {
    guard let product, !saving else { return }
    focused = false
    formError = nil
    savedNote = nil
    if let problem = ProductEditRules.productProblem(title: title) {
      formError = problem
      return
    }
    saving = true
    defer { saving = false }
    do {
      var images: [ProductUpdateBody.Image]?
      var thumbnail: String?
      if photosChanged {
        for (index, pick) in newPhotos.enumerated() where uploaded[index] == nil {
          let files = try await PartnerAPI.shared.uploadPartnerFiles(parts: [PhotoShrinker.part(for: pick)])
          guard let url = files.first?.url else { throw PartnerError.invalidResponse }
          uploaded[index] = url
        }
        let newURLs = newPhotos.indices.compactMap { uploaded[$0] }
        let list = ProductEditRules.images(existing: product.images ?? [], keptURLs: keptPhotos, newURLs: newURLs)
        images = list
        thumbnail = list.first?.url ?? ""
      }
      let choices = ProductEditRules.statusChoices(product.status)
      let body = ProductUpdateBody(
        title: title.trimmingCharacters(in: .whitespacesAndNewlines),
        description: description.trimmingCharacters(in: .whitespacesAndNewlines),
        subtitle: subtitle.trimmingCharacters(in: .whitespacesAndNewlines),
        status: choices.contains(status) ? status : nil,
        thumbnail: thumbnail,
        images: images)
      try await PartnerAPI.shared.updateStoreProduct(storeID: storeID, productID: productID, body: body)
      NotificationCenter.default.post(name: .productDidChange, object: nil)
      await load()
      savedNote = "Saved."
    } catch {
      formError = (error as? LocalizedError)?.errorDescription ?? "Couldn't save. Try again."
    }
  }
}

/// One variant in the product's list: options, price and stock in a line.
private struct VariantSummaryRow: View {
  let variant: ProductVariantDetail
  let currencyCode: String?

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text(variant.title ?? "Variant").font(.body.weight(.medium))
        Text(detail).font(.footnote).foregroundStyle(.secondary)
      }
      Spacer()
      Image(systemName: "chevron.right").font(.footnote).foregroundStyle(.tertiary)
    }
    .contentShape(Rectangle())
  }

  private var detail: String {
    var parts: [String] = []
    let rows = VariantPriceSave.editableRows(variant.prices ?? [], storeCurrency: currencyCode)
    if let p = rows.first { parts.append(formatMoney(p.amount, currencyCode: p.currency_code)) } else { parts.append("No price") }
    if let sku = variant.sku, !sku.isEmpty { parts.append("SKU \(sku)") }
    switch VariantStockTarget.of(variant) {
    case .notTracked: parts.append("Always available")
    case .item:
      if let q = variant.inventory_quantity?.value { parts.append("\(Int(q)) in stock") } else { parts.append("Stock tracked") }
    case .kit: parts.append("Kit")
    case .noItem: parts.append("Stock tracked")
    }
    if variant.allow_backorder == true { parts.append("Backorder on") }
    return parts.joined(separator: " · ")
  }
}

/// Edit one variant. Prices are saved as the FULL set, re-read fresh first.
struct VariantEditSheet: View {
  @Environment(\.dismiss) private var dismiss
  let storeID: String
  let productID: String
  let variant: ProductVariantDetail
  let currencyCode: String?
  let onSaved: () -> Void

  @State private var sku = ""
  @State private var manageInventory = false
  @State private var allowBackorder = false
  /// currency code (lower) → amount typed
  @State private var priceBoxes: [String: String] = [:]
  @State private var priceCodes: [String] = []
  @State private var stock = ""
  @State private var level: InventoryLevelsResponse.Level?
  @State private var levelLoaded = false
  @State private var saving = false
  @State private var formError: String?
  @FocusState private var focused: Bool

  private var target: VariantStockTarget { VariantStockTarget.of(variant) }

  var body: some View {
    NavigationStack {
      Form {
        if !variant.optionLine.isEmpty {
          Section { Text(variant.optionLine).foregroundStyle(.secondary) }
        }
        Section {
          ForEach(priceCodes, id: \.self) { code in
            HStack {
              Text(code.uppercased()).foregroundStyle(.secondary).frame(width: 48, alignment: .leading)
              TextField("Price", text: binding(code)).keyboardType(.decimalPad).focused($focused)
            }
          }
        } header: {
          Text("Price")
        } footer: {
          Text("What the buyer pays, including GST. Other prices on this variant are kept as they are.")
        }

        Section {
          TextField("SKU (optional)", text: $sku)
            .textInputAutocapitalization(.characters)
            .autocorrectionDisabled()
            .focused($focused)
        }

        Section {
          Toggle("Managed inventory", isOn: $manageInventory)
          Toggle("Allow backorder", isOn: $allowBackorder)
          stockRow
        } header: {
          Text("Stock")
        } footer: {
          Text(stockFooter)
        }

        if let formError {
          Section { Text(formError).foregroundStyle(.red) }
        }
      }
      .navigationTitle(variant.title ?? "Variant")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }.disabled(saving)
        }
        ToolbarItem(placement: .confirmationAction) {
          if saving { ProgressView() } else {
            Button("Save") { Task { await save() } }.fontWeight(.semibold)
          }
        }
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button("Done") { focused = false }
        }
      }
      .interactiveDismissDisabled(saving)
      .task { await prepare() }
    }
  }

  @ViewBuilder private var stockRow: some View {
    if case .item = target, manageInventory, variant.manage_inventory == true {
      HStack {
        Text("In stock")
        Spacer()
        if levelLoaded {
          TextField("0", text: $stock)
            .keyboardType(.numberPad)
            .multilineTextAlignment(.trailing)
            .frame(maxWidth: 120)
            .focused($focused)
        } else {
          ProgressView()
        }
      }
    }
  }

  private var stockFooter: String {
    if !manageInventory { return "Not tracked: buyers can always order it." }
    switch target {
    case .item:
      if variant.manage_inventory != true { return "Save first, then set the stock." }
      return allowBackorder
        ? "Stock at your own warehouse. With backorder on, buyers can still order at 0."
        : "Stock at your own warehouse. At 0 it shows Sold out."
    case .kit: return "Made from other stock items (a kit). Change their stock where those items are kept."
    case .noItem, .notTracked: return "Stock is tracked, but no stock item is linked yet. Set it up on the web portal."
    }
  }

  private func binding(_ code: String) -> Binding<String> {
    Binding(get: { priceBoxes[code] ?? "" }, set: { priceBoxes[code] = $0 })
  }

  private static func amountText(_ d: Double) -> String {
    d == d.rounded() ? String(Int64(d)) : String(format: "%.2f", d)
  }

  @MainActor
  private func prepare() async {
    sku = variant.sku ?? ""
    manageInventory = variant.manage_inventory ?? false
    allowBackorder = variant.allow_backorder ?? false
    let rows = VariantPriceSave.editableRows(variant.prices ?? [], storeCurrency: currencyCode)
    var codes = rows.map { $0.currency_code.lowercased() }
    if let store = currencyCode?.lowercased(), !codes.contains(store) { codes.insert(store, at: 0) }
    priceCodes = codes
    for r in rows { priceBoxes[r.currency_code.lowercased()] = Self.amountText(r.amount) }
    if case .item(let itemID) = target {
      if let l = try? await PartnerAPI.shared.inventoryLevels(itemID: itemID).first {
        level = l
        stock = String(Int(l.stocked_quantity?.value ?? 0))
      } else {
        stock = ""
      }
    }
    levelLoaded = true
  }

  @MainActor
  private func save() async {
    guard !saving else { return }
    focused = false
    formError = nil
    let edits: [String: Double]
    switch ProductEditRules.priceEdits(priceBoxes) {
    case .failure(let p): formError = p.message; return
    case .success(let e): edits = e
    }
    var newStock: Int?
    if case .item = target, manageInventory, variant.manage_inventory == true {
      switch ProductEditRules.parseStock(stock) {
      case .failure(let e): formError = e.message; return
      case .success(let n): newStock = n
      }
    }
    saving = true
    defer { saving = false }
    do {
      // 🔴 Read the variant fresh: the save replaces EVERY price on it.
      let fresh = try await PartnerAPI.shared.storeVariant(storeID: storeID, productID: productID, variantID: variant.id)
      let freshPrices = VariantPriceSave.withFxMarkers(fresh: fresh.prices ?? [], from: variant.prices ?? [])
      guard VariantPriceSave.canSave(freshPrices) else {
        formError = "This variant has a price the app can't read in full. Change its prices on the web portal."
        return
      }
      let trimmedSKU = sku.trimmingCharacters(in: .whitespaces)
      let body = VariantUpdateBody(
        sku: trimmedSKU.isEmpty ? nil : trimmedSKU,
        manage_inventory: manageInventory,
        allow_backorder: allowBackorder,
        prices: VariantPriceSave.prices(fresh: freshPrices, edits: edits))
      try await PartnerAPI.shared.updateStoreVariant(
        storeID: storeID, productID: productID, variantID: variant.id, body: body)
      for priceID in VariantPriceSave.fxToDetach(fresh: freshPrices, edits: edits) {
        try? await PartnerAPI.shared.detachPriceFxMeta(storeID: storeID, priceID: priceID)
      }
      if case .item(let itemID) = target, let newStock,
         newStock != Int(level?.stocked_quantity?.value ?? -1) {
        do {
          try await PartnerAPI.shared.writeStock(itemID: itemID, stocked: newStock)
        } catch {
          formError = "Price and settings saved, but the stock was not: "
            + ((error as? LocalizedError)?.errorDescription ?? "try again.")
          onSaved()
          return
        }
      }
      NotificationCenter.default.post(name: .productDidChange, object: nil)
      onSaved()
      dismiss()
    } catch {
      formError = (error as? LocalizedError)?.errorDescription ?? "Couldn't save. Try again."
    }
  }
}

/// Drop-ship (#2745): who ships this product. Hidden on a server without
/// the route, and for a seller without the producer plan who is not on it.
/// Success is only shown once the read-back agrees.
private struct DropshipSection: View {
  let productID: String
  let metadata: [String: JSONValue]?
  var examplePrice: VariantPrice?

  @State private var loaded = false
  @State private var routeExists = false
  @State private var state: DropshipState?
  @State private var producer = false
  @State private var makers: [DropshipMakersResponse.Maker] = []
  @State private var showPicker = false
  @State private var confirmOff = false
  @State private var showPay = false
  @State private var busy = false
  @State private var note: String?
  @State private var errorText: String?

  var body: some View {
    Group {
      if loaded && DropshipRules.showSection(routeExists: routeExists, state: state, producer: producer) {
        Section {
          HStack {
            Text(DropshipRules.shipsFromLine(state)).font(.body.weight(.medium))
            Spacer()
            Text(DropshipRules.isOn(state) ? "On" : "Off")
              .font(.caption.weight(.semibold))
              .foregroundStyle(DropshipRules.isOn(state) ? .green : .secondary)
          }
          // The sheets hang on this row, not on the Group: on the simulator
          // a sheet set on the Group did not open when its flag was set.
          .sheet(isPresented: $showPicker) {
            DropshipMakerPicker(
              makers: makers, preselected: DropshipRules.preselect(makers: makers, metadata: metadata)
            ) { maker in
              showPicker = false
              Task { await enable(maker) }
            }
          }
          .sheet(isPresented: $showPay) {
            if let state {
              MakerPaySheet(productID: productID, state: state, examplePrice: examplePrice) { back in
                // Only called once the server's own state holds the new rule.
                self.state = back
                showPay = false
                note = MakerPay.saved
              }
            }
          }
          .confirmationDialog("Ship from your own warehouse again?", isPresented: $confirmOff, titleVisibility: .visible) {
            Button("Ship from my warehouse") { Task { await disable() } }
          } message: {
            Text("Checkout will quote the courier from your warehouse again, and you ship the orders yourself.")
          }
          if let state, DropshipRules.isOn(state) {
            Text(DropshipRules.onDetail(state)).font(.footnote).foregroundStyle(.secondary)
            Button {
              note = nil
              errorText = nil
              showPay = true
            } label: {
              HStack {
                VStack(alignment: .leading, spacing: 2) {
                  Text(MakerPay.title)
                  Text(MakerPay.describe(MakerPay.current(state.supplier_pay)))
                    .font(.footnote).foregroundStyle(.secondary)
                    .multilineTextAlignment(.leading)
                }
                Spacer()
                Text("Change").font(.footnote.weight(.semibold)).foregroundStyle(Color.accentColor)
              }
              .contentShape(Rectangle())
            }
            .disabled(busy)
            .buttonStyle(.plain)
            .accessibilityIdentifier("maker-pay-row")
            Button("Ship from my warehouse instead") { confirmOff = true }.disabled(busy)
          } else {
            Text(DropshipRules.offDetail).font(.footnote).foregroundStyle(.secondary)
            Button("Ship from a maker") { showPicker = true }.disabled(busy || makers.isEmpty)
            if makers.isEmpty {
              Text("No makers can drop-ship for you yet.").font(.footnote).foregroundStyle(.secondary)
            }
          }
          if busy { ProgressView() }
          if let note { Text(note).font(.footnote).foregroundStyle(.green) }
          if let errorText { Text(errorText).font(.footnote).foregroundStyle(.red) }
        } header: {
          Text("Shipping")
        }
      } else if !loaded {
        // A row that exists while loading: `.task` on a Group with nothing
        // in it never runs, so the card never loaded and never showed.
        Color.clear
          .frame(height: 0)
          .listRowInsets(EdgeInsets())
          .listRowBackground(Color.clear)
          .listRowSeparator(.hidden)
          .task { await load() }
      }
    }
  }

  private func message(_ error: Error) -> String {
    (error as? LocalizedError)?.errorDescription ?? "Couldn't change it. Try again."
  }

  @MainActor
  private func load() async {
    do {
      if let r = try await PartnerAPI.shared.dropshipState(productID: productID) {
        routeExists = true
        state = r.dropship
      } else {
        routeExists = false
      }
    } catch {
      routeExists = false
    }
    if routeExists, let m = try? await PartnerAPI.shared.dropshipMakers() {
      producer = m.producer ?? false
      makers = m.makers ?? []
    }
    loaded = true
  }

  @MainActor
  private func enable(_ maker: DropshipMakersResponse.Maker) async {
    busy = true
    note = nil
    errorText = nil
    defer { busy = false }
    do {
      let r = try await PartnerAPI.shared.enableDropship(productID: productID, supplierID: maker.id)
      // Read back: only the server's own state says it is on.
      let back = try await PartnerAPI.shared.dropshipState(productID: productID)
      state = back?.dropship
      if DropshipRules.isOn(state) {
        let name = state?.supplier_name ?? maker.name ?? "the maker"
        note = "Now ships from \(name)"
        if let pickupError = r.pickup?.error, !pickupError.isEmpty {
          errorText = "Courier pickup at \(name) is not registered yet: \(pickupError)"
        }
      } else {
        errorText = "It did not switch on. Try again."
      }
    } catch {
      errorText = message(error)
    }
  }

  @MainActor
  private func disable() async {
    busy = true
    note = nil
    errorText = nil
    defer { busy = false }
    do {
      try await PartnerAPI.shared.disableDropship(productID: productID)
      let back = try await PartnerAPI.shared.dropshipState(productID: productID)
      state = back?.dropship
      if DropshipRules.isOn(state) {
        errorText = "It is still on. Try again."
      } else {
        note = "Ships from your own warehouse again"
      }
    } catch {
      errorText = message(error)
    }
  }
}

/// Change what the maker is paid: the seller's cut (15–20%) or a fixed rupee
/// price per piece, with a worked example in the product's own price, a
/// confirm step, a fresh read before the save and a read-back after it.
private struct MakerPaySheet: View {
  @Environment(\.dismiss) private var dismiss
  let productID: String
  let state: DropshipState
  let examplePrice: VariantPrice?
  let onSaved: (DropshipState?) -> Void

  @State private var fixed: Bool
  @State private var cutText: String
  @State private var amountText: String
  @State private var confirming = false
  @State private var busy = false
  @State private var errorText: String?
  @FocusState private var focused: Bool

  init(productID: String, state: DropshipState, examplePrice: VariantPrice?, onSaved: @escaping (DropshipState?) -> Void) {
    self.productID = productID
    self.state = state
    self.examplePrice = examplePrice
    self.onSaved = onSaved
    let current = MakerPay.current(state.supplier_pay)
    switch current {
    case .fixed(let amount):
      _fixed = State(initialValue: true)
      _cutText = State(initialValue: HowItWillSell.plain(MakerPay.defaultCut))
      _amountText = State(initialValue: HowItWillSell.plain(amount))
    case .cut(let percent):
      _fixed = State(initialValue: false)
      _cutText = State(initialValue: HowItWillSell.plain(percent))
      _amountText = State(initialValue: "")
    }
  }

  private var current: MakerPayRule { MakerPay.current(state.supplier_pay) }
  private var read: MakerPay.Read { MakerPay.read(fixed: fixed, cutText: cutText, amountText: amountText) }
  private var rule: MakerPayRule? { if case .ok(let r) = read { return r } else { return nil } }
  private var maker: String { state.supplier_name ?? "The maker" }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Picker(MakerPay.title, selection: $fixed) {
            Text(MakerPay.modeCut).tag(false)
            Text(MakerPay.modeFixed).tag(true)
          }
          .pickerStyle(.inline)
          .labelsHidden()
          .disabled(busy)
          if fixed {
            HStack {
              Text("₹")
              TextField(MakerPay.fixedPlaceholder, text: $amountText)
                .keyboardType(.decimalPad)
                .focused($focused)
                .accessibilityIdentifier("maker-pay-amount")
            }
            .disabled(busy)
          } else {
            HStack {
              TextField("Your cut, 15–20", text: $cutText)
                .keyboardType(.decimalPad)
                .focused($focused)
                .accessibilityIdentifier("maker-pay-cut")
              Text("%")
            }
            .disabled(busy)
          }
        } footer: {
          switch read {
          case .bad(let message):
            Text(message).foregroundStyle(.red)
          case .ok(let rule):
            Text("\(MakerPay.describe(rule)) \(MakerPay.paidWhen)")
          }
        }

        if let rule {
          Section {
            Text(MakerPay.example(rule, price: examplePrice?.amount, currencyCode: examplePrice?.currency_code)
              ?? "Give a variant a price to see an example here.")
              .font(.callout)
          } header: {
            Text("Example")
          }
        }

        Section {
          Button {
            focused = false
            confirming = true
          } label: {
            HStack {
              Text(MakerPay.save).fontWeight(.semibold)
              Spacer()
              if busy { ProgressView() }
            }
          }
          .disabled(busy || rule == nil || rule.map { MakerPay.same($0, current) } == true)
          if let errorText { Text(errorText).font(.footnote).foregroundStyle(.red) }
        }
      }
      .navigationTitle(MakerPay.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) }
      }
      .onChange(of: fixed) { _ in errorText = nil }
      .alert(MakerPay.confirmTitle, isPresented: $confirming, presenting: rule) { rule in
        Button("Confirm") { Task { await save(rule) } }
        Button("Cancel", role: .cancel) {}
      } message: { rule in
        Text(MakerPay.confirmText(maker: maker, rule: rule))
      }
    }
    .interactiveDismissDisabled(busy)
  }

  @MainActor
  private func save(_ rule: MakerPayRule) async {
    busy = true
    errorText = nil
    defer { busy = false }
    do {
      // Read fresh: the product may have changed since the sheet opened.
      let fresh = try await PartnerAPI.shared.dropshipState(productID: productID)?.dropship
      if let stale = MakerPay.freshProblem(shownSupplierID: state.supplier_partner_id, fresh: fresh) {
        errorText = stale
        return
      }
      guard let supplierID = fresh?.supplier_partner_id else {
        errorText = "Couldn't read the product. Nothing was saved."
        return
      }
      _ = try await PartnerAPI.shared.saveMakerPay(productID: productID, supplierID: supplierID, pay: rule)
      // Success is the server's own state, never the 200.
      guard let back = try? await PartnerAPI.shared.dropshipState(productID: productID) else {
        errorText = "Sent, but the app couldn't read it back to check. Open the product again to see the maker's pay."
        return
      }
      if let problem = MakerPay.readBackProblem(sent: rule, back: back.dropship) {
        errorText = problem
      } else {
        onSaved(back.dropship)
      }
    } catch {
      // The server's own words when it refuses.
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't save the maker's pay. Please try again."
    }
  }
}

/// Pick the maker who ships it, then confirm in plain words.
private struct DropshipMakerPicker: View {
  @Environment(\.dismiss) private var dismiss
  let makers: [DropshipMakersResponse.Maker]
  let preselected: String?
  let onConfirm: (DropshipMakersResponse.Maker) -> Void

  @State private var query = ""
  @State private var chosen: DropshipMakersResponse.Maker?
  @State private var confirming = false

  var body: some View {
    NavigationStack {
      List {
        ForEach(DropshipRules.filter(makers, query: query)) { m in
          Button {
            chosen = m
            confirming = true
          } label: {
            VStack(alignment: .leading, spacing: 2) {
              HStack {
                Text(m.name ?? "Maker").font(.body.weight(.medium)).foregroundStyle(.primary)
                if m.id == preselected {
                  Text("Added this product for you")
                    .font(.caption2.weight(.medium))
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Color.accentColor.opacity(0.15), in: Capsule())
                }
              }
              let place = DropshipRules.place(m)
              if !place.isEmpty { Text(place).font(.footnote).foregroundStyle(.secondary) }
              Text(DropshipRules.recordLine(m)).font(.footnote).foregroundStyle(.secondary)
            }
          }
        }
      }
      .searchable(text: $query, prompt: "Search makers, places, what they make")
      .navigationTitle("Who ships it?")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
      }
      .onAppear {
        // Preselected, but still only on with the confirm tap.
        if let id = preselected, let m = makers.first(where: { $0.id == id }), chosen == nil {
          chosen = m
          confirming = true
        }
      }
      .alert("Ship from \(chosen?.name ?? "this maker")?", isPresented: $confirming, presenting: chosen) { m in
        Button("Ship from \(m.name ?? "this maker")") { onConfirm(m) }
        Button("Cancel", role: .cancel) {}
      } message: { m in
        Text(DropshipRules.confirmText(m.name ?? "The maker"))
      }
    }
  }
}

/// A photo already on the product, with a remove button.
struct RemotePhotoTile: View {
  let url: String
  let onRemove: () -> Void

  var body: some View {
    ZStack(alignment: .topTrailing) {
      AsyncImage(url: URL(string: url)) { phase in
        if case .success(let image) = phase {
          image.resizable().scaledToFill()
        } else {
          Color(.tertiarySystemFill)
        }
      }
      .frame(width: 96, height: 96)
      .clipShape(RoundedRectangle(cornerRadius: 10))
      Button(action: onRemove) {
        Image(systemName: "xmark.circle.fill")
          .symbolRenderingMode(.palette)
          .foregroundStyle(.white, .black.opacity(0.6))
          .font(.title3)
      }
      .padding(4)
      .accessibilityLabel("Remove photo")
    }
  }
}
