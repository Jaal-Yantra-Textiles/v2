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
        "country_code":"in","phone":"9000000000","missing":[],"later_field":1}}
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

  // MARK: - The courier's word, and waiting for JYT

  func testAWaitingIndiaPostParcelNeverReadsAsBooked() throws {
    let page = try decode(RunGoodsTransfersResponse.self, """
      {"goods_transfers":[
        {"id":"gtrf_3","quantity":4,"to_location_id":"sloc_1","status":"draft",
         "carrier_state":"waiting_confirm",
         "shipment":{"carrier":"india_post","awb":null,"status":"booking_pending"},
         "courier_booking":{"state":"waiting_confirm","pickup_date":"2027-01-05","charged_to_you":null},
         "parcel":{"transfer_id":"gtrf_3","state":"not_sent","carrier_name":"India Post",
                   "tracking_number":null,"tracking_link":null,"tracking_available":false}}
      ],"india_post":{"first_date":"2027-01-05","today_before":"14:00","windows":["10:00 and 17:00"]}}
      """)
    let hop = try XCTUnwrap(page.goods_transfers?.first)
    XCTAssertTrue(hop.isWaitingForJYT)
    XCTAssertEqual(hop.statusText, "Waiting for JYT to confirm")
    XCTAssertEqual(hop.bookingNote, ParcelWords.waitingNote)
    XCTAssertNil(hop.trackingLink)
    XCTAssertEqual(page.india_post?.pickupHint, "The postman collects it from you between 10:00 and 17:00.")
    XCTAssertEqual(RunIndiaPostOffer().pickupHint, "The postman collects it from you.")
  }

  func testAConfirmedParcelShowsTheCouriersWordAndWhatToDo() throws {
    let hop = try decode(RunGoodsTransfer.self, """
      {"id":"gtrf_4","status":"draft","carrier_state":"booked",
       "shipment":{"carrier":"india_post","awb":"NA000000001IN","tracking_url":"https://track.example.com/NA000000001IN","status":"created"},
       "courier_booking":{"state":"confirmed","pickup_date":"2027-01-05"},
       "parcel":{"state":"sent","tracking_number":"NA000000001IN",
                 "tracking_link":"https://track.example.com/NA000000001IN","tracking_available":false}}
      """)
    XCTAssertFalse(hop.isWaitingForJYT)
    XCTAssertEqual(hop.statusText, "Tracking not available yet")
    XCTAssertEqual(
      hop.bookingNote,
      "Print the label, pack the parcel and keep it ready for the postman on 5 January 2027.")
    XCTAssertEqual(hop.trackingLink?.absoluteString, "https://track.example.com/NA000000001IN")
  }

  func testTheCouriersStatesReadAsOnThePartnerWeb() throws {
    func hop(_ state: String, status: String = "in_transit") throws -> RunGoodsTransfer {
      try decode(RunGoodsTransfer.self, """
        {"id":"g","status":"\(status)","carrier_state":"booked",
         "shipment":{"carrier":"dtdc","awb":"D1"},
         "parcel":{"state":"\(state)","tracking_number":"D1","tracking_available":true}}
        """)
    }
    XCTAssertEqual(try hop("sent").statusText, "Sent")
    XCTAssertEqual(try hop("on_the_way").statusText, "On the way")
    XCTAssertEqual(try hop("out_for_delivery").statusText, "Out for delivery")
    XCTAssertEqual(try hop("delivered_not_counted").statusText, "Delivered, not counted in yet")
    XCTAssertEqual(try hop("received", status: "delivered").statusText, "Received")
    XCTAssertEqual(try hop("lost", status: "delivered").statusText, "Lost on the way")
    // A state this app does not know falls back to the hop's own status.
    XCTAssertEqual(try hop("held_at_customs").statusText, "On the way")
    // A cancelled hop is cancelled, whatever the courier row still says.
    XCTAssertEqual(try hop("sent", status: "cancelled").statusText, "Cancelled")
    XCTAssertNil(try hop("sent", status: "cancelled").bookingNote)
  }

  func testAReceivedParcelNeverSaysTrackingNotAvailable() {
    XCTAssertEqual(
      ParcelWords.status(state: "received", trackingNumber: "N1", trackingAvailable: false), "Received")
    XCTAssertEqual(
      ParcelWords.status(state: "sent", trackingNumber: "  ", trackingAvailable: false), "Sent")
    XCTAssertEqual(
      ParcelWords.status(state: "sent", trackingNumber: "N1", trackingAvailable: nil), "Sent")
    XCTAssertNil(ParcelWords.status(state: nil, trackingNumber: "N1", trackingAvailable: false))
  }

  func testOnlyAnHttpsLinkWithoutALoginCanBeOpened() {
    XCTAssertNotNil(ParcelWords.safeLink("https://track.example.com/a?b=1"))
    XCTAssertNil(ParcelWords.safeLink("http://track.example.com/a"))
    XCTAssertNil(ParcelWords.safeLink("javascript:alert(1)"))
    XCTAssertNil(ParcelWords.safeLink("https://user:secret@track.example.com/a"))
    XCTAssertNil(ParcelWords.safeLink("tel:9000000000"))
    XCTAssertNil(ParcelWords.safeLink("   "))
    XCTAssertNil(ParcelWords.safeLink(nil))
  }

  func testAPickupDateThatIsNotADateGivesNoNote() {
    XCTAssertEqual(ParcelWords.longDate("2027-01-05"), "5 January 2027")
    XCTAssertNil(ParcelWords.longDate("2027-13-40"))
    XCTAssertNil(ParcelWords.longDate("soon"))
    XCTAssertNil(ParcelWords.longDate(nil))
  }

  // MARK: - India Post in the courier picker

  func testIndiaPostIsOfferedOnlyWhenTheServerOffersItToALocation() {
    let offer = RunIndiaPostOffer(first_date: "2027-01-05", today_before: nil, windows: [])
    let place = RunSendTo(kind: "location", name: "Workshop", location_id: "sloc_1")
    let customer = RunSendTo(kind: "customer", name: "A buyer")
    let incomplete = RunSendTo(kind: "location", location_id: "sloc_1", missing: ["pincode"])
    XCTAssertTrue(RunSendOnwardsCarriers.offersIndiaPost(offer: offer, sendTo: place))
    XCTAssertEqual(
      RunSendOnwardsCarriers.options(offer: offer, sendTo: place).map(\.label),
      ["DTDC", "Delhivery", "Shiprocket", "India Post"])
    // No answer from the server (offline, older server): not offered.
    XCTAssertEqual(
      RunSendOnwardsCarriers.options(offer: nil, sendTo: place).map(\.id),
      ["dtdc", "delhivery", "shiprocket"])
    XCTAssertFalse(RunSendOnwardsCarriers.offersIndiaPost(offer: offer, sendTo: customer))
    XCTAssertFalse(RunSendOnwardsCarriers.offersIndiaPost(offer: offer, sendTo: incomplete))
    XCTAssertFalse(RunSendOnwardsCarriers.offersIndiaPost(offer: offer, sendTo: nil))
  }

  func testIndiaPostNeedsTheWeightAndAllThreeSizes() {
    let full = InventoryShipmentDimensions(length: 30, breadth: 20, height: 10)
    let partial = InventoryShipmentDimensions(length: 30, breadth: 20, height: nil)
    XCTAssertTrue(RunSendOnwardsCarriers.isPackageReady(carrier: "india_post", weightGrams: 500, dimensions: full))
    XCTAssertFalse(RunSendOnwardsCarriers.isPackageReady(carrier: "india_post", weightGrams: 500, dimensions: partial))
    XCTAssertFalse(RunSendOnwardsCarriers.isPackageReady(carrier: "india_post", weightGrams: nil, dimensions: full))
    XCTAssertFalse(RunSendOnwardsCarriers.isPackageReady(carrier: "india_post", weightGrams: 500))
  }

  func testTheAnswerToAnIndiaPostParcelIsWaitingNotBooked() throws {
    let sent = try decode(CreateRunTransferResponse.self, """
      {"goods_transfer":{"transfer_id":"gtrf_5","status":"draft","carrier":"india_post",
        "shipment_id":"ship_1","booking_stage":"waiting_confirm"}}
      """).goods_transfer
    XCTAssertTrue(sent.isWaitingForJYT)
    XCTAssertNil(sent.awb)
    let booked = try decode(CreateRunTransferResponse.self,
      #"{"goods_transfer":{"transfer_id":"gtrf_6","carrier":"dtdc","awb":"D1"}}"#).goods_transfer
    XCTAssertFalse(booked.isWaitingForJYT)
  }
}
