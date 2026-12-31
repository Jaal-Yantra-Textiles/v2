import PhotosUI
import SwiftUI
import UIKit

/// Add a material to a run or to the partner's own design: pick one from
/// the catalog, or describe their own (material on their shelf that isn't
/// in our catalog yet). The caller sends the body and refreshes its screen;
/// a thrown error keeps the sheet open with the server's message.
struct AddMaterialSheet: View {
  enum Mode: Hashable { case catalog, own }

  /// "run" or "design" — only used in copy.
  let targetName: String
  let onSubmit: (AddMaterialBody) async throws -> Void

  @Environment(\.dismiss) private var dismiss

  @State private var mode: Mode = .catalog

  // From catalog
  @State private var query = ""
  @State private var rows: [CatalogMaterialRow] = []
  @State private var total: Int?
  @State private var loadingCatalog = false
  @State private var catalogError: String?
  @State private var selected: CatalogMaterialRow?

  // My own material
  @State private var draft = LocalMaterialDraft()
  @State private var pickerItems: [PhotosPickerItem] = []
  @State private var newPhotos: [MediaFilePick] = []
  /// Photos already uploaded by an earlier try, so a retry doesn't upload twice.
  @State private var uploadedPhotoURLs: [String] = []

  // Both
  @State private var quantityText = ""
  @State private var note = ""
  @State private var submitting = false
  @State private var formError: String?

