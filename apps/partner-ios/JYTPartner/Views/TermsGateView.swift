import SwiftUI

/// Checks once per sign-in whether the partner still has to accept the
/// current seller and maker terms (GET /partners/details → `terms`). A failed
/// check never blocks the app: the gate only shows on a clear
/// `needs_acceptance: true`.
@MainActor
final class TermsGate: ObservableObject {
  @Published var pending: SellerTermsStatus?
  private var checking = false

  func check() {
    guard !checking else { return }
    checking = true
    Task {
      defer { checking = false }
      if let terms = try? await PartnerAPI.shared.termsStatus(), terms.needs_acceptance {
        pending = terms
      } else {
        pending = nil
      }
    }
  }

  func reset() {
    pending = nil
  }
}

/// The blocking sheet shown until the current terms are accepted. It is
/// not dismissable by swipe; only a successful accept closes it.
struct TermsAcceptanceView: View {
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
          Text("Our seller and maker terms have changed")
            .font(.title2.weight(.bold))
          Text("Please read and accept the current terms to keep using JYT.")
            .font(.body)
            .foregroundStyle(.secondary)

          Button {
            if let url = URL(string: terms.url) { openURL(url) }
          } label: {
            Label("Read the terms", systemImage: "safari")
          }
          .buttonStyle(.bordered)

          Toggle(isOn: $agreed) {
            Text("I have read and accept the seller and maker terms")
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
      let result = try await PartnerAPI.shared.acceptTerms(version: terms.current_version)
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
