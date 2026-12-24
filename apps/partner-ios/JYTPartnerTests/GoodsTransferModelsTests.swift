import XCTest
@testable import JYTPartner

final class GoodsTransferModelsTests: XCTestCase {
  private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(T.self, from: Data(json.utf8))
  }

  func testRunDecodesWithoutSendTo() throws {
    let run = try decode(ProductionRun.self, #"{"id":"prod_run_1","status":"completed"}"#)
    XCTAssertNil(run.send_to)
    let nulled = try decode(ProductionRun.self, #"{"id":"prod_run_1","send_to":null}"#)
    XCTAssertNil(nulled.send_to)
  }

  func testRunDecodesALocationDestination() throws {
    let run = try decode(ProductionRun.self, """
      {"id":"prod_run_1","status":"completed","send_to":{
        "kind":"location","name":"Dharamshala Warehouse","summary":"Dharamshala 176215",
        "location_id":"sloc_1","address_1":"Khanyara Road","address_2":null,
        "city":"Dharamshala","province":"HP","postal_code":"176215",
        "country_code":"in","phone":"9800000000","missing":[],"later_field":1}}
      """)
    let sendTo = try XCTUnwrap(run.send_to)
    XCTAssertFalse(sendTo.isCustomer)
    XCTAssertEqual(sendTo.displayName, "Dharamshala Warehouse")
    XCTAssertEqual(sendTo.addressLines, ["Khanyara Road", "Dharamshala, HP 176215"])
    XCTAssertTrue(sendTo.canBookCourier)
  }

  /// A destination of an unexpected shape must not stop the run decoding.
  func testAnOddSendToNeverFailsTheRun() throws {
    let run = try decode(ProductionRun.self, #"{"id":"prod_run_1","send_to":"sloc_1"}"#)
    XCTAssertNil(run.send_to?.kind)
    let typed = try decode(
      ProductionRun.self,
      #"{"id":"prod_run_1","send_to":{"kind":"customer","name":7,"missing":"phone"}}"#)
    XCTAssertEqual(typed.send_to?.displayName, "Customer")
    XCTAssertTrue(typed.send_to?.canBookCourier ?? false)
  }

  func testMissingFieldsBlockTheCourier() throws {
    let sendTo = try decode(RunSendTo.self, #"{"kind":"customer","missing":["pincode","phone"]}"#)
    XCTAssertFalse(sendTo.canBookCourier)
    XCTAssertEqual(sendTo.addressLines, [])
  }

  func testShowsOnlyForFinishedOrCompletedRuns() throws {
    func run(_ json: String) throws -> ProductionRun { try decode(ProductionRun.self, json) }
    XCTAssertTrue(RunSendOnwardsSection.shows(for: try run(#"{"id":"r","status":"completed"}"#)))
    XCTAssertFalse(RunSendOnwardsSection.shows(for: try run(#"{"id":"r","status":"in_progress"}"#)))
    XCTAssertFalse(RunSendOnwardsSection.shows(for: try run(#"{"id":"r","status":"cancelled"}"#)))
    var finished = try run(#"{"id":"r","status":"in_progress"}"#)
    finished.finished_at = Date()
    XCTAssertTrue(RunSendOnwardsSection.shows(for: finished))
    finished.status = "cancelled"
    XCTAssertFalse(RunSendOnwardsSection.shows(for: finished))
  }

  func testTransfersDecodeAndNameTheirDestination() throws {
    let response = try decode(RunGoodsTransfersResponse.self, """
      {"goods_transfers":[
        {"id":"gtrf_2","quantity":1,"from_location_id":"sloc_p","to_location_id":"sloc_1",
         "reason":"stock","status":"in_transit","carrier_state":"booked",
         "shipment":{"carrier":"delhivery","awb":"123","tracking_url":"https://t/123"}},
        {"id":"gtrf_1","quantity":"2","to_location_id":null,"to_order_id":"order_1",
         "reason":"customer","status":"draft","shipment":null}
      ]}
      """)
    let transfers = try XCTUnwrap(response.goods_transfers)
    let sendTo = RunSendTo(kind: "location", name: "Dharamshala Warehouse", location_id: "sloc_1")
    XCTAssertEqual(transfers[0].destinationText(sendTo: sendTo), "Dharamshala Warehouse")
    XCTAssertEqual(transfers[0].statusText, "On the way")
    XCTAssertEqual(transfers[0].shipment?.awb, "123")
    XCTAssertEqual(transfers[1].destinationText(sendTo: sendTo), "Customer")
    XCTAssertEqual(transfers[1].quantity?.value, 2)
    XCTAssertEqual(transfers[1].statusText, "Recorded")
  }

  func testTheBodyNeverCarriesADestinationAndOmitsBlanks() throws {
    let data = try JSONEncoder().encode(CreateRunTransferBody(weight_grams: 500))
    let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    XCTAssertEqual(Array(object.keys), ["weight_grams"])
  }

  func testDTDCIsOfferedFirstUnderPlainNames() {
    XCTAssertEqual(RunSendOnwardsCarriers.ids, ["dtdc", "delhivery", "shiprocket"])
    XCTAssertEqual(RunSendOnwardsCarriers.options.map(\.label), ["DTDC", "Delhivery", "Shiprocket"])
  }

  func testADTDCBookingNeedsAWeightTheRestDoNot() {
    XCTAssertTrue(RunSendOnwardsCarriers.needsWeight("dtdc"))
    XCTAssertFalse(RunSendOnwardsCarriers.isPackageReady(carrier: "dtdc", weightGrams: nil))
    XCTAssertFalse(RunSendOnwardsCarriers.isPackageReady(carrier: "dtdc", weightGrams: 0))
    XCTAssertTrue(RunSendOnwardsCarriers.isPackageReady(carrier: "dtdc", weightGrams: 750))
    XCTAssertTrue(RunSendOnwardsCarriers.isPackageReady(carrier: "delhivery", weightGrams: nil))
    XCTAssertTrue(RunSendOnwardsCarriers.isPackageReady(carrier: "shiprocket", weightGrams: nil))
    XCTAssertTrue(RunSendOnwardsCarriers.isPackageReady(carrier: nil, weightGrams: nil))
  }
}
