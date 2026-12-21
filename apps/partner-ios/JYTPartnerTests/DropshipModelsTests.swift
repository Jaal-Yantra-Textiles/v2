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
}
