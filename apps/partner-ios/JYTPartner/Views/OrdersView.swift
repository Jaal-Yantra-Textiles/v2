import SwiftUI

/// The Orders tab (#2948, founder 2026-12-20): ONE list of everything —
/// sales, design orders, inventory orders, drop-ship orders for other
/// sellers, incoming deliveries and designs not ordered yet — with a Type
/// filter on top; and Quotes & requests one switch away. A design is an order, so
/// there is no Designs segment: designs are rows of the list.
enum OrdersSegment: String, CaseIterable, Identifiable {
  case orders, requests
  var id: String { rawValue }
  var title: String {
    switch self {
    case .orders: return "Orders"
    // Web's Orders › Quotes & requests: the quotes I sent (#1389) and the
    // buying requests (#2856), one switch apart inside the segment.
    case .requests: return "Quotes & requests"
    }
  }
}

struct OrdersHubView: View {
  @Binding var segment: OrdersSegment
  /// The kind filter, owned by the tab bar so Home's tiles can preset it.
  @Binding var kind: OrderKind?
  /// #2942 — what this partner does. Nil while loading or after a failed
  /// read: everything shows.
  @State private var signals: PartnerRoleSignals?
  @AppStorage(PartnerRole.showAllKey) private var showAll = false

  /// Orders always; Quotes & requests by role. The one the partner is on always stays.
  private var segments: [OrdersSegment] {
    OrdersSegment.allCases.filter { seg in
      if showAll || seg == segment { return true }
      switch seg {
      case .orders: return true
      case .requests:
        return PartnerRole.ordersTabFits(.quotes, signals)
          || PartnerRole.ordersTabFits(.buyingRequests, signals)
      }
    }
  }

  var body: some View {
    NavigationStack {
      Group {
        switch segment {
        case .orders: AllOrdersView(kind: $kind, signals: signals)
        case .requests: QuotesAndRequestsView(signals: signals)
        }
      }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        // The switch IS the title: Orders or Quotes & requests.
        ToolbarItem(placement: .principal) {
          if segments.count > 1 {
            Picker("Show", selection: $segment) {
              ForEach(segments) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)
            .frame(maxWidth: 320)
          } else {
            Text(segment.title).font(.headline)
          }
        }
      }
    }
    .task {
      if signals == nil { signals = try? await PartnerAPI.shared.roleSignals() }
    }
  }
}

/// Order status filter: Medusa's order status, which every kind carries.
enum OrderStatusFilter: String, CaseIterable, Identifiable {
  case any, draft, pending, completed, canceled
  var id: String { rawValue }
  var label: String {
    switch self {
    case .any: return "Any status"
    case .draft: return "Drafts"
    case .pending: return "Open"
    case .completed: return "Completed"
    case .canceled: return "Cancelled"
    }
  }
}

/// Every order this partner has, newest first: `kind=all` unless a filter
/// narrows it. Each row says what kind it is, who it is for, the money, and
/// where it stands; tapping opens that kind's own screen.
struct AllOrdersView: View {
  @Binding var kind: OrderKind?
  /// #2942 — which kind chips fit this partner; nil shows every kind.
  var signals: PartnerRoleSignals? = nil
  @AppStorage(PartnerRole.showAllKey) private var showAll = false
  @State private var orders: [PartnerOrder] = []
  @State private var count = 0
  @State private var status: OrderStatusFilter = .any
  @State private var search = ""
  @State private var loading = false
  @State private var errorText: String?
  @State private var nextPageOffset: Int?

  private let pageSize = 20
  private var filtered: Bool { kind != nil || status != .any }

