import SwiftUI

// MARK: - Send a quote on a buying request (#2856)
//
// The app twin of partner web's one-page enquiry quote form: pick pieces from
// your own store, your price and weight, the courier price worked out live,
// optional extras, then send. The quote goes to the producer. The rules live
// in EnquiryQuoteForm.swift.

struct EnquiryQuoteRoute: Hashable {
  let enquiry: PartnerEnquiry
}

private struct LiveCheck: Equatable {
  let key: QuoteReadinessBody
  let readiness: QuoteReadiness?
  let failed: Bool
}

struct EnquiryQuoteFormView: View {
  let enquiry: PartnerEnquiry

  @State private var form: EnquiryQuoteFormState
  @State private var products: [StoreProduct] = []
  @State private var currencies: [String] = []
  @State private var storeCurrency = "inr"
  @State private var noStore = false
  @State private var loading = true
  @State private var errorText: String?
  @State private var live: LiveCheck?
  @State private var sending = false
  @State private var actionError: String?
  @State private var sentQuoteID: String?
  @State private var showSent = false

  init(enquiry: PartnerEnquiry) {
    self.enquiry = enquiry
    _form = State(initialValue: EnquiryQuoteRules.initialForm(
      enquiryId: enquiry.id,
      // A quote to the producer's customer carries no company: the
      // producer's company on her quote would be wrong.
      producerName: enquiry.quotesGoToCustomer ? nil : enquiry.buyer_partner?.name,
      quantity: enquiry.quantity?.value,
      destinationCountryCode: enquiry.destination_country_code,
      shipToCity: enquiry.ship_to_city,
      shipToPostalCode: enquiry.ship_to_postal_code,
      currencyCode: nil
    ))
  }

  private var producerName: String {
    enquiry.buyer_partner?.name?.quoteFormText ?? "the producer"
  }

  private var customerName: String {
    enquiry.for_customer_name?.quoteFormText
      ?? enquiry.for_customer_email?.quoteFormText
      ?? "their customer"
  }

  /// Who the quote is addressed to. With the customer's email on the request
  /// the backend sends it to HER (she pays you directly); else the producer.
  private var producer: String {
    enquiry.quotesGoToCustomer ? customerName : producerName
  }

  // MARK: Catalogue lookups

  private func rateOnFile(_ variantID: String) -> Double? {
    for p in products {
      if let r = p.rateOnFile(variantID: variantID, currencyCode: storeCurrency) { return r }
    }
    return nil
  }

  private func lineInfo(_ variantID: String) -> QuoteLineInfo {
    let product = products.first { ($0.variants ?? []).contains { $0.id == variantID } }
    let variant = product?.variants?.first { $0.id == variantID }
    let multi = (product?.variants?.count ?? 0) > 1
    let base = product?.title ?? ""
    let title = multi && !(variant?.title ?? "").isEmpty ? "\(base) (\(variant?.title ?? ""))" : base
    return QuoteLineInfo(
      weightKnown: EnquiryQuoteRules.catalogueWeight(
        variant: variant?.weight?.value, product: product?.weight?.value) != nil,
      priceKnown: rateOnFile(variantID) != nil,
      title: title
    )
  }

  private var missing: [QuoteMissing] { EnquiryQuoteRules.stillNeeded(form, lineInfo: lineInfo) }

  /// The basket the courier check is for — nil while something is missing.
  private var readinessKey: QuoteReadinessBody? {
    missing.isEmpty && !loading ? EnquiryQuoteRules.buildReadinessBody(form) : nil
  }

  private var current: LiveCheck? {
    guard let live, live.key == readinessKey else { return nil }
    return live
  }

  // MARK: Body

