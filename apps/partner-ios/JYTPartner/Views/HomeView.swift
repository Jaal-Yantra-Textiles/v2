import SwiftUI

/// #2717 — the app opens here: partner web's home page in a phone's shape.
/// Welcome, a Getting started checklist (hidden once done), counts, and the
/// seller's first products. A port of the Android HomeScreen; keep in step.
struct HomeData {
  var greeting: String?
  var isVerified = false
  var store: PartnerStoresResponse.Store?
  var products: [StoreProduct] = []
  /// Each count is nil when its call failed: one slow list must not blank
  /// the whole page.
  var productCount: Int?
  var designOrderCount: Int?
  var inventoryOrderCount: Int?
  var taskCount: Int?
  var folderCount: Int?

  /// Whether every input the Getting started card reads actually loaded.
  /// A failed or cancelled call is UNKNOWN, not "not done": treating it as
  /// "no store / not verified" is what made the card flash up and vanish on
  /// the next load (seen on iOS, 2026-12-19).
  var checklistKnown = false
  /// The store call answered (with or without a store).
  var storeKnown = false

  /// Load everything Home needs, side by side.
  static func load(individual: Bool, partnerName: String?) async -> HomeData {
    let api = PartnerAPI.shared
    async let details = try? api.partnerDetails()
    // nil = the call failed; [] = it answered "no store".
    async let stores: [PartnerStoresResponse.Store]? = individual ? [] : (try? await api.partnerStores())
    async let designOrders: Int? = individual ? nil : (try? await api.orders(kind: "design", limit: 1))?.count
    async let inventory: Int? = individual ? nil : (try? await api.inventoryOrders(limit: 1))?.count
    async let tasks: Int? = !individual ? nil : (try? await api.assignedTasks()).map { $0.count ?? $0.tasks?.count ?? 0 }
    async let folders: Int? = !individual ? nil : (try? await api.sharedFolders()).map { $0.shared_folders?.count ?? 0 }

    let storeList = await stores
    let store = storeList?.first
    var products: StoreProductListResponse?
    if let store { products = try? await api.storeProducts(storeID: store.id) }
    let d = await details

    var data = HomeData()
    data.greeting = HomeRules.greetingName(store?.name, d?.businessName, d?.name, partnerName)
    data.isVerified = d?.is_verified ?? false
    data.store = store
    data.products = products?.newestFirst ?? []
    if let products {
      data.productCount = max(products.count ?? 0, data.products.count)
    } else if storeList?.isEmpty == true {
      data.productCount = 0
    }
    data.storeKnown = storeList != nil
    data.checklistKnown = d != nil && storeList != nil && (store == nil || products != nil)
    data.designOrderCount = await designOrders
    data.inventoryOrderCount = await inventory
    data.taskCount = await tasks
    data.folderCount = await folders
    return data
  }

  /// A reload that partly failed keeps what the last good load knew, so a
  /// slow call never blanks a count or brings the checklist back.
  func keepingKnown(from old: HomeData?) -> HomeData {
    guard let old else { return self }
    var merged = self
    if !checklistKnown && old.checklistKnown {
      merged.isVerified = old.isVerified
      merged.store = old.store
      merged.products = old.products
      merged.productCount = old.productCount
      merged.checklistKnown = true
      merged.storeKnown = true
      if merged.greeting == nil { merged.greeting = old.greeting }
    }
    merged.productCount = merged.productCount ?? old.productCount
    merged.designOrderCount = merged.designOrderCount ?? old.designOrderCount
    merged.inventoryOrderCount = merged.inventoryOrderCount ?? old.inventoryOrderCount
    merged.taskCount = merged.taskCount ?? old.taskCount
    merged.folderCount = merged.folderCount ?? old.folderCount
    return merged
  }
}

/// Where Home's taps lead. The tab switches live in RootView.
struct HomeActions {
  var openOrders: () -> Void = {}
  var openTasks: () -> Void = {}
  var openFolders: () -> Void = {}
  var addProduct: () -> Void = {}
  var setUpStore: () -> Void = {}
}

