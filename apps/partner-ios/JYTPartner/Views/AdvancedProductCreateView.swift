import PhotosUI
import SwiftUI

/// "Add with all steps": the web partner create form's steps (#2992) on the
/// phone — Details → Organize → Options → Variants → (Inventory kits) → How
/// it will sell. The quick "Add a product" form stays beside it. The Android
/// twin is AdvancedProductCreateScreen.kt.
enum CreateStep: Hashable {
  case details, organize, options, variants, inventory, howItSells

  var title: String {
    switch self {
    case .details: return "Details"
    case .organize: return "Organize"
    case .options: return "Options"
    case .variants: return "Variants"
    case .inventory: return "Inventory kits"
    case .howItSells: return HowItWillSell.header
    }
  }

  init(_ s: SellStep) {
    switch s {
    case .details: self = .details
    case .organize: self = .organize
    case .options: self = .options
    case .variants: self = .variants
    case .inventory: self = .inventory
    }
  }
}

struct AdvancedProductCreateView: View {
  @Environment(\.dismiss) private var dismiss

  @State private var step: CreateStep = .details
  @State private var draft = AdvancedProductDraft()
  /// Own options: the values as typed, by option id.
  @State private var typedValues: [UUID: String] = [:]

  @State private var photos: [MediaFilePick] = []
  @State private var uploaded: [Int: String] = [:]
  @State private var pickerItems: [PhotosPickerItem] = []

  @State private var store: PartnerStoresResponse.Store?
  @State private var storeError: String?
  @State private var palettes: [OptionPalettesResponse.Palette] = []
  @State private var shipping: ShippingProfilesPreviewResponse.Preview?
  @State private var types: [OrganizeChoice] = []
  @State private var collections: [OrganizeChoice] = []
  @State private var categories: [OrganizeChoice] = []
  @State private var tags: [OrganizeChoice] = []
  @State private var items: PartnerInventoryItemsResponse?

  @State private var saving = false
  @State private var formError: String?
  @State private var stockWarning: String?
  @FocusState private var focused: Bool

  private var currency: String { store?.defaultCurrency?.lowercased() ?? "inr" }

  private var steps: [CreateStep] {
    var s: [CreateStep] = [.details, .organize, .options, .variants]
    if AdvancedProductForm.needsKitStep(draft) { s.append(.inventory) }
    s.append(.howItSells)
    return s
  }

