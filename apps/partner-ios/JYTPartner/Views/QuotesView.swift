import SwiftUI

// MARK: - Quotes & requests (#2948)
//
// Partner web puts Quotes and Buying requests together under
// Orders › Quotes & requests. The app does the same: the Orders tab's second
// segment holds both, one switch away from each other. Which sections show
// follows the partner's role (PartnerRole, web's lib/partner-role.ts);
// "Show all" reveals the rest.

extension Notification.Name {
  /// A quote was withdrawn.
  static let quoteDidChange = Notification.Name("quoteDidChange")
}

enum QuotesSection: String, CaseIterable, Identifiable {
  case quotes, buyingRequests
  var id: String { rawValue }
  var title: String { self == .quotes ? "Quotes" : "Buying requests" }
  var tab: PartnerOrdersTab { self == .quotes ? .quotes : .buyingRequests }
}

struct QuotesAndRequestsView: View {
  var signals: PartnerRoleSignals?
  @AppStorage(PartnerRole.showAllKey) private var showAll = false
  @State private var picked: QuotesSection?

  private var sections: [QuotesSection] {
    let fit = QuotesSection.allCases.filter {
      showAll || $0 == picked || PartnerRole.ordersTabFits($0.tab, signals)
    }
    return fit.isEmpty ? QuotesSection.allCases : fit
  }

  private var current: QuotesSection { picked ?? sections.first ?? .quotes }

  var body: some View {
    VStack(spacing: 0) {
      if sections.count > 1 {
        Picker("Section", selection: Binding(get: { current }, set: { picked = $0 })) {
          ForEach(sections) { Text($0.title).tag($0) }
        }
        .pickerStyle(.segmented)
        .padding(.horizontal)
        .padding(.vertical, 8)
      }
      switch current {
      case .quotes: QuotesListView()
      case .buyingRequests: BuyingRequestsView()
      }
    }
    .background(JYTColor.page)
  }
}

struct QuoteRoute: Hashable {
  let id: String
  let title: String
}

/// Web's Quotes table: Company (+ email), Items, Landed total, Viewed,
/// Status, Expires. Tapping a row opens the quote.
struct QuotesListView: View {
  @Environment(\.openURL) private var openURL
  @State private var quotes: [PartnerQuote] = []
  @State private var count = 0
  @State private var loading = false
  @State private var errorText: String?
  @State private var nextOffset: Int?

  private let pageSize = 20

