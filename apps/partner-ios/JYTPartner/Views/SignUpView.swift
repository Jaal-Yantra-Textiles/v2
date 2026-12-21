import SwiftUI

/// Create a partner account: the web portal's /register wizard (#2939) and
/// the Android app's sign-up — Your business, About you, Sign-in details,
/// Our terms — then signed in, or "check your email" when the server still
/// wants the email confirmed. Same steps, wording and backend calls.
struct SignUpView: View {
  @EnvironmentObject private var auth: AuthStore
  let onClose: () -> Void

  @State private var step: SignUpStep = .business
  @State private var fields = SignUpFields()
  /// The handle follows the company name until the person types their own.
  @State private var handleEdited = false
  @State private var acceptedTerms = false
  @State private var errorText: String?
  @State private var submitting = false
  @State private var awaitingVerificationFor: String?
  @FocusState private var focus: Field?

  private enum Field { case company, handle, first, last, email, password }

  var body: some View {
    if let email = awaitingVerificationFor {
      CheckEmailView(email: email, password: fields.password, onSignIn: onClose)
    } else {
      wizard
    }
  }

  private var wizard: some View {
    AuthColumn {
      AuthHeader(title: "Become a partner", subtitle: "Create your partner account to get started.")
        .padding(.bottom, 4)
      StepMarker(step: step)

      stepFields
      errorLine
      actionRow
      AuthFooter(lead: "Already have an account?", action: "Log in", onTap: onClose)
    }
    .animation(.easeOut(duration: 0.15), value: step)
  }

