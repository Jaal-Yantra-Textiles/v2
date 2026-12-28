import SwiftUI

extension Notification.Name {
  /// Fired after a payment request is submitted or created so the list
  /// behind the detail screen reloads.
  static let paymentSubmissionDidMutate =
    Notification.Name("paymentSubmissionDidMutate")
}

/// Money + quantity formatting shared by the payment screens.
enum PaymentFormat {
  /// The default INR formatter is reused: a list of rows would otherwise
  /// build one formatter per row. Other currencies are rare — a throwaway
  /// formatter for those is fine.
  private static let inrFormat: NumberFormatter = {
    let formatter = NumberFormatter()
    formatter.numberStyle = .currency
    formatter.currencyCode = "INR"
    return formatter
  }()

  static func currency(_ amount: Double?, _ code: String? = nil) -> String {
    let resolved = (code ?? "INR").uppercased()
    let formatter: NumberFormatter
    if resolved == "INR" {
      formatter = inrFormat
    } else {
      formatter = NumberFormatter()
      formatter.numberStyle = .currency
      formatter.currencyCode = resolved
    }
    return formatter.string(from: NSNumber(value: amount ?? 0)) ?? "—"
  }

  static let dayFormat: DateFormatter = {
    let f = DateFormatter()
    f.dateFormat = "MMM d, yyyy"
    return f
  }()

  static func date(_ date: Date?) -> String {
    guard let date else { return "—" }
    return dayFormat.string(from: date)
  }

  static let quantityFormat: NumberFormatter = {
    let f = NumberFormatter()
    f.numberStyle = .decimal
    f.maximumFractionDigits = 3
    return f
  }()

  static func quantity(_ value: Double) -> String {
    quantityFormat.string(from: NSNumber(value: value)) ?? "—"
  }
}

// MARK: - Payments list

/// Payments — what the partner has asked to be paid for, and what has been
/// paid out. Drafts lead: the server prepares one when a run is completed
/// with a price, and it waits on the partner to submit it. Mirrors the
/// Android PaymentsScreen.
struct PaymentsView: View {
  @EnvironmentObject private var auth: AuthStore

  @State private var submissions: [PaymentSubmission] = []
  @State private var payouts: [PartnerPayment] = []
  @State private var loading = true
  @State private var errorText: String?
  /// Long histories (a partner can hold dozens of requests) start trimmed.
  @State private var allRequests = false
  @State private var allPaid = false

  private static let trim = 5

  private var drafts: [PaymentSubmission] {
    submissions.filter(\.isDraft)
  }

  /// A Paid request IS the payout now: settling marks it Paid and writes no
  /// payment row, so it lives under "Payments received", not among open
  /// requests.
  private var paid: [PaymentSubmission] {
    submissions.filter(\.isPaid).sorted {
      ($0.paid_at ?? $0.submitted_at ?? $0.created_at ?? .distantPast)
        > ($1.paid_at ?? $1.submitted_at ?? $1.created_at ?? .distantPast)
    }
  }

  private var rest: [PaymentSubmission] {
    submissions.filter { !$0.isDraft && !$0.isPaid }
  }

