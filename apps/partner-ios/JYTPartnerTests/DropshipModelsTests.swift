import XCTest
@testable import JYTPartner

final class DropshipModelsTests: XCTestCase {
  private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(T.self, from: Data(json.utf8))
  }

  func testOffStateDecodes() throws {
    let r = try decode(DropshipStateResponse.self, #"{"dropship":null}"#)
    XCTAssertNil(r.dropship)
    XCTAssertFalse(DropshipRules.isOn(r.dropship))
    XCTAssertEqual(DropshipRules.shipsFromLine(r.dropship), "Ships from your warehouse")
  }

  func testFullStateDecodesWithCutAndFixedPay() throws {
    let cut = try decode(DropshipStateResponse.self, """
    {"dropship":{"supplier_partner_id":"p_sup","supplier_name":"Test Weavers","location_id":"sloc_1",
     "shipping_profile_id":"sp_d","previous_shipping_profile_id":null,"enabled_at":"2026-12-21T00:00:00Z",
     "supplier_pay":{"mode":"cut","cut_percent":15},"future_field":[1,2]}}
    """)
    XCTAssertTrue(DropshipRules.isOn(cut.dropship))
    XCTAssertEqual(DropshipRules.shipsFromLine(cut.dropship), "Ships from Test Weavers")
    XCTAssertEqual(DropshipRules.payLine(cut.dropship?.supplier_pay),
                   "You keep 15% of the item price (before tax, after discounts); the maker is paid the rest.")
    let fixed = try decode(DropshipStateResponse.self, """
    {"dropship":{"supplier_partner_id":"p_sup","supplier_name":"Test Weavers","supplier_pay":{"mode":"fixed","amount":"450"}}}
    """)
    XCTAssertEqual(DropshipRules.payLine(fixed.dropship?.supplier_pay), "The maker is paid ₹450 a piece.")
    XCTAssertEqual(DropshipRules.payLine(nil),
                   "You keep 20% of the item price (before tax, after discounts); the maker is paid the rest.")
  }

  func testEnableResponseCarriesThePickupError() throws {
    let r = try decode(DropshipEnableResponse.self, """
    {"dropship":{"supplier_partner_id":"p_sup","supplier_name":"Test Weavers"},
     "pickup":{"registered":false,"name":null,"error":"No courier account"}}
    """)
    XCTAssertEqual(r.pickup?.error, "No courier account")
    XCTAssertTrue(DropshipRules.isOn(r.dropship))
  }

  func testMakersDecodeForANonProducer() throws {
    let r = try decode(DropshipMakersResponse.self, #"{"producer":false,"makers":[]}"#)
    XCTAssertEqual(r.producer, false)
    XCTAssertEqual(r.makers, [])
  }

  func testShowSection() {
    let on = DropshipState(supplier_partner_id: "p", supplier_name: "X")
    XCTAssertFalse(DropshipRules.showSection(routeExists: false, state: on, producer: true))
    XCTAssertFalse(DropshipRules.showSection(routeExists: true, state: nil, producer: false))
    XCTAssertTrue(DropshipRules.showSection(routeExists: true, state: nil, producer: true))
    XCTAssertTrue(DropshipRules.showSection(routeExists: true, state: on, producer: false))
  }

  private let makers: [DropshipMakersResponse.Maker] = [
    .init(id: "p_a", name: "Alpha Looms", city: "Jaipur", state: "Rajasthan", tags: ["block print"],
          record: .init(shipped: 0, avg_days_to_ship: nil)),
    .init(id: "p_b", name: "Beta Craft", city: "Srinagar", state: nil, tags: ["pashmina"],
          record: .init(shipped: 12, avg_days_to_ship: FlexibleDoubleTest.make(2.4))),
    .init(id: "p_c", name: "Gamma", city: nil, state: nil, tags: nil,
          record: .init(shipped: 1, avg_days_to_ship: FlexibleDoubleTest.make(0.5))),
  ]

  func testPreselectOnlyWhenTheSupplierIsListed() {
    XCTAssertEqual(DropshipRules.preselect(makers: makers, metadata: ["supplier_partner_id": .string("p_b")]), "p_b")
    XCTAssertNil(DropshipRules.preselect(makers: makers, metadata: ["supplier_partner_id": .string("p_zz")]))
    XCTAssertNil(DropshipRules.preselect(makers: makers, metadata: nil))
  }

  func testPlaceRecordAndFilter() {
    XCTAssertEqual(DropshipRules.place(makers[0]), "Jaipur, Rajasthan")
    XCTAssertEqual(DropshipRules.place(makers[2]), "")
    XCTAssertEqual(DropshipRules.recordLine(makers[0]), "New to drop-ship")
    XCTAssertEqual(DropshipRules.recordLine(makers[1]), "12 parcels shipped for sellers · usually ships in about 2 days")
    XCTAssertEqual(DropshipRules.recordLine(makers[2]), "1 parcel shipped for sellers · usually ships within a day")
    XCTAssertEqual(DropshipRules.filter(makers, query: "pashmina").map(\.id), ["p_b"])
    XCTAssertEqual(DropshipRules.filter(makers, query: " jaipur ").map(\.id), ["p_a"])
    XCTAssertEqual(DropshipRules.filter(makers, query: "").count, 3)
  }

  func testConfirmSaysWhatChanges() {
    let t = DropshipRules.confirmText("Beta Craft")
    XCTAssertTrue(t.contains("pincode"))
    XCTAssertTrue(t.contains("books the courier"))
    XCTAssertTrue(t.contains("shipping profile"))
  }

  func testProductMetadataDecodesForPreselect() throws {
    let r = try decode(ProductDetailResponse.self, #"{"product":{"id":"prod_1","metadata":{"supplier_partner_id":"p_b","n":3}}}"#)
    XCTAssertEqual(DropshipRules.preselect(makers: makers, metadata: r.product.metadata), "p_b")
  }

  // MARK: - Maker's pay: the web's rules (15–20% cut, or a fixed ₹ per piece)

  private func pay(_ mode: String?, cut: Double? = nil, amount: Double? = nil) -> DropshipState.SupplierPay {
    .init(mode: mode, cut_percent: cut.map(FlexibleDoubleTest.make), amount: amount.map(FlexibleDoubleTest.make))
  }
  private func on(_ pay: DropshipState.SupplierPay? = nil, id: String = "p_sup", name: String? = "Test Weavers") -> DropshipState {
    DropshipState(supplier_partner_id: id, supplier_name: name, supplier_pay: pay)
  }

  func testCutIsFifteenToTwentyPercentInTheWebsWords() {
    XCTAssertEqual(MakerPay.read(fixed: false, cutText: "15", amountText: ""), .ok(.cut(15)))
    XCTAssertEqual(MakerPay.read(fixed: false, cutText: " 20 ", amountText: ""), .ok(.cut(20)))
    XCTAssertEqual(MakerPay.read(fixed: false, cutText: "17.5", amountText: ""), .ok(.cut(17.5)))
    let bad = MakerPay.Read.bad("Your cut must be 15–20%.")
    for text in ["14.99", "20.01", "21", "0", "", "abc", "-17", "17,5", "nan"] {
      XCTAssertEqual(MakerPay.read(fixed: false, cutText: text, amountText: ""), bad, text)
    }
    // The amount box is ignored while the cut is chosen.
    XCTAssertEqual(MakerPay.read(fixed: false, cutText: "18", amountText: "junk"), .ok(.cut(18)))
  }

  func testFixedPriceIsRupeesAboveZeroToThePaisa() {
    XCTAssertEqual(MakerPay.read(fixed: true, cutText: "", amountText: "450"), .ok(.fixed(450)))
    XCTAssertEqual(MakerPay.read(fixed: true, cutText: "", amountText: "1,500"), .ok(.fixed(1500)))
    XCTAssertEqual(MakerPay.read(fixed: true, cutText: "", amountText: "99.994"), .ok(.fixed(99.99)))
    XCTAssertEqual(MakerPay.read(fixed: true, cutText: "", amountText: "0.01"), .ok(.fixed(0.01)))
    let bad = MakerPay.Read.bad("Enter the maker's price per piece.")
    for text in ["", "0", "0.004", "-5", "five", "inf", "1.2.3"] {
      XCTAssertEqual(MakerPay.read(fixed: true, cutText: "", amountText: text), bad, text)
    }
  }

  func testCurrentRuleFallsBackToTheTwentyPercentDefaultLikeTheServer() {
    XCTAssertEqual(MakerPay.current(nil), .cut(20))
    XCTAssertEqual(MakerPay.current(pay(nil)), .cut(20))
    XCTAssertEqual(MakerPay.current(pay("cut", cut: 15)), .cut(15))
    XCTAssertEqual(MakerPay.current(pay("cut", cut: 40)), .cut(20))
    XCTAssertEqual(MakerPay.current(pay("fixed", amount: 450)), .fixed(450))
    XCTAssertEqual(MakerPay.current(pay("fixed", amount: 0)), .cut(20))
    XCTAssertEqual(MakerPay.current(pay("fixed")), .cut(20))
    XCTAssertEqual(MakerPay.current(pay("share", cut: 15)), .cut(20))
  }

  func testTheBodySentIsTheServersSupplierPay() throws {
    func json(_ rule: MakerPayRule) throws -> [String: Any] {
      try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(rule)) as? [String: Any])
    }
    let cut = try json(.cut(17.5))
    XCTAssertEqual(cut["mode"] as? String, "cut")
    XCTAssertEqual(cut["cut_percent"] as? Double, 17.5)
    XCTAssertEqual(cut.count, 2)
    let fixed = try json(.fixed(450))
    XCTAssertEqual(fixed["mode"] as? String, "fixed")
    XCTAssertEqual(fixed["amount"] as? Double, 450)
    XCTAssertEqual(fixed.count, 2)
  }

  func testDescribeUsesTheWebsWords() {
    XCTAssertEqual(MakerPay.describe(.cut(17.5)),
                   "You keep 17.5% of the item price (before tax, after discounts); the maker is paid the rest.")
    XCTAssertEqual(MakerPay.describe(.fixed(450)), "The maker is paid ₹450 a piece.")
    XCTAssertEqual(MakerPay.saved, "Maker's pay saved. Orders already accepted keep their old figure.")
    XCTAssertEqual(MakerPay.paidWhen, "We pay the maker once the courier has the parcel.")
  }

  func testWorkedExampleTheSellerKeepsTheCutTheMakerGetsTheRest() {
    XCTAssertEqual(MakerPay.example(.cut(20), price: 2000, currencyCode: "inr"),
                   "On a ₹2,000 sale (before tax, no discount) the maker gets ₹1,600, you keep ₹400 before fees.")
    XCTAssertEqual(MakerPay.example(.cut(15), price: 1999, currencyCode: "INR"),
                   "On a ₹1,999 sale (before tax, no discount) the maker gets ₹1,699.15, you keep ₹299.85 before fees.")
    XCTAssertEqual(MakerPay.example(.cut(17.5), price: 120, currencyCode: "usd"),
                   "On a $120 sale (before tax, no discount) the maker gets $99, you keep $21 before fees. The maker is paid in rupees at the day's exchange rate.")
  }

  func testWorkedExampleAFixedPrice() {
    XCTAssertEqual(MakerPay.example(.fixed(500), price: 2000, currencyCode: "inr"),
                   "On a ₹2,000 sale (before tax, no discount) the maker gets ₹500, you keep ₹1,500 before fees.")
    XCTAssertEqual(MakerPay.example(.fixed(2500), price: 2000, currencyCode: "inr"),
                   "On a ₹2,000 sale (before tax, no discount) the maker gets ₹2,500. That is ₹500 more than the sale, so you lose money on each piece.")
    XCTAssertEqual(MakerPay.example(.fixed(500), price: 120, currencyCode: "usd"),
                   "The maker gets ₹500 a piece whatever the sale price. Your price is in USD, so what you keep depends on the day's exchange rate.")
  }

  func testNoExampleWithoutAPrice() {
    XCTAssertNil(MakerPay.example(.cut(20), price: nil, currencyCode: "inr"))
    XCTAssertNil(MakerPay.example(.cut(20), price: 0, currencyCode: "inr"))
    XCTAssertNil(MakerPay.example(.cut(20), price: 2000, currencyCode: nil))
  }

  func testExamplePriceIsTheFirstVariantsStoreCurrencyPrice() {
    let a = [VariantPrice(id: "p1", amount: 30, currency_code: "usd"), VariantPrice(id: "p2", amount: 2000, currency_code: "inr")]
    let b = [VariantPrice(id: "p3", amount: 2500, currency_code: "inr")]
    XCTAssertEqual(MakerPay.examplePrice([a, b], storeCurrency: "inr")?.id, "p2")
    XCTAssertEqual(MakerPay.examplePrice([a, b], storeCurrency: "usd")?.id, "p1")
    // A variant with no price is skipped; a region price is not a plain price.
    let none = [VariantPrice(id: "p0", amount: 900, currency_code: "inr", rules: ["region_id": "reg_1"])]
    XCTAssertEqual(MakerPay.examplePrice([none, b], storeCurrency: "inr")?.id, "p3")
    XCTAssertNil(MakerPay.examplePrice([none], storeCurrency: "inr"))
    XCTAssertNil(MakerPay.examplePrice([], storeCurrency: "inr"))
  }

  func testMakerPayConfirmSaysWhatChangesAndWhatDoesNot() {
    XCTAssertEqual(MakerPay.confirmText(maker: "Test Weavers", rule: .cut(15)),
                   "You will keep 15% of the item price (before tax, after discounts) and Test Weavers is paid the rest. This applies to orders the maker has not accepted yet. Orders already accepted keep their old figure. We pay the maker once the courier has the parcel.")
    XCTAssertEqual(MakerPay.confirmText(maker: "Test Weavers", rule: .fixed(450)),
                   "Test Weavers will be paid ₹450 a piece. This applies to orders the maker has not accepted yet. Orders already accepted keep their old figure. We pay the maker once the courier has the parcel.")
  }

  func testFreshReadBeforeSavingNothingIsSavedWhenTheMakerChanged() {
    XCTAssertNil(MakerPay.freshProblem(shownSupplierID: "p_sup", fresh: on()))
    XCTAssertEqual(MakerPay.freshProblem(shownSupplierID: "p_sup", fresh: nil),
                   "This product no longer ships from a maker, so there is no maker's pay to change. Nothing was saved.")
    XCTAssertEqual(MakerPay.freshProblem(shownSupplierID: "p_sup", fresh: on(id: "p_other", name: "Beta Craft")),
                   "This product now ships from Beta Craft. Close this and open it again to set their pay. Nothing was saved.")
  }

  func testSuccessOnlyWhenTheReadBackHoldsTheRuleThatWasSent() {
    XCTAssertNil(MakerPay.readBackProblem(sent: .cut(15), back: on(pay("cut", cut: 15))))
    XCTAssertNil(MakerPay.readBackProblem(sent: .fixed(450), back: on(pay("fixed", amount: 450))))
    // The server kept the old 20%: not a success.
    XCTAssertEqual(MakerPay.readBackProblem(sent: .cut(15), back: on(pay("cut", cut: 20))),
                   "Reading it back shows a different figure: You keep 20% of the item price (before tax, after discounts); the maker is paid the rest. Open the product again to check.")
    XCTAssertEqual(MakerPay.readBackProblem(sent: .fixed(450), back: on(pay("fixed", amount: 400))),
                   "Reading it back shows a different figure: The maker is paid ₹400 a piece. Open the product again to check.")
    // A cut is never "the same" as a fixed price of the same number.
    XCTAssertFalse(MakerPay.same(.cut(20), .fixed(20)))
    XCTAssertEqual(MakerPay.readBackProblem(sent: .cut(15), back: nil),
                   "Reading it back shows the product no longer ships from a maker. Open the product again to check.")
  }
}
