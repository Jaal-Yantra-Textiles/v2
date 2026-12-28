import CoreImage
import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Profile → Two-step sign-in: turn it on or off for the person signed in.
///
/// With it on, signing in takes the password AND a 6-digit code from an
/// authenticator app. It belongs to the person, not the partner: each team
/// member turns it on for their own sign-in. The twin of the web's
/// Settings → Security; the rules are in `TwoStepSetup`.
///
/// Nothing here prints or logs: the key, the QR address and the recovery
/// codes live in this screen's state and go nowhere else.
struct TwoStepSetupView: View {
  @EnvironmentObject private var auth: AuthStore

  @State private var status: TwoStepStatus?
  @State private var loading = true
  /// A set-up under way: the key is on screen and a first code is owed.
  @State private var setup: TwoStepSetupStart?
  /// Recovery codes being shown, this once.
  @State private var shownCodes: ShownCodes?
  @State private var starting = false
  @State private var actionError: String?
  @State private var notice: String?
  @State private var askingNewCodes = false
  @State private var turningOff = false

  var body: some View {
    Group {
      if let shownCodes {
        TwoStepCodesView(shown: shownCodes) {
          self.shownCodes = nil
          Task { await load() }
        }
      } else if let setup {
        TwoStepTurnOnView(setup: setup) {
          self.setup = nil
          Task { await load() }
        } onTurnedOn: { codes in
          self.setup = nil
          notice = "Two-step sign-in is on."
          shownCodes = ShownCodes(codes: codes, fresh: false)
        }
      } else {
        statusList
      }
    }
    .navigationTitle("Two-step sign-in")
    .navigationBarTitleDisplayMode(.inline)
    // The codes are left only through their own button.
    .navigationBarBackButtonHidden(shownCodes != nil)
    .task { await load() }
  }