struct HomeView: View {
  @EnvironmentObject private var auth: AuthStore
  let actions: HomeActions
  /// Bumped by RootView after an action (a new product) to reload.
  var refreshKey = 0

  @State private var data: HomeData?
  /// #2909 — open albums JYT asked about; loaded beside the rest, never blocks Home.
  @State private var albums: [AlbumReviewSummary] = []
  @State private var path = NavigationPath()

  private var individual: Bool { auth.partnerMe?.isIndividualPersona == true }

  var body: some View {
    NavigationStack(path: $path) {
      List {
        if let data {
          content(data)
        } else {
          HStack { Spacer(); ProgressView(); Spacer() }
            .listRowBackground(Color.clear)
        }
      }
      .listStyle(.insetGrouped)
      .navigationTitle(data?.greeting ?? "Home")
      .refreshable { await load() }
      .task(id: refreshKey) { await load() }
      .navigationDestination(for: HomeRoute.self) { route in
        switch route {
        case .products: ProductsView(onAddProduct: actions.addProduct, onSetUpStore: actions.setUpStore)
        case .inventory: InventoryOrdersView(embedded: true)
        case .albumReview(let id): AlbumReviewView(linkId: id)
        }
      }
    }
  }

  @ViewBuilder
  private func content(_ d: HomeData) -> some View {
    let steps = HomeRules.startSteps(
      workspaceType: individual ? "individual" : auth.partnerMe?.workspace_type,
      isVerified: d.isVerified,
      hasStore: d.store != nil,
      productCount: d.productCount ?? 0)

    // Photos JYT asked about come first: they are waiting on this partner.
    AlbumReviewsSection(reviews: albums) { path.append(HomeRoute.albumReview($0)) }

    if d.checklistKnown && HomeRules.showChecklist(steps)
        && !HomeRules.checklistDismissed(partnerID: auth.partnerMe?.partner_id) {
      Section {
        ForEach(steps) { step in
          Button { tap(step) } label: { StepRow(step: step) }
            .buttonStyle(.plain)
            .disabled(step.done || !(step.key == .store || step.key == .firstProduct))
        }
      } header: {
        HStack {
          Text("Getting started")
          Spacer()
          Text("\(steps.filter(\.done).count)/\(steps.count)")
            .monospacedDigit()
        }
      } footer: {
        if steps.contains(where: { $0.key == .verify && !$0.done }) {
          Text("JYT checks your details before you are verified. Nothing to do there.")
        }
      }
    }

    Section {
      HStack(spacing: 10) {
        if individual {
          CountTile(count: d.taskCount, label: "Tasks", action: actions.openTasks)
          CountTile(count: d.folderCount, label: "Folders", action: actions.openFolders)
        } else {
          CountTile(count: d.designOrderCount, label: "Design orders", action: actions.openOrders)
          // Buttons, not NavigationLinks: a link in a List row grows a
          // disclosure chevron beside the tile.
          CountTile(count: d.inventoryOrderCount, label: "Inventory orders") { path.append(HomeRoute.inventory) }
          CountTile(count: d.productCount, label: "Products") { path.append(HomeRoute.products) }
        }
      }
      .listRowInsets(EdgeInsets())
      .listRowBackground(Color.clear)
    }

    if !individual {
      Section {
        if !d.storeKnown && d.store == nil {
          Text("Couldn't load your store. Pull down to try again.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        } else if d.store == nil {
          Button(action: actions.setUpStore) {
            Label("Set up your store to start selling", systemImage: "storefront")
          }
        } else if d.products.isEmpty {
          Button(action: actions.addProduct) {
            Label("Add your first product", systemImage: "plus.square.on.square")
          }
        } else {
          ForEach(d.products.prefix(3)) { product in
            ProductRow(product: product, currencyCode: d.store?.defaultCurrency)
          }
        }
      } header: {
        HStack {
          Text("Your products")
          Spacer()
          if !d.products.isEmpty {
            Button("See all") { path.append(HomeRoute.products) }
              .font(.footnote.weight(.semibold))
              .textCase(nil)
          }
        }
      }
    }
  }

  private func tap(_ step: StartStep) {
    switch step.key {
    case .store: actions.setUpStore()
    case .firstProduct: actions.addProduct()
    default: break
    }
  }

  @MainActor
  private func load() async {
    async let open = try? PartnerAPI.shared.albumReviews().album_reviews?.filter(\.isOpen)
    let fresh = await HomeData.load(individual: individual, partnerName: auth.partnerMe?.displayName)
    let openAlbums = await open
    // A load cut short (tab switch, the terms screen covering Home) answers
    // every call with an error. Writing that would show "not done" steps.
    guard !Task.isCancelled else { return }
    let next = fresh.keepingKnown(from: data)
    data = next
    if let openAlbums { albums = openAlbums }
    // Once every step is done the card is gone for good on this device,
    // even if a later load can't confirm it.
    if next.checklistKnown {
      let steps = HomeRules.startSteps(
        workspaceType: individual ? "individual" : auth.partnerMe?.workspace_type,
        isVerified: next.isVerified,
        hasStore: next.store != nil,
        productCount: next.productCount ?? 0)
      if !HomeRules.showChecklist(steps) {
        HomeRules.dismissChecklist(partnerID: auth.partnerMe?.partner_id)
      }
    }
  }
}

enum HomeRoute: Hashable { case products, inventory, albumReview(String) }

private struct StepRow: View {
  let step: StartStep