  var body: some View {
    JYTList {
      Section {
        filterBar
          .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
          .listRowBackground(Color.clear)
      }

      if let errorText, orders.isEmpty {
        VStack(spacing: 10) {
          Image(systemName: "exclamationmark.triangle")
            .font(.largeTitle)
            .foregroundStyle(.red)
          Text("Couldn't load orders").font(.headline)
          Text(errorText)
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
          Button("Retry") { Task { await load(reset: true) } }
            .buttonStyle(.bordered)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
      } else if orders.isEmpty && !loading {
        VStack(spacing: 10) {
          Image(systemName: "tray")
            .font(.largeTitle)
            .foregroundStyle(.tertiary)
          Text(filtered || !search.isEmpty ? "No matching orders" : "No orders yet").font(.headline)
          Text(filtered ? "Try another filter." : "Sales, designs, inventory, drop-ship and incoming deliveries all show up here.")
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
          if filtered {
            Button("Show all orders") { clearFilters() }
              .buttonStyle(.bordered)
          }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
      } else {
        Section {
          ForEach(orders) { order in
            NavigationLink(value: OrderRoute(order: order)) {
              OrderRow(order: order)
            }
          }
          if nextPageOffset != nil {
            HStack { Spacer(); ProgressView(); Spacer() }
              .listRowSeparator(.hidden)
              .task { await load(reset: false) }
          }
        } header: {
          Text(verbatim: "\(count) order\(count == 1 ? "" : "s")")
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Orders")
    .searchable(text: $search, prompt: "Search orders…")
    .onSubmit(of: .search) { Task { await load(reset: true) } }
    .onChange(of: search) { newValue in
      if newValue.isEmpty { Task { await load(reset: true) } }
    }
    .onChange(of: kind) { _ in Task { await load(reset: true) } }
    .onChange(of: status) { _ in Task { await load(reset: true) } }
    .refreshable { await load(reset: true) }
    .navigationDestination(for: OrderRoute.self) { route in
      destination(route.order)
    }
    .overlay {
      if loading && orders.isEmpty { ProgressView().controlSize(.large) }
    }
    .task { await load(reset: true) }
    .onReceive(NotificationCenter.default.publisher(for: .salesOrderDidChange)) { _ in
      Task { await load(reset: true) }
    }
    .onReceive(NotificationCenter.default.publisher(for: .runDidMutate)) { _ in
      Task { await load(reset: true) }
    }
  }

  /// Kind chips (All first) and a status menu.
  private var filterBar: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        chip("All", icon: "tray.full", on: kind == nil) { kind = nil }
        ForEach(PartnerRole.visibleOrderKinds(signals, showAll: showAll, current: kind)) { k in
          chip(k.filterLabel, icon: k.icon, on: kind == k) { kind = (kind == k ? nil : k) }
        }
        Menu {
          Picker("Status", selection: $status) {
            ForEach(OrderStatusFilter.allCases) { Text($0.label).tag($0) }
          }
        } label: {
          chipLabel(status.label, icon: "line.3.horizontal.decrease.circle", on: status != .any)
        }
        // #2942 — reveals the kinds, segments and create choices the
        // partner's role hides; remembered on the device.
        if showAll || PartnerRole.canReveal(signals) {
          Toggle(isOn: $showAll) {
            Text("Show all").font(.subheadline)
          }
          .toggleStyle(.switch)
          .controlSize(.mini)
          .fixedSize()
          .padding(.leading, 4)
        }
      }
      .padding(.horizontal, 2)
    }
  }

  private func chip(_ title: String, icon: String, on: Bool, action: @escaping () -> Void) -> some View {
    Button(action: action) { chipLabel(title, icon: icon, on: on) }
      .buttonStyle(.plain)
  }

  private func chipLabel(_ title: String, icon: String, on: Bool) -> some View {
    Label(title, systemImage: icon)
      .font(.subheadline.weight(on ? .semibold : .regular))
      .padding(.horizontal, 12)
      .padding(.vertical, 7)
      .background(on ? Color.accentColor.opacity(0.15) : JYTColor.card, in: Capsule())
      .foregroundStyle(on ? Color.accentColor : Color.primary)
  }

  private func clearFilters() {
    kind = nil
    status = .any
  }

  @ViewBuilder
  private func destination(_ order: PartnerOrder) -> some View {
    switch OrderKind.of(order) {
    case .retail:
      if order.status == "draft" {
        DraftOrderDetailView(draftID: order.id)
      } else {
        SalesOrderDetailView(orderID: order.id, listRow: order)
      }
    case .design:
      if order.order_kind == "design_draft" {
        // A design not ordered yet opens the design itself.
        DesignDetailView(designID: order.id)
      } else {
        OrderDetailView(orderID: order.id, listRow: order)
      }
    case .inventory:
      if let invID = order.inventory_orders?.first?.id {
        InventoryOrderDetailView(orderID: invID)
      } else {
        OrderDetailView(orderID: order.id, listRow: order)
      }
    case .incoming:
      IncomingDeliveryDetailView(deliveryID: order.id)
    case .shipForSellers:
      // No drop-ship screen in the app yet: hand over to partner web.
      PortalHandoffView(order: order)
    }
  }

  @MainActor
  private func load(reset: Bool) async {
    if reset {
      loading = orders.isEmpty ? true : loading
      errorText = nil
    } else {
      loading = true
    }
    let offset = reset ? 0 : orders.count
    do {
      let page = try await PartnerAPI.shared.orders(
        kind: kind?.rawValue ?? "all",
        limit: pageSize,
        offset: offset,
        query: search.isEmpty ? nil : search,
        status: status == .any ? nil : status.rawValue,
        extras: true)
      guard !Task.isCancelled else { return }
      withAnimation {
        if reset { orders = page.orders } else { orders.append(contentsOf: page.orders) }
        count = page.count
        let next = page.offset + page.limit
        nextPageOffset = next < page.count ? next : nil
        loading = false
      }
    } catch {
      guard !Task.isCancelled else { return }
      withAnimation {
        loading = false
        nextPageOffset = nil
        errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load orders."
      }
    }
  }
}

extension Notification.Name {
  /// A sales order (or draft) was created, paid or shipped from the app.
  static let salesOrderDidChange = Notification.Name("salesOrderDidChange")
}

/// A drop-ship order for another seller (#2948): the app has no screen for
/// it yet, so it says what it is and opens it on partner web.
struct PortalHandoffView: View {
  let order: PartnerOrder

  var body: some View {
    JYTList {
      Section {
        LabeledContent("Order", value: order.title ?? "Ship for a seller")
        if let work = order.workStatus {
          LabeledContent("Status") { WorkStatusBadge(status: work) }
        }
      }
      Section {
        Link(destination: PartnerPortal.url(order.link ?? "/orders/ship-for-sellers")) {
          Label("Open on partner.jaalyantra.com", systemImage: "safari")
        }
      } footer: {
        Text("Packing and the shipping label for other sellers' orders are on the web for now.")
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Ship for seller")
    .navigationBarTitleDisplayMode(.inline)
  }
}

/// Its own route type so it never collides with the destinations the
/// design and inventory screens register.
struct OrderRoute: Hashable {
  let order: PartnerOrder
}

/// One row of the Orders list, any kind: number, who or what it is for, the
/// total; then the kind and where it stands.
struct OrderRow: View {
  let order: PartnerOrder

  private var kind: OrderKind { OrderKind.of(order) }

  var body: some View {
    HStack(alignment: .top, spacing: 12) {
      if kind == .design, let design = order.designs?.first {
        DesignThumb(name: design.name, thumbnail: design.thumbnail, size: 44)
      } else {
        Image(systemName: kind.icon)
          .font(.title3)
          .foregroundStyle(.secondary)
          .frame(width: 44, height: 44)
          .background(JYTColor.fill, in: RoundedRectangle(cornerRadius: 8))
      }
      VStack(alignment: .leading, spacing: 5) {
        HStack(alignment: .firstTextBaseline) {
          if let number = order.display_id {
            Text(verbatim: "#\(number)")
              .font(.body.weight(.semibold))
              .monospacedDigit()
          }
          Text(title)
            .font(order.display_id == nil ? .body.weight(.semibold) : .body)
            .lineLimit(1)
          Spacer(minLength: 8)
          if order.total != nil {
            VStack(alignment: .trailing, spacing: 1) {
              Text(order.moneyLine.rowValue)
                .font(.body.weight(.semibold))
                .monospacedDigit()
              // A price needs no label; pay that is not the price does.
              if order.moneyLine.label != "Total" {
                Text(order.moneyLine.label).font(.caption2).foregroundStyle(.secondary)
              }
            }
            // The name gives way, never the money.
            .fixedSize()
          }
        }
        HStack(spacing: 6) {
          PartnerBadge(label: kind.label, tone: .muted)
          statusBadges
          Spacer(minLength: 4)
          Text(subline)
            .font(.caption)
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
      }
    }
    .padding(.vertical, 3)
  }

  @ViewBuilder
  private var statusBadges: some View {
    if order.status == "canceled" {
      PartnerBadge(label: "Cancelled", tone: .muted)
    } else if order.status == "draft" {
      PartnerBadge(label: "Draft", tone: .action)
    } else if kind == .retail {
      let pay = SalesOrderStatus.payment(order.payment_status)
      let ship = SalesOrderStatus.fulfillment(order.fulfillment_status)
      PartnerBadge(label: pay.0, tone: pay.1)
      PartnerBadge(label: ship.0, tone: ship.1)
    } else if let work = order.workStatus {
      WorkStatusBadge(status: work)
    }
  }

  private var title: String {
    // The rows that are not orders say what they are themselves (#2948).
    if order.display_id == nil, let own = order.title, !own.isEmpty { return own }
    switch kind {
    case .retail:
      return order.customer?.company_name.flatMap { $0.isEmpty ? nil : $0 }
        ?? order.customer?.displayName
        ?? order.shipping_address?.name
        ?? order.email
        ?? "Customer"
    case .design:
      let names = order.designs ?? []
      guard let first = names.first?.name else { return "Design order" }
      return names.count > 1 ? "\(first) +\(names.count - 1)" : first
    case .inventory:
      return "Inventory order"
    case .shipForSellers:
      return "Ship for a seller"
    case .incoming:
      return "Incoming delivery"
    }
  }

  private var subline: String {
    [kind == .retail ? order.shipping_address?.city : nil, Self.date.string(from: order.created_at)]
      .compactMap { $0 }
      .joined(separator: " · ")
  }

  static let date: DateFormatter = {
    let f = DateFormatter()
    f.dateFormat = "d MMM"
    return f
  }()
}

/// One sales order: who, where, what, the money, and what to do next
/// (payment link, mark paid, ship).
struct SalesOrderDetailView: View {
  let orderID: String
  let listRow: PartnerOrder

  @State private var order: PartnerOrder?
  @State private var errorText: String?

  private var shown: PartnerOrder { order ?? listRow }
  private var currency: String { shown.currency_code ?? listRow.currency_code ?? "INR" }

  var body: some View {
    JYTList {
      Section {
        HStack(spacing: 6) {
          let pay = SalesOrderStatus.payment(shown.payment_status)
          let ship = SalesOrderStatus.fulfillment(shown.fulfillment_status)
          if shown.status == "canceled" {
            PartnerBadge(label: "Cancelled", tone: .muted)
          } else {
            PartnerBadge(label: pay.0, tone: pay.1)
            PartnerBadge(label: ship.0, tone: ship.1)
          }
          Spacer()
          Text(SalesOrderDetailView.date.string(from: shown.created_at))
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
      }

      // What to do next comes first: take payment, then ship.
      if let order, order.status != "canceled", order.status != "draft" {
        SalesOrderActions(order: order) { await load() }
      }

      Section("Customer") {
        if let company = shown.customer?.company_name, !company.isEmpty {
          LabeledContent("Business", value: company)
        }
        if let name = shown.customer?.displayName ?? shown.shipping_address?.name {
          LabeledContent("Name", value: name)
        }
        if let email = shown.customer?.email ?? shown.email {
          LabeledContent("Email", value: email)
        }
        if let phone = shown.customer?.phone ?? shown.shipping_address?.phone, !phone.isEmpty {
          LabeledContent("Phone", value: phone)
        }
      }

      if let address = shown.shipping_address, !address.lines.isEmpty {
        Section("Ship to") {
          VStack(alignment: .leading, spacing: 2) {
            if let name = address.name { Text(name).font(.body.weight(.medium)) }
            ForEach(address.lines, id: \.self) { Text($0).font(.subheadline) }
          }
          .textSelection(.enabled)
        }
      }

      Section("Items") {
        if let items = order?.items {
          ForEach(items) { item in
            HStack(spacing: 12) {
              DesignThumb(name: item.title, thumbnail: item.thumbnail, size: 44)
              VStack(alignment: .leading, spacing: 2) {
                Text(item.title ?? "Item").lineLimit(2)
                if let sub = item.subtitle, !sub.isEmpty {
                  Text(sub).font(.caption).foregroundStyle(.secondary)
                }
                Text("Qty \(item.quantity)").font(.caption).foregroundStyle(.secondary)
              }
              Spacer()
              Text(formatMoney(item.total, currencyCode: currency))
                .font(.subheadline)
                .monospacedDigit()
            }
          }
        } else if errorText == nil {
          HStack { Spacer(); ProgressView(); Spacer() }
        }
      }

      Section("Payment") {
        if let v = order?.subtotal { money("Items", v) }
        if let v = order?.shipping_total, v > 0 { money("Shipping", v) }
        if let v = order?.discount_total, v > 0 { money("Discount", -v) }
        if let v = order?.tax_total, v > 0 { money("Tax", v) }
        HStack {
          Text("Total").font(.body.weight(.semibold))
          Spacer()
          Text(formatMoney(shown.total ?? 0, currencyCode: currency))
            .font(.body.weight(.semibold))
            .monospacedDigit()
        }
      }

      if let errorText {
        Section {
          Text(errorText).font(.footnote).foregroundStyle(.red)
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle(Text(verbatim: "Order #\(listRow.display_id ?? 0)"))
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load() }
    .task { await load() }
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
      let fresh = try await PartnerAPI.shared.order(id: orderID)
      guard !Task.isCancelled else { return }
      order = fresh
      errorText = nil
    } catch {
      guard !Task.isCancelled else { return }
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load this order."
    }
  }

  static let date: DateFormatter = {
    let f = DateFormatter()
    f.dateFormat = "d MMM yyyy, h:mm a"
    return f
  }()
}
