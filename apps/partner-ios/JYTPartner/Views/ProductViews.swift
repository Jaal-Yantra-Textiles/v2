import PhotosUI
import SwiftUI

/// #2717 — the seller's products, pushed from Home. A port of the Android
/// ProductsScreen; keep in step.
struct ProductsView: View {
  let onAddProduct: () -> Void
  let onSetUpStore: () -> Void

  @State private var store: PartnerStoresResponse.Store?
  @State private var noStore = false
  @State private var products: [StoreProduct] = []
  @State private var loading = true
  @State private var errorText: String?
  @State private var showAdvanced = false

  var body: some View {
    JYTList {
      if loading && products.isEmpty {
        HStack { Spacer(); ProgressView(); Spacer() }.listRowBackground(Color.clear)
      } else if let errorText, products.isEmpty {
        VStack(spacing: 8) {
          Text("Couldn't load your products").font(.headline)
          Text(errorText).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
          Button("Try again") { Task { await load() } }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
      } else if noStore {
        Section {
          Button(action: onSetUpStore) { Label("Set up your store", systemImage: "storefront") }
        } footer: {
          Text("You need a store before you can add products.")
        }
      } else if products.isEmpty {
        Section {
          Button(action: onAddProduct) { Label("Add your first product", systemImage: "plus.square.on.square") }
        } footer: {
          Text("Name, price and a photo. It goes live in your store straight away.")
        }
      } else {
        Section {
          ForEach(products) { product in
            if let storeID = store?.id {
              NavigationLink {
                ProductEditView(storeID: storeID, productID: product.id, currencyCode: store?.defaultCurrency)
              } label: {
                ProductRow(product: product, currencyCode: store?.defaultCurrency)
              }
            } else {
              ProductRow(product: product, currencyCode: store?.defaultCurrency)
            }
          }
        } footer: {
          Text("Tap a product to change its photos, prices or stock.")
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Products")
    .toolbar {
      if !noStore {
        ToolbarItem(placement: .primaryAction) {
          Menu {
            Button(action: onAddProduct) { Label("Quick add", systemImage: "bolt") }
            Button { showAdvanced = true } label: { Label("Add with all steps", systemImage: "list.number") }
          } label: {
            Image(systemName: "plus")
          }
          .accessibilityLabel("Add a product")
        }
      }
    }
    .refreshable { await load() }
    .task { await load() }
    .onReceive(NotificationCenter.default.publisher(for: .productDidChange)) { _ in
      Task { await load() }
    }
    .sheet(isPresented: $showAdvanced) {
      AdvancedProductCreateView()
        .interactiveDismissDisabled()
    }
  }

  @MainActor
  private func load() async {
    errorText = nil
    do {
      guard let first = try await PartnerAPI.shared.partnerStores().first else {
        noStore = true
        loading = false
        return
      }
      store = first
      noStore = false
      let page = try await PartnerAPI.shared.storeProducts(storeID: first.id)
      products = page.newestFirst
    } catch {
      errorText = (error as? LocalizedError)?.errorDescription ?? "Check your connection and try again."
    }
    loading = false
  }
}

extension Notification.Name {
  /// A product was added: Home and the product list reload.
  static let productDidChange = Notification.Name("JYTProductDidChange")
}

/// #2717 — "Add a product" behind the (+) button: photos, name, price in the
/// store's currency, optional sizes/colours and stock. It goes live at once
/// (founder decision 2026-12-15).
struct AddProductView: View {
  @Environment(\.dismiss) private var dismiss
  let onCreated: (StoreProduct) -> Void

  @State private var store: PartnerStoresResponse.Store?
  @State private var storeError: String?
  @State private var draft = ProductDraft()
  @State private var hasOptions = false
  @State private var pickerItems: [PhotosPickerItem] = []
  @State private var photos: [MediaFilePick] = []
  /// Uploaded URLs keyed by photo position, so a retry never uploads twice.
  @State private var uploaded: [Int: String] = [:]
  @State private var submitting = false
  @State private var formError: String?
  @FocusState private var focused: Bool

  private var currency: String? { store?.defaultCurrency }

  var body: some View {
    NavigationStack {
      JYTForm {
        Section {
          ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
              ForEach(Array(photos.enumerated()), id: \.offset) { index, pick in
                PhotoTile(pick: pick) { remove(at: index) }
              }
              PhotosPicker(selection: $pickerItems, maxSelectionCount: 8, matching: .images) {
                VStack(spacing: 6) {
                  Image(systemName: "camera").font(.title3)
                  Text(photos.isEmpty ? "Add photos" : "Add more").font(.footnote.weight(.medium))
                }
                .frame(width: 96, height: 96)
                .background(JYTColor.fill, in: RoundedRectangle(cornerRadius: 10))
              }
              .accessibilityLabel(photos.isEmpty ? "Add photos" : "Add more photos")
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
          TextField("Name, e.g. Kani Pashmina Shawl", text: $draft.title)
            .focused($focused)
          HStack {
            Text(currencySymbol).foregroundStyle(.secondary)
            TextField("Price, e.g. 2500", text: $draft.price)
              .keyboardType(.decimalPad)
              .focused($focused)
          }
          TextField("Description: fabric, size, how it is made", text: $draft.description, axis: .vertical)
            .lineLimit(3...6)
            .focused($focused)
        } footer: {
          Text("The price is what the buyer pays, including GST.")
        }

        Section {
          Toggle("Comes in sizes or colours?", isOn: $hasOptions.animation())
          if hasOptions {
            TextField("Sizes, e.g. S, M, L", text: $draft.sizes).focused($focused)
            TextField("Colours, e.g. Red, Indigo", text: $draft.colours).focused($focused)
          }
          if !hasOptions || optionCount == 0 {
            TextField("In stock (leave empty if made to order)", text: $draft.stock)
              .keyboardType(.numberPad)
              .focused($focused)
          }
        } footer: {
          if hasOptions && optionCount > 0 {
            Text("\(optionCount) option\(optionCount == 1 ? "" : "s"), all at the same price. Stock per option is set on the web portal.")
          } else {
            Text("Leave stock empty if you make to order: it stays available to buy.")
          }
        }

        if let formError {
          Section { Text(formError).foregroundStyle(.red) }
        }
        if let storeError {
          Section { Text(storeError).foregroundStyle(.red) }
        }
      }
      .navigationTitle("Add a product")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }.disabled(submitting)
        }
        ToolbarItem(placement: .confirmationAction) {
          if submitting {
            ProgressView()
          } else {
            Button("Add") { Task { await submit() } }
              .fontWeight(.semibold)
              .disabled(store == nil)
          }
        }
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button("Done") { focused = false }
        }
      }
      .safeAreaInset(edge: .bottom) {
        Text("It goes live in your store straight away.")
          .font(.footnote)
          .foregroundStyle(.secondary)
          .frame(maxWidth: .infinity)
          .padding(.vertical, 10)
          .background(.bar)
      }
      .interactiveDismissDisabled(submitting)
      .onChange(of: pickerItems) { items in addPicked(items) }
      .task {
        await loadStore()
        #if DEBUG && DEMO_SCREENSHOTS
        let prefill = await DemoBackend.addProductPrefill()
        draft = prefill.draft
        photos = prefill.photos
        hasOptions = true
        #endif
      }
    }
  }

