import SwiftUI

/// Checks once per sign-in whether the partner still has to accept the
/// current terms (GET /partners/details). Two documents, one at a time:
/// the seller and maker terms (`terms`) first, then — once those are
/// accepted or not needed — the terms for making and supplying for JYT
/// (`supply_terms`). A failed check never blocks the app: a gate only shows
/// on a clear `needs_acceptance: true`.
@MainActor
final class TermsGate: ObservableObject {
  @Published var pending: PendingTerms?
  /// The supply block from the last check, shown after the seller gate.
  private var queuedSupply: SellerTermsStatus?
  private var checking = false

  func check() {
    guard !checking else { return }
    checking = true
    Task {
      defer { checking = false }
      guard let all = try? await PartnerAPI.shared.allTermsStatus() else {
        pending = nil
        queuedSupply = nil
        return
      }
      let supply = all.supply_terms.flatMap { $0.needs_acceptance ? $0 : nil }
      if let seller = all.terms, seller.needs_acceptance {
        queuedSupply = supply
        pending = PendingTerms(doc: .seller, status: seller)
      } else {
        queuedSupply = nil
        pending = supply.map { PendingTerms(doc: .supply, status: $0) }
      }
    }
  }

  /// Called when the shown document was accepted: moves on to the supply
  /// terms if they are still owed, otherwise closes the gate.
  func accepted() {
    if pending?.doc == .seller, let supply = queuedSupply {
      queuedSupply = nil
      pending = PendingTerms(doc: .supply, status: supply)
    } else {
      queuedSupply = nil
      pending = nil
    }
  }

  func reset() {
    pending = nil
    queuedSupply = nil
  }
}

/// One terms document waiting for acceptance.
struct PendingTerms: Equatable {
  let doc: TermsDocument
  let status: SellerTermsStatus
}

/// The wording for each terms document the gate can show.
enum TermsDocument: String, Equatable {
  case seller
  case supply

  /// The `kind` sent to POST /partners/terms/accept.
  var kind: String { rawValue }

  var title: String {
    switch self {
    case .seller: return "Our seller and maker terms have changed"
    case .supply: return "Our terms for making for JYT"
    }
  }

  var subtitle: String {
    switch self {
    case .seller: return "Please read and accept the current terms to keep using JYT."
    case .supply:
      return "You make or supply goods for JYT. These terms cover quality checks, when you are paid, and our designs."
    }
  }

  var checkboxLabel: String {
    switch self {
    case .seller: return "I have read and accept the seller and maker terms"
    case .supply: return "I have read and accept the terms for making and supplying for JYT"
    }
  }

  /// A short plain summary shown above the link (bold title + body).
  var summary: [(title: String, body: String)] {
    switch self {
    case .seller: return []
    case .supply:
      return [
        ("Every job in writing",
         "Each order or production run shows what to make, how many, the price and the date. Accepting it in the portal or app is your agreement."),
        ("Quality check on arrival",
         "We check goods when they reach us. If pieces fail, you remake or repair them at your cost within the time we agree. If that can't be done, we don't pay for those pieces."),
        ("When you get paid",
         "Within 15 days of the goods reaching us and passing the quality check, for the pieces that passed."),
        ("Our designs stay ours",
         "Designs, patterns, samples and photos we give you belong to JYT (or our customer). Don't make or sell them for anyone else unless we agree in writing."),
        ("Our materials stay ours",
         "Use material we give you only for our job and return what's left."),
      ]
    }
  }
}

/// The blocking sheet shown until the current terms are accepted. It is
/// not dismissable by swipe; only a successful accept closes it.
struct TermsAcceptanceView: View {
  let doc: TermsDocument
  let terms: SellerTermsStatus
  let onAccepted: () -> Void

  @Environment(\.openURL) private var openURL
  @State private var agreed = false
  @State private var submitting = false
  @State private var errorText: String?

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 18) {
          Image(systemName: "doc.text")
            .font(.system(size: 40))
            .foregroundStyle(Color.accentColor)
          Text(doc.title)
            .font(.title2.weight(.bold))
          Text(doc.subtitle)
            .font(.body)
            .foregroundStyle(.secondary)

          if !doc.summary.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
              ForEach(Array(doc.summary.enumerated()), id: \.offset) { index, point in
                HStack(alignment: .top, spacing: 10) {
                  Text("\(index + 1).")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                  VStack(alignment: .leading, spacing: 2) {
                    Text(point.title)
                      .font(.subheadline.weight(.bold))
                    Text(point.body)
                      .font(.subheadline)
                      .foregroundStyle(.secondary)
                      .fixedSize(horizontal: false, vertical: true)
                  }
                }
              }
            }
          }

          Button {
            if let url = URL(string: terms.url) { openURL(url) }
          } label: {
            Label("Read the terms", systemImage: "safari")
          }
          .buttonStyle(.bordered)

          Toggle(isOn: $agreed) {
            Text(doc.checkboxLabel)
              .font(.subheadline)
          }
          .toggleStyle(CheckboxToggleStyle())
          .disabled(submitting)

          if let errorText {
            Text(errorText)
              .font(.footnote)
              .foregroundStyle(.red)
          }

          Button {
            Task { await accept() }
          } label: {
            HStack {
              if submitting { ProgressView().tint(.white) }
              Text("Accept")
            }
            .frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .controlSize(.large)
          .disabled(!agreed || submitting)
        }
        .padding(24)
      }
      .jytPage()
      .navigationBarTitleDisplayMode(.inline)
    }
    .interactiveDismissDisabled(true)
  }

  private func accept() async {
    submitting = true
    errorText = nil
    defer { submitting = false }
    do {
      // Always the server's own current version, never a hard-coded one.
      let result = try await PartnerAPI.shared.acceptTerms(
        version: terms.current_version, kind: doc.kind)
      if !result.needs_acceptance {
        onAccepted()
      } else {
        errorText = "The terms could not be recorded. Please try again."
      }
    } catch {
      errorText = error.localizedDescription
    }
  }
}

/// A square checkbox — iOS has no built-in one.
private struct CheckboxToggleStyle: ToggleStyle {
  func makeBody(configuration: Configuration) -> some View {
    Button {
      configuration.isOn.toggle()
    } label: {
      HStack(alignment: .top, spacing: 10) {
        Image(systemName: configuration.isOn ? "checkmark.square.fill" : "square")
          .font(.title3)
          .foregroundStyle(configuration.isOn ? Color.accentColor : .secondary)
        configuration.label
          .foregroundStyle(.primary)
          .multilineTextAlignment(.leading)
      }
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(configuration.isOn ? .isSelected : [])
  }
}
