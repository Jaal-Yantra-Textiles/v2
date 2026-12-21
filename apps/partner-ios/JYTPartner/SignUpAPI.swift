import Foundation

/// Create a partner account — partner-ui's useRegisterPartner and the
/// Android app's PartnerApi.signUp, in the same order:
/// 1. POST /auth/partner/emailpass/register (the login identity)
/// 2. POST /auth/partner/emailpass for a token with no partner yet
/// 3. POST /partners with that token
/// 4. log in again: creating the partner marks a self-serve email verified,
///    so this usually signs straight in. Only if the server still asks for
///    verification is the email requested ("check your email").
/// The interim token is never stored: it carries no partner.
extension PartnerAPI {
  struct SignUpOutcome {
    let verificationRequired: Bool
  }

  func signUp(_ f: SignUpFields, termsVersion: String = SellerTerms.version) async throws -> SignUpOutcome {
    let email = f.email.trimmingCharacters(in: .whitespacesAndNewlines)
    let creds: [String: Any] = ["email": email, "password": f.password]

    do {
      _ = try await Self.unauthorizedPost("auth/partner/emailpass/register", body: creds)
    } catch PartnerError.http(_, let message) where message.localizedCaseInsensitiveContains("already exists") {
      // A retry after a half-finished sign-up: the login exists already.
      // Carry on — the login below checks the password.
    }

    let login = try await Self.unauthorizedPost("auth/partner/emailpass", body: creds)
    guard let interim = login["token"] as? String ?? login["access_token"] as? String else {
      throw PartnerError.invalidResponse
    }

    func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }
    var admin: [String: Any] = ["email": email]
    if !trimmed(f.firstName).isEmpty { admin["first_name"] = trimmed(f.firstName) }
    if !trimmed(f.lastName).isEmpty { admin["last_name"] = trimmed(f.lastName) }
    var partner: [String: Any] = [
      "name": trimmed(f.companyName),
      "admin": admin,
      // The screen only calls this once "I accept" is ticked.
      "terms": ["version": termsVersion, "accepted": true],
    ]
    if !trimmed(f.handle).isEmpty { partner["handle"] = trimmed(f.handle) }

    do {
      _ = try await Self.unauthorizedPost("partners", body: partner, token: interim)
    } catch PartnerError.http(_, let message)
      where message.localizedCaseInsensitiveContains("already authenticated as a partner") {
      // This login already has a partner (an earlier attempt got this far).
    }

    // The next login's token carries the partner — unless the server still
    // wants the email confirmed first.
    if try await self.login(email: email, password: f.password).verificationRequired {
      // Non-fatal: the "check your email" screen has a resend.
      try? await Self.requestVerification(token: interim, email: email)
      return SignUpOutcome(verificationRequired: true)
    }
    return SignUpOutcome(verificationRequired: false)
  }

  /// Resend the verification email: log in for a fresh interim token, then
  /// ask for the link. Returns false when the email is already verified.
  func resendVerification(email: String, password: String) async throws -> Bool {
    let login = try await Self.unauthorizedPost(
      "auth/partner/emailpass", body: ["email": email, "password": password])
    guard login["verification_required"] as? Bool == true else { return false }
    guard let interim = login["token"] as? String else { throw PartnerError.invalidResponse }
    try await Self.requestVerification(token: interim, email: email)
    return true
  }

  private static func requestVerification(token: String, email: String) async throws {
    _ = try await unauthorizedPost(
      "auth/verification/request",
      body: [
        "entity_id": email,
        "entity_type": "email",
        "code_provider": "token",
        "metadata": ["actor_type": "partner"],
      ],
      token: token)
  }

  /// A POST outside the stored session (no partner on it yet). Errors carry
  /// the server's message, the same shape the rest of the client throws.
  private static func unauthorizedPost(
    _ path: String, body: [String: Any], token: String? = nil
  ) async throws -> [String: Any] {
    var request = URLRequest(url: makeURL(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    let (data, response) = try await URLSession.shared.data(for: request)
    let parsed = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      throw PartnerError.http(
        status: status,
        message: parsed["message"] as? String ?? HTTPURLResponse.localizedString(forStatusCode: status))
    }
    return parsed
  }
}