  private var stepIndex: Int { steps.firstIndex(of: step) ?? 0 }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Text("Step \(stepIndex + 1) of \(steps.count) · \(step.title)")
            .font(.footnote.weight(.medium))
            .foregroundStyle(.secondary)
        }
        if let storeError {
          Section { Text(storeError).foregroundStyle(.red) }
        }
        switch step {
        case .details: detailsStep
        case .organize: organizeStep
        case .options: optionsStep
        case .variants: variantsStep
        case .inventory: inventoryStep
        case .howItSells: howItSellsStep
        }
      }
      .navigationTitle("Add a product")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }.disabled(saving)
        }
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button("Done") { focused = false }
        }
      }
      .safeAreaInset(edge: .bottom) { footer }
      .onChange(of: pickerItems) { picked in addPicked(picked) }
      .onChange(of: draft.title) { _ in regenerate() }
      .task { await loadAll() }
      .alert("Product saved", isPresented: Binding(
        get: { stockWarning != nil }, set: { if !$0 { stockWarning = nil; dismiss() } }
      )) {
        Button("OK") { stockWarning = nil; dismiss() }
      } message: {
        Text(stockWarning ?? "")
      }
    }
  }

  // MARK: Footer

  @ViewBuilder private var footer: some View {
    VStack(spacing: 8) {
      if let formError {
        Text(formError).font(.footnote).foregroundStyle(.red).frame(maxWidth: .infinity, alignment: .leading)
      }
      if step == .howItSells {
        let needed = stillNeeded
        if !needed.isEmpty {
          VStack(alignment: .leading, spacing: 2) {
            Text("Still needed").font(.footnote.weight(.semibold))
            ForEach(needed, id: \.self) { Text("• \($0)").font(.footnote) }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        HStack {
          Button("Back") { move(-1) }.disabled(saving)
          Spacer()
          Button("Save as draft") { Task { await save(publish: false) } }
            .disabled(saving || !needed.isEmpty || store == nil)
          Button {
            Task { await save(publish: true) }
          } label: {
            if saving { ProgressView() } else { Text("Publish").fontWeight(.semibold) }
          }
          .buttonStyle(.borderedProminent)
          .disabled(saving || !needed.isEmpty || store == nil)
        }
      } else {
        HStack {
          if stepIndex > 0 { Button("Back") { move(-1) } }
          Spacer()
          Button("Next: \(steps[min(stepIndex + 1, steps.count - 1)].title)") { move(1) }
            .buttonStyle(.borderedProminent)
        }
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .background(.bar)
  }

  private var stillNeeded: [String] {
    var out = AdvancedProductForm.stillNeeded(draft)
    if store != nil && store?.defaultCurrency == nil {
      out.append("Your store has no currency set. Set one on the web portal first.")
    }
    return out
  }

  private func move(_ delta: Int) {
    focused = false
    formError = nil
    let next = stepIndex + delta
    guard steps.indices.contains(next) else { return }
    step = steps[next]
    if step == .inventory || step == .howItSells { Task { await loadItemsIfNeeded() } }
  }

  // MARK: Details

  @ViewBuilder private var detailsStep: some View {
    Section {
      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 10) {
          ForEach(Array(photos.enumerated()), id: \.offset) { index, pick in
            PhotoTile(pick: pick) {
              photos.remove(at: index)
              uploaded = [:]
            }
          }
          PhotosPicker(selection: $pickerItems, maxSelectionCount: 8, matching: .images) {
            VStack(spacing: 6) {
              Image(systemName: "camera").font(.title3)
              Text(photos.isEmpty ? "Add photos" : "Add more").font(.footnote.weight(.medium))
            }
            .frame(width: 96, height: 96)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
          }
        }
        .padding(.vertical, 4)
      }
      .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
    } header: {
      Text("Photos")
    } footer: {
      Text("The first photo is the one buyers see first.")
    }
    Section {
      TextField("Name, e.g. Kani Pashmina Shawl", text: $draft.title).focused($focused)
      TextField("Subtitle (optional)", text: $draft.subtitle).focused($focused)
      TextField("Description: fabric, size, how it is made", text: $draft.description, axis: .vertical)
        .lineLimit(3...8)
        .focused($focused)
    } header: {
      Text("Details")
    }
  }

  // MARK: Organize

  @ViewBuilder private var organizeStep: some View {
    Section {
      Picker("Type", selection: $draft.typeID) {
        Text("None").tag(String?.none)
        ForEach(types) { Text($0.label).tag(Optional($0.id)) }
      }
      Picker("Collection", selection: $draft.collectionID) {
        Text("None").tag(String?.none)
        ForEach(collections) { Text($0.label).tag(Optional($0.id)) }
      }
      NavigationLink {
        MultiPickList(title: "Categories", choices: categories, selected: $draft.categoryIDs)
      } label: {
        LabeledContent("Categories", value: summary(draft.categoryIDs, in: categories))
      }
      NavigationLink {
        MultiPickList(title: "Tags", choices: tags, selected: $draft.tagIDs)
      } label: {
        LabeledContent("Tags", value: summary(draft.tagIDs, in: tags))
      }
    } header: {
      Text("Organize")
    } footer: {
      Text("All optional. They help buyers find it in your store.")
    }
    if let text = AdvancedProductForm.shippingProfileText(shipping) {
      Section {
        VStack(alignment: .leading, spacing: 4) {
          Text(text.title).font(.body.weight(.semibold))
          Text(text.detail).font(.footnote).foregroundStyle(.secondary)
        }
      } header: {
        HStack(spacing: 6) {
          Text("Shipping profile")
          Text("Set for you")
            .font(.caption2.weight(.medium))
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Color(.tertiarySystemFill), in: Capsule())
        }
      }
    }
  }

  private func summary(_ ids: [String], in choices: [OrganizeChoice]) -> String {
    if ids.isEmpty { return "None" }
    let names = ids.compactMap { id in choices.first { $0.id == id }?.label }
    return names.count <= 2 ? names.joined(separator: ", ") : "\(names.count) picked"
  }

  // MARK: Options

  @ViewBuilder private var optionsStep: some View {
    if !palettes.isEmpty {
      Section {
        ForEach(palettes) { palette in
          HStack {
            VStack(alignment: .leading, spacing: 2) {
              Text(palette.title).font(.body.weight(.medium))
              Text(paletteLine(palette)).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Button("Use") { use(palette) }
              .buttonStyle(.bordered)
              .disabled(draft.options.contains { $0.sharedID == palette.id })
          }
        }
      } header: {
        Text("Shared options")
      } footer: {
        Text("Use a shared option and pick its values. Colours keep their swatches in your shop.")
      }
    }
    ForEach($draft.options) { $option in
      if let sharedID = option.sharedID, let palette = palettes.first(where: { $0.id == sharedID }) {
        Section {
          SharedValuePicker(palette: palette, selected: $option.values)
        } header: {
          HStack {
            Text("\(option.title) (\(option.values.count) picked)")
            Spacer()
            Button("Remove", role: .destructive) { removeOption(option.id) }.font(.footnote)
          }
        }
      } else {
        Section {
          TextField("Option name, e.g. Border", text: $option.title).focused($focused)
          TextField("Values, e.g. Plain, Indigo border", text: typedBinding(option.id)).focused($focused)
        } header: {
          HStack {
            Text(option.title.isEmpty ? "Your option" : option.title)
            Spacer()
            Button("Remove", role: .destructive) { removeOption(option.id) }.font(.footnote)
          }
        }
      }
    }
    Section {
      Button {
        let o = OptionDraft(title: "", values: [])
        draft.options.append(o)
        typedValues[o.id] = ""
      } label: {
        Label("Add your own option", systemImage: "plus")
      }
    } footer: {
      let n = AdvancedProductForm.combinationCount(draft.options)
      Text(AdvancedProductForm.usableOptions(draft.options).isEmpty
        ? "No options: the product is sold as one variant."
        : "\(n) variant\(n == 1 ? "" : "s"): one for each combination.")
    }
    .onChange(of: draft.options) { _ in regenerate() }
  }

  private func paletteLine(_ p: OptionPalettesResponse.Palette) -> String {
    let values = (p.values ?? []).map(\.value)
    return values.prefix(6).joined(separator: ", ") + (values.count > 6 ? " and \(values.count - 6) more" : "")
  }

  private func use(_ palette: OptionPalettesResponse.Palette) {
    draft.options.append(OptionDraft(title: palette.title, values: [], sharedID: palette.id))
  }

  private func removeOption(_ id: UUID) {
    draft.options.removeAll { $0.id == id }
    typedValues[id] = nil
  }

  private func typedBinding(_ id: UUID) -> Binding<String> {
    Binding(
      get: { typedValues[id] ?? "" },
      set: { raw in
        typedValues[id] = raw
        if let i = draft.options.firstIndex(where: { $0.id == id }) {
          draft.options[i].values = AdvancedProductForm.ownValues(raw)
        }
      })
  }

  private func regenerate() {
    let title = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
    draft.variants = AdvancedProductForm.regenerate(options: draft.options, productTitle: title, keeping: draft.variants)
  }

  // MARK: Variants

  @ViewBuilder private var variantsStep: some View {
    ForEach($draft.variants) { $v in
      Section {
        Toggle("Sell this one", isOn: $v.shouldCreate)
        if v.shouldCreate {
          HStack {
            Text(currency.uppercased()).foregroundStyle(.secondary).frame(width: 44, alignment: .leading)
            TextField("Price, e.g. 2500", text: $v.price).keyboardType(.decimalPad).focused($focused)
          }
          TextField("SKU (optional)", text: $v.sku)
            .textInputAutocapitalization(.characters)
            .autocorrectionDisabled()
            .focused($focused)
          Toggle("Managed inventory", isOn: $v.manageInventory)
          Toggle("Allow backorder", isOn: $v.allowBackorder)
          if v.manageInventory {
            Toggle("Has inventory kit", isOn: $v.inventoryKit)
            if !v.inventoryKit {
              TextField("Stock (how many you have)", text: $v.stock)
                .keyboardType(.numberPad)
                .focused($focused)
            }
          }
        }
      } header: {
        Text(v.title.isEmpty ? "Variant" : v.title)
      } footer: {
        if v.shouldCreate {
          Text(HowItWillSell.stockText(
            HowItWillSell.describeVariantSale(
              AdvancedProductForm.sellInputs(draft, currency: currency).first { $0.title == v.title }
                ?? SellVariantInput(title: v.title),
              currency: currency, items: items?.itemStock ?? [:]).stock))
        }
      }
    }
  }

  // MARK: Inventory kits

  @ViewBuilder private var inventoryStep: some View {
    let list = items?.inventory_items ?? []
    if items == nil {
      Section { HStack { Spacer(); ProgressView(); Spacer() } }
    } else if list.isEmpty {
      Section {
        Text("You have no stock items yet. Add materials or stock on the web portal, or untick Has inventory kit.")
          .foregroundStyle(.secondary)
      }
    }
    ForEach($draft.variants) { $v in
      if v.shouldCreate && v.manageInventory && v.inventoryKit {
        Section {
          ForEach($v.kit) { $row in
            HStack {
              Picker("Item", selection: $row.itemID) {
                Text("Pick an item").tag(String?.none)
                ForEach(list) { Text($0.label).tag(Optional($0.id)) }
              }
              .labelsHidden()
              Spacer()
              TextField("Qty", text: $row.quantity)
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .frame(width: 64)
                .focused($focused)
            }
          }
          .onDelete { v.kit.remove(atOffsets: $0) }
          Button { v.kit.append(KitRowDraft()) } label: { Label("Add an item", systemImage: "plus") }
        } header: {
          Text(v.title)
        } footer: {
          Text("Each sale uses this many of each item.")
        }
      }
    }
  }

  // MARK: How it will sell

  @ViewBuilder private var howItSellsStep: some View {
    let inputs = AdvancedProductForm.sellInputs(draft, currency: currency).filter(\.shouldCreate)
    let stock = items?.itemStock ?? [:]
    let sales = inputs.map { HowItWillSell.describeVariantSale($0, currency: currency, items: stock) }
    let warnings = HowItWillSell.productSaleWarnings(
      variants: inputs, currency: currency, items: stock, hasPhoto: !photos.isEmpty)

    Section {
      Text(HowItWillSell.intro).font(.footnote).foregroundStyle(.secondary)
    }
    Section {
      if warnings.isEmpty {
        Text(HowItWillSell.allGood).foregroundStyle(.secondary)
      }
      ForEach(Array(warnings.enumerated()), id: \.offset) { _, w in
        VStack(alignment: .leading, spacing: 6) {
          Label(HowItWillSell.warningText(w), systemImage: "exclamationmark.triangle")
            .font(.footnote)
          if let s = w.step {
            Button(HowItWillSell.fixIt(s)) { step = CreateStep(s) }
              .font(.footnote.weight(.medium))
              .buttonStyle(.bordered)
          }
        }
        .padding(.vertical, 2)
      }
    } header: {
      Text(HowItWillSell.warningsHeader)
    }

    Section {
      ShopPreviewCard(
        title: draft.title, photo: photos.first, sales: sales, options: AdvancedProductForm.usableOptions(draft.options),
        currency: currency)
    } header: {
      Text(HowItWillSell.previewHeader)
    } footer: {
      Text(HowItWillSell.previewNote)
    }

    Section {
      ForEach(Array(sales.enumerated()), id: \.offset) { _, s in
        VStack(alignment: .leading, spacing: 4) {
          HStack {
            Text(s.title).font(.body.weight(.medium))
            Spacer()
            Text(s.price.map { formatMoney($0, currencyCode: currency) } ?? HowItWillSell.noPriceShort)
              .font(.footnote)
            SaleBadge(sale: s)
          }
          Text(HowItWillSell.stockText(s.stock)).font(.footnote).foregroundStyle(.secondary)
        }
      }
    } header: {
      Text(HowItWillSell.variantsHeader)
    }

    Section {
      Text(HowItWillSell.noChannels).font(.footnote)
      Text(AdvancedProductForm.shippingLine(shipping)).font(.footnote)
      Text(HowItWillSell.draftOrPublish).font(.footnote)
    } header: {
      Text(HowItWillSell.whereHeader)
    }
  }

  // MARK: Loading + saving

  private func addPicked(_ picked: [PhotosPickerItem]) {
    guard !picked.isEmpty else { return }
    Task { @MainActor in
      for item in picked {
        if let pick = await MediaLoader.load(item) { photos.append(pick) }
      }
      pickerItems = []
    }
  }

  @MainActor
  private func loadAll() async {
    do {
      store = try await PartnerAPI.shared.partnerStores().first
      if store == nil { storeError = "Set up your store first: products live in it." }
    } catch {
      storeError = "Couldn't load your store. Check your connection and try again."
    }
    // Every list below is optional: a failure hides that piece, never the flow.
    async let p = try? PartnerAPI.shared.optionPalettes()
    async let sh = try? PartnerAPI.shared.newProductShippingProfile()
    async let ty = try? PartnerAPI.shared.productTypes()
    async let co = try? PartnerAPI.shared.productCollections()
    async let ca = try? PartnerAPI.shared.productCategories()
    async let tg = try? PartnerAPI.shared.productTags()
    palettes = await p ?? []
    shipping = (await sh) ?? nil
    types = await ty ?? []
    collections = await co ?? []
    categories = await ca ?? []
    tags = await tg ?? []
  }

  @MainActor
  private func loadItemsIfNeeded() async {
    guard items == nil, AdvancedProductForm.needsKitStep(draft) else { return }
    items = (try? await PartnerAPI.shared.partnerInventoryItems()) ?? PartnerInventoryItemsResponse(inventory_items: [])
  }

  @MainActor
  private func save(publish: Bool) async {
    guard !saving, let store else { return }
    focused = false
    formError = nil
    guard stillNeeded.isEmpty else { return }
    saving = true
    defer { saving = false }
    do {
      for (index, pick) in photos.enumerated() where uploaded[index] == nil {
        let files = try await PartnerAPI.shared.uploadPartnerFiles(parts: [PhotoShrinker.part(for: pick)])
        guard let url = files.first?.url else { throw PartnerError.invalidResponse }
        uploaded[index] = url
      }
      let urls = photos.indices.compactMap { uploaded[$0] }
      let shared = palettes.map(SharedOption.init)
      let body = AdvancedProductForm.body(draft, currency: currency, photoURLs: urls, publish: publish, shared: shared)
      let created = try await PartnerAPI.shared.createAdvancedProduct(storeID: store.id, body: body)
      NotificationCenter.default.post(name: .productDidChange, object: nil)

      // Starting stock: written at the partner's own warehouse once the
      // product (and its stock items) exist. Best effort: the product is saved.
      let wanted = AdvancedProductForm.startingStock(draft)
      if !wanted.isEmpty {
        var missed: [String] = []
        let detail = try? await PartnerAPI.shared.storeProduct(storeID: store.id, productID: created.id)
        for (title, qty) in wanted.sorted(by: { $0.key < $1.key }) {
          guard let variant = detail?.variants?.first(where: { $0.title == title }),
                case .item(let itemID) = VariantStockTarget.of(variant) else {
            missed.append(title)
            continue
          }
          do { try await PartnerAPI.shared.writeStock(itemID: itemID, stocked: qty) } catch { missed.append(title) }
        }
        if !missed.isEmpty {
          stockWarning = "The starting stock was not set for \(missed.joined(separator: ", ")). Open the product to set it."
          return
        }
      }
      dismiss()
    } catch {
      formError = (error as? LocalizedError)?.errorDescription ?? "Couldn't save the product. Try again."
    }
  }

}

/// Add to cart / No price / Sold out.
private struct SaleBadge: View {
  let sale: VariantSale
  var body: some View {
    let b = HowItWillSell.badge(sale)
    Text(b.text)
      .font(.caption2.weight(.semibold))
      .padding(.horizontal, 6).padding(.vertical, 2)
      .foregroundStyle(b.buyable ? Color.green : Color.red)
      .background((b.buyable ? Color.green : Color.red).opacity(0.12), in: Capsule())
  }
}

/// A small shop card: photo, title, price, option pickers, buy button.
private struct ShopPreviewCard: View {
  let title: String
  let photo: MediaFilePick?
  let sales: [VariantSale]
  let options: [OptionDraft]
  let currency: String
  @State private var picked: [String: String] = [:]

  private var selected: VariantSale? {
    sales.first { s in options.allSatisfy { o in s.options[o.title] == (picked[o.title] ?? s.options[o.title]) } && matches(s) }
      ?? sales.first
  }

  private func matches(_ s: VariantSale) -> Bool {
    picked.allSatisfy { s.options[$0.key] == $0.value }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      ZStack {
        Color(.tertiarySystemFill)
        if let photo, let image = UIImage(data: photo.data) {
          Image(uiImage: image).resizable().scaledToFill()
        } else {
          Text(HowItWillSell.noPhoto).font(.footnote).foregroundStyle(.secondary)
        }
      }
      .frame(height: 180)
      .frame(maxWidth: .infinity)
      .clipShape(RoundedRectangle(cornerRadius: 10))
      Text(title.isEmpty ? "Untitled" : title).font(.headline)
      if let s = selected {
        Text(s.price.map { formatMoney($0, currencyCode: currency) } ?? HowItWillSell.noPriceShort)
          .font(.subheadline)
      }
      ForEach(options) { o in
        Picker(o.title, selection: Binding(
          get: { picked[o.title] ?? selected?.options[o.title] ?? o.values.first ?? "" },
          set: { picked[o.title] = $0 })) {
          ForEach(o.values, id: \.self) { Text($0).tag($0) }
        }
        .pickerStyle(.menu)
      }
      if let s = selected {
        let b = HowItWillSell.badge(s)
        Text(b.buyable ? HowItWillSell.addToCart : HowItWillSell.soldOut)
          .font(.subheadline.weight(.semibold))
          .frame(maxWidth: .infinity)
          .padding(.vertical, 10)
          .foregroundStyle(.white)
          .background(b.buyable ? Color.accentColor : Color.gray, in: RoundedRectangle(cornerRadius: 8))
        Text(HowItWillSell.stockText(s.stock)).font(.footnote).foregroundStyle(.secondary)
      }
    }
    .padding(.vertical, 6)
  }
}

