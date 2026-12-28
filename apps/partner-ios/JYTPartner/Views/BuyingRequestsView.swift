import SwiftUI

// MARK: - Buying requests (#2856)
//
// Orders → Requests. Two views of one list, like partner web's
// Orders → Buying requests:
//  - "Your requests" (role=buyer): what this producer asked JYT to source,
//    how many quotes came in, the lowest landed total so far.
//  - "Sent to you" (role=supplier): asks this partner was invited to quote
//    on, with the status of their own row.
// The server scopes both to the signed-in partner, so each store sees only
// its own requests.

extension Notification.Name {
  /// A buying request was declined or one of its quotes accepted.
  static let enquiryDidChange = Notification.Name("enquiryDidChange")
}

struct EnquiryRoute: Hashable {
  let id: String
  let title: String
}

struct BuyingRequestsView: View {
  @State private var role: EnquiryRole = .buyer
  @State private var enquiries: [PartnerEnquiry] = []
  @State private var count = 0
  @State private var loading = false
  @State private var errorText: String?

  var body: some View {
    JYTList {
      Section {
        VStack(alignment: .leading, spacing: 10) {
          Picker("Show", selection: $role) {
            ForEach(EnquiryRole.allCases) { Text($0.tabTitle).tag($0) }
          }
          .pickerStyle(.segmented)
          Text(role.subtitle)
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
      }

      if let errorText, enquiries.isEmpty {
        VStack(spacing: 10) {
          Image(systemName: "exclamationmark.triangle")
            .font(.largeTitle)
            .foregroundStyle(.red)
          Text("Couldn't load buying requests").font(.headline)
          Text(errorText)
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
          Button("Retry") { Task { await load() } }
            .buttonStyle(.bordered)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
      } else if enquiries.isEmpty && !loading {
        VStack(spacing: 10) {
          Image(systemName: "text.bubble")
            .font(.largeTitle)
            .foregroundStyle(.tertiary)
          Text("No buying requests yet").font(.headline)
          Text(role == .buyer
               ? "Tell JYT what you need and we will ask suppliers to quote."
               : "No buying requests have been sent to you yet.")
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
      } else {
        Section {
          ForEach(enquiries) { e in
            NavigationLink(value: EnquiryRoute(id: e.id, title: e.title)) {
              EnquiryRow(enquiry: e, role: role)
            }
          }
        } header: {
          Text(verbatim: "\(count) request\(count == 1 ? "" : "s")")
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Buying requests")
    .navigationDestination(for: EnquiryRoute.self) { route in
      EnquiryDetailView(enquiryID: route.id, title: route.title)
    }
    .navigationDestination(for: EnquiryQuoteRoute.self) { route in
      EnquiryQuoteFormView(enquiry: route.enquiry)
    }
    .refreshable { await load() }
    .overlay {
      if loading && enquiries.isEmpty { ProgressView().controlSize(.large) }
    }
    .task(id: role) { await load() }
    .onReceive(NotificationCenter.default.publisher(for: .enquiryDidChange)) { _ in
      Task { await load() }
    }
  }

  @MainActor
  private func load() async {
    let asked = role
    loading = true
    errorText = nil
    do {
      let page = try await PartnerAPI.shared.enquiries(role: asked)
      guard !Task.isCancelled, asked == role else { return }
      withAnimation {
        enquiries = page.enquiries
        count = page.count
        loading = false
      }
    } catch {
      guard !Task.isCancelled, asked == role else { return }
      withAnimation {
        enquiries = []
        loading = false
        errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load buying requests."
      }
    }
  }
}

/// One row: the ask and where it stands. Buyer: quotes in, the lowest total
/// (or that one was accepted). Supplier: who asked, and my own status.
struct EnquiryRow: View {
  let enquiry: PartnerEnquiry
  let role: EnquiryRole

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(enquiry.title)
          .font(.subheadline.weight(.semibold))
          .lineLimit(2)
        Spacer(minLength: 4)
        EnquiryStatusBadge(status: enquiry.status)
      }
      Text(detailLine)
        .font(.caption)
        .foregroundStyle(.secondary)
      if role == .supplier, let mine = enquiry.mySupplierRow {
        EnquirySupplierBadge(status: mine.status)
      } else if role == .buyer {
        buyerMoneyLine
      }
    }
    .padding(.vertical, 2)
  }

  private var detailLine: String {
    var parts: [String] = []
    if role == .supplier { parts.append(enquiry.buyer_partner?.name ?? "Producer") }
    if !enquiry.summaryLine.isEmpty { parts.append(enquiry.summaryLine) }
    if role == .buyer {
      let n = enquiry.quotes?.count ?? 0
      parts.append(n == 1 ? "1 quote" : "\(n) quotes")
    }
    if let d = enquiry.created_at { parts.append(d.formatted(date: .abbreviated, time: .omitted)) }
    return parts.joined(separator: " · ")
  }

  @ViewBuilder
  private var buyerMoneyLine: some View {
    if let accepted = enquiry.acceptedQuote {
      Text("Accepted · \(accepted.supplier_name ?? "Supplier")")
        .font(.caption.weight(.semibold))
        .foregroundStyle(.green)
    } else {
      switch enquiry.bestQuote() {
      case .best(_, let label):
        Text("Lowest: \(label)")
          .font(.caption.weight(.semibold))
      case .mixedCurrencies:
        Text("Quotes in more than one currency")
          .font(.caption)
          .foregroundStyle(.secondary)
      case .none:
        EmptyView()
      }
    }
  }
}

struct EnquiryStatusBadge: View {
  let status: String

  private var tint: Color {
    switch status {
    case "open": return .green
    case "cancelled": return .red
    default: return .gray
    }
  }

  var body: some View {
    Text(status.capitalized)
      .font(.caption2.weight(.semibold))
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(tint.opacity(0.15), in: Capsule())
      .foregroundStyle(tint)
  }
}

struct EnquirySupplierBadge: View {
  let status: String
  var forBuyer = false

  private var tint: Color {
    switch status {
    case "quoted": return .blue
    case "declined": return .gray
    default: return .orange
    }
  }

  var body: some View {
    Text(enquirySupplierStatusLabel(status, forBuyer: forBuyer))
      .font(.caption2.weight(.semibold))
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(tint.opacity(0.15), in: Capsule())
      .foregroundStyle(tint)
  }
}

// MARK: - Detail

/// One buying request. The server says which side we are on (`role`).
///  - Buyer: the ask, and every quote with "Accept & pay".
///  - Supplier: the ask, and "Make a quote" / "Decline" for my own row.
/// Making a quote opens the in-app form (EnquiryQuoteFormView, #2856).
struct EnquiryDetailView: View {
  let enquiryID: String
  let title: String

  @Environment(\.openURL) private var openURL
  @State private var enquiry: PartnerEnquiry?
  @State private var role: EnquiryRole = .buyer
  @State private var loading = false
  @State private var errorText: String?
  @State private var actionError: String?
  @State private var busy = false
  @State private var confirmDecline = false
  @State private var quoteToAccept: EnquiryQuote?
  /// Accepted this session: quote id → checkout link (nil = JYT emails one).
  @State private var accepted: [String: String?] = [:]

  var body: some View {
    JYTList {
      if let enquiry {
        askSection(enquiry)
        if role == .buyer {
          suppliersSection(enquiry)
          quotesSection(enquiry)
        } else {
          supplierSection(enquiry)
        }
      } else if let errorText {
        VStack(spacing: 10) {
          Image(systemName: "exclamationmark.triangle")
            .font(.largeTitle)
            .foregroundStyle(.red)
          Text("Couldn't load this buying request").font(.headline)
          Text(errorText)
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
          Button("Retry") { Task { await load() } }
            .buttonStyle(.bordered)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle(enquiry?.title ?? title)
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load() }
    .overlay {
      if loading && enquiry == nil { ProgressView().controlSize(.large) }
    }
    .task { await load() }
    .onReceive(NotificationCenter.default.publisher(for: .enquiryDidChange)) { _ in
      Task { await load() }
    }
    .alert("Something went wrong", isPresented: Binding(
      get: { actionError != nil },
      set: { if !$0 { actionError = nil } }
    )) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(actionError ?? "")
    }
    .confirmationDialog("Decline this buying request?", isPresented: $confirmDecline, titleVisibility: .visible) {
      Button("Decline", role: .destructive) { Task { await decline() } }
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("We will tell JYT you are not quoting for this. You cannot quote on it after declining.")
    }
    .confirmationDialog("Accept this quote?", isPresented: Binding(
      get: { quoteToAccept != nil },
      set: { if !$0 { quoteToAccept = nil } }
    ), titleVisibility: .visible, presenting: quoteToAccept) { q in
      Button("Accept & pay") { Task { await accept(q) } }
      Button("Cancel", role: .cancel) {}
    } message: { q in
      Text("You are accepting \(q.supplier_name ?? "this supplier")'s quote for \(q.payTotal), delivered. Next you pay: either the payment page opens, or JYT emails you a payment link.")
    }
  }

  // MARK: Ask

  private func askSection(_ e: PartnerEnquiry) -> some View {
    Section {
      VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .firstTextBaseline) {
          Text(e.title).font(.headline)
          Spacer(minLength: 4)
          EnquiryStatusBadge(status: e.status)
        }
        Text(askLine(e))
          .font(.footnote)
          .foregroundStyle(.secondary)
      }
      Text(e.details?.trimmingCharacters(in: .whitespacesAndNewlines).nonEmpty ?? "No further details.")
        .font(.subheadline)
        .textSelection(.enabled)
    }
  }

  private func askLine(_ e: PartnerEnquiry) -> String {
    var parts: [String] = []
    if role == .supplier { parts.append(e.buyer_partner?.name ?? "Producer") }
    if !e.summaryLine.isEmpty { parts.append(e.summaryLine) }
    if let d = e.created_at { parts.append("Asked \(d.formatted(date: .abbreviated, time: .omitted))") }
    return parts.joined(separator: " · ")
  }

  // MARK: Buyer

  /// Who JYT asked to quote, and whether each has answered. Before anyone
  /// quotes, "We have asked 1 supplier" alone doesn't say who.
  @ViewBuilder
  private func suppliersSection(_ e: PartnerEnquiry) -> some View {
    let suppliers = e.suppliers ?? []
    if !suppliers.isEmpty {
      Section("Suppliers asked") {
        ForEach(suppliers) { s in
          HStack {
            Text(s.supplier_partner?.name ?? "Supplier").font(.subheadline)
            Spacer(minLength: 8)
            EnquirySupplierBadge(status: s.status, forBuyer: true)
          }
        }
      }
    }
  }

  @ViewBuilder
  private func quotesSection(_ e: PartnerEnquiry) -> some View {
    let quotes = e.quotes ?? []
    let invited = e.suppliers?.count ?? 0
    let best = e.bestQuote()
    Section {
      if quotes.isEmpty {
        Text(invited > 0
             ? "We have asked \(invited == 1 ? "1 supplier" : "\(invited) suppliers"). Their quotes will show here."
             : "Quotes from suppliers will show here.")
          .font(.subheadline)
          .foregroundStyle(.secondary)
      }
      ForEach(quotes) { q in
        EnquiryQuoteCard(
          quote: q,
          isBest: quotes.count > 1 && best == .best(quoteID: q.id, label: q.money(q.quoted_landed_total)),
          acceptedNow: accepted[q.id],
          busy: busy,
          onAccept: { quoteToAccept = q },
          onOpen: { url in openURL(url) }
        )
      }
    } header: {
      Text("Quotes for you")
    } footer: {
      if !quotes.isEmpty {
        Text("Prices are delivered to you, freight included. Each quote shows its GST and the total you pay. Accept one to pay for it.")
      }
    }
  }

  // MARK: Supplier

  @ViewBuilder
  private func supplierSection(_ e: PartnerEnquiry) -> some View {
    let mine = e.mySupplierRow
    let open = e.status == "open"
    let canQuote = open && mine != nil && mine?.status != "declined"
    let canDecline = open && mine?.status == "invited"
    Section {
      HStack {
        Text("Your reply").font(.subheadline.weight(.semibold))
        Spacer()
        if let mine { EnquirySupplierBadge(status: mine.status) }
      }
      Text(supplierText(open: open, status: mine?.status))
        .font(.subheadline)
        .foregroundStyle(.secondary)
      if let quoteID = mine?.quote_id {
        NavigationLink {
          QuoteDetailView(quoteID: quoteID, title: "Quote")
        } label: {
          Label("View my quote", systemImage: "doc.text")
        }
      }
      if canQuote {
        // #2856 — the quote form is in the app now.
        NavigationLink(value: EnquiryQuoteRoute(enquiry: e)) {
          Label(mine?.status == "quoted" ? "Make a new quote" : "Make a quote",
                systemImage: "square.and.pencil")
        }
      }
      if canDecline {
        Button(role: .destructive) {
          confirmDecline = true
        } label: {
          if busy { ProgressView() } else { Text("Decline") }
        }
        .disabled(busy)
      }
    } footer: {
      if canQuote {
        Text("Quotes are made from your own store's products.")
      }
    }
  }

  private func supplierText(open: Bool, status: String?) -> String {
    if !open { return "This buying request is no longer open." }
    switch status {
    case "declined": return "You declined this buying request."
    case "quoted": return "You have sent a quote. You can send a new one if your prices change."
    default:
      return "Quote from your own store at your trade prices. The producer sees your quote next to others and pays for the one they choose."
    }
  }

  // MARK: Actions

  @MainActor
  private func load() async {
    loading = true
    errorText = nil
    do {
      let r = try await PartnerAPI.shared.enquiry(id: enquiryID)
      guard !Task.isCancelled else { return }
      enquiry = r.enquiry
      role = EnquiryRole(rawValue: r.role) ?? .buyer
      loading = false
    } catch {
      guard !Task.isCancelled else { return }
      loading = false
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load this buying request."
    }
  }

  @MainActor
  private func decline() async {
    busy = true
    defer { busy = false }
    do {
      try await PartnerAPI.shared.declineEnquiry(id: enquiryID)
      NotificationCenter.default.post(name: .enquiryDidChange, object: nil)
      await load()
    } catch {
      actionError = (error as? LocalizedError)?.errorDescription ?? "Could not decline."
    }
  }

  @MainActor
  private func accept(_ q: EnquiryQuote) async {
    busy = true
    defer { busy = false }
    do {
      let r = try await PartnerAPI.shared.acceptEnquiryQuote(enquiryID: enquiryID, quoteID: q.id)
      let link = r.checkout_url.flatMap { URL(string: $0) }
      accepted[q.id] = .some(r.checkout_url)
      if let link { openURL(link) }
      NotificationCenter.default.post(name: .enquiryDidChange, object: nil)
      await load()
    } catch {
      actionError = (error as? LocalizedError)?.errorDescription ?? "Could not accept the quote."
    }
  }
}

/// One supplier's quote, as the producer sees it: the lines, freight, GST and
/// the total to pay, and "Accept & pay" while it still stands.
struct EnquiryQuoteCard: View {
  let quote: EnquiryQuote
  let isBest: Bool
  /// Set when accepted in this session: .some(link) or .some(nil) (emailed).
  let acceptedNow: String??
  let busy: Bool
  let onAccept: () -> Void
  let onOpen: (URL) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Text(quote.supplier_name ?? "Supplier").font(.subheadline.weight(.semibold))
        QuoteStateBadge(status: quote.effectiveStatus(), accepted: quote.accepted_cart_id != nil)
        if isBest {
          Text("Lowest total").font(.caption2.weight(.semibold)).foregroundStyle(Color.accentColor)
        }
        Spacer(minLength: 0)
      }
      Text(quote.expires_at.map { "Valid until \($0.formatted(date: .abbreviated, time: .omitted))" } ?? "No expiry")
        .font(.caption)
        .foregroundStyle(.secondary)

      ForEach(Array((quote.lines ?? []).enumerated()), id: \.offset) { _, line in
        HStack(spacing: 10) {
          DesignThumb(name: line.title, thumbnail: line.thumbnail, size: 40)
          VStack(alignment: .leading, spacing: 2) {
            Text(line.title ?? "Item").font(.subheadline).lineLimit(2)
            Text("\(line.quantity?.value.map(enquiryQuantityText) ?? "—") × \(quote.money(line.quoted_unit_amount))")
              .font(.caption)
              .foregroundStyle(.secondary)
          }
          Spacer(minLength: 4)
          Text(quote.money(line.quoted_subtotal)).font(.subheadline)
        }
      }

      Divider()
      VStack(spacing: 4) {
        moneyRow("Items", quote.money(quote.quoted_subtotal))
        moneyRow("Freight", quote.money(quote.quoted_freight))
        moneyRow("Landed total", quote.money(quote.quoted_landed_total))
        moneyRow(quote.gstLine.label, quote.gstLine.value)
        moneyRow("Total to pay", quote.payTotal, bold: true)
      }

      if quote.isToCustomer {
        // Sent to the producer's own customer: she accepts and pays from her
        // email. No Accept here.
        VStack(alignment: .leading, spacing: 4) {
          Text(quote.customerStatusLine).font(.footnote.weight(.semibold))
          Text(quote.accepted_cart_id != nil
            ? "They pay \(quote.supplier_name ?? "the supplier") directly."
            : "Emailed to \(quote.sent_to_email ?? "your customer"). They accept and pay from that email; you don't need to do anything.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(JYTColor.fill, in: RoundedRectangle(cornerRadius: 8))
      } else if let acceptedNow {
        if let raw = acceptedNow, let url = URL(string: raw) {
          VStack(alignment: .leading, spacing: 6) {
            Text("Accepted. If the payment page did not open, tap below.").font(.footnote)
            Button("Open payment page") { onOpen(url) }
              .buttonStyle(.bordered)
          }
        } else {
          Text("Quote accepted. JYT will email you a payment link.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
      } else if quote.canAccept() {
        Button(action: onAccept) {
          HStack {
            Spacer()
            if busy { ProgressView() } else { Text("Accept & pay").fontWeight(.semibold) }
            Spacer()
          }
        }
        .buttonStyle(.borderedProminent)
        .disabled(busy)
      }

      if !quote.isToCustomer, let sent = quote.payment?.link_sent_at {
        Text("We emailed you a payment link on \(sent.formatted(date: .abbreviated, time: .omitted)). Pay from that email to confirm the order.")
          .font(.footnote)
          .padding(10)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(JYTColor.fill, in: RoundedRectangle(cornerRadius: 8))
      }
    }
    .padding(.vertical, 6)
  }

  private func moneyRow(_ label: String, _ value: String, bold: Bool = false) -> some View {
    HStack {
      Text(label).foregroundStyle(bold ? .primary : .secondary)
      Spacer()
      Text(value)
    }
    .font(bold ? .subheadline.weight(.semibold) : .subheadline)
  }
}

struct QuoteStateBadge: View {
  let status: String
  let accepted: Bool

  private var label: String {
    if accepted { return "Accepted" }
    if status == "revoked" { return "Withdrawn" }
    return status.replacingOccurrences(of: "_", with: " ").capitalized
  }
  private var tint: Color {
    if accepted { return .blue }
    switch status {
    case "active": return .green
    case "superseded": return .orange
    case "revoked": return .red
    default: return .gray
    }
  }

  var body: some View {
    Text(label)
      .font(.caption2.weight(.semibold))
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(tint.opacity(0.15), in: Capsule())
      .foregroundStyle(tint)
  }
}

private extension String {
  var nonEmpty: String? { isEmpty ? nil : self }
}