  private var statusList: some View {
    JYTList {
      if let status {
        let screen = TwoStepSetup.screen(for: status)
        Section {
          Text(
            "After your password, ask for a 6-digit code from an authenticator app on your phone. Someone who learns your password still cannot sign in."
          )
          .font(.subheadline)
          .foregroundStyle(.secondary)
          HStack {
            Text("Status")
            Spacer()
            statusBadge(screen)
          }
          .accessibilityIdentifier("two-step-status")
          if let notice {
            Label(notice, systemImage: "checkmark.circle")
              .font(.footnote)
              .foregroundStyle(.green)
          }
        }

        switch screen {
        case .unavailable:
          Section {
            Text(
              "Two-step sign-in has not been switched on yet. Nothing is wrong with your account. Ask JYT support if you would like to use it."
            )
            .font(.subheadline)
            .accessibilityIdentifier("two-step-unavailable")
          }
        case .off:
          Section {
            Button {
              turnOn(status)
            } label: {
              HStack(spacing: 8) {
                if starting { ProgressView().tint(.white) }
                Text("Turn on")
              }
              .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(starting)
            .accessibilityIdentifier("two-step-turn-on")
            errorLine
          } footer: {
            Text("This covers your own sign-in. Each person on your team turns it on for themselves.")
          }
        case .on(let factorId):
          Section {
            Text(
              "If you lose your phone, a recovery code signs you in instead. Each works once. They were shown when you turned this on."
            )
            .font(.subheadline)
            .foregroundStyle(.secondary)
            Button {
              notice = nil
              askingNewCodes = true
            } label: {
              Text("Get new recovery codes")
            }
            .accessibilityIdentifier("two-step-new-codes")
          } header: {
            Text("Recovery codes")
          }
          Section {
            Button(role: .destructive) {
              actionError = nil
              turningOff = true
            } label: {
              Text("Turn off")
            }
            .disabled(factorId == nil)
            .accessibilityIdentifier("two-step-turn-off")
          } footer: {
            Text("This covers your own sign-in. Each person on your team turns it on for themselves.")
          }
        }
      } else if loading {
        HStack {
          Spacer()
          ProgressView()
          Spacer()
        }
        .padding(.vertical, 16)
      } else {
        PartnerContentError(
          title: "Could not check two-step sign-in.",
          message: "Check your connection and try again."
        ) { Task { await load() } }
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .refreshable { await load() }
    // The server asks for a current code before it replaces the recovery
    // codes (Medusa 2.24), so this collects one rather than a yes/no.
    .sheet(isPresented: $askingNewCodes) {
      TwoStepCodeSheet(
        title: "Get new recovery codes?",
        appBody:
          "Type the current 6-digit code from your authenticator app. Your old recovery codes stop working straight away.",
        recoveryBody: "Type one of your recovery codes. Your old recovery codes stop working straight away.",
        confirmLabel: "Get new codes",
        destructive: false,
        failure: TwoStepSetup.newCodesFailure
      ) { method, code in
        let codes = try await PartnerAPI.shared.newTwoStepRecoveryCodes(method: method, code: code)
        askingNewCodes = false
        shownCodes = ShownCodes(codes: codes, fresh: true)
      }
    }
    .sheet(isPresented: $turningOff) {
      if let status, case .on(let factorId?) = TwoStepSetup.screen(for: status) {
        TwoStepCodeSheet(
          title: "Turn off two-step sign-in",
          appBody:
            "Type the current 6-digit code from your authenticator app. After this, your password alone signs you in.",
          recoveryBody: "Type one of your recovery codes. After this, your password alone signs you in.",
          confirmLabel: "Turn off",
          destructive: true,
          failure: TwoStepSetup.turnOffFailure
        ) { method, code in
          try await PartnerAPI.shared.turnOffTwoStep(factorId: factorId, method: method, code: code)
          turningOff = false
          notice = "Two-step sign-in is off."
          Task { await load() }
        }
      }
    }
  }

  @ViewBuilder
  private var errorLine: some View {
    if let actionError {
      Text(actionError)
        .font(.footnote)
        .foregroundStyle(.red)
    }
  }

  @ViewBuilder
  private func statusBadge(_ screen: TwoStepSetup.Screen) -> some View {
    switch screen {
    case .on: PartnerBadge(label: "On", tone: .done)
    case .off: PartnerBadge(label: "Off", tone: .muted)
    case .unavailable: PartnerBadge(label: "Not available yet", tone: .muted)
    }
  }

  /// Security state: asked again every time the screen opens.
  private func load() async {
    loading = true
    defer { loading = false }
    do {
      status = try await PartnerAPI.shared.twoStepStatus()
    } catch {
      status = nil
    }
  }

  private func turnOn(_ status: TwoStepStatus) {
    guard !starting else { return }
    starting = true
    actionError = nil
    notice = nil
    let label = TwoStepSetup.label(email: auth.partnerMe?.admin?.email)
    Task {
      defer { starting = false }
      do {
        setup = try await PartnerAPI.shared.startTwoStep(
          label: label, pendingFactorId: TwoStepSetup.factorToClear(status))
      } catch {
        actionError = TwoStepSetup.text(for: error) { status, message in
          TwoStepSetup.failureText(status: status, message: message, fallback: TwoStepSetup.startFailed)
        }
        // A cleared half-finished set-up changes what the next try must send.
        await load()
      }
    }
  }

}

/// Recovery codes on screen. `fresh` = made again for an account already on.
private struct ShownCodes {
  let codes: [String]
  let fresh: Bool
}

// MARK: - Turning it on

/// Add JYT to the authenticator app, then type the first code it shows.
/// On a phone the app is usually on this same phone, so opening it comes
/// first; the QR code and the key are for an app somewhere else.
private struct TwoStepTurnOnView: View {
  let setup: TwoStepSetupStart
  let onCancel: () -> Void
  let onTurnedOn: ([String]) -> Void

  @State private var code = ""
  @State private var checking = false
  @State private var errorText: String?
  @State private var openError: String?
  @State private var keyCopied = false
  @State private var qr: UIImage?
  @FocusState private var codeFocused: Bool

  private var ready: Bool { TwoStep.isCodeReady(.totp, code) }

  var body: some View {
    JYTList {
      Section {
        Text(
          "Open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy or a similar one) and add JYT to it."
        )
        .font(.subheadline)
        .foregroundStyle(.secondary)
        Button {
          openAuthenticator()
        } label: {
          Label("Open in authenticator app", systemImage: "arrow.up.forward.app")
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .accessibilityIdentifier("two-step-open-app")
        if let openError {
          Text(openError)
            .font(.footnote)
            .foregroundStyle(.red)
        }
      } header: {
        Text("1. Add JYT to your authenticator app")
      }

      Section {
        if let qr {
          Image(uiImage: qr)
            .interpolation(.none)
            .resizable()
            .scaledToFit()
            .frame(width: 180, height: 180)
            .padding(8)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 8))
            .frame(maxWidth: .infinity)
            .accessibilityLabel("QR code for your authenticator app")
        }
        VStack(alignment: .leading, spacing: 8) {
          Text("Cannot scan? Type this key into the app instead:")
            .font(.subheadline)
            .foregroundStyle(.secondary)
          Text(TwoStepSetup.groupSecret(setup.secret))
            .font(.body.monospaced())
            .textSelection(.enabled)
            .accessibilityIdentifier("two-step-secret")
          Button {
            TwoStepClipboard.copy(setup.secret, expiresAfter: 5 * 60)
            keyCopied = true
          } label: {
            Label(keyCopied ? "Key copied" : "Copy key", systemImage: keyCopied ? "checkmark" : "doc.on.doc")
          }
          .buttonStyle(.bordered)
          .accessibilityIdentifier("two-step-copy-key")
        }
        .padding(.vertical, 4)
      } header: {
        Text("Authenticator app on another phone?")
      } footer: {
        Text("Scan this code with that phone.")
      }

      Section {
        Text(
          "Your app now shows a 6-digit code for JYT that changes every 30 seconds. Type the one it shows now. This turns two-step sign-in on."
        )
        .font(.subheadline)
        .foregroundStyle(.secondary)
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
          .disabled(checking)
          .accessibilityIdentifier("two-step-setup-code")
        if let errorText {
          Text(errorText)
            .font(.footnote)
            .foregroundStyle(.red)
        }
        Button {
          submit()
        } label: {
          HStack(spacing: 8) {
            if checking { ProgressView().tint(.white) }
            Text(checking ? "Checking…" : "Turn on")
          }
          .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .disabled(checking || !ready)
        .accessibilityIdentifier("two-step-setup-confirm")
      } header: {
        Text("2. Type the code from your app")
      }

      Section {
        Button("Cancel", role: .cancel) { onCancel() }
          .disabled(checking)
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .scrollDismissesKeyboard(.interactively)
    .task { qr = TwoStepQR.image(for: setup.otpauthURL) }
    .secretsGuarded()
  }

  private func openAuthenticator() {
    openError = nil
    guard let url = TwoStepSetup.authenticatorURL(setup.otpauthURL) else {
      openError = TwoStepSetup.noAuthenticatorApp
      return
    }
    // `open` answers false when no installed app takes `otpauth:` addresses.
    UIApplication.shared.open(url, options: [:]) { opened in
      if !opened { openError = TwoStepSetup.noAuthenticatorApp }
    }
  }

  private func submit() {
    guard !checking, ready else { return }
    let code = code
    checking = true
    errorText = nil
    Task {
      do {
        // The new session is stored inside this call, before it returns.
        let codes = try await PartnerAPI.shared.confirmTwoStep(factorId: setup.factorId, code: code)
        checking = false
        onTurnedOn(codes)
      } catch {
        checking = false
        // A wrong code stays on this step: clear it and ask again.
        self.code = ""
        errorText = TwoStepSetup.text(for: error, TwoStepSetup.confirmFailure)
        codeFocused = true
      }
    }
  }
}

// MARK: - Recovery codes

/// The recovery codes, shown this once. Left only through "Done", and only
/// after the person says they have saved them.
private struct TwoStepCodesView: View {
  let shown: ShownCodes
  let onDone: () -> Void

  @State private var saved = false
  @State private var copied = false

  var body: some View {
    JYTList {
      Section {
        if !shown.fresh {
          Label("Two-step sign-in is now on.", systemImage: "checkmark.circle")
            .font(.subheadline)
            .foregroundStyle(.green)
        }
        Text(
          shown.fresh
            ? "The old codes no longer work. Each new code works once. They are shown only this once, so copy them now."
            : "If you lose your phone, one of these codes signs you in instead of the app. Each code works once. They are shown only this once, so copy them now."
        )
        .font(.subheadline)
        .foregroundStyle(.secondary)
      } header: {
        Text(shown.fresh ? "Your new recovery codes" : "Save your recovery codes")
      }

      Section {
        ForEach(shown.codes, id: \.self) { code in
          Text(code)
            .font(.body.monospaced())
            .textSelection(.enabled)
        }
        Button {
          TwoStepClipboard.copy(TwoStepSetup.codesText(shown.codes), expiresAfter: nil)
          copied = true
        } label: {
          Label(copied ? "Codes copied" : "Copy codes", systemImage: copied ? "checkmark" : "doc.on.doc")
        }
        .buttonStyle(.bordered)
        .accessibilityIdentifier("two-step-copy-codes")
      }
      .accessibilityIdentifier("two-step-recovery-codes")

      Section {
        Toggle("I have saved these codes somewhere safe", isOn: $saved)
          .accessibilityIdentifier("two-step-codes-saved")
        Button {
          onDone()
        } label: {
          Text("Done").frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .disabled(!saved)
        .accessibilityIdentifier("two-step-setup-done")
      }
    }
    .listStyle(.insetGrouped)
      .jytListPage()
    .secretsGuarded()
  }
}

// MARK: - A current code first

/// The server asks for a current code before it turns two-step off or makes
/// new recovery codes: one from the app, or a recovery code when the phone
/// with the app is gone. The server checks the code; this only collects it.
private struct TwoStepCodeSheet: View {
  let title: String
  /// Shown above the 6-digit field.
  let appBody: String
  /// Shown above the recovery-code field.
  let recoveryBody: String
  let confirmLabel: String
  let destructive: Bool
  /// Reads a refusal into the line to show.
  let failure: (Int?, String) -> String
  /// Do the thing with this code. Throw to stay on this step.
  let action: @MainActor (TwoStepMethod, String) async throws -> Void

  @Environment(\.dismiss) private var dismiss
  @State private var method: TwoStepMethod = .totp
  @State private var code = ""
  @State private var busy = false
  @State private var errorText: String?
  @FocusState private var codeFocused: Bool

  private var isRecovery: Bool { method == .recoveryCode }
  private var ready: Bool { TwoStep.isCodeReady(method, code) }

  var body: some View {
    NavigationStack {
      JYTList {
        Section {
          Text(isRecovery ? recoveryBody : appBody)
          .font(.subheadline)
          .foregroundStyle(.secondary)
          if isRecovery {
            TextField("Recovery code", text: $code)
              .textInputAutocapitalization(.never)
              .autocorrectionDisabled()
              .font(.body.monospaced())
              .submitLabel(.go)
              .onSubmit { submit() }
              .focused($codeFocused)
              .disabled(busy)
              .accessibilityIdentifier("two-step-code-modal-recovery")
          } else {
            TextField("6-digit code", text: $code)
              .keyboardType(.numberPad)
              .textContentType(.oneTimeCode)
              .font(.title3.monospacedDigit())
              .onChange(of: code) { value in
                let digits = String(value.filter { ("0"..."9").contains($0) }.prefix(6))
                if digits != value { code = digits }
              }
              .focused($codeFocused)
              .disabled(busy)
              .accessibilityIdentifier("two-step-code-modal-code")
          }
          if let errorText {
            Text(errorText)
              .font(.footnote)
              .foregroundStyle(.red)
          }
        }

        Section {
          Button(role: destructive ? .destructive : nil) {
            submit()
          } label: {
            HStack(spacing: 8) {
              if busy { ProgressView() }
              Text(confirmLabel)
            }
            .frame(maxWidth: .infinity)
          }
          .disabled(busy || !ready)
          .accessibilityIdentifier("two-step-code-modal-confirm")
        }

        Section {
          Button {
            method = isRecovery ? .totp : .recoveryCode
            code = ""
            errorText = nil
            codeFocused = true
          } label: {
            Text(isRecovery ? "Use a code from the app" : "Lost your phone? Use a recovery code")
              .font(.subheadline)
          }
          .disabled(busy)
          .accessibilityIdentifier("two-step-code-modal-switch")
        }
      }
      .listStyle(.insetGrouped)
      .jytListPage()
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }
            .disabled(busy)
        }
      }
      .onAppear { codeFocused = true }
    }
    .interactiveDismissDisabled(busy)
  }

  private func submit() {
    guard !busy, ready else { return }
    let method = method
    let code = code
    busy = true
    errorText = nil
    Task {
      do {
        // Sent once and not kept: each code works one time.
        try await action(method, code)
        busy = false
      } catch {
        busy = false
        // A wrong code stays on this step: clear it and ask again.
        self.code = ""
        errorText = TwoStepSetup.text(for: error, failure)
        codeFocused = true
      }
    }
  }
}

// MARK: - Pieces

/// The QR code an authenticator app on another phone scans. Drawn on the
/// phone (CoreImage): the address holds the secret, so it never leaves it.
private enum TwoStepQR {
  static func image(for text: String) -> UIImage? {
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data(text.utf8)
    filter.correctionLevel = "M"
    guard let output = filter.outputImage else { return nil }
    // One module is one pixel as generated: scale up so it stays sharp.
    let scaled = output.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
    guard let cgImage = CIContext().createCGImage(scaled, from: scaled.extent) else { return nil }
    return UIImage(cgImage: cgImage)
  }
}

/// Copies a secret for pasting on THIS phone only: it is kept off the shared
/// (Handoff) clipboard, and the authenticator key also expires.
private enum TwoStepClipboard {
  static func copy(_ text: String, expiresAfter seconds: TimeInterval?) {
    var options: [UIPasteboard.OptionsKey: Any] = [.localOnly: true]
    if let seconds {
      options[.expirationDate] = Date().addingTimeInterval(seconds)
    }
    UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: text]], options: options)
  }
}

