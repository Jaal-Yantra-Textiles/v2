import SwiftUI

/// Plan & billing (#2732) — the partner's current plan, active billing
/// offers and monthly bills with a Pay link while a bill is open. Changing
/// plan stays on the web portal. Mirrors the web Settings → Plan page.
struct PlanBillingView: View {
  @Environment(\.openURL) private var openURL

  @State private var subscription: PartnerSubscription?
  @State private var subscriptionLoaded = false
  @State private var subscriptionFailed = false
  @State private var bills: [PartnerBill] = []
  @State private var offers: [PartnerBillingOffer] = []
  @State private var loading = true
  @State private var billingFailed = false

  private var activeOffers: [PartnerBillingOffer] {
    offers.filter { $0.status == "active" }
  }

  var body: some View {
    JYTList {
      Section {
        PlanCard(subscription: subscription, loaded: subscriptionLoaded, failed: subscriptionFailed)
        VStack(alignment: .leading, spacing: 8) {
          Text("To change your plan, open Settings → Plan on partner.jaalyantra.com.")
            .font(.caption)
            .foregroundStyle(.secondary)
          Button {
            openURL(PlanBilling.changePlanURL)
          } label: {
            Label("Open partner.jaalyantra.com", systemImage: "safari")
              .font(.footnote)
          }
          .buttonStyle(.bordered)
        }
        .padding(.vertical, 4)
      } header: {
        Text("Current plan")
      }

      if !activeOffers.isEmpty {
        Section {
          ForEach(activeOffers) { offer in
            VStack(alignment: .leading, spacing: 2) {
              Text(PlanBilling.offerText(offer, currency: bills.first?.currency_code ?? subscription?.plan?.currency_code))
                .font(.subheadline.weight(.semibold))
              if let reason = offer.reason, !reason.isEmpty {
                Text(reason)
                  .font(.caption)
                  .foregroundStyle(.secondary)
              }
            }
            .padding(.vertical, 2)
          }
        } header: {
          Text("Your offers")
        }
      }

      Section {
        if billingFailed && bills.isEmpty {
          PartnerContentError(
            title: "Could not load your bills.",
            message: "Check your connection and try again."
          ) { Task { await load() } }
        } else if loading && bills.isEmpty {
          HStack {
            Spacer()
            ProgressView()
            Spacer()
          }
          .padding(.vertical, 16)
        } else if bills.isEmpty {
          Text("No bills yet. On a paid plan you get one bill on the 1st for the month before.")
            .font(.caption)
            .foregroundStyle(.secondary)
        } else {
          ForEach(bills) { bill in
            BillRow(bill: bill)
          }
        }
      } header: {
        Text("Monthly bills")
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Plan & billing")
    .navigationBarTitleDisplayMode(.inline)
    .refreshable { await load() }
    .task { await load() }
  }

  private func load() async {
    loading = true
    defer { loading = false }
    async let sub = try? PartnerAPI.shared.subscription()
    async let bill = Self.fetchBilling()

    if let response = await sub {
      subscription = response.subscription
      subscriptionFailed = false
    } else {
      subscriptionFailed = true
    }
    subscriptionLoaded = true

    switch await bill {
    case .success(let response):
      bills = response.bills ?? []
      offers = response.offers ?? []
      billingFailed = false
    case .failure:
      billingFailed = true
    }
  }

  private static func fetchBilling() async -> Result<PartnerBillingResponse, Error> {
    do {
      return .success(try await PartnerAPI.shared.billing())
    } catch {
      return .failure(error)
    }
  }
}

private struct PlanCard: View {
  let subscription: PartnerSubscription?
  let loaded: Bool
  let failed: Bool

  var body: some View {
    if let plan = subscription?.plan {
      VStack(alignment: .leading, spacing: 4) {
        Text(plan.name ?? "Plan")
          .font(.headline)
        Text(PlanBilling.planPrice(plan))
          .font(.title3.weight(.semibold))
          .foregroundStyle(Color.accentColor)
        if let end = subscription?.current_period_end {
          Text("Renews \(PlanBilling.longDate(end))")
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      }
      .padding(.vertical, 4)
    } else if loaded && failed {
      Text("Could not load your plan. Pull down to try again.")
        .font(.subheadline)
        .foregroundStyle(.secondary)
        .padding(.vertical, 4)
    } else if loaded {
      Text("No plan")
        .font(.headline)
        .foregroundStyle(.secondary)
        .padding(.vertical, 4)
    } else {
      ProgressView()
    }
  }
}

private struct BillStatusChip: View {
  let paid: Bool

  var body: some View {
    let tint: Color = paid ? .green : .orange
    Text(paid ? "Paid" : "To pay")
      .font(.caption2.weight(.semibold))
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(tint.opacity(0.15), in: Capsule())
      .foregroundStyle(tint)
  }
}

private struct BillRow: View {
  let bill: PartnerBill
  @Environment(\.openURL) private var openURL

  private var currency: String? { bill.currency_code }

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .firstTextBaseline) {
        Text(PlanBilling.monthTitle(bill.period_start))
          .font(.subheadline.weight(.semibold))
        BillStatusChip(paid: bill.isPaid)
        Spacer()
        Text(PlanBilling.money(bill.amount_due, currency))
          .font(.subheadline.weight(.semibold))
          .monospacedDigit()
      }

      VStack(spacing: 4) {
        ForEach(Array((bill.lines ?? []).enumerated()), id: \.offset) { _, line in
          amountRow(line.label, PlanBilling.lineAmount(line, currency))
        }
        amountRow("Total", PlanBilling.money(bill.total, currency), bold: true)
        if bill.deducted_amount > 0 {
          amountRow(
            "Taken from what JYT owed you",
            "− " + PlanBilling.money(bill.deducted_amount, currency))
        }
      }
      .padding(10)
      .background(JYTColor.fill, in: RoundedRectangle(cornerRadius: 8))

      if !bill.isPaid, let payURL = bill.pay_url, let url = URL(string: payURL) {
        Button {
          openURL(url)
        } label: {
          Text("Pay \(PlanBilling.money(bill.amount_due, currency))")
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.jytProminent)
        if let due = PlanBilling.dueDate(sentAt: bill.sent_at) {
          Text("Due \(PlanBilling.dayMonth(due)). Paid by bank? Reply to the bill email with the reference.")
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      }
      if bill.isPaid, let paidAt = bill.paid_at {
        Text("Paid on \(PlanBilling.dayMonth(paidAt))")
          .font(.caption)
          .foregroundStyle(.secondary)
      }
    }
    .padding(.vertical, 6)
  }

  private func amountRow(_ label: String, _ amount: String, bold: Bool = false) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      Text(label)
        .font(bold ? .caption.weight(.semibold) : .caption)
        .foregroundStyle(bold ? .primary : .secondary)
      Spacer()
      Text(amount)
        .font(bold ? .caption.weight(.semibold) : .caption)
        .foregroundStyle(bold ? .primary : .secondary)
        .monospacedDigit()
    }
  }
}
