import XCTest
@testable import JYTPartner

final class DesignPlanModelsTests: XCTestCase {
  private func plan(_ json: String) throws -> DesignPlan {
    try XCTUnwrap(JSONDecoder().decode(DesignPlanResponse.self, from: Data(json.utf8)).plan)
  }

  func testOnlyTheStepsWithAParcelBecomeRows() throws {
    let rows = try plan("""
      {"plan":{"quantity":12,"needs":[],"partners":[],"phases":[
        {"key":"design","pieces":null,"steps":[{"id":"design:design","key":"design","state":"done","parcel":null}]},
        {"key":"sample","pieces":1,"steps":[
          {"id":"sample:fabric_courier","key":"fabric_courier","state":"done",
           "who":{"kind":"courier","name":"DTDC"},
           "parcel":{"state":"received","carrier":"DTDC","tracking_number":"D100","tracking_url":"https://track.example.com/D100"}},
          {"id":"sample:sample_make","key":"sample_make","state":"done","parcel":null},
          {"id":"sample:sample_courier","key":"sample_courier","state":"waiting",
           "parcel":{"state":"not_sent","carrier":"india_post","tracking_number":null,"tracking_url":null}}]},
        {"key":"full","pieces":12,"steps":[
          {"id":"full:stage_courier:1","key":"stage_courier","state":"in_progress",
           "parcel":{"state":"sent","carrier":"India Post","tracking_number":"NA000000002IN",
                     "tracking_url":"https://track.example.com/NA000000002IN","tracking_available":false}},
          {"id":"full:courier","key":"courier","state":"later","parcel":null}]}
      ]}}
      """).parcels
    XCTAssertEqual(rows.map(\.id), ["sample:fabric_courier", "sample:sample_courier", "full:stage_courier:1"])
    XCTAssertEqual(rows.map(\.title), [
      "Send the fabric to the maker", "Send the sample to you", "Send the pieces to the next maker",
    ])
    XCTAssertEqual(rows.map(\.phase), ["Sample", "Sample", "Full order"])
    XCTAssertEqual(rows[0].courierLine, "DTDC · AWB D100")
    XCTAssertEqual(rows[0].status, "Received")
    XCTAssertEqual(rows[0].link?.absoluteString, "https://track.example.com/D100")
    // The waiting state: named courier, no number, no link.
    XCTAssertEqual(rows[1].status, "Not sent yet")
    XCTAssertEqual(rows[1].courierLine, "India Post")
    XCTAssertNil(rows[1].link)
    // A number the courier has said nothing about.
    XCTAssertEqual(rows[2].status, "Tracking not available yet")
    XCTAssertEqual(rows[2].courierLine, "India Post · AWB NA000000002IN")
  }

  func testTheCourierIsNeverShownAsARawId() throws {
    let rows = try plan("""
      {"plan":{"phases":[{"key":"full","steps":[
        {"id":"a","key":"courier","parcel":{"state":"on_the_way","carrier":"india_post","tracking_number":"N1"}}]}]}}
      """).parcels
    XCTAssertEqual(rows[0].courier, "India Post")
    XCTAssertEqual(rows[0].title, "Deliver to you")
    XCTAssertFalse((rows[0].courierLine ?? "").contains("india_post"))
  }

  func testAnUnsafeLinkIsLeftOutAndAHandedOverParcelHasNoCourierLine() throws {
    let rows = try plan("""
      {"plan":{"phases":[{"key":"sample","steps":[
        {"id":"a","key":"sample_courier","parcel":{"state":"sent","carrier":null,"tracking_number":"",
          "tracking_url":"http://track.example.com/x"}},
        {"id":"b","key":"something_new","parcel":{"state":"something_new","carrier":"DTDC","tracking_number":"D2",
          "tracking_url":"javascript:alert(1)"}}]}]}}
      """).parcels
    XCTAssertNil(rows[0].link)
    XCTAssertNil(rows[0].courierLine)
    XCTAssertEqual(rows[0].status, "Sent")
    // A step and a state from a newer server: a plain title, no invented status.
    XCTAssertEqual(rows[1].title, "Parcel")
    XCTAssertNil(rows[1].status)
    XCTAssertNil(rows[1].link)
  }

  func testAPlanWithNoPhasesOrNoPlanHasNoParcels() throws {
    XCTAssertEqual(try plan(#"{"plan":{"quantity":1}}"#).parcels, [])
    XCTAssertNil(try JSONDecoder().decode(DesignPlanResponse.self, from: Data("{}".utf8)).plan)
  }
}
