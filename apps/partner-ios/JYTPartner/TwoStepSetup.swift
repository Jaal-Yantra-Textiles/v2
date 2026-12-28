import Foundation

/// Two-step sign-in set-up (Profile → Two-step sign-in): the rules the screen
/// follows, with no view and no network in them, so they are tested as they
/// are. The twin of partner web's Settings → Security
/// (`routes/settings/security` and `hooks/api/two-step.tsx`).

/// `GET /partners/me/two-step`.
struct TwoStepStatus: Decodable, Equatable {
  /// False when the server has no key to store authenticator secrets with.
  var available: Bool
  /// "on" | "setting_up" | "off"
  var status: String
  var enabled_factor_id: String?
  var pending_factor_id: String?
}

struct TwoStepStatusResponse: Decodable {
  var two_step: TwoStepStatus
}

/// What starting the set-up returns. The secret and the address are shown on
/// the set-up screen and held in memory only.
struct TwoStepSetupStart: Equatable, CustomStringConvertible {
  let factorId: String
  /// The key to type by hand when the app cannot be opened or scanned.
  let secret: String
  /// What the QR code encodes, and what the authenticator app opens.
  let otpauthURL: String

  // Never print the secret (crash logs, debug output).
  var description: String { "TwoStepSetupStart(factorId: \(factorId))" }
}

enum TwoStepSetup {
  /// What the authenticator app shows as the account's owner.
  static let issuer = "JYT Partner"

  /// What the status part of the screen shows.
  enum Screen: Equatable {
    /// The server is not set up for it: say so, offer no button.
    case unavailable
    /// Explain it and offer "Turn on".
    case off
    /// On. `factorId` is what "Turn off" is sent for.
    case on(factorId: String?)
  }

  /// "On" wins over "not available": someone who turned it on before the
  /// server lost its key must still be able to turn it off. A half-finished
  /// set-up ("setting_up") reads as off: its secret is never shown again, so
  /// "Turn on" starts a new one.
  static func screen(for status: TwoStepStatus) -> Screen {
    if status.status == "on" { return .on(factorId: nonEmpty(status.enabled_factor_id)) }
    return status.available ? .off : .unavailable
  }

  /// The half-finished set-up to clear before a new one starts (the server
  /// allows only one at a time).
  static func factorToClear(_ status: TwoStepStatus) -> String? {
    nonEmpty(status.pending_factor_id)
  }

  /// What the authenticator app shows beside the code: the person's email,
  /// as the website sends.
  static func label(email: String?) -> String {
    nonEmpty(email?.trimmingCharacters(in: .whitespacesAndNewlines)) ?? issuer
  }

  /// The secret in groups of four, the way authenticator apps show it, so it
  /// can be typed by hand without losing your place.
  static func groupSecret(_ secret: String) -> String {
    let plain = secret.filter { !$0.isWhitespace }
    var groups: [String] = []
    var rest = Substring(plain)
    while !rest.isEmpty {
      groups.append(String(rest.prefix(4)))
      rest = rest.dropFirst(4)
    }
    return groups.joined(separator: " ")
  }

  /// The address the authenticator app opens. Only ever an `otpauth:` one:
  /// nothing else the server might send is handed to the system to open.
  static func authenticatorURL(_ otpauthURL: String) -> URL? {
    guard let url = URL(string: otpauthURL), url.scheme?.lowercased() == "otpauth" else { return nil }
    return url
  }

  /// Recovery codes as copied: one per line.
  static func codesText(_ codes: [String]) -> String {
    codes.joined(separator: "\n")
  }

  // MARK: - What a refusal reads as

  static let startFailed = "Could not start the set-up. Please try again."
  static let confirmWrongCode = "That code did not match. Wait for a new code and try again."
  static let confirmFailed = "Could not turn it on. Please try again."
  static let turnOffWrongCode = "That code did not match."
  static let turnOffFailed = "That did not work. Please try again."
  static let newCodesWrongCode = "That code did not match."
  static let newCodesFailed = "Could not make new codes. Please try again."
  static let noAuthenticatorApp =
    "No authenticator app opened. Install one (Google Authenticator, Microsoft Authenticator, Authy or a similar one), or copy the key below into it."
  /// Two-step went on but no session came back with it: the old session is
  /// refused from now on, so the next thing is signing in again.
  static let noSessionMessage =
    "Two-step sign-in is on, but the app could not keep you signed in. Sign in again with your code."

  struct NoSession: LocalizedError {
    var errorDescription: String? { TwoStepSetup.noSessionMessage }
  }

  /// The line to show for a refused request. A wrong code reads in our own
  /// words (the server's are "Invalid TOTP code"); any other reason the
  /// server gave for refusing (4xx) is shown as it is; with no reason, or a
  /// server fault, the plain fallback.
  /// `status` is nil when no HTTP answer came back at all.
  static func failureText(
    status: Int?, message: String, wrongCodeWords: [String] = [], wrongCode: String = "", fallback: String
  ) -> String {
    let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
    let lower = text.lowercased()
    if status != nil, wrongCodeWords.contains(where: { lower.contains($0) }) { return wrongCode }
    if let status, (400..<500).contains(status), !text.isEmpty { return text }
    return fallback
  }

  static func confirmFailure(status: Int?, message: String) -> String {
    failureText(
      status: status, message: message, wrongCodeWords: ["invalid"], wrongCode: confirmWrongCode,
      fallback: confirmFailed)
  }

  static func turnOffFailure(status: Int?, message: String) -> String {
    failureText(
      status: status, message: message, wrongCodeWords: ["invalid", "required"], wrongCode: turnOffWrongCode,
      fallback: turnOffFailed)
  }

  /// New recovery codes need a current code too (Medusa 2.24), so a wrong
  /// one reads the same as it does when turning off.
  static func newCodesFailure(status: Int?, message: String) -> String {
    failureText(
      status: status, message: message, wrongCodeWords: ["invalid", "required"], wrongCode: newCodesWrongCode,
      fallback: newCodesFailed)
  }

  /// The same, straight from a thrown error.
  static func text(for error: Error, _ read: (Int?, String) -> String) -> String {
    if error is NoSession { return noSessionMessage }
    if case PartnerError.http(let status, let message) = error { return read(status, message) }
    return read(nil, "")
  }

  private static func nonEmpty(_ value: String?) -> String? {
    guard let value, !value.isEmpty else { return nil }
    return value
  }

  /// #3016 — the key and the recovery codes are covered while the app is not
  /// in front (the app switcher snapshot) or the screen is being recorded.
  static func shouldHideSecrets(isActive: Bool, isCaptured: Bool) -> Bool {
    !isActive || isCaptured
  }

  static let screenshotWarning =
    "That screenshot is in your Photos and shows a secret. Once you have saved it somewhere safe, delete the screenshot."
}

