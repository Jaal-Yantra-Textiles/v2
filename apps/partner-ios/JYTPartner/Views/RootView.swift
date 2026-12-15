import SwiftUI

/// Auth gate: restores the session on cold start, then swaps between the
/// login screen and the tabbed partner area. A push tap that named a run
/// (PushManager.pendingRunID) is honored once the area is up — deep links
/// while signed out fall back to sign-in (the run id is stale by then).
struct RootView: View {
  @EnvironmentObject private var auth: AuthStore
  @EnvironmentObject private var push: PushManager
  @Environment(\.scenePhase) private var scenePhase
  @StateObject private var termsGate = TermsGate()

  var body: some View {
    content
      .onChange(of: scenePhase) { phase in
        // Back in the foreground: refresh a token older than 6 h so a
        // partner who opens the app daily never meets an expired one.
        if phase == .active { auth.refreshIfStale() }
      }
  }

  @ViewBuilder
  private var content: some View {
    switch auth.state {
    case .restoring:
      ProgressView()
        .controlSize(.large)
    case .restoreFailed:
      RestoreFailedView(
        onRetry: { auth.retryRestore() },
        onSignOut: { auth.logout() })
    case .signedOut:
      LoginView()
    case .signedIn:
      PartnerTabs()
      .onAppear {
        push.enableAfterSignIn()
        // Partners who joined under older seller terms are asked to accept
        // the current ones, then partners who make for JYT the supply terms
        // (#2732), one screen at a time. A failed check never blocks.
        termsGate.check()
      }
      .onDisappear { termsGate.reset() }
      .fullScreenCover(isPresented: Binding(
        get: { termsGate.pending != nil },
        set: { if !$0 { termsGate.pending = nil } }
      )) {
        if let pending = termsGate.pending {
          // Seller terms first, then the supply terms; `.id` gives the
          // supply screen a fresh (unticked) state after the seller accept.
          TermsAcceptanceView(doc: pending.doc, terms: pending.status) {
            termsGate.accepted()
          }
          .id(pending.doc)
        }
      }
      .sheet(isPresented: Binding(
        get: { push.pendingRunID != nil },
        set: { if !$0 { push.pendingRunID = nil } }
      )) {
        if let runID = push.pendingRunID {
          NavigationStack {
            RunDetailView(runID: runID)
              .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                  Button("Close") { push.pendingRunID = nil }
                }
              }
          }
        }
      }
    }
  }
}

/// The session could not be restored because the server did not answer (or
/// errored) — NOT because the token was refused. The sign-in is kept, so
/// Retry re-runs the restore instead of sending the partner to log in.
private struct RestoreFailedView: View {
  let onRetry: () -> Void
  let onSignOut: () -> Void