  var body: some View {
    JYTList {
      if let sentQuoteID {
        sentSection(sentQuoteID)
      } else if loading {
        Section { HStack { Spacer(); ProgressView(); Spacer() } }
      } else if let errorText {
        Section {
          Text(errorText).foregroundStyle(.red)
          Button("Retry") { Task { await load() } }
        }
      } else if noStore {
        Section {
          Text("You need a store to quote. Quotes are priced from your own store's products.")
            .foregroundStyle(.secondary)
        }
      } else {
        requestSection
        priceSection
        extrasSection
        deliverySection
        noteSection
        summarySection
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Send a quote")
    .navigationBarTitleDisplayMode(.inline)
    .task { if products.isEmpty && !noStore { await load() } }
    .task(id: readinessKey) { await checkLive(readinessKey) }
    .alert("Couldn't send the quote", isPresented: Binding(
      get: { actionError != nil },
      set: { if !$0 { actionError = nil } }
    )) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(actionError ?? "")
    }
    .navigationDestination(isPresented: $showSent) {
      if let sentQuoteID { QuoteDetailView(quoteID: sentQuoteID, title: "Quote") }
    }
  }

  // MARK: Sections

  private var requestSection: some View {
    Section("The request") {
      Text(enquiry.title).font(.headline)
      if enquiry.quotesGoToCustomer {
        let email = enquiry.for_customer_email?.quoteFormText
        fact(
          "Quote goes to",
          email.map { $0 == customerName ? customerName : "\(customerName) (\($0))" } ?? customerName,
          hint: "\(producerName)'s customer. Accepts and pays you directly"
        )
      } else {
        fact("Quote goes to", producer, hint: "Pays you")
        if let customer = enquiry.for_customer_name?.quoteFormText {
          fact("For their customer", customer, hint: "Never sees your price")
        }
      }
      fact("Ship to", shipToText, hint: nil)
      if let details = enquiry.details?.quoteFormText {
        Text(details).font(.footnote).foregroundStyle(.secondary)
      }
      if let q = enquiry.quantity?.value {
        Text("They asked for \(enquiryQuantityText(q)).").font(.footnote).foregroundStyle(.secondary)
      }
    }
  }

  private var shipToText: String {
    let parts = [
      enquiry.ship_to_address_1,
      enquiry.ship_to_city,
      enquiry.ship_to_postal_code,
      enquiry.destination_country_code?.uppercased(),
    ].compactMap { $0?.quoteFormText }
    return parts.isEmpty ? "Not given yet" : parts.joined(separator: ", ")
  }

  private var priceSection: some View {
    Section {
      if products.isEmpty {
        Text("Your store has no products to quote yet. Add the piece to your store first.")
          .font(.footnote).foregroundStyle(.red)
      }
      ForEach($form.lines) { $line in
        lineEditor($line)
      }
      Button("+ Add another product") { form.lines.append(QuoteFormLine()) }
      LabeledContent("Ready in (days)") {
        TextField("optional", text: $form.readyInDays)
          .keyboardType(.numberPad)
          .multilineTextAlignment(.trailing)
      }
      if currencies.count > 1 {
        Picker("Quote currency", selection: $form.currencyCode) {
          ForEach(currencies, id: \.self) { Text($0.uppercased()).tag($0) }
        }
      }
    } header: {
      Text("Your price")
    }
  }

  @ViewBuilder
  private func lineEditor(_ line: Binding<QuoteFormLine>) -> some View {
    let value = line.wrappedValue
    let product = products.first { $0.id == value.productId }
    let info = value.variantId.isEmpty ? nil : lineInfo(value.variantId)
    let rate = value.variantId.isEmpty ? nil : rateOnFile(value.variantId)
    VStack(alignment: .leading, spacing: 10) {
      Picker("Product", selection: Binding(
        get: { value.productId },
        set: { id in
          let p = products.first { $0.id == id }
          line.wrappedValue.productId = id
          line.wrappedValue.variantId = (p?.variants?.count == 1) ? (p?.variants?.first?.id ?? "") : ""
          line.wrappedValue.weightGrams = ""
        }
      )) {
        Text("Pick a product").tag("")
        ForEach(products) { Text($0.title ?? "Untitled").tag($0.id) }
      }
      if let product, (product.variants?.count ?? 0) > 1 {
        Picker("Size / colour", selection: line.variantId) {
          Text("Pick one").tag("")
          ForEach(product.variants ?? [], id: \.id) { Text($0.title ?? $0.id).tag($0.id) }
        }
      }
      LabeledContent("Quantity") {
        TextField("0", text: line.quantity)
          .keyboardType(.numberPad)
          .multilineTextAlignment(.trailing)
      }
      LabeledContent("Price per piece (\(storeCurrency.uppercased()))") {
        TextField(rate.map { EnquiryQuoteRules.plainNumber($0) } ?? "required", text: line.price)
          .keyboardType(.decimalPad)
          .multilineTextAlignment(.trailing)
      }
      if let info {
        Text(rate.map { "Rate on file: \(formatMoney($0, currencyCode: storeCurrency)). Leave blank to use it." }
             ?? "No price on file for this piece. Type your price.")
          .font(.caption)
          .foregroundStyle(info.priceKnown ? Color.secondary : Color.orange)
      }
      if let info, !info.weightKnown {
        LabeledContent("Weight of one piece (g)") {
          TextField("250", text: line.weightGrams)
            .keyboardType(.numberPad)
            .multilineTextAlignment(.trailing)
        }
        Text("This product has no weight yet. Type it once; we use it for the courier price.")
          .font(.caption).foregroundStyle(.orange)
      }
      if form.lines.count > 1 {
        Button("Remove this product", role: .destructive) {
          form.lines.removeAll { $0.id == value.id }
        }
        .buttonStyle(.borderless)
      }
    }
    .padding(.vertical, 4)
  }

  private var extrasSection: some View {
    Section {
      ForEach($form.extras) { $extra in
        VStack(alignment: .leading, spacing: 8) {
          TextField("What it is, e.g. Her own colour", text: $extra.label)
          LabeledContent("Price (\(form.currencyCode.uppercased()))") {
            TextField("0", text: $extra.amount)
              .keyboardType(.decimalPad)
              .multilineTextAlignment(.trailing)
          }
          Picker("Charged", selection: $extra.per) {
            ForEach(ExtraPer.allCases) { Text($0.label).tag($0) }
          }
          .pickerStyle(.segmented)
          if extra.per == .each {
            TextField("What one is called, e.g. colour", text: $extra.eachLabel)
          }
          Button("Remove this extra", role: .destructive) {
            let id = extra.id
            form.extras.removeAll { $0.id == id }
          }
          .buttonStyle(.borderless)
        }
        .padding(.vertical, 4)
      }
      if form.extras.count < EnquiryQuoteRules.maxExtras {
        Button("+ Add an extra") { form.extras.append(QuoteFormExtra()) }
      }
    } header: {
      Text("Extras the producer can add")
    } footer: {
      Text("Optional. The producer ticks the ones they want when they accept, like \"her own colour\" +500 a colour.")
    }
  }

  private var deliverySection: some View {
    let readiness = current?.readiness
    return Section {
      LabeledContent("Ship to country") {
        TextField("IN", text: Binding(
          get: { form.destinationCountryCode.uppercased() },
          set: { form.destinationCountryCode = String($0.trimmingCharacters(in: .whitespaces).prefix(2)).lowercased() }
        ))
        .textInputAutocapitalization(.characters)
        .multilineTextAlignment(.trailing)
      }
      LabeledContent("City") {
        TextField("optional", text: $form.destinationCity).multilineTextAlignment(.trailing)
      }
      LabeledContent("Postal code") {
        TextField("optional", text: $form.destinationPostalCode).multilineTextAlignment(.trailing)
      }
      Picker("Freight", selection: $form.freightMode) {
        Text("Courier price").tag(FreightMode.auto)
        Text("I'll enter it").tag(FreightMode.hand)
      }
      .pickerStyle(.segmented)
      if form.freightMode == .auto {
        if readinessKey == nil {
          Text("The courier price appears here once the piece, quantity, weight and ship-to are filled in.")
            .font(.footnote).foregroundStyle(.secondary)
        } else if current == nil {
          HStack { ProgressView(); Text("Working out the courier price…").font(.footnote) }
        } else if let chosen = readiness?.freight?.chosen, let amount = chosen.amount {
          let grams = readiness?.freight?.total_weight_grams.map { " · \(Int($0)) g" } ?? ""
          LabeledContent((chosen.name ?? "Courier") + grams,
                         value: formatMoney(amount, currencyCode: chosen.currency_code ?? form.currencyCode))
        } else if current?.failed == true {
          Text("Could not reach the courier just now. It is checked again when you send.")
            .font(.footnote).foregroundStyle(.red)
        } else if let error = readiness?.freight?.error, !error.isEmpty {
          Text(error).font(.footnote).foregroundStyle(.red)
        }
      } else {
        LabeledContent("Freight (\(form.currencyCode.uppercased()))") {
          TextField("0", text: $form.freightAmount)
            .keyboardType(.decimalPad)
            .multilineTextAlignment(.trailing)
        }
        TextField("Where that figure came from, e.g. India Post counter price", text: $form.freightBasis)
      }
      ForEach(Array((readiness?.blockingIssues ?? []).enumerated()), id: \.offset) { _, issue in
        Text(issue.message ?? "This basket can't be quoted yet.").font(.footnote).foregroundStyle(.red)
      }
    } header: {
      Text("Delivery")
    } footer: {
      Text(EnquiryQuoteRules.isDomesticLane(origin: nil, destination: form.destinationCountryCode, currency: form.currencyCode)
           ? "No import duty or VAT number needed."
           : "Import duty and taxes are paid by the buyer on arrival. To include them, send the quote from partner web.")
    }
  }

  private var noteSection: some View {
    Section {
      TextField("Note to \(producer) (optional)", text: $form.partnerNote, axis: .vertical)
        .lineLimit(2...6)
    } header: {
      Text("Note and terms")
    } footer: {
      Text(EnquiryQuoteRules.defaultTermsSummary(ttlDays: form.ttlDays) + ". Your own default terms apply when you have set them.")
    }
  }

  private var freight: (amount: Double, currency: String)? {
    if form.freightMode == .hand {
      return EnquiryQuoteRules.handFreight(form).map { ($0, form.currencyCode) }
    }
    guard let chosen = current?.readiness?.freight?.chosen, let amount = chosen.amount else { return nil }
    return (amount, (chosen.currency_code ?? form.currencyCode).lowercased())
  }

  private var summarySection: some View {
    let totals = EnquiryQuoteRules.totals(
      form, lineInfo: lineInfo, rateOnFile: rateOnFile,
      freightAmount: freight?.amount, freightCurrency: freight?.currency, storeCurrency: storeCurrency)
    let blocking = current?.readiness?.blockingIssues ?? []
    let extrasMissing = EnquiryQuoteRules.extrasNeeded(form.extras)
    let needed = EnquiryQuoteRules.stillNeededText(
      missing, extrasMissing: extrasMissing, hasBlockingIssues: !blocking.isEmpty)
    let canSend = missing.isEmpty && extrasMissing.isEmpty && blocking.isEmpty && !sending
    let offered = EnquiryQuoteRules.buildExtras(form.extras)
    return Section("Summary") {
      if totals.lines.isEmpty {
        Text("Pick a product and a quantity.").font(.footnote).foregroundStyle(.secondary)
      }
      ForEach(totals.lines, id: \.variantId) { l in
        LabeledContent(
          "\(l.quantity) × \(l.title.isEmpty ? "—" : l.title)"
            + (l.unit.map { " × \(formatMoney($0, currencyCode: storeCurrency))" } ?? ""),
          value: l.subtotal.map { formatMoney($0, currencyCode: storeCurrency) } ?? "price needed")
      }
      LabeledContent("Freight", value: freight.map { formatMoney($0.amount, currencyCode: $0.currency) }
                     ?? (form.freightMode == .auto && readinessKey != nil && current == nil ? "working out…" : "not yet"))
      LabeledContent("Total so far") {
        Text(!totals.goodsKnown ? "—"
             : totals.total.map { formatMoney($0, currencyCode: storeCurrency) }
               ?? "\(formatMoney(totals.goodsTotal, currencyCode: storeCurrency)) + freight")
          .fontWeight(.semibold)
      }
      if !offered.isEmpty {
        ForEach(Array(offered.enumerated()), id: \.offset) { _, x in
          LabeledContent(x.label, value: "+ \(formatMoney(x.amount, currencyCode: form.currencyCode)) "
            + EnquiryQuoteRules.extraPerPhrase(ExtraPer(rawValue: x.per) ?? .piece, eachLabel: x.each_label))
        }
      }
      if !needed.isEmpty {
        Text("Still needed: \(needed)").font(.footnote).foregroundStyle(.red)
      }
      Button {
        Task { await send() }
      } label: {
        HStack {
          Spacer()
          if sending { ProgressView() } else { Text("Send quote to \(producer)").fontWeight(.semibold) }
          Spacer()
        }
      }
      .disabled(!canSend)
    }
  }

  private func sentSection(_ quoteID: String) -> some View {
    Section {
      Label("Quote sent to \(producer).", systemImage: "checkmark.circle.fill")
        .foregroundStyle(.green)
      Button("Open the quote") { showSent = true }
    }
  }

  private func fact(_ label: String, _ value: String, hint: String?) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(label).font(.caption).foregroundStyle(.secondary)
      Text(value).font(.subheadline.weight(.medium))
      if let hint { Text(hint).font(.caption2).foregroundStyle(.tertiary) }
    }
  }

  // MARK: Actions

  @MainActor
  private func load() async {
    loading = true
    errorText = nil
    do {
      guard let store = try await PartnerAPI.shared.partnerStores().first else {
        noStore = true
        loading = false
        return
      }
      storeCurrency = (store.defaultCurrency ?? "inr").lowercased()
      var seen = Set<String>()
      currencies = (store.supported_currencies ?? []).map { $0.currency_code.lowercased() }
        .filter { seen.insert($0).inserted }
      let list = try await PartnerAPI.shared.storeProducts(storeID: store.id)
      products = (list.products ?? []).filter { !($0.variants ?? []).isEmpty }
      form.currencyCode = storeCurrency
      // Preselect the one product that obviously matches the ask.
      if form.lines.first?.productId.isEmpty == true,
         let match = EnquiryQuoteRules.matchByTitle(enquiry.title, products, title: { $0.title }) {
        form.lines[0].productId = match.id
        if match.variants?.count == 1 { form.lines[0].variantId = match.variants?.first?.id ?? "" }
      }
      loading = false
    } catch {
      loading = false
      errorText = (error as? LocalizedError)?.errorDescription ?? "Couldn't load your store's products."
    }
  }

  /// The courier price, worked out live: debounced, and only once nothing is
  /// missing. A newer basket cancels this task.
  @MainActor
  private func checkLive(_ key: QuoteReadinessBody?) async {
    guard let key else { return }
    try? await Task.sleep(nanoseconds: 600_000_000)
    guard !Task.isCancelled else { return }
    do {
      let r = try await PartnerAPI.shared.quoteReadiness(key)
      guard !Task.isCancelled else { return }
      live = LiveCheck(key: key, readiness: r, failed: false)
    } catch {
      guard !Task.isCancelled else { return }
      live = LiveCheck(key: key, readiness: nil, failed: true)
    }
  }

  @MainActor
  private func send() async {
    sending = true
    defer { sending = false }
    let snapshot = form
    let body = EnquiryQuoteRules.buildReadinessBody(snapshot)
    // A preflight that cannot run must not block the send: the mint runs the
    // same check first.
    let check = try? await PartnerAPI.shared.quoteReadiness(body)
    if let check {
      live = LiveCheck(key: body, readiness: check, failed: false)
      if !check.isReady {
        actionError = "This quote can't be sent yet. See Delivery for the reasons."
        return
      }
    }
    do {
      let r = try await PartnerAPI.shared.mintQuote(EnquiryQuoteRules.buildMintBody(snapshot))
      NotificationCenter.default.post(name: .enquiryDidChange, object: nil)
      NotificationCenter.default.post(name: .quoteDidChange, object: nil)
      if let id = r.quote?.id, !id.isEmpty {
        sentQuoteID = id
        showSent = true
      } else {
        actionError = "The quote was sent, but the app couldn't open it. Find it under Quotes."
      }
    } catch {
      actionError = (error as? LocalizedError)?.errorDescription ?? "Could not send the quote."
    }
  }
}

private extension String {
  /// Trimmed, or nil when nothing is left.
  var quoteFormText: String? {
    let t = trimmingCharacters(in: .whitespacesAndNewlines)
    return t.isEmpty ? nil : t
  }
}