  private var optionCount: Int {
    let sizes = AddProductForm.splitValues(draft.sizes).count
    let colours = AddProductForm.splitValues(draft.colours).count
    if sizes == 0 && colours == 0 { return 0 }
    return max(sizes, 1) * max(colours, 1)
  }

  private var currencySymbol: String {
    guard let code = currency?.uppercased() else { return "" }
    if code == "INR" { return "₹" }
    let f = NumberFormatter()
    f.numberStyle = .currency
    f.locale = Locale(identifier: "en_US")
    f.currencyCode = code
    return f.currencySymbol ?? code
  }

  private func remove(at index: Int) {
    photos.remove(at: index)
    // Positions shift: forget the cache rather than attach the wrong photo.
    uploaded = [:]
  }

  private func addPicked(_ items: [PhotosPickerItem]) {
    guard !items.isEmpty else { return }
    Task { @MainActor in
      for item in items {
        if let pick = await MediaLoader.load(item) { photos.append(pick) }
      }
      pickerItems = []
    }
  }

  @MainActor
  private func loadStore() async {
    do {
      store = try await PartnerAPI.shared.partnerStores().first
      if store == nil { storeError = "Set up your store first: products live in it." }
    } catch {
      storeError = "Couldn't load your store. Check your connection and try again."
    }
  }

  @MainActor
  private func submit() async {
    guard !submitting, let store else { return }
    focused = false
    formError = nil
    if hasOptions == false { draft.sizes = ""; draft.colours = "" }

    // Check the form BEFORE any upload.
    if case .invalid(let message) = AddProductForm.build(draft, currencyCode: currency, photoURLs: []) {
      formError = message
      return
    }

    submitting = true
    defer { submitting = false }
    do {
      // One photo at a time: a phone on a slow line finishes some instead of
      // timing out on all, and a retry skips the ones already up.
      for (index, pick) in photos.enumerated() where uploaded[index] == nil {
        let files = try await PartnerAPI.shared.uploadPartnerFiles(parts: [PhotoShrinker.part(for: pick)])
        guard let url = files.first?.url else { throw PartnerError.invalidResponse }
        uploaded[index] = url
      }
      let urls = photos.indices.compactMap { uploaded[$0] }

      let product: StoreProduct
      switch AddProductForm.build(draft, currencyCode: currency, photoURLs: urls) {
      case .invalid(let message):
        formError = message
        return
      case .quick(let body):
        product = try await PartnerAPI.shared.createQuickProduct(storeID: store.id, body: body)
      case .withOptions(let body):
        product = try await PartnerAPI.shared.createProductWithOptions(storeID: store.id, body: body)
      }
      NotificationCenter.default.post(name: .productDidChange, object: nil)
      onCreated(product)
      dismiss()
    } catch {
      formError = (error as? LocalizedError)?.errorDescription ?? "Couldn't add the product. Try again."
    }
  }
}

struct PhotoTile: View {
  let pick: MediaFilePick
  let onRemove: () -> Void

  var body: some View {
    ZStack(alignment: .topTrailing) {
      if let image = UIImage(data: pick.data) {
        Image(uiImage: image).resizable().scaledToFill()
          .frame(width: 96, height: 96)
          .clipShape(RoundedRectangle(cornerRadius: 10))
      }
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
