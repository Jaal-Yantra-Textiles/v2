import SwiftUI

/// Sign in — laid out like the Android app's login: the app mark, the name,
/// one line, an Email / Phone switch, two boxed fields, a dark Sign in
/// button, then "New to … ? Create an account".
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
  @State private var showSignUp = false

  var body: some View {
    AuthColumn {
      AuthHeader(
        title: AppName.display,
        subtitle: "Sign in to manage your design orders and production work.")
        .padding(.bottom, 4)

      // Why we're here when the partner didn't sign out themselves.
      if let notice = auth.sessionNotice {
        Label(notice, systemImage: "clock.badge.exclamationmark")
          .font(.footnote)
          .foregroundStyle(.orange)
          .padding(.horizontal, 12)
          .padding(.vertical, 8)
          .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
      }

      HStack(spacing: 4) {
        methodButton("Email", selected: !usePhone) { usePhone = false }
        methodButton("Phone", selected: usePhone) { usePhone = true }
      }

      if usePhone {
        TextField("Phone number", text: $phone)
          .keyboardType(.phonePad)
          .textContentType(.telephoneNumber)
          .authField()
        SecureField("6-digit PIN", text: $pin)
          .keyboardType(.numberPad)
          .textContentType(.password)
          .onChange(of: pin) { value in
            let digits = String(value.filter(\.isNumber).prefix(6))
            if digits != value { pin = digits }
          }
          .authField()
      } else {
        TextField("Email", text: $email)
          .textInputAutocapitalization(.never)
          .keyboardType(.emailAddress)
          .textContentType(.username)
          .autocorrectionDisabled()
          .authField()
        SecureField("Password", text: $password)
          .textContentType(.password)
          .submitLabel(.go)
          .onSubmit { signIn() }
          .authField()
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
        HStack(spacing: 8) {
          if submitting {
            ProgressView().tint(Color(.systemBackground))
            Text("Signing in…")
          } else {
            Text("Sign in")
          }
        }
        .frame(maxWidth: .infinity)
      }
      .authPrimary()
      .disabled(submitting)

      // #2717 — new partners sign up in the app, as on Android.
      Button {
        errorText = nil
        showSignUp = true
      } label: {
        Text("New to \(AppName.display)? Create an account")
          .foregroundStyle(.secondary)
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(.plain)
      .padding(.top, 4)

      if usePhone {
        Text("Set your phone number and PIN in your profile on the partner dashboard first. Forgot your PIN? Sign in with email and set a new one.")
          .font(.caption)
          .foregroundStyle(.secondary)
          .multilineTextAlignment(.center)
      }
    }
    .animation(.easeOut(duration: 0.15), value: errorText)
    .onChange(of: usePhone) { _ in errorText = nil }
    .fullScreenCover(isPresented: $showSignUp) {
      SignUpView(onClose: { showSignUp = false })
        .environmentObject(auth)
    }
  }

  /// One option of the Email / Phone switch — the chosen one is a small
  /// white bordered button, the other plain (Android's MethodButton).
  @ViewBuilder
  private func methodButton(_ label: String, selected: Bool, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Text(label)
        .font(.subheadline.weight(.medium))
        .foregroundStyle(selected ? Color.primary : Color.secondary)
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(
          RoundedRectangle(cornerRadius: 8)
            .fill(selected ? Color(.systemBackground) : Color.clear))
        .overlay(
          RoundedRectangle(cornerRadius: 8)
            .stroke(selected ? Color(.separator) : Color.clear, lineWidth: 1))
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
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