  // Split out of `wizard`: one large view-builder closure crashed at
  // runtime in the simulator (EXC_BAD_ACCESS in a debug build).
  @ViewBuilder
  private var stepFields: some View {
  switch step {
  case .business:
    TextField("Company Name", text: $fields.companyName)
      .textInputAutocapitalization(.words)
      .textContentType(.organizationName)
      .focused($focus, equals: .company)
      .submitLabel(.next)
      .onSubmit { focus = .handle }
      .onChange(of: fields.companyName) { name in
        if !handleEdited { fields.handle = SignUpRules.suggestHandle(name) }
      }
      .authField()
    TextField("Company Handle", text: Binding(
      get: { fields.handle },
      set: { value in
        if value != fields.handle { handleEdited = true }
        fields.handle = value
      }))
      .textInputAutocapitalization(.never)
      .autocorrectionDisabled()
      .focused($focus, equals: .handle)
      .submitLabel(.next)
      .onSubmit { goNext() }
      .authField()
  case .aboutYou:
    TextField("First Name", text: $fields.firstName)
      .textContentType(.givenName)
      .focused($focus, equals: .first)
      .submitLabel(.next)
      .onSubmit { focus = .last }
      .authField()
    TextField("Last Name", text: $fields.lastName)
      .textContentType(.familyName)
      .focused($focus, equals: .last)
      .submitLabel(.next)
      .onSubmit { goNext() }
      .authField()
  case .signIn:
    TextField("Email", text: $fields.email)
      .textInputAutocapitalization(.never)
      .keyboardType(.emailAddress)
      .textContentType(.username)
      .autocorrectionDisabled()
      .focused($focus, equals: .email)
      .submitLabel(.next)
      .onSubmit { focus = .password }
      .authField()
    SecureField("Password", text: $fields.password)
      // Not .newPassword: its automatic strong-password cover took over the
      // field on the simulator and blocked typing a password of your own.
      .textContentType(.password)
      .focused($focus, equals: .password)
      .submitLabel(.next)
      .onSubmit { goNext() }
      .authField()
  case .terms:
    TermsSummary()
    // The whole line ticks the box.
    Button {
      acceptedTerms.toggle()
    } label: {
      HStack(alignment: .top, spacing: 8) {
        Image(systemName: acceptedTerms ? "checkmark.square.fill" : "square")
          .font(.title3)
          .foregroundStyle(acceptedTerms ? Color.primary : Color.secondary)
        Text("I have read and accept the seller and maker terms, including the visit to my location for handwoven products.")
          .font(.subheadline)
          .foregroundStyle(.secondary)
          .multilineTextAlignment(.leading)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(acceptedTerms ? .isSelected : [])
  }

  }

  @ViewBuilder
  private var errorLine: some View {
  if let errorText {
    Text(errorText)
      .font(.footnote)
      .foregroundStyle(.red)
      .frame(maxWidth: .infinity, alignment: .leading)
  }

  }

  private var actionRow: some View {
  HStack(spacing: 8) {
    if step != .business {
      Button("Back") { goBack() }.authSecondary()
    }
    if step.isLast {
      Button {
        create()
      } label: {
        HStack(spacing: 8) {
          if submitting {
            ProgressView().tint(Color(.systemBackground))
            Text("Creating your account…")
          } else {
            Text("Create Account")
          }
        }
        .frame(maxWidth: .infinity)
      }
      .authPrimary()
      .disabled(!acceptedTerms || submitting)
    } else {
      Button { goNext() } label: { Text("Continue").frame(maxWidth: .infinity) }
        .authPrimary()
    }
  }

  }

  private func goNext() {
    errorText = SignUpRules.problem(step, fields)
    guard errorText == nil else { return }
    step = step.next
    focus = firstField(of: step)
  }

  private func goBack() {
    errorText = nil
    step = step.previous
  }

  private func firstField(of step: SignUpStep) -> Field? {
    switch step {
    case .business: return .company
    case .aboutYou: return .first
    case .signIn: return .email
    case .terms: return nil
    }
  }

  private func create() {
    guard !submitting, acceptedTerms else { return }
    if let problem = SignUpRules.firstProblem(fields) {
      // An earlier step no longer passes: go back to it.
      step = problem.step
      errorText = problem.message
      return
    }
    errorText = nil
    submitting = true
    let fields = fields
    Task {
      defer { submitting = false }
      do {
        if try await auth.signUp(fields) {
          awaitingVerificationFor = fields.email.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        // Otherwise signed in: the root swaps to the app and this cover goes.
      } catch PartnerError.http(let status, _) where status == 401 {
        errorText = "That email already has an account with a different password. Log in instead."
      } catch PartnerError.invalidCredentials {
        errorText = "That email already has an account with a different password. Log in instead."
      } catch {
        errorText = (error as? LocalizedError)?.errorDescription ?? "Sign up failed."
      }
    }
  }
}

/// A bar per step, then "Step 2 of 4 · About you" (the web's StepMarker).
private struct StepMarker: View {
  let step: SignUpStep

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 4) {
        ForEach(SignUpStep.allCases, id: \.self) { s in
          Capsule()
            .fill(s.rawValue <= step.rawValue ? Color.accentColor : Color(.separator))
            .frame(height: 4)
        }
      }
      Text(step.marker)
        .font(.caption)
        .foregroundStyle(.secondary)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

/// "Before you join: our terms in short" — the web's seller-terms-summary.
private struct TermsSummary: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Before you join: our terms in short")
        .font(.subheadline.weight(.medium))
      ForEach(SellerTerms.points, id: \.title) { point in
        (Text("\(point.title). ").foregroundColor(.primary).fontWeight(.medium)
          + Text(point.body).foregroundColor(.secondary))
          .font(.caption)
      }
      Link("Read the full seller and maker terms", destination: SellerTerms.url)
        .font(.caption)
        .padding(.top, 2)
    }
    .padding(12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 8))
    .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(.separator), lineWidth: 1))
  }
}

/// After sign-up, when the server still wants the email confirmed — the
/// web's "Check your email" panel.
private struct CheckEmailView: View {
  let email: String
  let password: String
  let onSignIn: () -> Void
  @State private var note: String?
  @State private var sending = false

  var body: some View {
    AuthColumn {
      AuthHeader(
        title: "Check your email",
        subtitle: "We sent a verification link to \(email). Click it to activate your partner account, then sign in.")
      Text("Didn't get it? Check spam, or resend the link below. The link expires after a short while.")
        .font(.footnote)
        .foregroundStyle(.secondary)
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 8))
      if let note {
        Text(note).font(.footnote).foregroundStyle(.secondary)
      }
      Button {
        resend()
      } label: {
        Text(sending ? "Sending…" : "Resend verification email").frame(maxWidth: .infinity)
      }
      .authSecondary()
      .disabled(sending || password.isEmpty)
      Button(action: onSignIn) { Text("Go to sign in").frame(maxWidth: .infinity) }
        .authPrimary()
      AuthFooter(lead: "Already verified?", action: "Log in", onTap: onSignIn)
    }
  }

  private func resend() {
    sending = true
    Task {
      defer { sending = false }
      do {
        note = try await PartnerAPI.shared.resendVerification(email: email, password: password)
          ? "Sent again. Check your inbox and spam folder."
          : "Your email is already verified. Sign in."
      } catch {
        note = (error as? LocalizedError)?.errorDescription ?? "Could not resend. Try again in a minute."
      }
    }
  }
}