  var body: some View {
    NavigationStack {
      JYTForm {
        Section {
          Picker("Source", selection: $mode) {
            Text("From catalog").tag(Mode.catalog)
            Text("My own material").tag(Mode.own)
          }
          .pickerStyle(.segmented)
          .listRowBackground(Color.clear)
          .listRowInsets(EdgeInsets())
        }

        switch mode {
        case .catalog: catalogSections
        case .own: ownSections
        }

        quantitySection

        if let formError {
          Section {
            Label(formError, systemImage: "exclamationmark.circle.fill")
              .font(.footnote)
              .foregroundStyle(.red)
          }
        }
      }
      .task {
        // A new amount starts in the store's currency; what they typed stays.
        let currency = await PartnerAPI.shared.newAmountCurrency()
        if draft.currency.isEmpty { draft.currency = currency }
      }
      .navigationTitle("Add material")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }
            .disabled(submitting)
        }
        ToolbarItem(placement: .confirmationAction) {
          if submitting {
            ProgressView()
          } else {
            Button("Add") { Task { await submit() } }
              .disabled(!canSubmit)
          }
        }
      }
      .interactiveDismissDisabled(submitting)
      .task(id: query) { await searchCatalog() }
      .onChange(of: pickerItems) { items in addPicked(items) }
      .onChange(of: mode) { _ in formError = nil }
    }
  }

  // MARK: - From catalog

  @ViewBuilder private var catalogSections: some View {
    Section {
      HStack {
        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
        TextField("Search by name, color or SKU", text: $query)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
      }
    }

    if let selected {
      Section("Chosen") {
        CatalogRowView(row: selected, isSelected: true)
      }
    }

    Section {
      if let catalogError {
        HStack {
          Label(catalogError, systemImage: "exclamationmark.triangle")
            .font(.footnote)
            .foregroundStyle(.orange)
          Spacer()
          Button("Retry") { Task { await searchCatalog(debounce: false) } }
            .buttonStyle(.borderless)
            .font(.footnote.weight(.semibold))
        }
      } else if rows.isEmpty {
        if loadingCatalog {
          HStack { Spacer(); ProgressView(); Spacer() }
        } else {
          Text(query.isEmpty ? "No materials in the catalog." : "Nothing matches \"\(query)\".")
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
      } else {
        ForEach(rows) { row in
          Button {
            selected = row
            formError = nil
          } label: {
            CatalogRowView(row: row, isSelected: row.itemID == selected?.itemID)
          }
          .buttonStyle(.plain)
        }
        if let total, total > rows.count {
          Button {
            Task { await loadMore() }
          } label: {
            HStack {
              Text("Show more")
              if loadingCatalog {
                Spacer()
                ProgressView()
              }
            }
          }
          .disabled(loadingCatalog)
        }
      }
    } header: {
      Text("Catalog")
    } footer: {
      Text("Not in the list? Switch to \"My own material\".")
    }
  }

  // MARK: - My own material

  @ViewBuilder private var ownSections: some View {
    Section {
      TextField("Name", text: $draft.name)
      TextField("Type, like Fabric, Yarn or Trim", text: $draft.materialType)
      TextField("Color", text: $draft.color)
      TextField("Composition, like 100% cotton", text: $draft.composition)
      Picker("Unit", selection: $draft.unit) {
        Text("Not set").tag(MaterialUnit?.none)
        ForEach(MaterialUnit.allCases) { unit in
          Text(unit.rawValue).tag(MaterialUnit?.some(unit))
        }
      }
    } header: {
      Text("Material")
    } footer: {
      Text("Something on your shelf that isn't in our catalog yet.")
    }

    Section("Details (optional)") {
      TextField("Width, like 44 in", text: $draft.width)
      TextField("Weight, like 120 GSM", text: $draft.weight)
      TextField("Grade", text: $draft.grade)
      TextField("Description", text: $draft.description, axis: .vertical)
        .lineLimit(1...4)
    }

    Section {
      ForEach($draft.specs) { $row in
        HStack {
          TextField("Spec", text: $row.key)
          Divider()
          TextField("Value", text: $row.value)
        }
      }
      .onDelete { draft.specs.remove(atOffsets: $0) }
      Button {
        draft.specs.append(SpecRow())
      } label: {
        Label("Add a spec", systemImage: "plus")
      }
    } header: {
      Text("Specs (optional)")
    } footer: {
      Text("Anything else, like weave = plain. Swipe left to remove.")
    }

    Section {
      HStack {
        Text("Price per \(unitWord)")
        Spacer()
        TextField("0", text: $draft.priceText)
          .keyboardType(.decimalPad)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 110)
        TextField("Currency", text: $draft.currency)
          .textInputAutocapitalization(.characters)
          .autocorrectionDisabled()
          .frame(width: 44)
      }
      HStack {
        Text("You have")
        Spacer()
        TextField("0", text: $draft.quantityOnHandText)
          .keyboardType(.decimalPad)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 110)
        Text(unitWord).foregroundStyle(.secondary)
      }
    } header: {
      Text("Price and stock (optional)")
    } footer: {
      Text("Your price is sent for approval. It doesn't change any cost or payment until it's approved.")
    }

    Section("Photos (optional)") {
      if !newPhotos.isEmpty || !uploadedPhotoURLs.isEmpty {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 6) {
            ForEach(uploadedPhotoURLs, id: \.self) { url in
              AsyncImage(url: URL(string: url)) { image in
                image.resizable().scaledToFill()
              } placeholder: { Color.gray.opacity(0.2) }
              .frame(width: 56, height: 56)
              .clipShape(RoundedRectangle(cornerRadius: 6))
            }
            ForEach(Array(newPhotos.enumerated()), id: \.offset) { _, pick in
              if let image = UIImage(data: pick.data) {
                Image(uiImage: image).resizable().scaledToFill()
                  .frame(width: 56, height: 56)
                  .clipShape(RoundedRectangle(cornerRadius: 6))
              }
            }
          }
        }
      }
      PhotosPicker(selection: $pickerItems, maxSelectionCount: 4, matching: .images) {
        Label("Add photos", systemImage: "photo.on.rectangle")
      }
      if !newPhotos.isEmpty || !uploadedPhotoURLs.isEmpty {
        Button("Remove photos", role: .destructive) {
          newPhotos = []
          uploadedPhotoURLs = []
        }
      }
    }
  }

  // MARK: - Quantity + note

  @ViewBuilder private var quantitySection: some View {
    Section {
      HStack {
        Text("Quantity needed")
        Spacer()
        TextField("Optional", text: $quantityText)
          .keyboardType(.decimalPad)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 110)
        if let unit = chosenUnit {
          Text(unit.lowercased()).foregroundStyle(.secondary)
        }
      }
      TextField("Note (optional)", text: $note, axis: .vertical)
        .lineLimit(1...4)
    } header: {
      Text("For this \(targetName)")
    } footer: {
      Text("Decimals are fine, like 2.5 metres.")
    }
  }

  // MARK: - Logic

  private var chosenUnit: String? {
    switch mode {
    case .catalog: return selected?.raw_materials?.unit_of_measure
    case .own: return draft.unit?.rawValue
    }
  }

  private var unitWord: String {
    (draft.unit?.rawValue ?? "unit").lowercased()
  }

  private var canSubmit: Bool {
    switch mode {
    case .catalog: return selected?.itemID != nil
    case .own: return LocalMaterialDraft.clean(draft.name) != nil
    }
  }

  @MainActor
  private func searchCatalog(debounce: Bool = true) async {
    if debounce, !query.isEmpty {
      // Wait for typing to pause; a new keystroke cancels this task.
      try? await Task.sleep(nanoseconds: 350_000_000)
      if Task.isCancelled { return }
    }
    loadingCatalog = true
    defer { loadingCatalog = false }
    do {
      let page = try await PartnerAPI.shared.catalogMaterials(
        query: LocalMaterialDraft.clean(query))
      if Task.isCancelled { return }
      rows = page.inventory_items.items.filter { $0.itemID != nil }
      total = page.count
      catalogError = nil
    } catch {
      if Task.isCancelled { return }
      catalogError = (error as? LocalizedError)?.errorDescription
        ?? "Couldn't load the catalog."
    }
  }

  @MainActor
  private func loadMore() async {
    guard !loadingCatalog else { return }
    loadingCatalog = true
    defer { loadingCatalog = false }
    do {
      let page = try await PartnerAPI.shared.catalogMaterials(
        query: LocalMaterialDraft.clean(query), offset: rows.count)
      let seen = Set(rows.compactMap(\.itemID))
      rows += page.inventory_items.items.filter {
        guard let id = $0.itemID else { return false }
        return !seen.contains(id)
      }
      total = page.count
    } catch {
      catalogError = (error as? LocalizedError)?.errorDescription
        ?? "Couldn't load the catalog."
    }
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
  private func submit() async {
    guard !submitting else { return }
    formError = nil

    var plannedQuantity: Double?
    if LocalMaterialDraft.clean(quantityText) != nil {
      guard let q = LocalMaterialDraft.positive(quantityText) else {
        formError = "Enter the quantity as a number more than 0, like 2.5."
        return
      }
      plannedQuantity = q
    }

    submitting = true
    defer { submitting = false }
    do {
      let source: MaterialSource
      switch mode {
      case .catalog:
        guard let id = selected?.itemID else {
          formError = "Pick a material from the list."
          return
        }
        source = .catalog(inventoryItemID: id)
      case .own:
        if let problem = draft.problem {
          formError = problem
          return
        }
        if !newPhotos.isEmpty {
          let uploaded = try await PartnerAPI.shared.uploadPartnerFiles(
            parts: newPhotos.map {
              PartnerAPI.MediaPart(filename: $0.filename, mimeType: $0.mimeType, data: $0.data)
            }
          )
          uploadedPhotoURLs.append(contentsOf: uploaded.map(\.url))
          newPhotos = []
        }
        guard let input = draft.input(photos: uploadedPhotoURLs) else {
          formError = draft.problem ?? "Check the material's details."
          return
        }
        source = .local(input)
      }
      try await onSubmit(AddMaterialBody(
        source: source,
        planned_quantity: plannedQuantity,
        note: LocalMaterialDraft.clean(note)
      ))
      dismiss()
    } catch {
      formError = (error as? LocalizedError)?.errorDescription
        ?? "The material could not be added."
    }
  }

  /// The line the calling screen shows once the material is in.
  static func confirmation(created: Bool?, addedToDesign: Bool?, addedToRun: Bool?, priced: Bool) -> String {
    if addedToDesign == false && addedToRun != true && created != true {
      return "This material was already on the list."
    }
    var text = created == true ? "Your material was added." : "Material added."
    if priced { text += " Your price is sent for approval." }
    return text
  }
}

/// A catalog row: name, the details that tell two cloths apart, and tags
/// for the partner's own material.
private struct CatalogRowView: View {
  let row: CatalogMaterialRow
  let isSelected: Bool

  var body: some View {
    HStack(spacing: 10) {
      VStack(alignment: .leading, spacing: 2) {
        Text(row.displayName).font(.body)
        if !row.detailLine.isEmpty {
          Text(row.detailLine)
            .font(.caption)
            .foregroundStyle(.secondary)
            .lineLimit(2)
        }
        if row.isLocal {
          Text(row.pricePending ? "Yours  ·  price waiting for approval" : "Yours")
            .font(.caption2.weight(.medium))
            .foregroundStyle(.teal)
        }
      }
      Spacer()
      Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
        .foregroundStyle(isSelected ? Color.accentColor : Color.secondary)
    }
    .contentShape(Rectangle())
  }
}
