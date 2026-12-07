import SwiftUI

struct LoginView: View {
  @EnvironmentObject private var auth: AuthStore
  @State private var email = ""
  @State private var password = ""
  // Phone number + PIN (#2320).
  @State private var usePhone = false
  @State private var phone = ""
  @State private var pin = ""
  @State private var submitting = false
  @State private var errorText: String?

  var body: some View {
    VStack(spacing: 24) {
      Spacer()

      VStack(spacing: 10) {
        Image(systemName: "tshirt")
          .font(.system(size: 44))
          .foregroundStyle(Color.accentColor)
          .frame(width: 84, height: 84)
          .background(Color.accentColor.opacity(0.12))
          .clipShape(RoundedRectangle(cornerRadius: 20))
        Text("JYT Partner")
          .font(.largeTitle.bold())
        Text("Sign in to manage your design orders and production work.")
          .font(.subheadline)
          .foregroundStyle(.secondary)
          .multilineTextAlignment(.center)
          .padding(.horizontal, 32)
      }

      // Why we're here when the partner didn't sign out themselves.
      if let notice = auth.sessionNotice {
        Label(notice, systemImage: "clock.badge.exclamationmark")
          .font(.footnote)
          .foregroundStyle(.orange)
          .padding(.horizontal, 12)
          .padding(.vertical, 8)
          .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
          .padding(.horizontal, 24)
      }

      HStack(spacing: 4) {
        methodButton("Email", selected: !usePhone) { usePhone = false }
        methodButton("Phone", selected: usePhone) { usePhone = true }
      }

      VStack(spacing: 14) {
        if usePhone {
          VStack(alignment: .leading, spacing: 6) {
            Text("Phone number").font(.caption).foregroundStyle(.secondary)
            TextField("98765 43210", text: $phone)
              .keyboardType(.phonePad)
              .textContentType(.telephoneNumber)
              .padding(12)
              .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
          }
          VStack(alignment: .leading, spacing: 6) {
            Text("PIN").font(.caption).foregroundStyle(.secondary)
            SecureField("6-digit PIN", text: $pin)
              .keyboardType(.numberPad)
              .textContentType(.password)
              .onChange(of: pin) { value in
                let digits = String(value.filter(\.isNumber).prefix(6))
                if digits != value { pin = digits }
              }
              .padding(12)
              .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
          }
        } else {
          VStack(alignment: .leading, spacing: 6) {
            Text("Email").font(.caption).foregroundStyle(.secondary)
            TextField("you@example.com", text: $email)
              .textInputAutocapitalization(.never)
              .keyboardType(.emailAddress)
              .autocorrectionDisabled()
              .padding(12)
              .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
          }
          VStack(alignment: .leading, spacing: 6) {
            Text("Password").font(.caption).foregroundStyle(.secondary)
            SecureField("••••••••", text: $password)
              .padding(12)
              .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
          }
        }
        if let errorText {
          Text(errorText)
            .font(.footnote)
            .foregroundStyle(.red)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        Button {
          signIn()
        } label: {
          Group {
            if submitting {
              ProgressView().tint(.white)
            } else {
              Text("Sign in").fontWeight(.semibold)
            }
          }
          .frame(maxWidth: .infinity)
          .padding(.vertical, 6)
        }
        .buttonStyle(.borderedProminent)
        .disabled(submitting)
        if usePhone {
          Text("Set your phone number and PIN in your profile on the partner dashboard first. Forgot your PIN? Sign in with email and set a new one.")
            .font(.caption)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
        }
      }
      .padding(20)
      .background(
        RoundedRectangle(cornerRadius: 20)
          .fill(Color(.secondarySystemBackground))
      )
      .padding(.horizontal, 24)

      Spacer()
    }
    .animation(.easeOut(duration: 0.15), value: errorText)
    .onChange(of: usePhone) { _ in errorText = nil }
  }

  /// One option of the Email / Phone switch — the chosen one is tinted.
  @ViewBuilder
  private func methodButton(_ label: String, selected: Bool, action: @escaping () -> Void) -> some View {
    if selected {
      Button(label, action: action).buttonStyle(.bordered).fontWeight(.semibold)
    } else {
      Button(label, action: action).buttonStyle(.borderless).foregroundStyle(.secondary)
    }
  }

  private func signIn() {
    guard !submitting else { return }
    errorText = nil
    if usePhone {
      let phone = phone.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !phone.isEmpty, pin.count == 6 else {
        errorText = "Enter your phone number and 6-digit PIN."
        return
      }
      let pin = pin
      self.pin = ""
      run { try await auth.loginWithPhone(phone: phone, pin: pin) }
      return
    }
    let email = email.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !email.isEmpty, !password.isEmpty else {
      errorText = "Enter your email and password."
      return
    }
    run { try await auth.login(email: email, password: password) }
  }

  private func run(_ attempt: @escaping () async throws -> Void) {
    submitting = true
    Task {
      defer { submitting = false }
      do {
        try await attempt()
      } catch {
        errorText = (error as? LocalizedError)?.errorDescription
          ?? "Could not sign in. Check your connection and try again."
      }
    }
  }
}
