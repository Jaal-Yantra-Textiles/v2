import XCTest
@testable import JYTPartner

/// Two-step sign-in set-up in the app (Profile → Two-step sign-in).
///
/// What must hold: the screen offers only what the server can do; the calls
/// are the website's, on the same routes with the same bodies; a wrong code
/// reads as a wrong code; and the secret is never printed.
final class TwoStepSetupTests: XCTestCase {
  private func status(
    _ status: String, available: Bool = true, enabled: String? = nil, pending: String? = nil
  ) -> TwoStepStatus {
    TwoStepStatus(available: available, status: status, enabled_factor_id: enabled, pending_factor_id: pending)
  }

  private func body(_ request: URLRequest) throws -> [String: String]? {
    try JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: String]
  }

  // MARK: - What the screen shows

  func testStatusAnswerIsRead() throws {
    let json = #"{"two_step":{"available":true,"status":"setting_up","enabled_factor_id":null,"pending_factor_id":"mfa_p"}}"#
    let parsed = try JSONDecoder().decode(TwoStepStatusResponse.self, from: Data(json.utf8))
    XCTAssertEqual(parsed.two_step, status("setting_up", pending: "mfa_p"))
  }

  func testOffOffersTurnOnAndUnavailableOffersNothing() {
    XCTAssertEqual(TwoStepSetup.screen(for: status("off")), .off)
    XCTAssertEqual(TwoStepSetup.screen(for: status("off", available: false)), .unavailable)
  }

  func testOnWinsOverNotAvailableSoItCanStillBeTurnedOff() {
    XCTAssertEqual(TwoStepSetup.screen(for: status("on", enabled: "mfa_1")), .on(factorId: "mfa_1"))
    XCTAssertEqual(
      TwoStepSetup.screen(for: status("on", available: false, enabled: "mfa_1")), .on(factorId: "mfa_1"))
    // On with no factor named: still "On", with nothing to send a turn-off for.
    XCTAssertEqual(TwoStepSetup.screen(for: status("on")), .on(factorId: nil))
  }

  func testHalfFinishedSetUpReadsAsOffAndIsClearedBeforeANewOne() {
    let half = status("setting_up", pending: "mfa_p")
    XCTAssertEqual(TwoStepSetup.screen(for: half), .off)
    XCTAssertEqual(TwoStepSetup.factorToClear(half), "mfa_p")
    XCTAssertNil(TwoStepSetup.factorToClear(status("off")))
    XCTAssertNil(TwoStepSetup.factorToClear(status("off", pending: "")))
  }

  func testLabelIsTheEmailElseTheAppName() {
    XCTAssertEqual(TwoStepSetup.label(email: "a@jyt.test"), "a@jyt.test")
    XCTAssertEqual(TwoStepSetup.label(email: nil), "JYT Partner")
    XCTAssertEqual(TwoStepSetup.label(email: "  "), "JYT Partner")
  }

  func testSecretIsShownInGroupsOfFour() {
    XCTAssertEqual(TwoStepSetup.groupSecret("ABCDEFGHIJ"), "ABCD EFGH IJ")
    XCTAssertEqual(TwoStepSetup.groupSecret("AB CD\nEFGH"), "ABCD EFGH")
    XCTAssertEqual(TwoStepSetup.groupSecret(""), "")
  }

  func testOnlyAnAuthenticatorAddressIsOpened() {
    XCTAssertNotNil(TwoStepSetup.authenticatorURL("otpauth://totp/JYT%20Partner:a%40jyt.test?secret=ABC&issuer=JYT%20Partner"))
    XCTAssertNil(TwoStepSetup.authenticatorURL("https://example.com/?secret=ABC"))
    XCTAssertNil(TwoStepSetup.authenticatorURL(""))
  }

  func testCodesAreCopiedOnePerLine() {
    XCTAssertEqual(TwoStepSetup.codesText(["aaaa-bbbb", "cccc-dddd"]), "aaaa-bbbb\ncccc-dddd")
  }

  func testSetUpNeverPrintsItsSecret() {
    let setup = TwoStepSetupStart(
      factorId: "mfa_1", secret: "TOPSECRETKEY", otpauthURL: "otpauth://totp/x?secret=TOPSECRETKEY")
    XCTAssertFalse("\(setup)".contains("TOPSECRETKEY"))
    XCTAssertFalse(String(describing: setup).contains("TOPSECRETKEY"))
  }

  // MARK: - What a refusal reads as

  func testWrongCodeReadsAsWrongCodeNotTheServersWords() {
    XCTAssertEqual(TwoStepSetup.confirmFailure(status: 400, message: "Invalid TOTP code"), TwoStepSetup.confirmWrongCode)
    XCTAssertEqual(
      TwoStepSetup.turnOffFailure(status: 400, message: "Invalid MFA verification code"),
      TwoStepSetup.turnOffWrongCode)
    XCTAssertEqual(
      TwoStepSetup.turnOffFailure(status: 400, message: "MFA verification code is required to disable MFA"),
      TwoStepSetup.turnOffWrongCode)
    // New recovery codes need a current code too (Medusa 2.24).
    XCTAssertEqual(
      TwoStepSetup.newCodesFailure(status: 400, message: "Invalid MFA verification code"),
      TwoStepSetup.newCodesWrongCode)
  }

  func testAnyOtherReasonTheServerGaveIsShownAsItIs() {
    let reason = "This set-up has already been finished or cancelled. Start again."
    XCTAssertEqual(TwoStepSetup.confirmFailure(status: 400, message: reason), reason)
    XCTAssertEqual(
      TwoStepSetup.failureText(status: 400, message: reason, fallback: TwoStepSetup.startFailed), reason)
  }

  func testNoReasonAServerFaultOrNoAnswerReadsAsThePlainLine() {
    XCTAssertEqual(TwoStepSetup.confirmFailure(status: 400, message: ""), TwoStepSetup.confirmFailed)
    XCTAssertEqual(TwoStepSetup.confirmFailure(status: 500, message: "An unknown error occurred."), TwoStepSetup.confirmFailed)
    XCTAssertEqual(TwoStepSetup.turnOffFailure(status: nil, message: ""), TwoStepSetup.turnOffFailed)
    XCTAssertEqual(TwoStepSetup.newCodesFailure(status: nil, message: ""), TwoStepSetup.newCodesFailed)
    let tooMany = "Too many failed MFA attempts. Try again later."
    XCTAssertEqual(TwoStepSetup.newCodesFailure(status: 400, message: tooMany), tooMany)
  }

  func testThrownErrorsAreReadTheSameWay() {
    XCTAssertEqual(
      TwoStepSetup.text(for: PartnerError.http(status: 400, message: "Invalid TOTP code"), TwoStepSetup.confirmFailure),
      TwoStepSetup.confirmWrongCode)
    XCTAssertEqual(
      TwoStepSetup.text(for: URLError(.notConnectedToInternet), TwoStepSetup.confirmFailure),
      TwoStepSetup.confirmFailed)
    // On, but no session came back: say to sign in again, not "try again".
    XCTAssertEqual(
      TwoStepSetup.text(for: TwoStepSetup.NoSession(), TwoStepSetup.confirmFailure), TwoStepSetup.noSessionMessage)
  }

  // MARK: - The calls (the website's, route for route)

  func testStartAsksForAnAuthenticatorSecretUnderTheAppsName() throws {
    let request = try PartnerAPI.twoStepStartRequest(label: "a@jyt.test")
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertTrue(request.url?.path.hasSuffix("/auth/mfa/factors") ?? false)
    XCTAssertEqual(try body(request), ["provider": "totp", "issuer": "JYT Partner", "label": "a@jyt.test"])
    // The bearer is added by the one authorised transport, not here.
    XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
  }

  func testHalfFinishedSetUpIsClearedWithAnEmptyBody() throws {
    let request = try PartnerAPI.twoStepClearRequest(factorId: "mfa_p")
    XCTAssertEqual(request.httpMethod, "DELETE")
    XCTAssertTrue(request.url?.path.hasSuffix("/auth/mfa/factors/mfa_p") ?? false)
    XCTAssertEqual(try body(request), [:])
    XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
  }

  func testConfirmGoesToOurOwnRouteWithTheFactorAndTheCode() throws {
    let request = try PartnerAPI.twoStepConfirmRequest(factorId: "mfa_1", code: " 123456 ")
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertTrue(request.url?.path.hasSuffix("/partners/me/two-step/confirm") ?? false)
    XCTAssertEqual(try body(request), ["factor_id": "mfa_1", "code": "123456"])
  }

  func testTurnOffSendsTheMethodAndTheCode() throws {
    let request = try PartnerAPI.twoStepTurnOffRequest(factorId: "mfa_1", method: .recoveryCode, code: " abcd-efgh ")
    XCTAssertEqual(request.httpMethod, "DELETE")
    XCTAssertTrue(request.url?.path.hasSuffix("/auth/mfa/factors/mfa_1") ?? false)
    XCTAssertEqual(try body(request), ["method": "recovery_code", "code": "abcd-efgh"])
  }

  /// Medusa 2.24 answers an empty body with a 400: `method` and `code` are required.
  func testNewRecoveryCodesSendTheMethodAndTheCode() throws {
    let request = try PartnerAPI.twoStepNewCodesRequest(method: .totp, code: " 123456 ")
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertTrue(request.url?.path.hasSuffix("/auth/mfa/recovery-codes") ?? false)
    XCTAssertEqual(try body(request), ["method": "totp", "code": "123456"])
    XCTAssertEqual(
      try body(PartnerAPI.twoStepNewCodesRequest(method: .recoveryCode, code: "abcd-efgh")),
      ["method": "recovery_code", "code": "abcd-efgh"])
  }
}
