import XCTest
@testable import JYTPartner

/// #3041 — a "Waiting on you" row, a bell row and a push open straight onto
/// the thing to do. The twin of Android's AskRoutingTest + PushTargetTest.
final class AskRoutingTests: XCTestCase {
  private func ask(_ screen: String, _ id: String?, web: String = "/x") -> PartnerAsk {
    PartnerAsk(id: "k:\(id ?? "")", kind: "k", title: "t", web_path: web, app: .init(screen: screen, id: id))
  }

  func testEachScreenOpensItsOwnPage() {
    XCTAssertEqual(AskRouting.target(for: ask("run", "r1")), .run("r1"))
    XCTAssertEqual(AskRouting.target(for: ask("task", "t1")), .task("t1"))
    XCTAssertEqual(AskRouting.target(for: ask("enquiry", "e1")), .enquiry("e1"))
    XCTAssertEqual(AskRouting.target(for: ask("incoming_delivery", "d1")), .incomingDelivery("d1"))
  }

  func testNoAppScreenFallsBackToThePortalPage() {
    XCTAssertEqual(AskRouting.target(for: ask("inquiry", "i1", web: "/inquiries/i1")), .web("/inquiries/i1"))
    XCTAssertEqual(
      AskRouting.target(for: ask("incoming_material", "m1", web: "/orders/incoming/materials/m1/receive")),
      .web("/orders/incoming/materials/m1/receive"))
    XCTAssertEqual(AskRouting.target(for: ask("web", nil, web: "/orders/purchases")), .web("/orders/purchases"))
    XCTAssertEqual(AskRouting.target(for: ask("hologram", "h1", web: "/new")), .web("/new"))
    XCTAssertEqual(AskRouting.webURL("/tasks/t1")?.absoluteString, "https://partner.jaalyantra.com/tasks/t1")
  }

  func testPushAndBellKeys() {
    func t(_ keys: [String: String]) -> AppTarget? { AskRouting.target(keys: { keys[$0] }) }
    XCTAssertEqual(t(["production_run_id": "r1", "design_id": "d1"]), .run("r1"))
    XCTAssertEqual(t(["incoming_delivery_id": "d1", "inventory_order_id": "o1"]), .incomingDelivery("d1"))
    XCTAssertEqual(t(["resource_type": "task", "resource_id": "t1"]), .task("t1"))
    XCTAssertEqual(t(["resource_type": "quote_enquiry", "resource_id": "q1"]), .enquiry("q1"))
    XCTAssertEqual(t(["resource_type": "design_inquiry", "resource_id": "i1"]), .web("/inquiries/i1"))
    XCTAssertEqual(t(["resource_type": "purchase_bill", "resource_id": "b1", "url": "/orders/purchases/p1"]), .web("/orders/purchases/p1"))
    // Blank ids open nothing; a stray absolute address is never opened.
    XCTAssertNil(t(["production_run_id": "", "title": "Broadcast"]))
    XCTAssertNil(t(["url": "https://evil.example/phish"]))
    // APNs wraps `data`; the push reads it there first.
    XCTAssertEqual(PushManager.pushTarget(from: ["data": ["resource_type": "task", "resource_id": "t9"]]), .task("t9"))
    XCTAssertEqual(PushManager.pushTarget(from: ["production_run_id": "r2"]), .run("r2"))
  }

  func testWhenLabelAndCounts() {
    let now = ISO8601DateFormatter().date(from: "2026-12-28T12:00:00Z")!
    let utc = TimeZone(identifier: "UTC")!
    func w(_ due: String?, _ age: Int?) -> String? {
      AskRouting.whenLabel(PartnerAsk(id: "a", kind: "k", title: "t", due_at: due, age_days: age), now: now, timeZone: utc)
    }
    XCTAssertEqual(w("2026-12-27T00:00:00Z", 2), "Overdue")
    XCTAssertEqual(w("2027-01-05T00:00:00.000Z", 2), "Due 5 Jan")
    XCTAssertEqual(w(nil, 0), "Today")
    XCTAssertEqual(w(nil, 1), "1 day")
    XCTAssertEqual(w(nil, 4), "4 days")
    XCTAssertNil(w(nil, nil))
    XCTAssertEqual(AskRouting.countLine(3), "3 things need you")
    XCTAssertNil(AskRouting.countLine(0))
  }

  func testDecodesTheServerShapes() throws {
    let asks = try JSONDecoder().decode(PartnerAsksResponse.self, from: Data("""
      {"asks":[{"id":"run_to_accept:r1","kind":"run_to_accept","title":"Accept a job","line":"6 pieces",
        "priority":"high","since":"2026-12-27T00:00:00Z","due_at":null,"age_days":1,"resource_type":"production_run",
        "resource_id":"r1","related":{},"web_path":"/production-runs/r1","app":{"screen":"run","id":"r1"}}],
       "count":1,"partial":[]}
      """.utf8))
    XCTAssertEqual(AskRouting.target(for: asks.asks[0]), .run("r1"))

    let bell = try JSONDecoder().decode(PartnerNotificationListResponse.self, from: Data("""
      {"notifications":[{"id":"n1","trigger_type":"task_assigned","resource_type":"task","resource_id":"t9",
        "data":{"title":"New task","description":"Upload photos","url":"/tasks/t9","count":3},
        "created_at":"2026-12-28T00:00:00Z","is_unread":true}],"count":1,"offset":0,"limit":30}
      """.utf8)).notifications[0]
    XCTAssertEqual(bell.title, "New task")
    XCTAssertEqual(bell.details, "Upload photos")
    XCTAssertEqual(AskRouting.target(keys: bell.key), .task("t9"))
  }

  func testSecretsAreCoveredWhenNotInFrontOrRecorded() {
    XCTAssertFalse(TwoStepSetup.shouldHideSecrets(isActive: true, isCaptured: false))
    XCTAssertTrue(TwoStepSetup.shouldHideSecrets(isActive: false, isCaptured: false))
    XCTAssertTrue(TwoStepSetup.shouldHideSecrets(isActive: true, isCaptured: true))
  }
}
