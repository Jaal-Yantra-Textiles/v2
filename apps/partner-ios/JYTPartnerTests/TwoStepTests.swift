import XCTest
@testable import JYTPartner

/// Two-step sign-in in the app (#2717 / #2937).
///
/// What must hold: a right password on an account with two-step on is NOT a
/// sign-in. The token in that answer is never read as a session; the app says
/// it can ask for the code (`x-jyt-two-step: 1`), and the code is checked with
/// the interim token on that one request.
final class TwoStepTests: XCTestCase {
  private func parse(_ json: String) -> [String: Any]? {
    try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
  }

  private let challengeAnswer =
    #"{"mfa_required":true,"token":"interim-token","mfa_challenge":{"id":"mfach_1","methods":["totp","recovery_code"]}}"#

  func testPlainTokenIsASignIn() {
    XCTAssertEqual(TwoStep.signInOutcome(parse(#"{"token":"t1"}"#)), .signedIn(token: "t1"))
  }

  func testChallengeAnswerIsACodeOwedNeverASignInThoughItCarriesAToken() {
    XCTAssertEqual(
      TwoStep.signInOutcome(parse(challengeAnswer)),
      .codeOwed(TwoStepPending(challengeId: "mfach_1", methods: [.totp, .recoveryCode], interimToken: "interim-token")))
  }

  func testHalfChallengeAnswerIsUnusableNeverASignIn() {
    // No challenge, no known method, no token: each must refuse.
    for body in [
      #"{"mfa_required":true,"token":"x"}"#,
      #"{"mfa_required":true,"token":"x","mfa_challenge":{"id":"c","methods":[]}}"#,
      #"{"mfa_required":true,"token":"x","mfa_challenge":{"id":"c","methods":["sms"]}}"#,
      #"{"mfa_required":true,"mfa_challenge":{"id":"c","methods":["totp"]}}"#,
    ] {
      XCTAssertEqual(TwoStep.signInOutcome(parse(body)), .unusable, body)
    }
    XCTAssertEqual(TwoStep.signInOutcome(nil), .unusable)
    XCTAssertEqual(TwoStep.signInOutcome([:]), .unusable)
  }

  func testUnverifiedEmailIsItsOwnAnswer() {
    XCTAssertEqual(TwoStep.signInOutcome(parse(#"{"verification_required":true,"token":"x"}"#)), .verifyEmail)
  }

  func testCodeIsReadyAtSixDigitsRecoveryCodeAtEightCharacters() {
    XCTAssertTrue(TwoStep.isCodeReady(.totp, "123456"))
    XCTAssertFalse(TwoStep.isCodeReady(.totp, "12345"))
    XCTAssertFalse(TwoStep.isCodeReady(.totp, "12345a"))
    XCTAssertTrue(TwoStep.isCodeReady(.recoveryCode, "abcd-efgh"))
    XCTAssertFalse(TwoStep.isCodeReady(.recoveryCode, "abc"))
  }

  func testRefusedCodeIsReadAsWrongSpentOrFailed() {
    XCTAssertEqual(TwoStep.verifyFailure(status: 400, message: "Invalid MFA code"), .wrongCode)
    XCTAssertEqual(TwoStep.verifyFailure(status: 400, message: "MFA challenge has expired"), .startAgain)
    XCTAssertEqual(TwoStep.verifyFailure(status: 400, message: "Too many attempts"), .startAgain)
    XCTAssertEqual(TwoStep.verifyFailure(status: 401, message: ""), .startAgain)
    XCTAssertEqual(TwoStep.verifyFailure(status: 500, message: ""), .failed)
    // No answer at all (network down): the challenge may still be good.
    XCTAssertEqual(TwoStep.verifyFailure(status: nil, message: ""), .failed)
    // #3016 — Medusa 2.24's exact words.
    XCTAssertEqual(TwoStep.verifyFailure(status: 400, message: "Invalid MFA challenge code"), .wrongCode)
    XCTAssertEqual(TwoStep.verifyFailure(status: 400, message: "MFA challenge has too many failed attempts"), .startAgain)
    XCTAssertEqual(TwoStep.verifyFailure(status: 400, message: "Recovery code is invalid or already used"), .wrongCode)
    // The per-person lockout is NOT "sign in again": that would not help for 15 minutes.
    XCTAssertEqual(
      TwoStep.verifyFailure(status: 400, message: "Too many failed MFA attempts. Try again later."),
      .locked("Too many failed MFA attempts. Try again later."))
    XCTAssertEqual(TwoStep.verifyFailure(status: 429, message: ""), .locked(TwoStep.lockedFallback))
  }

  func testASpentCodeIsExplainedByMethod() {
    XCTAssertTrue(TwoStep.wrongCodeMessage(for: .recoveryCode).contains("already used"))
    XCTAssertTrue(TwoStep.wrongCodeMessage(for: .totp).contains("next code"))
  }

  func testPendingStepNeverPrintsItsToken() {
    let pending = TwoStepPending(challengeId: "mfach_1", methods: [.totp], interimToken: "secret-interim")
    XCTAssertFalse("\(pending)".contains("secret-interim"))
  }

  func testSignInRequestSaysTheAppCanAskForTheCodeAndSendsNoToken() throws {
    let request = try PartnerAPI.signInRequest("auth/partner/emailpass", body: ["email": "a@jyt.test", "password": "pw"])
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.value(forHTTPHeaderField: "x-jyt-two-step"), "1")
    XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
    XCTAssertTrue(request.url?.path.hasSuffix("/auth/partner/emailpass") ?? false)
  }

  func testCodeIsCheckedWithTheInterimTokenOnTheChallengeRoute() throws {
    let pending = TwoStepPending(challengeId: "mfach_1", methods: [.totp, .recoveryCode], interimToken: "interim-token")
    let request = try PartnerAPI.twoStepVerifyRequest(pending, method: .recoveryCode, code: " abcd-efgh ")
    XCTAssertTrue(request.url?.path.hasSuffix("/auth/mfa/challenges/mfach_1/verify") ?? false)
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer interim-token")
    let body = try JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: String]
    XCTAssertEqual(body, ["method": "recovery_code", "code": "abcd-efgh"])
  }
}
