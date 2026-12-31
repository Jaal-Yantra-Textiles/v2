import XCTest
@testable import JYTPartner

/// Work money reads in its own record's currency, and a job without a price
/// says what it should pay, never "₹0". Invented data.
final class WorkMoneyTests: XCTestCase {
  private func decode<T: Decodable>(_ json: String) throws -> T {
    let d = JSONDecoder()
    d.dateDecodingStrategy = .iso8601
    return try d.decode(T.self, from: Data(json.utf8))
  }

  private func order(_ extra: String) throws -> PartnerOrder {
    try decode(#"{"id":"o1","display_id":7,"status":"pending","created_at":"2026-06-01T00:00:00Z","order_kind":"design"\#(extra)}"#)
  }

  private func run(_ extra: String) throws -> ProductionRun {
    try decode(#"{"id":"r1","status":"in_progress"\#(extra)}"#)
  }

  func testAmountsReadInTheirOwnCurrency() {
    XCTAssertEqual(recordMoney(123_456, "inr"), "₹1,23,456")
    XCTAssertEqual(recordMoney(30, "AUD"), "A$30")
    XCTAssertEqual(recordMoney(12.5, "eur"), "€12.50")
    // Nobody said which: the plain number, never a guessed ₹.
    for code in [nil, "", "  ", "rupees", "₹"] {
      XCTAssertEqual(recordMoney(4000, code), "4,000")
    }
  }

  func testRunCurrencyPrefersWhatTheServerResolved() throws {
    XCTAssertEqual(try run(#","currency_code":"aud","cost_currency":null"#).moneyCode, "AUD")
    XCTAssertEqual(try run(#","cost_currency":"eur""#).moneyCode, "EUR")
    XCTAssertNil(try run("").moneyCode)
  }

  func testAnEstimateSaysItIsOne() throws {
    let o = try order(#","total":0,"currency_code":"inr","expected_pay":{"kind":"estimate","amount":4000,"amount_max":null,"currency_code":"inr","basis_text":"Your last price for this design: ₹200 a piece × 20 pieces"}"#)
    XCTAssertEqual(o.moneyLine.label, "Estimated pay")
    XCTAssertEqual(o.moneyLine.value, "₹4,000")
    XCTAssertEqual(o.moneyLine.note, "Your last price for this design: ₹200 a piece × 20 pieces. The final price is not agreed yet.")
    let range = ExpectedPay(kind: "estimate", amount: 4000, amount_max: 5000, currency_code: "aud")
    XCTAssertEqual(range.text, "A$4,000 – A$5,000")
    XCTAssertEqual(range.shortText, "From A$4,000")
    XCTAssertEqual(o.moneyLine.rowValue, "₹4,000")
  }

  func testWhatJobsLikeItPaidAndTheTopOfARateCard() throws {
    let others = try order(#","total":0,"expected_pay":{"kind":"estimate","basis":"platform_jobs","amount":1800,"amount_max":2200,"amount_is_max":false,"currency_code":"inr","basis_text":"Jobs like this usually paid ₹180 to ₹220 a piece"}"#).moneyLine
    XCTAssertEqual(others.value, "₹1,800 – ₹2,200")
    XCTAssertEqual(others.rowValue, "From ₹1,800")
    XCTAssertEqual(others.note, "Jobs like this usually paid ₹180 to ₹220 a piece. The final price is not agreed yet.")
    let card = try order(#","total":0,"expected_pay":{"kind":"estimate","basis":"own_rate","amount":4000,"amount_max":null,"amount_is_max":true,"currency_code":"inr"}"#).moneyLine
    XCTAssertEqual(card.value, "Up to ₹4,000")
    XCTAssertEqual(card.rowValue, "Up to ₹4,000")
    // An odd value for the flag never hides the figure.
    let odd = try order(#","total":0,"expected_pay":{"kind":"estimate","amount":4000,"amount_is_max":"yes","currency_code":"inr"}"#).moneyLine
    XCTAssertEqual(odd.value, "₹4,000")
  }

  func testTheAgreedOrFinalPriceReplacesTheEstimate() throws {
    let agreed = try order(#","total":0,"expected_pay":{"kind":"agreed","amount":5200,"currency_code":"inr","basis_text":"The agreed price for the job"}"#)
    XCTAssertEqual(agreed.moneyLine.label, "Agreed pay")
    XCTAssertEqual(agreed.moneyLine.note, "The agreed price for the job")
    let final = try order(#","total":5200,"currency_code":"aud","expected_pay":{"kind":"estimate","amount":4000,"currency_code":"inr"}"#)
    XCTAssertEqual(final.moneyLine, OrderMoney(label: "Total", longLabel: "Total", value: "A$5,200"))
  }

  func testNoEstimateMeansNoFigure() throws {
    // An older server, an explicit null, and shapes that make no sense.
    for extra in ["", #","expected_pay":null"#, #","expected_pay":"soon""#, #","expected_pay":{"amount":"4000","currency_code":"inr"}"#,
                  #","expected_pay":{"kind":"estimate","amount":0,"currency_code":"inr"}"#, #","expected_pay":{"kind":"estimate","amount":4000}"#] {
      XCTAssertEqual(try order(#","total":0"# + extra).moneyLine.value, "Price not set yet", extra)
      XCTAssertNil(try run(extra).expected_pay?.text, extra)
    }
    let cancelled: PartnerOrder = try decode(#"{"id":"o1","status":"canceled","total":0,"created_at":"2026-06-01T00:00:00Z","order_kind":"design"}"#)
    XCTAssertEqual(cancelled.moneyLine.value, "—")
    let sale: PartnerOrder = try decode(#"{"id":"o1","status":"pending","total":0,"currency_code":"inr","created_at":"2026-06-01T00:00:00Z","order_kind":"retail"}"#)
    XCTAssertEqual(sale.moneyLine.value, "₹0")
  }

  func testOnePaymentRequestIsInOneCurrency() throws {
    let make = { (id: String, code: String?) throws -> PayableRun in
      try self.decode(#"{"run_id":"\#(id)","design_id":"d"\#(code.map { #","currency_code":"\#($0)""# } ?? "")}"#)
    }
    let inr = try make("a", "inr"), aud = try make("b", "aud"), old = try make("c", nil)
    XCTAssertTrue(PaymentClaim.sameCurrency(inr, as: []))
    XCTAssertTrue(PaymentClaim.sameCurrency(inr, as: [try make("d", "INR")]))
    XCTAssertFalse(PaymentClaim.sameCurrency(aud, as: [inr]))
    XCTAssertTrue(PaymentClaim.sameCurrency(old, as: [old]))
  }

  func testAMaterialPriceNeedsACurrency() {
    var draft = LocalMaterialDraft()
    draft.name = "Sample cloth"
    XCTAssertNil(draft.problem)
    draft.priceText = "120"
    XCTAssertNotNil(draft.problem)
    draft.currency = "AUD"
    XCTAssertNil(draft.problem)
    XCTAssertEqual(draft.input()?.currency, "aud")
  }

  func testAnOfferIsInTheBillsCurrency() {
    let offer = try! decode(#"{"id":"of1","kind":"fixed_off","value":50,"status":"active"}"#) as PartnerBillingOffer
    XCTAssertEqual(PlanBilling.offerText(offer, currency: "aud"), "A$50 off your next bill")
  }
}