/// Pick the values of a shared option: chips, with a colour dot when the
/// value has a hex.
private struct SharedValuePicker: View {
  let palette: OptionPalettesResponse.Palette
  @Binding var selected: [String]

  var body: some View {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 8)], alignment: .leading, spacing: 8) {
      ForEach(palette.values ?? []) { value in
        let on = selected.contains(value.value)
        Button {
          if on { selected.removeAll { $0 == value.value } } else { selected.append(value.value) }
        } label: {
          HStack(spacing: 6) {
            if let hex = value.hex, let color = Color(hex: hex) {
              Circle().fill(color).frame(width: 12, height: 12)
                .overlay(Circle().stroke(Color.secondary.opacity(0.4), lineWidth: 0.5))
            }
            Text(value.value).font(.footnote).lineLimit(1)
          }
          .padding(.horizontal, 8).padding(.vertical, 6)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(on ? Color.accentColor.opacity(0.18) : Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 8))
          .overlay(RoundedRectangle(cornerRadius: 8).stroke(on ? Color.accentColor : .clear, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
    .padding(.vertical, 4)
  }
}

/// A list of choices with checkmarks (categories, tags).
private struct MultiPickList: View {
  let title: String
  let choices: [OrganizeChoice]
  @Binding var selected: [String]

  var body: some View {
    List {
      if choices.isEmpty {
        Text("Nothing to pick yet. Make them on the web portal.").foregroundStyle(.secondary)
      }
      ForEach(choices) { c in
        Button {
          if selected.contains(c.id) { selected.removeAll { $0 == c.id } } else { selected.append(c.id) }
        } label: {
          HStack {
            Text(c.label).foregroundStyle(.primary)
            Spacer()
            if selected.contains(c.id) { Image(systemName: "checkmark").foregroundStyle(Color.accentColor) }
          }
        }
      }
    }
    .navigationTitle(title)
  }
}