  var body: some View {
    JYTList {
      if let errorText, submissions.isEmpty {
        Section {
          PartnerContentError(
            title: "Couldn't load payments",
            message: errorText
          ) { Task { await load() } }
        }
      } else {
        if !drafts.isEmpty {
          Section {
            Text("Prepared when you completed the work. Check the amount and submit.")
              .font(.caption)
              .foregroundStyle(.secondary)
            ForEach(drafts) { submission in
              NavigationLink {
                PaymentSubmissionView(submissionID: submission.id)
              } label: {
                SubmissionRow(
                  submission: submission,
                  date: submission.submitted_at ?? submission.created_at)
              }
            }
          } header: {
            Text("Waiting for you to submit")
          }
        }

        Section {
          if rest.isEmpty {
            Text(paid.isEmpty
                 ? "No requests yet. Tap “Request payment” once work is completed."
                 : "Nothing waiting. Paid requests are under Payments received.")
              .font(.caption)
              .foregroundStyle(.secondary)
          }
          ForEach(allRequests ? rest : Array(rest.prefix(Self.trim))) { submission in
            NavigationLink {
              PaymentSubmissionView(submissionID: submission.id)
            } label: {
              SubmissionRow(
                submission: submission,
                date: submission.submitted_at ?? submission.created_at)
            }
          }
          if rest.count > Self.trim {
            Button(allRequests ? "Show fewer" : "Show all (\(rest.count))") {
              allRequests.toggle()
            }
            .font(.footnote)
          }
        } header: {
          Text("Payment requests")
        }

        Section {
          if paid.isEmpty && payouts.isEmpty {
            Text("No payments recorded yet.")
              .font(.caption)
              .foregroundStyle(.secondary)
          }
          ForEach(allPaid ? paid : Array(paid.prefix(Self.trim))) { submission in
            NavigationLink {
              PaymentSubmissionView(submissionID: submission.id)
            } label: {
              SubmissionRow(
                submission: submission,
                date: submission.paid_at ?? submission.submitted_at ?? submission.created_at)
            }
          }
          if paid.count > Self.trim {
            Button(allPaid ? "Show fewer" : "Show all (\(paid.count))") {
              allPaid.toggle()
            }
            .font(.footnote)
          }
          if !paid.isEmpty && !payouts.isEmpty {
            Text("Other payments")
              .font(.caption.weight(.semibold))
              .foregroundStyle(.secondary)
              .padding(.top, 4)
          }
          ForEach(payouts) { payment in
            PayoutRow(payment: payment)
          }
        } header: {
          Text("Payments received")
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .navigationTitle("Payments")
    .navigationBarTitleDisplayMode(.inline)
    .overlay {
      if loading && submissions.isEmpty && errorText == nil {
        ProgressView().controlSize(.large)
      }
    }
    .safeAreaInset(edge: .bottom) {
      VStack(spacing: 0) {
        Divider()
        NavigationLink {
          RequestPaymentView(preselectRunID: nil)
        } label: {
          Text("Request payment").frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .padding(16)
      }
      .background(.bar)
    }
    .refreshable { await load() }
    .task { await load() }
    .onReceive(NotificationCenter.default.publisher(
      for: .paymentSubmissionDidMutate)) { _ in
      Task { await load() }
    }
  }

  private func load() async {
    if submissions.isEmpty { loading = true }
    do {
      let api = PartnerAPI.shared
      submissions = try await api.paymentSubmissions().payment_submissions ?? []
      if let partnerID = auth.partnerMe?.partner_id {
        payouts = (try? await api.partnerPayments(partnerId: partnerID).payments) ?? []
      } else {
        payouts = []
      }
      errorText = nil
    } catch {
      if submissions.isEmpty { errorText = error.localizedDescription }
    }
    loading = false
  }
}

private struct SubmissionRow: View {
  let submission: PaymentSubmission
  let date: Date?

  var body: some View {
    HStack(spacing: 8) {
      VStack(alignment: .leading, spacing: 2) {
        Text(PaymentFormat.currency(submission.total_amount, submission.currency))
          .font(.body.weight(.semibold))
        Text(subtitle)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(1)
      }
      Spacer(minLength: 8)
      if let status = submission.displayStatus {
        PaymentStatusBadge(status: status)
      }
    }
    .padding(.vertical, 2)
  }

  /// Date first: a long design name would otherwise cut it off.
  private var subtitle: String {
    let items = submission.itemList
    var parts = [PaymentFormat.date(date)]
    if let first = items.first {
      parts.append(items.count > 1
                   ? "\(first.label) +\(items.count - 1)"
                   : first.label)
    }
    return parts.joined(separator: " · ")
  }
}

private struct PayoutRow: View {
  let payment: PartnerPayment

  var body: some View {
    HStack(spacing: 8) {
      VStack(alignment: .leading, spacing: 2) {
        Text(PaymentFormat.currency(payment.amount, payment.currency_code))
          .font(.body.weight(.semibold))
        Text(subtitle)
          .font(.caption)
          .foregroundStyle(.secondary)
      }
      Spacer(minLength: 8)
      if let status = payment.status {
        PaymentStatusBadge(status: status)
      }
    }
    .padding(.vertical, 2)
  }

  private var subtitle: String {
    var parts = [PaymentFormat.date(payment.payment_date ?? payment.created_at)]
    if let type = payment.payment_type {
      parts.append(type.replacingOccurrences(of: "_", with: " "))
    }
    return parts.joined(separator: " · ")
  }
}

// MARK: - One payment request

/// One payment request: its lines, where it stands, and — for a Draft — the
/// Submit action. Mirrors the Android PaymentSubmissionScreen.
struct PaymentSubmissionView: View {
  let submissionID: String

  @State private var submission: PaymentSubmission?
  @State private var errorText: String?
  @State private var notes = ""
  @State private var sending = false
  @State private var actionError: String?
  @State private var confirmSubmit = false

  var body: some View {
    Group {
      if let submission {
        detail(submission)
      } else if let errorText {
        ScrollView {
          PartnerContentError(
            title: "Couldn't load this request",
            message: errorText
          ) { Task { await load() } }
        }
      } else {
        ProgressView().controlSize(.large)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .jytPage()
    .navigationTitle(submission?.isDraft == true
                     ? "Payment request (draft)"
                     : "Payment request")
    .navigationBarTitleDisplayMode(.inline)
    .task { await load() }
    .safeAreaInset(edge: .bottom) {
      if submission?.isDraft == true {
        VStack(spacing: 0) {
          Divider()
          Button {
            confirmSubmit = true
          } label: {
            Text(sending ? "Submitting…" : "Submit for review")
              .frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .controlSize(.large)
          .disabled(sending)
          .padding(16)
        }
        .background(.bar)
      }
    }
    .alert(
      "Submit \(PaymentFormat.currency(submission?.total_amount, submission?.currency)) for review?",
      isPresented: $confirmSubmit
    ) {
      Button("Submit") { submit() }
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("Our team reviews it and pays it out. You can't change it from the app after this.")
    }
    .alert("Couldn't submit", isPresented: Binding(
      get: { actionError != nil },
      set: { if !$0 { actionError = nil } }
    )) {
      Button("OK") { actionError = nil }
    } message: {
      Text(actionError ?? "")
    }
  }

  @ViewBuilder
  private func detail(_ submission: PaymentSubmission) -> some View {
    JYTList {
      Section("Summary") {
        HStack {
          Text(PaymentFormat.currency(submission.total_amount, submission.currency))
            .font(.title2.weight(.bold))
          Spacer()
          if let status = submission.displayStatus {
            PaymentStatusBadge(status: status)
          }
        }
        if let submitted = submission.submitted_at {
          statRow("Submitted", PaymentFormat.date(submitted))
        }
        if let reviewed = submission.reviewed_at {
          statRow("Reviewed", PaymentFormat.date(reviewed))
        }
        if let paidAt = submission.paid_at {
          statRow("Paid", PaymentFormat.date(paidAt))
        }
        if submission.status == "Rejected" {
          Text("Rejected: \(submission.rejection_reason ?? "no reason given")")
            .font(.footnote)
            .foregroundStyle(.red)
        }
        if let notes = submission.notes,
           !notes.trimmingCharacters(in: .whitespaces).isEmpty {
          Text(notes)
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      }

      Section("What it pays for") {
        ForEach(Array(submission.itemList.enumerated()), id: \.offset) { pair in
          let line = pair.element
          HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
              Text(line.label)
                .font(.subheadline.weight(.medium))
              if let quantity = line.quantity, let unit = line.unit_amount {
                Text("\(PaymentFormat.quantity(quantity)) × \(PaymentFormat.currency(unit, submission.currency))")
                  .font(.caption)
                  .foregroundStyle(.secondary)
              }
            }
            Spacer(minLength: 8)
            Text(PaymentFormat.currency(line.amount, submission.currency))
              .font(.subheadline.weight(.semibold))
          }
        }
      }

      if submission.isDraft {
        Section("Note for the team (optional)") {
          TextField("Optional note", text: $notes, axis: .vertical)
            .lineLimit(3...6)
          Text("If the amount is wrong, don't submit — tell the team, or request payment on the partner website where you can change it.")
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
  }

  private func statRow(_ label: String, _ value: String) -> some View {
    HStack {
      Text(label)
        .font(.footnote)
        .foregroundStyle(.secondary)
      Spacer()
      Text(value)
        .font(.footnote.weight(.medium))
    }
  }

  private func load() async {
    do {
      submission = try await PartnerAPI.shared.paymentSubmission(id: submissionID)
      errorText = nil
    } catch {
      errorText = error.localizedDescription
    }
  }

  private func submit() {
    guard !sending else { return }
    sending = true
    Task {
      do {
        try await PartnerAPI.shared.submitPaymentSubmission(
          id: submissionID, notes: notes)
        await load()
        NotificationCenter.default.post(
          name: .paymentSubmissionDidMutate, object: nil)
      } catch {
        actionError = error.localizedDescription
      }
      sending = false
    }
  }
}

// MARK: - Request payment

/// Pick completed runs and ask to be paid for them. Amounts come from the
/// agreed rates; the app doesn't let a partner retype them (the website
/// does). Mirrors the Android RequestPaymentScreen.
struct RequestPaymentView: View {
  let preselectRunID: String?

  @Environment(\.dismiss) private var dismiss

  @State private var runs: [PayableRun] = []
  @State private var drafts: [PaymentSubmission] = []
  @State private var loading = true
  @State private var errorText: String?
  @State private var selected: Set<String>
  @State private var notes = ""
  @State private var sending = false
  @State private var actionError: String?
  @State private var confirm = false

  init(preselectRunID: String?) {
    self.preselectRunID = preselectRunID
    _selected = State(initialValue: preselectRunID.map { Set([$0]) } ?? [])
  }

  private var claimable: [PayableRun] {
    runs.filter(canPick)
  }

  /// A run in a Draft reads `billed` (the draft claims it), so it must be
  /// kept here explicitly: completion drafts nearly every run, and hiding
  /// them would leave this screen saying "Nothing to request yet" with the
  /// money sitting in an unsubmitted draft.
  private var other: [PayableRun] {
    runs.filter { !canPick($0) }
      .filter { $0.billing_status != "billed" || inDraft($0) }
  }

  private var chosen: [PayableRun] {
    runs.filter { selected.contains($0.run_id) }
  }

  private var total: Double {
    chosen.reduce(0) { $0 + PaymentClaim.lineAmount($1) }
  }

  var body: some View {
    Group {
      if loading && runs.isEmpty {
        ProgressView().controlSize(.large)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else if let errorText, runs.isEmpty {
        ScrollView {
          PartnerContentError(
            title: "Couldn't load your completed work",
            message: errorText
          ) { Task { await load() } }
        }
      } else if claimable.isEmpty && other.isEmpty {
        ScrollView {
          PartnerContentEmpty(
            icon: "banknote",
            title: "Nothing to request yet",
            subtitle: "Completed runs that haven't been paid for show up here.")
        }
      } else {
        JYTList {
          if !claimable.isEmpty {
            Section("Completed work") {
              ForEach(claimable) { run in
                runPicker(run)
              }
            }
            Section("Note for the team (optional)") {
              TextField("Optional note", text: $notes, axis: .vertical)
                .lineLimit(2...5)
            }
          }
          if !other.isEmpty {
            Section(claimable.isEmpty ? "Your completed work" : "Not from here") {
              ForEach(other) { run in
                VStack(alignment: .leading, spacing: 2) {
                  Text(run.design_name ?? "Design")
                    .font(.subheadline.weight(.medium))
                  // Runs of one design are otherwise indistinguishable.
                  Text(lineDescription(run))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                  Text(whyNot(run))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
                .padding(.vertical, 2)
              }
            }
          }
        }
        .listStyle(.insetGrouped)
      .jytListPage()
      }
    }
    .jytPage()
    .navigationTitle("Request payment")
    .navigationBarTitleDisplayMode(.inline)
    .safeAreaInset(edge: .bottom) {
      VStack(spacing: 0) {
        Divider()
        Button {
          confirm = true
        } label: {
          Text(buttonTitle)
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .disabled(chosen.isEmpty || sending)
        .padding(16)
      }
      .background(.bar)
    }
    .task { await load() }
    .alert("Request \(PaymentFormat.currency(total))?", isPresented: $confirm) {
      Button("Request") { request() }
      Button("Cancel", role: .cancel) {}
    } message: {
      Text("For \(designNames). It goes straight to our team for review.")
    }
    .alert("Couldn't send the request", isPresented: Binding(
      get: { actionError != nil },
      set: { if !$0 { actionError = nil } }
    )) {
      Button("OK") { actionError = nil }
    } message: {
      Text(actionError ?? "")
    }
  }

  private var buttonTitle: String {
    if sending { return "Sending…" }
    if chosen.isEmpty { return "Pick the work to be paid for" }
    return "Request \(PaymentFormat.currency(total))"
  }

  private var designNames: String {
    chosen.map { $0.design_name ?? "Design" }.joined(separator: ", ")
  }

  private func runPicker(_ run: PayableRun) -> some View {
    Button {
      if selected.contains(run.run_id) {
        selected.remove(run.run_id)
      } else {
        selected.insert(run.run_id)
      }
    } label: {
      HStack(spacing: 10) {
        Image(systemName: selected.contains(run.run_id)
              ? "checkmark.circle.fill"
              : "circle")
          .font(.title3)
          .foregroundStyle(selected.contains(run.run_id)
                           ? Color.accentColor
                           : Color.secondary)
        VStack(alignment: .leading, spacing: 2) {
          Text(run.design_name ?? "Design")
            .font(.subheadline.weight(.medium))
          Text(lineDescription(run))
            .font(.caption)
            .foregroundStyle(.secondary)
        }
        Spacer(minLength: 8)
        Text(PaymentFormat.currency(PaymentClaim.lineAmount(run)))
          .font(.subheadline.weight(.semibold))
      }
    }
    .buttonStyle(.plain)
  }

  // MARK: - Rules

  /// A run already in a Draft is submitted from that draft, never claimed twice.
  private func canPick(_ run: PayableRun) -> Bool {
    PaymentClaim.canClaim(run) && !inDraft(run)
  }

  private func inDraft(_ run: PayableRun) -> Bool {
    drafts.contains { $0.claimsRun(run.run_id) }
  }

  private func whyNot(_ run: PayableRun) -> String {
    if inDraft(run) {
      return "Request already prepared — go back to Payments and submit it."
    }
    // A missing price is the real blocker even when the design also has an
    // open request; saying "already requested" sends the partner looking for
    // a request that does not cover this run.
    if run.rate <= 0 && !run.derived {
      return "No agreed price yet. Ask the team to set one, or request it on the partner website."
    }
    if let reason = PaymentClaim.blockedReason(run) {
      return reason
    }
    if PaymentClaim.needsTypedPrice(run) {
      return "Part of this was already paid; the rest needs a price. Request it on the partner website."
    }
    return "No agreed price yet. Ask the team to set one, or request it on the partner website."
  }

  private func lineDescription(_ run: PayableRun) -> String {
    let pieces = "\(PaymentFormat.quantity(run.quantity)) pcs"
    let how = run.derived
      ? "agreed total"
      : "× \(PaymentFormat.currency(run.rate))"
    let done = run.completed_at.map {
      " · completed \(PaymentFormat.date($0))"
    } ?? ""
    return "\(pieces) \(how)\(done)"
  }

  // MARK: - Data

  private func load() async {
    if runs.isEmpty { loading = true }
    do {
      let api = PartnerAPI.shared
      runs = try await api.payableRuns().payable_runs ?? []
      let response = try? await api.paymentSubmissions()
      drafts = (response?.payment_submissions ?? []).filter(\.isDraft)
      // Only claimable runs stay ticked.
      selected = selected.filter { id in
        runs.contains { $0.run_id == id && canPick($0) }
      }
      errorText = nil
    } catch {
      if runs.isEmpty { errorText = error.localizedDescription }
    }
    loading = false
  }

  private func request() {
    guard !sending else { return }
    sending = true
    Task {
      do {
        try await PartnerAPI.shared.createPaymentSubmission(
          PaymentClaim.build(chosen, notes: notes))
        NotificationCenter.default.post(
          name: .paymentSubmissionDidMutate, object: nil)
        dismiss()
      } catch {
        actionError = error.localizedDescription
        await load()
      }
      sending = false
    }
  }
}