  var body: some View {
    JYTList {
      Section {
        VStack(alignment: .leading, spacing: 10) {
          Text("Shareable B2B prices. A quote mints the buyer's own price list, so the number you send is the number their cart charges.")
            .font(.footnote)
            .foregroundStyle(.secondary)
          Button {
            openURL(PartnerPortal.url("orders/quotes/create"))
          } label: {
            Label("Create quote", systemImage: "arrow.up.right.square")
          }
          .buttonStyle(.bordered)
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
      } footer: {
        Text("Quotes are made on partner web, from your own store's products.")
      }

      if let errorText, quotes.isEmpty {
        PartnerContentError(title: "Couldn't load quotes", message: errorText) {
          Task { await load(reset: true) }
        }
      } else if quotes.isEmpty && !loading {
        PartnerContentEmpty(
          icon: "doc.text",
          title: "No quotes yet",
          subtitle: "Quotes you send to business buyers show up here."
        )
      } else {
        Section {
          ForEach(quotes) { q in
            NavigationLink(value: QuoteRoute(id: q.id, title: q.buyerTitle)) {
              QuoteRow(quote: q)
            }
            .onAppear {
              if q.id == quotes.last?.id, nextOffset != nil, !loading {
                Task { await load(reset: false) }
              }
            }
          }
          if loading && !quotes.isEmpty && nextOffset != nil {
            HStack { Spacer(); ProgressView(); Spacer() }
          }
        } header: {
          Text(verbatim: "\(count) quote\(count == 1 ? "" : "s")")
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Quotes")
    .navigationDestination(for: QuoteRoute.self) { route in
      QuoteDetailView(quoteID: route.id, title: route.title)
    }
    .refreshable { await load(reset: true) }
    .overlay {
      if loading && quotes.isEmpty { ProgressView().controlSize(.large) }
    }
    .task { await load(reset: true) }
    .onReceive(NotificationCenter.default.publisher(for: .quoteDidChange)) { _ in
      Task { await load(reset: true) }
    }
  }

  @MainActor
  private func load(reset: Bool) async {
    let offset = reset ? 0 : (nextOffset ?? 0)
    loading = true
    errorText = nil
    do {
      let page = try await PartnerAPI.shared.quotes(limit: pageSize, offset: offset)
      guard !Task.isCancelled else { return }
      withAnimation {
        if reset {
          quotes = page.quotes
        } else {
          let seen = Set(quotes.map(\.id))
          quotes += page.quotes.filter { !seen.contains($0.id) }
        }
        count = page.count
        let reached = offset + page.quotes.count
        nextOffset = (page.quotes.isEmpty || reached >= page.count) ? nil : reached
        loading = false
      }
    } catch {
      guard !Task.isCancelled else { return }
      withAnimation {
        if reset { quotes = [] }
        loading = false
        errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load quotes."
      }
    }
  }
}

struct QuoteRow: View {
  let quote: PartnerQuote

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(quote.recipient_company?.isEmpty == false || quote.recipient_name?.isEmpty == false
             ? quote.buyerTitle : "—")
          .font(.subheadline.weight(.semibold))
          .lineLimit(1)
        Spacer(minLength: 4)
        if quote.isAccepted { QuoteBadge(label: "Accepted", tint: .blue) }
        QuoteStatusBadge(status: quote.effectiveStatus())
      }
      if let email = quote.email_sent_to, !email.isEmpty {
        Text(email)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
      HStack(spacing: 6) {
        Text(quote.itemsLine)
        Text(verbatim: "·")
        Text(quote.money(quote.quoted_landed_total))
          .fontWeight(.semibold)
          .foregroundStyle(.primary)
      }
      .font(.caption)
      .foregroundStyle(.secondary)
      Text(verbatim: "\(quote.viewedLine) · Expires \(quote.expires_at?.formatted(date: .abbreviated, time: .omitted) ?? "Never")")
        .font(.caption)
        .foregroundStyle(.secondary)
    }
    .padding(.vertical, 2)
  }
}

struct QuoteBadge: View {
  let label: String
  let tint: Color

  var body: some View {
    Text(label)
      .font(.caption2.weight(.semibold))
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(tint.opacity(0.15), in: Capsule())
      .foregroundStyle(tint)
  }
}

/// Web's colours: Active green, Expired grey (the clock ran out), Superseded
/// orange (a newer quote replaced it), Revoked red.
struct QuoteStatusBadge: View {
  let status: String

  var body: some View {
    switch status {
    case "revoked": QuoteBadge(label: "Revoked", tint: .red)
    case "superseded": QuoteBadge(label: "Superseded", tint: .orange)
    case "expired": QuoteBadge(label: "Expired", tint: .gray)
    case "active": QuoteBadge(label: "Active", tint: .green)
    default: QuoteBadge(label: status.replacingOccurrences(of: "_", with: " ").capitalized, tint: .gray)
    }
  }
}

// MARK: - Detail

/// One of my quotes: what exactly I quoted this buyer and what has happened
/// since — web's quote detail (#1389 S5). Read-only, plus Withdraw while the
/// quote is active and not accepted.
struct QuoteDetailView: View {
  let quoteID: String
  let title: String

  @Environment(\.openURL) private var openURL
  @State private var quote: PartnerQuote?
  @State private var loading = false
  @State private var errorText: String?
  @State private var actionError: String?
  @State private var busy = false
  @State private var confirmRevoke = false
  @State private var revokedNote = false

  var body: some View {
    JYTList {
      if let quote {
        headerSection(quote)
        summarySection(quote)
        linesSection(quote)
        if quote.isAccepted { paymentSection(quote) }
        activitySection(quote)
        Section {
          Button {
            openURL(PartnerPortal.url("orders/quotes/\(quote.id)"))
          } label: {
            Label("Open on partner web", systemImage: "arrow.up.right.square")
          }
        }
      } else if let errorText {
        PartnerContentError(title: "Couldn't load the quote", message: errorText) {
          Task { await load() }
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle(quote?.buyerTitle ?? title)
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load() }
    .overlay {
      if loading && quote == nil { ProgressView().controlSize(.large) }
    }
    .task { await load() }
    .alert("Couldn't withdraw", isPresented: Binding(
      get: { actionError != nil },
      set: { if !$0 { actionError = nil } }
    )) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(actionError ?? "")
    }
    .alert("Quote withdrawn. The buyer's link is dead.", isPresented: $revokedNote) {
      Button("OK", role: .cancel) {}
    }
    .confirmationDialog("Withdraw this quote?", isPresented: $confirmRevoke, titleVisibility: .visible) {
      Button("Withdraw", role: .destructive) { Task { await revoke() } }
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("The buyer's link stops working immediately and the prices frozen for them are deleted — including in any cart they have already built. This cannot be undone; a corrected quote has to be minted fresh, which sends them a new number.")
    }
  }

  // MARK: Sections

  @ViewBuilder
  private func headerSection(_ q: PartnerQuote) -> some View {
    Section {
      VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .firstTextBaseline) {
          Text(q.buyerTitle).font(.headline)
          Spacer(minLength: 4)
          if q.isAccepted { QuoteBadge(label: "Accepted", tint: .blue) }
          QuoteStatusBadge(status: q.effectiveStatus())
        }
        if let email = q.email_sent_to, !email.isEmpty {
          Text(email).font(.subheadline).foregroundStyle(.secondary)
        }
        if let note = q.partner_note, !note.isEmpty {
          Text(note).font(.footnote).foregroundStyle(.secondary)
        }
      }
      if q.canRevoke {
        Button(role: .destructive) {
          confirmRevoke = true
        } label: {
          if busy { ProgressView() } else { Text("Withdraw") }
        }
        .disabled(busy)
      }
    }
  }

  @ViewBuilder
  private func summarySection(_ q: PartnerQuote) -> some View {
    Section {
      field("Landed total") {
        Text(q.money(q.quoted_landed_total)).fontWeight(.semibold)
      }
      if q.quoted_subtotal?.value != nil {
        field("Subtotal") { Text(q.money(q.quoted_subtotal)) }
      }
      field("Freight") {
        HStack(spacing: 6) {
          Text(q.money(q.quoted_freight))
          if q.quoted_freight_source == "manual" { QuoteBadge(label: "By hand", tint: .orange) }
        }
      }
      if let basis = q.quoted_freight_basis, !basis.isEmpty {
        field("Freight basis") { Text(basis).foregroundStyle(.secondary) }
      }
      if let taxStatus = q.quoted_tax_status, !taxStatus.isEmpty {
        field(q.quoted_tax_inclusive == true ? "Tax (included in price)" : "Tax") {
          HStack(spacing: 6) {
            Text(q.money(q.quoted_tax_total))
            QuoteBadge(
              label: taxStatus.replacingOccurrences(of: "_", with: " "),
              tint: taxStatus == "unknown" ? .orange : (taxStatus == "not_applicable" ? .gray : .green)
            )
          }
        }
        if let reason = q.quoted_tax_reason, !reason.isEmpty {
          field("Tax basis") { Text(reason).foregroundStyle(.secondary) }
        }
      }
      field("Deposit terms") { Text(q.depositTerms) }
      field("Destination") { Text(q.destinationLine) }
      field("Expires") {
        Text(q.expires_at?.formatted(date: .abbreviated, time: .shortened) ?? "—")
      }
      field("Viewed") {
        let n = Int(q.view_count ?? 0)
        Text(n == 0 ? "Not yet" : "\(n)×")
      }
      if let created = q.created_at {
        field("Created") { Text(created.formatted(date: .abbreviated, time: .shortened)) }
      }
      // 🔴 Stated plainly, as on web: the token is returned once at mint and
      // only its hash is stored, so no read can rebuild the buyer link.
      field("Buyer link") {
        Text("Shown once at mint and not recoverable. Mint a new quote to issue a fresh link.")
          .foregroundStyle(.secondary)
      }
    }
  }

  @ViewBuilder
  private func linesSection(_ q: PartnerQuote) -> some View {
    let rows = (q.lines ?? []).sorted { ($0.position ?? 0) < ($1.position ?? 0) }
    if !rows.isEmpty {
      Section {
        ForEach(Array(rows.enumerated()), id: \.element.id) { index, line in
          VStack(alignment: .leading, spacing: 2) {
            HStack {
              Text(verbatim: "Line \(index + 1) · \(unitsText(line.quantity))")
                .font(.subheadline)
              Spacer()
              Text(q.money(line.quoted_subtotal)).font(.subheadline.weight(.semibold))
            }
            if line.quoted_unit_amount?.value != nil {
              Text("\(q.money(line.quoted_unit_amount)) each")
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            if let note = line.note, !note.isEmpty {
              Text(note).font(.caption).foregroundStyle(.secondary)
            }
          }
        }
      } header: {
        Text(q.itemsLine)
      }
    }
  }

  @ViewBuilder
  private func paymentSection(_ q: PartnerQuote) -> some View {
    Section {
      if let s = q.payment_schedule {
        let cur = s.currency_code ?? q.currency
        paymentRow("Total", amount: s.total_due, currency: cur)
        paymentRow("Deposit",
                   hint: s.deposit_pct?.value.map { "\(pctText($0))% up front" },
                   amount: s.deposit_amount, currency: cur, status: s.deposit_status)
        paymentRow("Balance",
                   hint: s.balance_status == "not_due" ? "Invoiced when the goods are ready" : nil,
                   amount: s.balance_amount, currency: cur, status: s.balance_status)
        field("Collected via") { Text(s.railLabel) }
      } else {
        Text("This quote was accepted but has no payment schedule. The acceptance did not finish — nothing has been charged.")
          .font(.subheadline)
          .foregroundStyle(.secondary)
      }
    } header: {
      Text("Payment")
    } footer: {
      if let at = q.accepted_at {
        Text("Accepted \(at.formatted(date: .abbreviated, time: .shortened))")
      }
    }
  }

  @ViewBuilder
  private func activitySection(_ q: PartnerQuote) -> some View {
    Section("Activity") {
      let events = q.events ?? []
      if events.isEmpty {
        Text("No activity yet. Quotes minted before activity logging shipped have no history — that is expected, not a gap in this quote.")
          .font(.footnote)
          .foregroundStyle(.secondary)
      } else {
        ForEach(events) { e in
          VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
              Text(e.type ?? "event").font(.subheadline.weight(.semibold))
              QuoteBadge(label: e.actorLabel, tint: e.actor_type == "buyer" ? .blue : .gray)
            }
            if let m = e.message, !m.isEmpty {
              Text(m).font(.caption).foregroundStyle(.secondary)
            }
            if let at = e.created_at {
              Text(at.formatted(date: .abbreviated, time: .shortened))
                .font(.caption2)
                .foregroundStyle(.tertiary)
            }
          }
        }
      }
    }
  }

