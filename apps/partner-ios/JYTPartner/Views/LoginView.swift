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
    // Two-step sign-in: the first step passed and a code is owed.
    if let pending = auth.twoStep {
      TwoStepStepView(pending: pending) { startAgainText in
        errorText = startAgainText
      }
    } else {
      signInForm
    }
  }

  private var signInForm: some View {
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

/// The second step of signing in: the 6-digit code from the authenticator
/// app, or a recovery code when the phone with the authenticator is lost.
///
/// Nothing is stored until the server accepts the code. Until then the
/// partner is not signed in, and going back simply drops the half-finished
/// sign-in.
struct TwoStepStepView: View {
  @EnvironmentObject private var auth: AuthStore
  let pending: TwoStepPending
  /// The challenge is spent: back on the password step, with this line shown.
  let onStartAgain: (String) -> Void

  @State private var method: TwoStepMethod
  @State private var code = ""
  @State private var checking = false
  @State private var errorText: String?
  @FocusState private var codeFocused: Bool

  init(pending: TwoStepPending, onStartAgain: @escaping (String) -> Void) {
    self.pending = pending
    self.onStartAgain = onStartAgain
    _method = State(initialValue: pending.methods.contains(.totp) ? .totp : .recoveryCode)
  }

  private var isRecovery: Bool { method == .recoveryCode }
  private var canSwitch: Bool { pending.methods.contains(.totp) && pending.methods.contains(.recoveryCode) }
  private var ready: Bool { TwoStep.isCodeReady(method, code) }

  var body: some View {
    AuthColumn {
      AuthHeader(
        title: "Enter your code",
        subtitle: isRecovery
          ? "Type one of your recovery codes. Each code works once."
          : "Open your authenticator app and type the 6-digit code it shows for JYT.")
        .padding(.bottom, 4)

      if isRecovery {
        TextField("Recovery code", text: $code)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
          .font(.body.monospaced())
          .submitLabel(.go)
          .onSubmit { submit() }
          .focused($codeFocused)
          .authField()
          .accessibilityIdentifier("two-step-recovery-input")
      } else {
        TextField("6-digit code", text: $code)
          .keyboardType(.numberPad)
          .textContentType(.oneTimeCode)
          .font(.title3.monospacedDigit())
          .onChange(of: code) { value in
            let digits = String(value.filter { ("0"..."9").contains($0) }.prefix(6))
            if digits != value {
              code = digits
              return
            }
            // Six digits typed (or filled in by the keyboard): send it, as the website does.
            if digits.count == 6 { submit() }
          }
          .focused($codeFocused)
          .authField()
          .accessibilityIdentifier("two-step-code-input")
      }

      if let errorText {
        Text(errorText)
          .font(.footnote)
          .foregroundStyle(.red)
          .frame(maxWidth: .infinity, alignment: .leading)
      }

      Button {
        submit()
      } label: {
        HStack(spacing: 8) {
          if checking {
            ProgressView().tint(Color(.systemBackground))
            Text("Checking…")
          } else {
            Text("Sign in")
          }
        }
        .frame(maxWidth: .infinity)
      }
      .authPrimary()
      .disabled(checking || !ready)

      if canSwitch {
        Button {
          method = isRecovery ? .totp : .recoveryCode
          code = ""
          errorText = nil
          codeFocused = true
        } label: {
          Text(isRecovery
            ? "Have your authenticator app? Use a code from it"
            : "Lost your authenticator? Use a recovery code")
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain)
        .disabled(checking)
      }

      Text("No authenticator and no recovery codes? Ask JYT support to reset two-step sign-in for you.")
        .font(.caption)
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)

      Button {
        auth.cancelTwoStep()
      } label: {
        Text("Back to sign in")
          .foregroundStyle(.secondary)
          .frame(maxWidth: .infinity)
      }
      .buttonStyle(.plain)
      .disabled(checking)
    }
    .animation(.easeOut(duration: 0.15), value: errorText)
    .onAppear { codeFocused = true }
  }

  private func submit() {
    guard !checking, ready else { return }
    let method = method
    let code = code
    checking = true
    errorText = nil
    Task {
      let failure = await auth.verifyTwoStep(method: method, code: code)
      checking = false
      switch failure {
      case .none:
        break
      case .startAgain:
        // AuthStore dropped the pending step; the password form says why.
        onStartAgain(TwoStep.startAgainMessage)
      case .wrongCode:
        self.code = ""
        errorText = TwoStep.wrongCodeMessage(for: method)
        codeFocused = true
      case .locked(let message):
        self.code = ""
        errorText = message
      case .failed:
        errorText = TwoStep.failedMessage
      }
    }
  }
}
