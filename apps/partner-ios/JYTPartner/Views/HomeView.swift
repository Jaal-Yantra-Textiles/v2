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
  /// #3041 — what this partner has to do; nil until it has loaded once.
  @State private var asks: PartnerAsksResponse?
  @Environment(\.openURL) private var openURL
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
      // Scrolling Home puts the ask bar's keyboard away.
      .scrollDismissesKeyboard(.immediately)
      // One heading, then the Assistant as a search bar, then the rest
      // (same as partner web's Home, 2026-12-19).
      .navigationTitle("Dashboard")
      .refreshable { await load() }
      .task(id: refreshKey) { await load() }
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) {
          NotificationsBell(refreshKey: refreshKey) { path.append(HomeRoute.notifications) }
        }
      }
      .navigationDestination(for: HomeRoute.self) { route in
        switch route {
        case .products: ProductsView(onAddProduct: actions.addProduct, onSetUpStore: actions.setUpStore)
        case .inventory: InventoryOrdersView(embedded: true)
        case .albumReview(let id): AlbumReviewView(linkId: id)
        case .assistant(let ask): AssistantView(initialPrompt: ask)
        case .asks: AsksListView(open: openTarget)
        case .notifications: NotificationsView(open: openTarget)
        case .target(let target): AppTargetView(target: target)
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

    Section {
      VStack(alignment: .leading, spacing: 10) {
        Text(d.greeting.map { "Welcome, \($0)" } ?? "Welcome")
          .font(.subheadline)
          .foregroundStyle(.secondary)
        AskBar { path.append(HomeRoute.assistant($0)) }
      }
      // Breathing room under the large title and in from the screen edges,
      // lined up with the cards below (the welcome line was clipped).
      .padding(.top, 6)
      .listRowInsets(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 16))
      .listRowBackground(Color.clear)
    }

    // #3041 — what this partner has to do, first. A tap opens the thing itself.
    AsksSection(result: asks, open: openTarget) { path.append(HomeRoute.asks) }

    // Photos JYT asked about come first: they are waiting on this partner.
    AlbumReviewsSection(reviews: albums) { path.append(HomeRoute.albumReview($0)) }

    if d.checklistKnown && HomeRules.showChecklist(steps)
        && !HomeRules.checklistDismissed(partnerID: auth.partnerMe?.partner_id) {
      Section {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 10) {
            ForEach(Array(steps.enumerated()), id: \.element.id) { i, step in
              let tappable = !step.done && (step.key == .store || step.key == .firstProduct)
              Button { tap(step) } label: { StepCard(number: i + 1, step: step, tappable: tappable) }
                .buttonStyle(.plain)
                .disabled(!tappable)
            }
          }
          .padding(.horizontal, 16)
        }
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
      } header: {
        HStack {
          Text("Getting started")
          Spacer()
          Text("\(steps.filter(\.done).count)/\(steps.count)")
            .monospacedDigit()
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

  /// The app's own screen when it has one, else that page of partner web.
  private func openTarget(_ target: AppTarget) {
    if case .web(let webPath) = target {
      if let url = AskRouting.webURL(webPath) { openURL(url) }
    } else {
      path.append(HomeRoute.target(target))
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
    async let waiting = try? PartnerAPI.shared.asks()
    let fresh = await HomeData.load(individual: individual, partnerName: auth.partnerMe?.displayName)
    let openAlbums = await open
    // A load cut short (tab switch, the terms screen covering Home) answers
    // every call with an error. Writing that would show "not done" steps.
    guard !Task.isCancelled else { return }
    let next = fresh.keepingKnown(from: data)
    data = next
    if let openAlbums { albums = openAlbums }
    // A failed load keeps the last good list.
    if let newAsks = await waiting { asks = newAsks }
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

enum HomeRoute: Hashable {
  case products, inventory, albumReview(String), assistant(String)
  /// #3041
  case asks, notifications, target(AppTarget)
}

/// Getting started, one card per step (partner web's step cards, phone-sized).
private struct StepCard: View {
  let number: Int
  let step: StartStep
  let tappable: Bool

  private var icon: String {
    switch step.key {
    case .account: return "person.crop.circle"
    case .store: return "storefront"
    case .verify: return "checkmark.shield"
    case .firstProduct: return "plus.square.on.square"
    }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ZStack {
        Color(.tertiarySystemFill)
        Image(systemName: icon)
          .font(.title2)
          .foregroundStyle(step.done ? Color.green : Color.secondary)
      }
      .frame(height: 64)
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("Step \(number)").font(.caption).foregroundStyle(.secondary)
          Spacer()
          if step.done {
            Text("Done")
              .font(.caption2.weight(.semibold))
              .padding(.horizontal, 6).padding(.vertical, 2)
              .background(Color.green.opacity(0.15), in: Capsule())
              .foregroundStyle(.green)
          }
        }
        Text(step.title).font(.subheadline.weight(.semibold)).lineLimit(2)
        Text(step.done ? "All set."
             : step.key == .verify ? "JYT checks your details. Nothing to do here."
             : tappable ? "Tap to start." : "")
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(2)
      }
      .padding(12)
    }
    .frame(width: 180, alignment: .leading)
    .background(Color(.secondarySystemGroupedBackground))
    .clipShape(RoundedRectangle(cornerRadius: 12))
    .contentShape(Rectangle())
  }
}

/// Home's search bar: it is the Assistant. Return (or the arrow) asks.
private struct AskBar: View {
  let onAsk: (String) -> Void
  @State private var text = ""
  /// The bar lets go of the keyboard when it asks and when Home goes away,
  /// so coming back to Home never finds it still focused.
  @FocusState private var focused: Bool

  private func submit() {
    let q = text.trimmingCharacters(in: .whitespacesAndNewlines)
    text = ""
    focused = false
    onAsk(q)
  }

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: "sparkles").foregroundStyle(.secondary)
      TextField("Ask anything: an order, a payment, a design…", text: $text)
        .focused($focused)
        .submitLabel(.search)
        .onSubmit(submit)
      Button(action: submit) {
        Image(systemName: "arrow.up.circle.fill").font(.title2)
      }
      .accessibilityLabel("Ask the assistant")
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 10)
    .background(Color(.secondarySystemGroupedBackground))
    .clipShape(RoundedRectangle(cornerRadius: 12))
    .onDisappear { focused = false }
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