  var body: some View {
    VStack(spacing: 14) {
      Image(systemName: "wifi.exclamationmark")
        .font(.system(size: 40))
        .foregroundStyle(.secondary)
      Text("Couldn't restore your session")
        .font(.headline)
      Text("Your sign-in is kept. Check your connection and try again.")
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
        .padding(.horizontal, 40)
      Button("Retry", action: onRetry)
        .buttonStyle(.borderedProminent)
      Button("Sign out", role: .destructive, action: onSignOut)
        .font(.footnote)
        .padding(.top, 8)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

/// #2717 — Home first, and a (+) in the middle of the bar for the things a
/// partner starts: the Android app's bar, in iOS's own tab bar. The persona
/// picks the rest, the same field partner-ui's buildCoreRoutes routes on: an
/// "individual" (model, freelancer…) keeps tasks and folders.
private enum PartnerTab: Hashable { case home, orders, new, designs, tasks, folders, profile }

private struct PartnerTabs: View {
  @EnvironmentObject private var auth: AuthStore
  @State private var selection: PartnerTab = .home
  @State private var showActions = false
  @State private var showAddProduct = false
  @State private var showStoreSetup = false
  @State private var homeRefresh = 0

  private var individual: Bool { auth.partnerMe?.isIndividualPersona == true }

  var body: some View {
    // The (+) is caught BEFORE the selection changes. Letting the empty tab
    // become selected and snapping back left Home's next pushed screen
    // drawn under the title bar (seen in the App Store captures).
    TabView(selection: Binding(
      get: { selection },
      set: { tab in
        if tab == .new { showActions = true } else { selection = tab }
      }
    )) {
      HomeView(actions: HomeActions(
        openOrders: { selection = .orders },
        openTasks: { selection = .tasks },
        openFolders: { selection = .folders },
        addProduct: { showAddProduct = true },
        setUpStore: { showStoreSetup = true }
      ), refreshKey: homeRefresh)
        .tabItem { Label("Home", systemImage: "house") }
        .tag(PartnerTab.home)

      if individual {
        TasksView()
          .tabItem { Label("Tasks", systemImage: "checklist") }
          .tag(PartnerTab.tasks)
      } else {
        DesignOrdersView()
          .tabItem { Label("Orders", systemImage: "tshirt") }
          .tag(PartnerTab.orders)
      }

      // Not a screen: picking it opens the action sheet and snaps back.
      Color.clear
        .tabItem { Label("New", systemImage: "plus.circle.fill") }
        .tag(PartnerTab.new)

      if individual {
        SharedFoldersView()
          .tabItem { Label("Folders", systemImage: "folder") }
          .tag(PartnerTab.folders)
      } else {
        DesignsView()
          .tabItem { Label("Designs", systemImage: "paintpalette") }
          .tag(PartnerTab.designs)
      }

      ProfileView()
        .tabItem { Label("Profile", systemImage: "person") }
        .tag(PartnerTab.profile)
    }
    .sheet(isPresented: $showActions) {
      NewActionsSheet(individual: individual) { action in
        showActions = false
        // Let the sheet finish closing before the next one opens.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { perform(action) }
      }
      .presentationDetents([.medium])
      .presentationDragIndicator(.visible)
    }
    .sheet(isPresented: $showAddProduct) {
      AddProductView { _ in homeRefresh += 1 }
    }
    .sheet(isPresented: $showStoreSetup) {
      StoreSetupSheet()
        .presentationDetents([.medium])
    }
  }

  private func perform(_ action: NewAction) {
    switch action {
    case .addProduct: showAddProduct = true
    case .setUpStore: showStoreSetup = true
    case .orders: selection = .orders
    case .tasks: selection = .tasks
    case .folders: selection = .folders
    }
  }
}

enum NewAction { case addProduct, setUpStore, orders, tasks, folders }

/// What the (+) offers. A seller with no store is pointed at the store first.
private struct NewActionsSheet: View {
  let individual: Bool
  let onPick: (NewAction) -> Void
  @State private var hasStore: Bool?

  var body: some View {
    NavigationStack {
      List {
        if individual {
          row("Upload to a folder", "Photos and files for your work", "folder.badge.plus", .folders)
          row("Your tasks", "What you have been asked to do", "checklist", .tasks)
        } else {
          if hasStore == false {
            row("Set up your store", "Needed before you can add products", "storefront", .setUpStore)
          } else {
            row("Add a product", "Name, price and photos. Goes live in your store", "plus.square.on.square", .addProduct)
          }
          row("Design orders", "Orders to make, and their status", "tshirt", .orders)
        }
      }
      .listStyle(.insetGrouped)
      .navigationTitle("What do you want to do?")
      .navigationBarTitleDisplayMode(.inline)
    }
    .task {
      // Reloaded each time the sheet opens: a store made a minute ago counts.
      // Unknown (offline) still offers Add a product; its form says why not.
      guard !individual else { return }
      hasStore = (try? await PartnerAPI.shared.partnerStores()).map { !$0.isEmpty }
    }
  }

  private func row(_ title: String, _ subtitle: String, _ icon: String, _ action: NewAction) -> some View {
    Button { onPick(action) } label: {
      HStack(spacing: 14) {
        Image(systemName: icon)
          .font(.title3)
          .frame(width: 32)
          .foregroundStyle(Color.accentColor)
        VStack(alignment: .leading, spacing: 2) {
          Text(title).foregroundStyle(.primary)
          Text(subtitle).font(.footnote).foregroundStyle(.secondary)
        }
      }
      .padding(.vertical, 4)
    }
  }
}

/// Store setup isn't in the iOS app yet (#2717 slice 3): send the partner to
/// the web portal, which does it in one form.
private struct StoreSetupSheet: View {
  var body: some View {
    VStack(spacing: 14) {
      Image(systemName: "storefront")
        .font(.system(size: 40))
        .foregroundStyle(Color.accentColor)
      Text("Set up your store").font(.title3.weight(.semibold))
      Text("Your store holds your products, prices and stock. Set it up on the partner portal; it takes a couple of minutes, and it shows here straight after.")
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
      Link("Open the partner portal", destination: URL(string: "https://partner.jaalyantra.com")!)
        .buttonStyle(.borderedProminent)
    }
    .padding(28)
  }
}