// MARK: - Keeping the key and the codes off other screens (#3016)

/// iOS cannot block a screenshot. What it can do cheaply:
/// - cover the key, the QR code and the recovery codes while the app is not
///   in front, so the app switcher's snapshot never shows them;
/// - cover them while the screen is being recorded or mirrored;
/// - after a screenshot, say plainly that it is in Photos and should go.
private struct SecretsGuard: ViewModifier {
  @Environment(\.scenePhase) private var scenePhase
  @State private var captured = UIScreen.main.isCaptured
  @State private var screenshotTaken = false

  func body(content: Content) -> some View {
    content
      .overlay {
        if TwoStepSetup.shouldHideSecrets(isActive: scenePhase == .active, isCaptured: captured) {
          ZStack {
            JYTColor.page
            Label(
              captured ? "Hidden while the screen is being recorded" : "Hidden while the app is in the background",
              systemImage: "eye.slash"
            )
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .padding()
          }
          .ignoresSafeArea()
          .accessibilityIdentifier("two-step-secrets-hidden")
        }
      }
      .onReceive(NotificationCenter.default.publisher(for: UIScreen.capturedDidChangeNotification)) { _ in
        captured = UIScreen.main.isCaptured
      }
      .onReceive(NotificationCenter.default.publisher(for: UIApplication.userDidTakeScreenshotNotification)) { _ in
        screenshotTaken = true
      }
      .alert("Screenshot saved", isPresented: $screenshotTaken) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(TwoStepSetup.screenshotWarning)
      }
  }
}

extension View {
  fileprivate func secretsGuarded() -> some View { modifier(SecretsGuard()) }
}
