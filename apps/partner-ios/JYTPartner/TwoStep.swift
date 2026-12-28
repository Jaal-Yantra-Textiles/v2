import Foundation

/// Two-step sign-in (authenticator-app codes): the rules the screens share.
/// Pure, so they are tested with no server. The twin of partner web's
/// `lib/two-step.ts` and Android's `TwoStep.kt`: keep the three in step.

/// The ways a second step can be done. The raw value is what the server reads.
enum TwoStepMethod: String, Equatable {
  case totp
  case recoveryCode = "recovery_code"
}

/// The first step passed and a code is owed. `interimToken` only lets the
/// code be checked: it is held in memory by the sign-in screen and never
/// put in the Keychain.
struct TwoStepPending: Equatable, CustomStringConvertible {
  let challengeId: String
  let methods: [TwoStepMethod]
  let interimToken: String

  // Never print the token (crash logs, debug output).
  var description: String { "TwoStepPending(challengeId: \(challengeId), methods: \(methods))" }
}

enum TwoStep {
  /// Sent on sign-in requests: "this build can ask for the code". Without it
  /// the server answers a phone app with "use the website instead".
  static let capableHeader = "x-jyt-two-step"

  /// What a sign-in answer from the server actually means.
  enum Outcome: Equatable {
    /// Fully signed in: store this token.
    case signedIn(token: String)
    /// The email is not verified yet (sign-in is gated on it).
    case verifyEmail
    /// First step passed; the token inside is only good for checking the code.
    case codeOwed(TwoStepPending)
    /// Nothing usable came back.
    case unusable
  }

  /// The trap: for an account with two-step sign-in on, a correct password is
  /// answered with HTTP 200 AND a token. That token belongs to nobody yet; it
  /// only lets the code be checked. Treating "there is a token" as "signed in"
  /// stores a session every screen then refuses. So the second step is looked
  /// for BEFORE the token, and a half answer is never read as signed in.
  static func signInOutcome(_ body: [String: Any]?) -> Outcome {
    guard let body else { return .unusable }
    let token = nonEmpty(body["token"]) ?? nonEmpty(body["access_token"])

    if body["verification_required"] as? Bool == true { return .verifyEmail }

    if body["mfa_required"] as? Bool == true {
      let challenge = body["mfa_challenge"] as? [String: Any]
      var methods: [TwoStepMethod] = []
      for raw in (challenge?["methods"] as? [Any]) ?? [] {
        if let text = raw as? String, let method = TwoStepMethod(rawValue: text), !methods.contains(method) {
          methods.append(method)
        }
      }
      guard let token, let id = nonEmpty(challenge?["id"]), !methods.isEmpty else { return .unusable }
      return .codeOwed(TwoStepPending(challengeId: id, methods: methods, interimToken: token))
    }
    if let token { return .signedIn(token: token) }
    return .unusable
  }

  /// Is this code complete enough to send? Six digits, or any recovery code.
  static func isCodeReady(_ method: TwoStepMethod, _ code: String) -> Bool {
    let c = code.trimmingCharacters(in: .whitespacesAndNewlines)
    switch method {
    case .totp: return c.count == 6 && c.allSatisfy { ("0"..."9").contains($0) }
    case .recoveryCode: return c.count >= 8
    }
  }

  /// What a refused code check means for the screen.
  enum VerifyFailure: Equatable {
    /// The challenge is spent (five minutes, five tries): password again.
    case startAgain
    /// The code was wrong: try another.
    case wrongCode
    /// Something else (network, server): try the same step again.
    case failed
    /// #3016 — too many wrong codes for this person: the server locks the
    /// second step for a while. Its own words are shown, as they are; signing
    /// in again would not help until the wait is over.
    case locked(String)
  }

  /// `status` is nil when no HTTP answer came back at all.
  static func verifyFailure(status: Int?, message: String) -> VerifyFailure {
    let text = message.lowercased()
    // Before "too many": the per-person lockout reads "Too many failed MFA
    // attempts. Try again later." (Medusa 2.24); a spent challenge does not.
    if status == 429 || text.contains("try again later") { return .locked(lockedMessage(message)) }
    let spent = ["expired", "too many", "not found", "already been completed"].contains { text.contains($0) }
    if status == 401 || spent { return .startAgain }
    let wrong = ["invalid", "not allowed", "already used"].contains { text.contains($0) }
    if status != nil, wrong { return .wrongCode }
    return .failed
  }

  static let startAgainMessage = "That took too long, or there were too many wrong codes. Sign in again."
  /// A code from the app is accepted once, so a reused one is refused too.
  static let wrongCodeMessage = "That code did not match. Wait for the next code from your app and try again."
  /// "Recovery code is invalid or already used": each one works once.
  static let wrongRecoveryCodeMessage = "That recovery code is wrong or was already used. Each code works once."
  static func wrongCodeMessage(for method: TwoStepMethod) -> String {
    method == .recoveryCode ? wrongRecoveryCodeMessage : wrongCodeMessage
  }
  static let lockedFallback = "Too many tries. Wait a few minutes, then try again."
  static func lockedMessage(_ server: String) -> String {
    let trimmed = server.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.isEmpty ? lockedFallback : trimmed
  }
  static let failedMessage = "Could not check the code. Please try again."

  private static func nonEmpty(_ value: Any?) -> String? {
    guard let text = value as? String, !text.isEmpty else { return nil }
    return text
  }
}