  // MARK: Pieces

  private func field<V: View>(_ label: String, @ViewBuilder value: () -> V) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      Text(label).foregroundStyle(.secondary)
      Spacer(minLength: 8)
      value().multilineTextAlignment(.trailing)
    }
    .font(.subheadline)
  }

  /// Web's TONE: waived is amber, never green — it is not money received.
  private func paymentTint(_ status: String) -> Color {
    switch status {
    case "paid": return .green
    case "waived", "due": return .orange
    case "failed": return .red
    default: return .gray
    }
  }

  private func paymentRow(_ label: String, hint: String? = nil, amount: FlexibleDouble?,
                          currency: String, status: String? = nil) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      VStack(alignment: .leading, spacing: 2) {
        Text(label).foregroundStyle(.secondary)
        if let hint { Text(hint).font(.caption).foregroundStyle(.tertiary) }
      }
      Spacer(minLength: 8)
      Text(amount?.value.map { formatMoney($0, currencyCode: currency) } ?? "—")
        .fontWeight(.semibold)
      if let status {
        QuoteBadge(label: status.replacingOccurrences(of: "_", with: " "), tint: paymentTint(status))
      }
    }
    .font(.subheadline)
  }

  private func unitsText(_ q: Double?) -> String {
    guard let q else { return "— units" }
    let n = q.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(q)) : String(q)
    return q == 1 ? "1 unit" : "\(n) units"
  }

  private func pctText(_ p: Double) -> String {
    p.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(p)) : String(p)
  }

  // MARK: Load / actions

  @MainActor
  private func load() async {
    loading = true
    errorText = nil
    do {
      let q = try await PartnerAPI.shared.quote(id: quoteID)
      guard !Task.isCancelled else { return }
      quote = q
      loading = false
    } catch {
      guard !Task.isCancelled else { return }
      loading = false
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load the quote."
    }
  }

  @MainActor
  private func revoke() async {
    busy = true
    defer { busy = false }
    do {
      try await PartnerAPI.shared.revokeQuote(id: quoteID)
      NotificationCenter.default.post(name: .quoteDidChange, object: nil)
      revokedNote = true
      await load()
    } catch {
      // The route's refusals are written for the partner (an accepted quote
      // names who can unwind it), so show its message.
      actionError = (error as? LocalizedError)?.errorDescription ?? "Could not withdraw the quote."
    }
  }
}