  var body: some View {
    HStack(spacing: 12) {
      Image(systemName: step.done ? "checkmark.circle.fill" : "circle")
        .font(.title3)
        .foregroundStyle(step.done ? Color.green : Color.secondary)
      Text(step.title)
        .foregroundStyle(step.done ? .secondary : .primary)
      Spacer()
      if !step.done && (step.key == .store || step.key == .firstProduct) {
        Image(systemName: "chevron.right")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(.tertiary)
      }
    }
    .contentShape(Rectangle())
  }
}

private struct CountTile: View {
  let count: Int?
  let label: String
  let action: () -> Void

  var body: some View {
    Button(action: action) { CountTileLabel(count: count, label: label) }
      .buttonStyle(.plain)
  }
}

private struct CountTileLabel: View {
  let count: Int?
  let label: String

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(count.map(String.init) ?? "–")
        .font(.title2.weight(.semibold))
        .monospacedDigit()
      Text(label)
        .font(.footnote)
        .foregroundStyle(.secondary)
        .lineLimit(2, reservesSpace: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(12)
    .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
    .contentShape(Rectangle())
  }
}

/// One product: picture, name, price in the store's currency, and status.
struct ProductRow: View {
  let product: StoreProduct
  let currencyCode: String?

  var body: some View {
    HStack(spacing: 12) {
      DesignThumb(name: product.title, thumbnail: product.thumbnail, size: 48)
      VStack(alignment: .leading, spacing: 2) {
        Text(product.title ?? "Untitled")
          .font(.body.weight(.medium))
          .lineLimit(1)
        if !subtitle.isEmpty {
          Text(subtitle).font(.footnote).foregroundStyle(.secondary)
        }
      }
      Spacer(minLength: 8)
      PartnerBadge(label: product.statusLabel, tone: tone)
    }
    .padding(.vertical, 2)
  }

  private var subtitle: String {
    var parts: [String] = []
    if let p = product.fromPrice(currencyCode: currencyCode) {
      let money = formatMoney(p.amount, currencyCode: p.currency_code)
      parts.append((product.variants?.count ?? 0) > 1 ? "from \(money)" : money)
    }
    if !product.variantLine.isEmpty { parts.append(product.variantLine) }
    return parts.joined(separator: " · ")
  }

  private var tone: PartnerBadgeTone {
    switch product.status {
    case "published": return .done
    case "proposed": return .action
    case "rejected": return .muted
    default: return .active
    }
  }
}
