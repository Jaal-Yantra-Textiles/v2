#if DEBUG && DEMO_SCREENSHOTS
import Foundation

// Screenshot fixtures, compiled ONLY when the build asks for them:
//
//   xcodebuild ... SWIFT_ACTIVE_COMPILATION_CONDITIONS="DEBUG DEMO_SCREENSHOTS"
//   (add DEMO_INDIVIDUAL for the individual persona)
//
// The app has no offline demo mode, and App Store screenshots need full,
// realistic screens. Rather than change any view, every request is answered
// here at the one point PartnerAPI funnels through, so the app renders its
// real UI — real Codable models, real formatting, real navigation — against
// fixture data. Nothing in this file exists in a Release build, and the
// screenshots are meant to be regenerated, not shipped.
//
// The imagery is Unsplash (loaded by AsyncImage), so the capture needs a
// network connection; the API calls never leave the device.

enum DemoBackend {
  /// The persona this run renders. Picked at launch so one binary serves
  /// both capture flows:
  ///
  ///   xcrun simctl launch <device> <bundle> -DemoPersona individual
  ///   (or the DEMO_PERSONA environment variable)
  ///
  /// Defaults to the commerce persona.
  static var workspaceType: String {
    if let env = ProcessInfo.processInfo.environment["DEMO_PERSONA"],
       !env.isEmpty {
      return env
    }
    let stored = UserDefaults.standard.string(forKey: "DemoPersona")
    return (stored?.isEmpty == false) ? stored! : "manufacturer"
  }

  /// The Add a product form, filled in for its screenshot: every simulator
  /// has a different photo library, and typing differs per screen size.
  static func addProductPrefill() async -> (draft: ProductDraft, photos: [MediaFilePick]) {
    var draft = ProductDraft()
    draft.title = "Hand-block Printed Kurta"
    draft.price = "2450"
    draft.description = "Cotton mulmul, printed by hand with natural indigo in Bagru."
    draft.sizes = "S, M, L, XL"
    draft.colours = "Indigo, Madder red"
    var photos: [MediaFilePick] = []
    for (i, url) in F.addProductPhotos.enumerated() {
      if let u = URL(string: url), let (data, _) = try? await URLSession.shared.data(from: u) {
        photos.append(MediaFilePick(filename: "demo-\(i).jpg", mimeType: "image/jpeg", data: data))
      }
    }
    return (draft, photos)
  }

  /// Called once before the first request. `-DemoSignedOut YES` throws away
  /// any token left in the simulator keychain so the login screen is what
  /// the run starts on.
  static func prepare() {
    if UserDefaults.standard.bool(forKey: "DemoSignedOut") {
      Keychain.clearToken()
    }
  }

  static func data(for request: URLRequest) -> Data? {
    guard let url = request.url else { return nil }
    let method = (request.httpMethod ?? "GET").uppercased()
    // The assistant saves its thread after each turn; hand back an id so
    // the next save is the PATCH, as against the real server.
    if normalized(url.path).hasPrefix("/partners/assistant/conversations"), method != "GET" {
      return encode(["conversation": ["id": "conv_demo_01"]])
    }
    // Mutations are never part of a capture; answer them so a stray tap
    // cannot reach the network and stall the run.
    guard method == "GET" else { return Data(#"{"ok":true}"#.utf8) }

    let path = normalized(url.path)
    switch path {
    case "/partners/me": return encode(F.me)
    case "/partners/orders":
      // The one Orders list asks for kind=all; sales rows join the design
      // rows newest first, as the server merges them.
      let kind = URLComponents(url: url, resolvingAgainstBaseURL: false)?
        .queryItems?.first { $0.name == "kind" }?.value ?? "design"
      return encode(F.orderList(kind: kind))
    case "/partners/designs": return encode(F.designList)
    case "/partners/production-runs": return encode(F.runList)
    case "/partners/inventory-orders": return encode(F.inventoryList)
    case "/partners/incoming-deliveries": return encode(F.incomingList)
    case "/partners/assigned-tasks": return encode(F.taskList)
    case "/partners/shared-folders": return encode(F.folderList)
    case "/partners/payment-submissions": return encode(F.submissionList)
    case "/partners/payment-submissions/payable-runs": return encode(F.payableRuns)
    case "/partners/details": return encode(["partner": F.partnerDetails])
    case "/partners/stores": return encode(["stores": [F.store]])
    // #3041 — "Waiting on you" and the bell.
    case "/partners/asks": return encode(F.asks)
    case "/partners/notifications": return encode(F.notifications)
    case "/partners/notifications/unread": return encode(["unread_count": 2])
    default: break
    }

    if path.hasPrefix("/partners/stores/") && path.hasSuffix("/products") {
      return encode(["products": F.storeProducts, "count": F.storeProducts.count])
    }

    if path.hasPrefix("/partners/designs/") {
      if path.hasSuffix("/moodboards") { return encode(F.moodboardResponse) }
      return encode(["design": F.designDetail])
    }
    if path.hasPrefix("/partners/draft-orders/") {
      return encode(["draft_order": F.draftDetail])
    }
    if path.hasPrefix("/partners/orders/") && path.hasSuffix("/shipping-options") {
      return encode(["shipping_options": [
        ["id": "so_self", "name": "I'll send it myself", "provider_id": "manual_manual"],
        ["id": "so_dl", "name": "Delhivery Surface", "provider_id": "delhivery_delhivery"],
      ]])
    }
    if path.hasPrefix("/partners/orders/ord_s") {
      return encode(["order": F.saleDetail])
    }
    if path.hasPrefix("/partners/orders/") {
      return encode(["order": F.orderDetail])
    }
    if path.hasPrefix("/partners/production-runs/") {
      if path.hasSuffix("/profit-share") { return encode(["profit_share": F.profitShare]) }
      if path.hasSuffix("/cost-summary") { return encode(["cost_summary": F.costSummary]) }
      if path.hasSuffix("/consumption-logs") { return encode(["count": 6]) }
      return encode(F.runDetail)
    }
    if path.hasPrefix("/partners/inventory-orders/") {
      if path.hasSuffix("/charges") { return encode(F.charges) }
      return encode(["inventory_order": F.inventoryDetail])
    }
    if path.hasPrefix("/partners/assigned-tasks/") {
      if path.hasSuffix("/comments") {
        return encode(["comments": F.taskComments, "count": F.taskComments.count])
      }
      return encode(["task": F.taskDetail])
    }
    if path.hasPrefix("/partners/shared-folders/") {
      if path.contains("/media/") { return encode(["comments": [[String: Any]]()]) }
      return encode(["shared_folder": F.folderDetail])
    }
    if path.hasPrefix("/partners/payment-submissions/") {
      return encode(["payment_submission": F.submissionDetail])
    }
    if path.hasSuffix("/payments") {
      return encode(F.payments)
    }
    return nil
  }

  /// POST /partners/assistant/chat, answered offline: a canned turn in the
  /// real wire format (SSE `data:` lines of AI SDK UI-message chunks) —
  /// reasoning, one tool call, then a markdown reply streamed in pieces —
  /// so the chat screen can be captured with its streaming states.
  static func assistantStream(body: Data) -> AsyncThrowingStream<String, Error> {
    let chunks: [[String: Any]] = [
      ["type": "start", "messageId": "msg_demo_\(Int(Date().timeIntervalSince1970))"],
      ["type": "start-step"],
      ["type": "reasoning-start", "id": "r1"],
      ["type": "reasoning-delta", "id": "r1", "delta": "The partner wants this week's orders. I'll list them and check which still need shipping."],
      ["type": "reasoning-end", "id": "r1"],
      ["type": "tool-input-start", "toolCallId": "call_demo_1", "toolName": "list_orders"],
      ["type": "tool-input-available", "toolCallId": "call_demo_1", "toolName": "list_orders",
       "input": ["created_after": "this_week"]],
      ["type": "tool-output-available", "toolCallId": "call_demo_1",
       "output": ["ok": true, "tool": "list_orders", "data": ["count": 4]]],
      ["type": "finish-step"],
      ["type": "start-step"],
      ["type": "text-start", "id": "t1"],
    ]
    let reply = [
      "You have **4 orders** this week. ",
      "Two still need to be shipped:\n\n",
      "- **#1042** Hand-block Printed Kurta × 2, paid, ship by *Monday*\n",
      "- **#1045** Indigo Mulmul Dupatta × 1, paid, ship by *Tuesday*\n\n",
      "The other two are already with the courier. ",
      "Want me to book a pickup for `#1042`? ",
      "You can also see them at https://partner.jaalyantra.com/orders.",
    ]
    var lines: [String] = []
    func event(_ obj: [String: Any]) {
      let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data()
      lines.append("data: " + String(decoding: data, as: UTF8.self))
      lines.append("")
    }
    chunks.forEach(event)
    for piece in reply { event(["type": "text-delta", "id": "t1", "delta": piece]) }
    event(["type": "text-end", "id": "t1"])
    event(["type": "finish-step"])
    event(["type": "finish", "finishReason": "stop"])
    lines.append(": keep-alive")
    lines.append("data: [DONE]")
    lines.append("")

    return AsyncThrowingStream { continuation in
      let task = Task {
        for line in lines {
          try? await Task.sleep(nanoseconds: line.contains("text-delta") ? 180_000_000 : 60_000_000)
          if Task.isCancelled { break }
          continuation.yield(line)
        }
        continuation.finish()
      }
      continuation.onTermination = { _ in task.cancel() }
    }
  }

  private static func normalized(_ path: String) -> String {
    let base = Config.backendURL.path
    guard !base.isEmpty, path.hasPrefix(base) else { return path }
    return String(path.dropFirst(base.count))
  }

  private static func encode(_ value: Any) -> Data {
    (try? JSONSerialization.data(withJSONObject: value)) ?? Data()
  }
}

// MARK: - Fixtures

private enum F {
  // MARK: Images

  private static func img(_ id: String, _ width: Int = 900) -> String {
    "https://images.unsplash.com/\(id)?auto=format&fit=crop&w=\(width)&q=70"
  }

  // All imagery is handloom / block print / indigo work, so every screen in
  // the demo reads as one textile business rather than a stock photo dump.
  private static let kurta = img("photo-1770359993283-a2c2f386584e")
  private static let saree = img("photo-1730088174072-4a15b6052be6")
  private static let coOrd = img("photo-1742800770651-d029716cc0e1")
  private static let jacket = img("photo-1543076447-215ad9ba6923")
  private static let pants = img("photo-1746824245144-1a2380e19c39")
  private static let scarves = img("photo-1732092625594-f1148f25d68a")
  private static let dress = img("photo-1745313452052-0e4e341f326c")
  private static let dupatta = img("photo-1471482663838-2a0e653ef56d")
  private static let studio1 = img("photo-1471482663838-2a0e653ef56d")
  private static let studio2 = img("photo-1624965629606-54b95be217fa")
  private static let studio3 = img("photo-1558703374-f9a51255e1cc")
  private static let studio4 = img("photo-1788015737547-c54a34cbd562")
  private static let studio5 = img("photo-1778084356053-40103587d24f")
  private static let studio6 = img("photo-1759738096144-b43206226765")
  private static let studio7 = img("photo-1737888828619-96e0f50302f4")

  private static func d(_ day: String, _ time: String = "09:30:00") -> String {
    "\(day)T\(time).000Z"
  }

  // MARK: Session

  static var me: [String: Any] {
    if DemoBackend.workspaceType == "individual" {
      return [
        "admin": [
          "id": "adm_arjun", "email": "arjun@studioarjun.in",
          "first_name": "Arjun", "last_name": "Mehta", "role": "member",
        ],
        "partner_id": "ptr_arjun",
        "workspace_type": "individual",
      ]
    }
    return [
      "admin": [
        "id": "adm_priya", "email": "priya@merakiweaves.in",
        "first_name": "Priya", "last_name": "Nair", "role": "owner",
      ],
      "partner_id": "ptr_meraki",
      "workspace_type": DemoBackend.workspaceType,
    ]
  }

  // MARK: Store + products (#2717)

  static var partnerDetails: [String: Any] {
    if DemoBackend.workspaceType == "individual" {
      return [
        "id": "ptr_arjun", "name": "Arjun Mehta", "is_verified": true,
        "workspace_type": "individual",
        "metadata": ["business_name": "Studio Arjun"],
      ]
    }
    return [
      "id": "ptr_meraki", "name": "Meraki Weaves", "is_verified": true,
      "workspace_type": DemoBackend.workspaceType,
      "metadata": ["business_name": "Meraki Weaves"],
    ]
  }

  static let store: [String: Any] = [
    "id": "store_meraki", "name": "Meraki Weaves",
    "supported_currencies": [["currency_code": "inr", "is_default": true]],
  ]

  private static func product(
    _ id: String, _ title: String, _ thumb: String, _ status: String, _ prices: [Double],
    _ created: String
  ) -> [String: Any] {
    [
      "id": id, "title": title, "status": status, "thumbnail": thumb, "created_at": created,
      "variants": prices.enumerated().map { i, amount in
        [
          "id": "\(id)_v\(i)",
          // A rupee store's variant also carries converted prices: the list
          // must show the rupee one, never the lowest number.
          "prices": [["amount": amount, "currency_code": "inr"],
                     ["amount": (amount / 85).rounded(), "currency_code": "usd"]],
        ] as [String: Any]
      },
    ]
  }

  static let addProductPhotos = [img("photo-1770359993283-a2c2f386584e", 400), img("photo-1742800770651-d029716cc0e1", 400), img("photo-1732092625594-f1148f25d68a", 400)]

  static let storeProducts: [[String: Any]] = [
    product("prod_kurta", "Indigo Block Print Kurta", kurta, "published", [2450, 2450, 2650], d("2026-12-14")),
    product("prod_saree", "Chanderi Silk Saree", saree, "published", [8900], d("2026-12-11")),
    product("prod_scarf", "Hand-dyed Cotton Stole", scarves, "published", [1350, 1350], d("2026-12-08")),
    product("prod_dupatta", "Bandhani Dupatta", dupatta, "proposed", [1800], d("2026-12-15")),
  ]

  // MARK: Orders

  private static func orderRow(
    id: String, display: Int, designID: String, design: String,
    thumbnail: String, total: Double, created: String, work: String,
    collated: Bool = false, extraDesigns: [String] = []
  ) -> [String: Any] {
    var designs: [[String: Any]] = [
      ["id": designID, "name": design, "thumbnail": thumbnail]
    ]
    for entry in extraDesigns {
      designs.append(["id": entry, "name": entry, "thumbnail": thumbnail])
    }
    var row: [String: Any] = [
      "id": id,
      "display_id": display,
      "status": "pending",
      "payment_status": "awaiting",
      "fulfillment_status": "not_fulfilled",
      "email": "orders@jaalyantra.com",
      "total": total,
      "currency_code": "inr",
      "created_at": created,
      "designs": designs,
      "unified_order_status": ["partner_status": work],
    ]
    if collated {
      row["unified_order_kind"] = ["kind": "collated"]
    }
    return row
  }

  private static func saleRow(
    id: String, display: Int, first: String, last: String, company: String? = nil,
    city: String, state: String, total: Double, created: String,
    payment: String, fulfillment: String
  ) -> [String: Any] {
    var customer: [String: Any] = ["first_name": first, "last_name": last, "email": "\(first.lowercased())@example.com"]
    if let company { customer["company_name"] = company }
    return [
      "id": id, "display_id": display, "status": "pending",
      "payment_status": payment, "fulfillment_status": fulfillment,
      "email": "\(first.lowercased())@example.com",
      "total": total, "currency_code": "inr", "created_at": created,
      "order_kind": "retail",
      "customer": customer,
      "shipping_address": ["first_name": first, "last_name": last, "city": city, "province": state],
    ]
  }

  static let saleRows: [[String: Any]] = [
    saleRow(id: "ord_s1072", display: 1072, first: "Ananya", last: "Rao", city: "Bengaluru", state: "KA",
            total: 6_850, created: d("2026-11-25"), payment: "captured", fulfillment: "not_fulfilled"),
    saleRow(id: "ord_s1066", display: 1066, first: "Vikram", last: "Shah", company: "Kora Studio", city: "Ahmedabad", state: "GJ",
            total: 42_000, created: d("2026-11-23"), payment: "not_paid", fulfillment: "not_fulfilled"),
    saleRow(id: "ord_s1059", display: 1059, first: "Meera", last: "Iyer", city: "Chennai", state: "TN",
            total: 3_200, created: d("2026-11-21"), payment: "captured", fulfillment: "shipped"),
  ]

  static func orderList(kind: String) -> [String: Any] {
    let design = (orderList["orders"] as? [[String: Any]] ?? []).map { row -> [String: Any] in
      var r = row; r["order_kind"] = "design"; return r
    }
    let rows: [[String: Any]]
    switch kind {
    case "retail": rows = saleRows
    case "all":
      rows = (saleRows + design).sorted {
        ($0["created_at"] as? String ?? "") > ($1["created_at"] as? String ?? "")
      }
    case "inventory": rows = []
    default: rows = design
    }
    return ["orders": rows, "count": rows.count, "offset": 0, "limit": 20]
  }

  static let draftDetail: [String: Any] = [
    "id": "order_draft_1", "display_id": 1074, "status": "draft", "email": "vikram@example.com",
    "currency_code": "inr", "created_at": d("2026-11-26"),
    "subtotal": 13_000.0, "tax_total": 650.0, "total": 13_650.0,
    "metadata": ["customer_type": "business", "company_name": "Kora Studio", "gstin": "24ABCDE1234F1Z5"],
    "customer": ["first_name": "Vikram", "last_name": "Shah", "email": "vikram@example.com", "company_name": "Kora Studio"],
    "shipping_address": ["first_name": "Vikram", "last_name": "Shah", "company": "Kora Studio",
                         "address_1": "14 Law Garden Road", "city": "Ahmedabad", "province": "GJ",
                         "postal_code": "380006", "country_code": "in"],
    "items": [
      ["id": "dli_1", "title": "Pashmina Stole", "thumbnail": scarves, "quantity": 2, "unit_price": 3_500.0, "total": 7_000.0],
      ["id": "dli_2", "title": "Custom Kurta", "thumbnail": kurta, "quantity": 2, "unit_price": 3_000.0, "total": 6_000.0],
    ],
  ]

  static let saleDetail: [String: Any] = {
    var row = saleRows[1]
    row["subtotal"] = 40_000.0
    row["shipping_total"] = 0.0
    row["tax_total"] = 2_000.0
    row["discount_total"] = 0.0
    row["shipping_address"] = [
      "first_name": "Vikram", "last_name": "Shah", "company": "Kora Studio",
      "address_1": "14 Law Garden Road", "city": "Ahmedabad", "province": "GJ",
      "postal_code": "380006", "country_code": "in", "phone": "+91 90000 00012",
    ]
    row["items"] = [
      ["id": "li_1", "title": "Ajrakh Panel Jacket", "subtitle": "M / Indigo", "thumbnail": jacket,
       "quantity": 10, "total": 30_000.0],
      ["id": "li_2", "title": "Handloom Scarf", "subtitle": "Natural", "thumbnail": scarves,
       "quantity": 10, "total": 10_000.0],
    ]
    return row
  }()

  static let orderList: [String: Any] = [
    "orders": [
      orderRow(
        id: "ord_1061", display: 1061, designID: "dsg_01",
        design: "Indigo Block Print Kurta", thumbnail: kurta,
        total: 48_500, created: d("2026-11-24"), work: "in_progress"),
      orderRow(
        id: "ord_1060", display: 1060, designID: "dsg_02",
        design: "Chanderi Silk Saree Set", thumbnail: saree,
        total: 62_400, created: d("2026-11-22"), work: "partial"),
      orderRow(
        id: "ord_1058", display: 1058, designID: "dsg_03",
        design: "Khadi Co-ord Set", thumbnail: coOrd,
        total: 31_800, created: d("2026-11-20"), work: "assigned"),
      orderRow(
        id: "ord_1055", display: 1055, designID: "dsg_04",
        design: "Ajrakh Panel Jacket", thumbnail: jacket,
        total: 27_500, created: d("2026-11-18"), work: "finished"),
      orderRow(
        id: "ord_1051", display: 1051, designID: "dsg_05",
        design: "Mul Cotton Wide-Leg Pants", thumbnail: pants,
        total: 71_200, created: d("2026-11-15"), work: "accepted",
        collated: true,
        extraDesigns: ["dsg_07", "dsg_08"]),
      orderRow(
        id: "ord_1046", display: 1046, designID: "dsg_06",
        design: "Handloom Scarf Collection", thumbnail: scarves,
        total: 15_400, created: d("2026-11-12"), work: "completed"),
    ],
    "count": 6,
    "offset": 0,
    "limit": 20,
  ]

  static let orderDetail: [String: Any] = [
    "id": "ord_1061",
    "display_id": 1061,
    "status": "pending",
    "payment_status": "awaiting",
    "fulfillment_status": "not_fulfilled",
    "email": "orders@jaalyantra.com",
    "total": 48_500,
    "currency_code": "inr",
    "created_at": d("2026-11-24"),
    "designs": [
      ["id": "dsg_01", "name": "Indigo Block Print Kurta", "thumbnail": kurta]
    ],
    "items": [
      [
        "id": "item_1", "title": "Indigo Block Print Kurta",
        "subtitle": "Mul cotton · Indigo / S–XL", "thumbnail": kurta,
        "quantity": 60, "total": 33_000,
      ],
      [
        "id": "item_2", "title": "Indigo Block Print Kurta — Short",
        "subtitle": "Mul cotton · Indigo / S–XL", "thumbnail": kurta,
        "quantity": 20, "total": 9_500,
      ],
      [
        "id": "item_3", "title": "Block Print Stole",
        "subtitle": "Mul cotton · Indigo", "thumbnail": kurta,
        "quantity": 40, "total": 6_000,
      ],
    ],
    "production_runs": [["id": "run_2001"]],
    "unified_order_status": ["partner_status": "in_progress"],
  ]

  // MARK: Designs

  private static func designRow(
    id: String, name: String, status: String, thumbnail: String,
    partnerStatus: String?, created: String,
    engagement: String = "assigned", runs: Int = 1
  ) -> [String: Any] {
    var row: [String: Any] = [
      "id": id,
      "name": name,
      "status": status,
      "thumbnail_url": thumbnail,
      "created_at": created,
      "partner_engagement": engagement,
      "has_partner_run": true,
      "partner_run_count": runs,
    ]
    if let partnerStatus {
      row["partner_info"] = [
        "partner_status": partnerStatus,
        "partner_phase": "production",
        "workflow_tasks_count": 4,
      ]
    }
    return row
  }

  static let designList: [String: Any] = [
    "designs": [
      designRow(
        id: "dsg_01", name: "Indigo Block Print Kurta", status: "in_production",
        thumbnail: kurta, partnerStatus: "in_progress",
        created: d("2026-11-24")),
      designRow(
        id: "dsg_02", name: "Chanderi Silk Saree Set", status: "in_production",
        thumbnail: saree, partnerStatus: "in_progress",
        created: d("2026-11-22")),
      designRow(
        id: "dsg_03", name: "Khadi Co-ord Set", status: "approved",
        thumbnail: coOrd, partnerStatus: "assigned",
        created: d("2026-11-20")),
      designRow(
        id: "dsg_04", name: "Ajrakh Panel Jacket", status: "in_production",
        thumbnail: jacket, partnerStatus: "finished",
        created: d("2026-11-18")),
      designRow(
        id: "dsg_05", name: "Mul Cotton Wide-Leg Pants", status: "approved",
        thumbnail: pants, partnerStatus: "completed",
        created: d("2026-11-15"), engagement: "owned", runs: 2),
      designRow(
        id: "dsg_06", name: "Handloom Scarf Collection", status: "approved",
        thumbnail: scarves, partnerStatus: "completed",
        created: d("2026-11-12"), engagement: "owned"),
      designRow(
        id: "dsg_07", name: "Kalamkari Wrap Dress", status: "in_production",
        thumbnail: dress, partnerStatus: "accepted",
        created: d("2026-11-09")),
      designRow(
        id: "dsg_08", name: "Organza Dupatta", status: "pending_approval",
        thumbnail: dupatta, partnerStatus: nil,
        created: d("2026-11-06"), engagement: "shared", runs: 0),
    ],
    "count": 8,
    "limit": 20,
    "offset": 0,
  ]

  static let designDetail: [String: Any] = [
    "id": "dsg_01",
    "name": "Indigo Block Print Kurta",
    "description": "Straight-cut kurta in handloom mul cotton, block printed in Bagru with natural indigo. Side slits, wooden buttons, and a relaxed shoulder — built for everyday wear and repeat production.",
    "status": "in_production",
    "design_type": "apparel",
    "product_type": "kurta",
    "concept_theme": "Bagru indigo — everyday handcraft",
    "aesthetic_keywords": ["handcrafted", "indigo", "minimal", "block print"],
    "designer_notes": "Keep the print repeat at 4 inches so the motif clears the placket. Indigo will crock for the first two washes — say so on the care label.",
    "thumbnail_url": kurta,
    "media_files": [
      ["id": "md_1", "url": kurta, "isThumbnail": true],
      ["id": "md_2", "url": studio1, "isThumbnail": false],
      ["id": "md_3", "url": studio2, "isThumbnail": false],
    ],
    "colors": [
      [
        "id": "col_1", "name": "Natural indigo", "hex_code": "#2C3E63",
        "usage_notes": "Main body", "order": 1,
      ],
      [
        "id": "col_2", "name": "Ecru", "hex_code": "#EFE7D8",
        "usage_notes": "Ground colour", "order": 2,
      ],
      [
        "id": "col_3", "name": "Madder rust", "hex_code": "#9C4A2F",
        "usage_notes": "Piping only", "order": 3,
      ],
    ],
    "size_sets": [
      [
        "id": "sz_1", "size_label": "S",
        "measurements": ["chest": 38, "length": 42, "shoulder": 14.5],
      ],
      [
        "id": "sz_2", "size_label": "M",
        "measurements": ["chest": 40, "length": 43, "shoulder": 15],
      ],
      [
        "id": "sz_3", "size_label": "L",
        "measurements": ["chest": 42, "length": 44, "shoulder": 15.5],
      ],
    ],
    "inventory_items": [
      [
        "id": "iit_1", "title": "Mul cotton — indigo ground",
        "sku": "MUL-IND-01", "unit_of_measure": "metre",
      ],
      [
        "id": "iit_2", "title": "Cotton thread — ecru",
        "sku": "THR-ECR-02", "unit_of_measure": "spool",
      ],
      [
        "id": "iit_3", "title": "Wooden buttons 12 mm",
        "sku": "BTN-WD-12", "unit_of_measure": "piece",
      ],
    ],
    "estimated_cost": 1_420,
    "cost_currency": "inr",
    "partner_info": [
      "partner_status": "in_progress",
      "partner_phase": "production",
      "partner_started_at": d("2026-11-25"),
      "workflow_tasks_count": 4,
    ],
    "is_owner": false,
    "created_at": d("2026-10-30"),
    "updated_at": d("2026-11-28"),
  ]

  static let moodboardResponse: [String: Any] = [
    "own": [
      "id": "mb_1", "owner_type": "partner", "title": "Indigo direction",
      "is_own": true, "is_legacy": false,
      "scene": [
        "elements": [
          ["type": "image", "fileId": "f1"],
          ["type": "image", "fileId": "f2"],
        ],
        "files": [
          "f1": ["dataURL": studio1, "mimeType": "image/jpeg"],
          "f2": ["dataURL": studio2, "mimeType": "image/jpeg"],
        ],
      ],
    ],
    "others": [
      [
        "id": "mb_2", "owner_type": "admin", "title": "Core board",
        "is_own": false, "is_legacy": false,
        "scene": [
          "elements": [["type": "image", "fileId": "f1"]],
          "files": ["f1": ["dataURL": studio3, "mimeType": "image/jpeg"]],
        ],
      ]
    ],
  ]

  // MARK: Production runs

  private static let runOne: [String: Any] = [
    "id": "run_2001",
    "status": "in_progress",
    "run_type": "production",
    "role": "manufacturer",
    "quantity": 120,
    "produced_quantity": 0,
    "partner_cost_estimate": 85,
    "cost_type": "per_unit",
    "cost_currency": "inr",
    "design_id": "dsg_01",
    "accepted_at": d("2026-11-25", "11:02:00"),
    "started_at": d("2026-11-26", "08:15:00"),
    "created_at": d("2026-11-24", "16:40:00"),
    "updated_at": d("2026-11-28", "17:05:00"),
  ]

  static let runList: [String: Any] = [
    "production_runs": [
      runOne,
      [
        "id": "run_2002", "status": "completed", "run_type": "sample",
        "role": "manufacturer", "quantity": 4, "produced_quantity": 4,
        "partner_cost_estimate": 1_100, "cost_type": "total",
        "cost_currency": "inr", "design_id": "dsg_01",
        "accepted_at": d("2026-11-05"), "started_at": d("2026-11-06"),
        "finished_at": d("2026-11-10"), "completed_at": d("2026-11-12"),
        "created_at": d("2026-11-04"),
      ],
    ],
    "count": 2,
    "limit": 20,
    "offset": 0,
  ]

  static let runDetail: [String: Any] = [
    "production_run": runOne,
    "tasks": [
      [
        "id": "rt_1", "title": "Cut indigo panels",
        "status": "completed", "priority": "high",
        "start_date": d("2026-11-26"), "end_date": d("2026-11-28"),
      ],
      [
        "id": "rt_2", "title": "Stitch body and placket",
        "status": "in_progress", "priority": "high",
        "start_date": d("2026-11-29"), "end_date": d("2026-12-04"),
      ],
      [
        "id": "rt_3", "title": "Attach buttons and finish",
        "status": "pending", "priority": "medium",
        "start_date": d("2026-12-05"), "end_date": d("2026-12-09"),
      ],
      [
        "id": "rt_4", "title": "Quality check and pack",
        "status": "pending", "priority": "low",
        "start_date": d("2026-12-10"), "end_date": d("2026-12-12"),
      ],
    ],
  ]

  static let profitShare: [String: Any] = [
    "production_run_id": "run_2001",
    "partner_id": "ptr_meraki",
    "percent": 22,
    "sales": [
      [
        "id": "sale_1", "quantity": 40, "unit_price": 1_450,
        "currency_code": "inr", "sold_at": d("2026-11-29"),
        "reported_by": "partner", "note": "Weekend market, Bengaluru",
      ]
    ],
    "settlements": [],
    "summary": [
      "percent": 22, "currency_code": "inr",
      "run_quantity": 120, "sold_quantity": 40, "unsold_quantity": 80,
      "gross_sales": 58_000, "owed": 12_760, "paid": 0,
      "balance": 12_760, "status": "open",
    ],
  ]

  static let costSummary: [String: Any] = [
    "currency": "inr",
    "quantity": 120,
    "produced_quantity": 120,
    "partner": ["estimate": 85, "cost_type": "per_unit", "total": 10_200],
    "material": ["total": 14_600],
    "grand_total": 24_800,
    "cost_per_unit": 206.67,
  ]

  // MARK: Inventory orders

  private static func line(
    _ id: String, item: String, sku: String, material: String,
    quantity: Double, price: Double, fulfilled: Double = 0
  ) -> [String: Any] {
    [
      "id": id,
      "inventory_item_id": "iit_\(id)",
      "quantity": quantity,
      "price": price,
      "extra_cost": 0,
      "inventory_items": [
        [
          "id": "iit_\(id)", "title": item, "sku": sku,
          "raw_materials": [["id": "rm_\(id)", "name": material]],
        ]
      ],
      "line_fulfillments": fulfilled > 0
        ? [["id": "lf_\(id)", "quantity": fulfilled, "status": "shipped"]]
        : [[String: Any]](),
    ]
  }

  private static func inventoryRow(
    id: String, status: String, quantity: Double, total: Double,
    created: String, lines: [[String: Any]], sample: Bool = false
  ) -> [String: Any] {
    [
      "id": id, "status": status, "quantity": quantity,
      "total_price": total, "currency_code": "inr",
      "created_at": created, "order_date": created,
      "order_lines": lines, "is_sample": sample,
    ]
  }

  static let inventoryList: [String: Any] = [
    "inventory_orders": [
      inventoryRow(
        id: "invord_1048", status: "Processing",
        quantity: 600, total: 48_200, created: d("2026-11-26"),
        lines: [
          line("1", item: "Mul cotton — indigo ground", sku: "MUL-IND-01",
               material: "Mul cotton", quantity: 300, price: 62, fulfilled: 120),
          line("2", item: "Chanderi silk — undyed", sku: "CHN-UND-04",
               material: "Chanderi silk", quantity: 200, price: 118),
          line("3", item: "Cotton thread — ecru", sku: "THR-ECR-02",
               material: "Cotton thread", quantity: 100, price: 48),
        ]),
      inventoryRow(
        id: "invord_1047", status: "Shipped",
        quantity: 340, total: 29_750, created: d("2026-11-21"),
        lines: [
          line("4", item: "Khadi cotton — natural", sku: "KHD-NAT-01",
               material: "Khadi cotton", quantity: 340, price: 87.5, fulfilled: 340)
        ]),
      inventoryRow(
        id: "invord_1046", status: "Ready for Delivery",
        quantity: 150, total: 12_300, created: d("2026-11-19"),
        lines: [
          line("5", item: "Wooden buttons 12 mm", sku: "BTN-WD-12",
               material: "Wooden buttons", quantity: 150, price: 82)
        ]),
      inventoryRow(
        id: "invord_1045", status: "Pending",
        quantity: 80, total: 6_400, created: d("2026-11-17"),
        lines: [
          line("6", item: "Ajrakh print cotton", sku: "AJR-PRT-03",
               material: "Ajrakh cotton", quantity: 80, price: 80)
        ], sample: true),
      inventoryRow(
        id: "invord_1044", status: "Delivered",
        quantity: 420, total: 33_180, created: d("2026-11-09"),
        lines: [
          line("7", item: "Mul cotton — madder", sku: "MUL-MAD-02",
               material: "Mul cotton", quantity: 420, price: 79, fulfilled: 420)
        ]),
    ],
    "count": 5,
    "limit": 20,
    "offset": 0,
  ]

  static let inventoryDetail: [String: Any] = [
    "id": "invord_1048",
    "status": "Processing",
    "quantity": 600,
    "total_price": 48_200,
    "currency_code": "inr",
    "expected_delivery_date": d("2026-12-12"),
    "order_date": d("2026-11-26"),
    "created_at": d("2026-11-26"),
    "updated_at": d("2026-12-02"),
    "order_lines": [
      line("1", item: "Mul cotton — indigo ground", sku: "MUL-IND-01",
           material: "Mul cotton", quantity: 300, price: 62, fulfilled: 120),
      line("2", item: "Chanderi silk — undyed", sku: "CHN-UND-04",
           material: "Chanderi silk", quantity: 200, price: 118),
      line("3", item: "Cotton thread — ecru", sku: "THR-ECR-02",
           material: "Cotton thread", quantity: 100, price: 48),
    ],
    "partner_info": [
      "assigned_partner_id": "ptr_meraki",
      "partner_name": "Meraki Weaves",
      "partner_status": "processing",
      "partner_started_at": d("2026-11-27", "10:12:00"),
      "delivery_date": d("2026-12-12"),
      "tracking_number": "DELH-4471289",
      "admin_notes": "Ship in two lots — the second lot can follow next week. Pack the silk separately.",
      "workflow_tasks_count": 3,
    ],
    "shipments": [
      [
        "id": "shp_1", "carrier": "Delhivery", "awb": "AWB2291045",
        "tracking_number": "AWB2291045",
        "tracking_url": "https://www.delhivery.com/track/package/AWB2291045",
        "status": "in_transit", "pickup_scheduled_date": "2026-12-02",
      ]
    ],
  ]

  static let charges: [String: Any] = [
    "charges": [
      [
        "id": "chg_1", "type": "freight", "amount": 1_200,
        "note": "Outbound freight, two lots", "direction": 1,
      ],
      [
        "id": "chg_2", "type": "quality_holdback", "amount": 480,
        "note": "2% quality holdback", "direction": -1,
      ],
    ],
    "totals": ["raises": 1_200, "lowers": 480, "net": 720],
    "goods_total": 48_200,
    "payable_ceiling": 48_920,
  ]

  // MARK: #3041 — Waiting on you + the bell

  static let asks: [String: Any] = [
    "asks": [
      [
        "id": "run_to_accept:run_2001", "kind": "run_to_accept", "title": "Accept a new job",
        "line": "24 pieces · weaving", "priority": "high", "since": d("2026-12-27"), "age_days": 1,
        "resource_type": "production_run", "resource_id": "run_2001", "related": [String: String](),
        "web_path": "/production-runs/run_2001", "app": ["screen": "run", "id": "run_2001"],
      ],
      [
        "id": "delivery_to_count:invord_1051", "kind": "delivery_to_count", "title": "Count a delivery in",
        "line": "From Jaipur dye house", "priority": "high", "since": d("2026-11-27"),
        "due_at": d("2026-12-05"), "age_days": 31,
        "resource_type": "inventory_order", "resource_id": "invord_1051", "related": [String: String](),
        "web_path": "/orders/incoming/invord_1051/receive", "app": ["screen": "incoming_delivery", "id": "invord_1051"],
      ],
      [
        "id": "estimate_request:dinq_1", "kind": "estimate_request", "title": "Send a price",
        "line": "Indigo block-print kurta", "priority": "normal", "since": d("2026-12-26"), "age_days": 2,
        "resource_type": "design_inquiry", "resource_id": "dinq_1", "related": [String: String](),
        "web_path": "/inquiries/dinq_1", "app": ["screen": "inquiry", "id": "dinq_1"],
      ],
    ],
    "count": 3,
    "partial": [String](),
  ]

  static let notifications: [String: Any] = [
    "notifications": [
      [
        "id": "noti_1", "channel": "feed", "trigger_type": "production_run_sent",
        "resource_type": "production_run", "resource_id": "run_2001", "is_unread": true,
        "created_at": d("2026-12-27"),
        "data": ["title": "New job: Indigo stole", "description": "24 pieces · weaving", "production_run_id": "run_2001"],
      ],
      [
        "id": "noti_2", "channel": "feed", "trigger_type": "design_inquiry_invite",
        "resource_type": "design_inquiry", "resource_id": "dinq_1", "is_unread": true,
        "created_at": d("2026-12-26"),
        "data": ["title": "JYT asked for a price", "description": "Indigo block-print kurta", "url": "/inquiries/dinq_1"],
      ],
      [
        "id": "noti_3", "channel": "feed", "trigger_type": "payment_received",
        "is_unread": false, "created_at": d("2026-12-20"),
        "data": ["title": "Payment received", "description": "INR 18,400 for run 1998"],
      ],
    ],
    "count": 3, "offset": 0, "limit": 30,
  ]

  static let incomingList: [String: Any] = [
    "incoming_deliveries": [
      [
        "id": "invord_1051",
        "status": "Shipped",
        "order_date": d("2026-11-27"),
        "expected_delivery_date": d("2026-12-05"),
        "is_sample": false,
        "from": "Jaipur dye house",
        "invoice_number": "INV-2291",
        "lines": [
          [
            "id": "il_1", "name": "Indigo dye cake", "unit": "kg",
            "ordered": 40, "received": 0, "outstanding": 40,
          ],
          [
            "id": "il_2", "name": "Sodium hydrosulphite", "unit": "kg",
            "ordered": 25, "received": 0, "outstanding": 25,
          ],
        ],
        "outstanding": 65,
        "fully_received": false,
        "can_confirm": true,
        "created_at": d("2026-11-27"),
      ],
      [
        "id": "invord_1050",
        "status": "Delivered",
        "order_date": d("2026-11-14"),
        "expected_delivery_date": d("2026-11-19"),
        "is_sample": true,
        "from": "JYT central warehouse",
        "invoice_number": "INV-2287",
        "lines": [
          [
            "id": "il_3", "name": "Block print sample set", "unit": "set",
            "ordered": 6, "received": 6, "outstanding": 0,
          ]
        ],
        "outstanding": 0,
        "fully_received": true,
        "can_confirm": false,
        "cannot_confirm_reason": "fully_received",
        "created_at": d("2026-11-14"),
      ],
      [
        "id": "invord_1049",
        "status": "Pending",
        "order_date": d("2026-12-01"),
        "expected_delivery_date": d("2026-12-09"),
        "is_sample": false,
        "from": "Surat weaving unit",
        "invoice_number": "INV-2298",
        "lines": [
          [
            "id": "il_4", "name": "Chanderi silk — undyed", "unit": "m",
            "ordered": 200, "received": 0, "outstanding": 200,
          ]
        ],
        "outstanding": 200,
        "fully_received": false,
        "can_confirm": false,
        "cannot_confirm_reason": "not_dispatched",
        "created_at": d("2026-12-01"),
      ],
    ],
    "count": 3,
    "location_id": "loc_meraki",
  ]

  // MARK: Tasks (individual persona)

  private static func task(
    id: String, title: String, description: String, priority: String,
    status: String, updated: String, design: String? = nil,
    quantity: Int? = nil, runType: String? = nil
  ) -> [String: Any] {
    var row: [String: Any] = [
      "id": id,
      "title": title,
      "description": description,
      "priority": priority,
      "status": status,
      "created_at": d("2026-11-20"),
      "updated_at": updated,
    ]
    if let design {
      var run: [String: Any] = [
        "id": "run_2001", "status": "in_progress",
        "run_type": runType ?? "production", "design_id": "dsg_01",
        "design_name": design,
      ]
      if let quantity { run["quantity"] = quantity }
      row["production_run"] = run
    }
    return row
  }

  static let taskList: [String: Any] = [
    "tasks": [
      task(
        id: "tsk_01", title: "Photograph the indigo kurta range",
        description: "Studio shoot for the SS27 catalogue — flat lays, three on-model looks, and a detail set on the block print.",
        priority: "high", status: "in_progress",
        updated: d("2026-12-05", "14:20:00"),
        design: "Indigo Block Print Kurta", quantity: 120),
      task(
        id: "tsk_02", title: "Colour-match the madder dye lot",
        description: "Compare the new madder lot against the approved swatch and send the measured Lab values.",
        priority: "high", status: "assigned",
        updated: d("2026-12-04", "09:10:00"),
        design: "Chanderi Silk Saree Set", quantity: 80),
      task(
        id: "tsk_03", title: "Shoot the khadi co-ord on location",
        description: "Morning light at the mill courtyard. Full set, one model, two looks.",
        priority: "medium", status: "accepted",
        updated: d("2026-12-03", "17:45:00"),
        design: "Khadi Co-ord Set", quantity: 40),
      task(
        id: "tsk_04", title: "Edit and deliver the scarf lookbook",
        description: "Twelve retouched frames, sized for the storefront and the catalogue.",
        priority: "medium", status: "assigned",
        updated: d("2026-12-02", "11:30:00"),
        design: "Handloom Scarf Collection"),
      task(
        id: "tsk_05", title: "Measure the wide-leg pants block",
        description: "Measure the approved block and record the size set on the design.",
        priority: "low", status: "pending",
        updated: d("2026-11-30", "16:00:00"),
        design: "Mul Cotton Wide-Leg Pants"),
      task(
        id: "tsk_06", title: "Hand over raw files — ajrakh jacket",
        description: "Delivered to the shared folder on 28 Nov.",
        priority: "medium", status: "completed",
        updated: d("2026-11-28", "10:05:00"),
        design: "Ajrakh Panel Jacket"),
    ],
    "count": 6,
  ]

  private static func subtask(
    _ id: String, _ title: String, _ status: String, _ order: Int
  ) -> [String: Any] {
    [
      "id": id, "title": title, "status": status,
      "parent_task_id": "tsk_01",
      "metadata": ["order": order],
    ]
  }

  static let taskDetail: [String: Any] = [
    "id": "tsk_01",
    "title": "Photograph the indigo kurta range",
    "description": "Studio shoot for the SS27 catalogue — flat lays, three on-model looks, and a detail set on the block print. Samples are with you; two are pressed, the third still needs a steam.",
    "priority": "high",
    "status": "in_progress",
    "created_at": d("2026-11-20"),
    "updated_at": d("2026-12-05", "14:20:00"),
    "metadata": ["order": 1],
    "subtasks": [
      subtask("tsk_01a", "Steam and press the samples", "completed", 1),
      subtask("tsk_01b", "Shoot flat lays on ivory", "completed", 2),
      subtask("tsk_01c", "Shoot on-model, 3 looks", "in_progress", 3),
      subtask("tsk_01d", "Colour-match and hand over files", "assigned", 4),
    ],
    "comments": [],
    "production_run": [
      "id": "run_2001", "status": "in_progress", "run_type": "production",
      "quantity": 120, "design_id": "dsg_01",
      "design_name": "Indigo Block Print Kurta",
    ],
  ]

  static let taskComments: [[String: Any]] = [
    [
      "id": "cmt_1",
      "comment": "Samples reach you tomorrow morning — the blue one still needs a press.",
      "author_type": "admin", "author_name": "JYT",
      "created_at": d("2026-12-04", "18:12:00"),
    ],
    [
      "id": "cmt_2",
      "comment": "Noted. I'll shoot the flat lays first and keep the on-model set for Friday morning.",
      "author_type": "partner", "author_name": "Arjun",
      "created_at": d("2026-12-05", "08:40:00"),
    ],
  ]

  // MARK: Shared folders (individual persona)

  private static func media(
    _ id: String, _ name: String, _ url: String, _ mime: String,
    _ size: Int, _ created: String
  ) -> [String: Any] {
    [
      "id": id,
      "file_name": name,
      "original_name": name,
      "file_path": url,
      "file_type": mime.hasPrefix("video") ? "video" : "image",
      "mime_type": mime,
      "file_size": size,
      "created_at": created,
    ]
  }

  private static let folderOneMedia: [[String: Any]] = [
    media("med_1", "kurta-front.jpg", studio1, "image/jpeg", 2_480_000, d("2026-12-04")),
    media("med_2", "kurta-detail.jpg", studio2, "image/jpeg", 1_920_000, d("2026-12-04")),
    media("med_3", "kurta-back.jpg", studio3, "image/jpeg", 2_210_000, d("2026-12-04")),
    media("med_4", "flat-lay-01.jpg", studio4, "image/jpeg", 3_100_000, d("2026-12-04")),
    media("med_5", "flat-lay-02.jpg", studio5, "image/jpeg", 2_870_000, d("2026-12-04")),
    media("med_6", "on-model-a.jpg", studio6, "image/jpeg", 3_940_000, d("2026-12-03")),
    media("med_7", "on-model-b.jpg", studio7, "image/jpeg", 3_612_000, d("2026-12-03")),
    media("med_8", "print-swatch.jpg", studio2, "image/jpeg", 1_120_000, d("2026-12-03")),
    media("med_9", "walkthrough.mp4", studio1, "video/mp4", 18_400_000, d("2026-12-02")),
  ]

  static let folderList: [String: Any] = [
    "shared_folders": [
      [
        "id": "flr_01", "name": "SS27 · Indigo range",
        "slug": "ss27-indigo", "path": "/ss27-indigo",
        "description": "Studio and catalogue shots for the indigo kurtas. Upload at full resolution — we crop later.",
        "is_public": false,
        "media_files": folderOneMedia,
        "assigned_persons": [
          ["id": "ppl_1", "first_name": "Arjun", "last_name": "Mehta"],
          ["id": "ppl_2", "first_name": "Nisha", "last_name": "Rao"],
        ],
      ],
      [
        "id": "flr_02", "name": "SS27 · Khadi co-ord",
        "slug": "ss27-khadi", "path": "/ss27-khadi",
        "description": "Location shoot at the mill courtyard.",
        "is_public": false,
        "media_files": [
          media("med_10", "mill-01.jpg", studio4, "image/jpeg", 2_400_000, d("2026-12-01")),
          media("med_11", "mill-02.jpg", studio5, "image/jpeg", 2_600_000, d("2026-12-01")),
          media("med_12", "mill-03.jpg", studio6, "image/jpeg", 2_750_000, d("2026-12-01")),
          media("med_13", "mill-04.jpg", studio7, "image/jpeg", 2_300_000, d("2026-12-01")),
        ],
        "assigned_persons": [
          ["id": "ppl_1", "first_name": "Arjun", "last_name": "Mehta"]
        ],
      ],
      [
        "id": "flr_03", "name": "Ajrakh jacket — raw files",
        "slug": "ajrakh-jacket", "path": "/ajrakh-jacket",
        "description": "Delivered 28 Nov. Kept for retouch reference.",
        "is_public": false,
        "media_files": [
          media("med_14", "ajrakh-01.jpg", studio2, "image/jpeg", 4_100_000, d("2026-11-28")),
          media("med_15", "ajrakh-02.jpg", studio3, "image/jpeg", 4_300_000, d("2026-11-28")),
        ],
        "assigned_persons": [],
      ],
      [
        "id": "flr_04", "name": "Brand assets",
        "slug": "brand-assets", "path": "/brand-assets",
        "description": "Logos, type and packaging references shared with every studio.",
        "is_public": true,
        "media_files": [],
        "assigned_persons": [
          ["id": "ppl_2", "first_name": "Nisha", "last_name": "Rao"]
        ],
      ],
    ]
  ]

  static let folderDetail: [String: Any] = [
    "id": "flr_01",
    "name": "SS27 · Indigo range",
    "slug": "ss27-indigo",
    "path": "/ss27-indigo",
    "description": "Studio and catalogue shots for the indigo kurtas. Upload at full resolution — we crop later.",
    "is_public": false,
    "media_files": folderOneMedia,
    "assigned_persons": [
      ["id": "ppl_1", "first_name": "Arjun", "last_name": "Mehta"],
      ["id": "ppl_2", "first_name": "Nisha", "last_name": "Rao"],
    ],
  ]

  // MARK: Payments (individual persona)

  private static func submission(
    id: String, status: String, amount: Double, created: String,
    submitted: String? = nil, reviewed: String? = nil, paid: String? = nil,
    rejection: String? = nil, items: [[String: Any]]
  ) -> [String: Any] {
    var row: [String: Any] = [
      "id": id,
      "status": status,
      "total_amount": amount,
      "currency": "inr",
      "created_at": created,
      "items": items,
    ]
    if let submitted { row["submitted_at"] = submitted }
    if let reviewed { row["reviewed_at"] = reviewed }
    if let paid { row["paid_at"] = paid }
    if let rejection { row["rejection_reason"] = rejection }
    return row
  }

  private static func item(
    _ id: String, design: String, quantity: Double, unit: Double,
    runIDs: [String]
  ) -> [String: Any] {
    [
      "id": id, "source_type": "production_run",
      "design_id": "dsg_05", "design_name": design,
      "amount": quantity * unit, "quantity": quantity, "unit_amount": unit,
      "production_run_ids": runIDs,
    ]
  }

  static let submissionList: [String: Any] = [
    "payment_submissions": [
      submission(
        id: "psub_draft", status: "Draft", amount: 18_500,
        created: d("2026-12-04"),
        items: [item("pi_d1", design: "Mul Cotton Wide-Leg Pants",
                     quantity: 100, unit: 185, runIDs: ["run_3001"])]),
      submission(
        id: "psub_01", status: "Pending", amount: 24_000,
        created: d("2026-11-26"), submitted: d("2026-11-26"),
        items: [item("pi_1", design: "Kalamkari Wrap Dress",
                     quantity: 120, unit: 200, runIDs: ["run_3002"])]),
      submission(
        id: "psub_02", status: "Under_Review", amount: 12_600,
        created: d("2026-11-22"), submitted: d("2026-11-22"),
        items: [item("pi_2", design: "Indigo Block Print Kurta",
                     quantity: 60, unit: 210, runIDs: ["run_3003"])]),
      submission(
        id: "psub_03", status: "Approved", amount: 9_800,
        created: d("2026-11-19"), submitted: d("2026-11-19"),
        reviewed: d("2026-11-23"),
        items: [item("pi_3", design: "Handloom Scarf Collection",
                     quantity: 80, unit: 122.5, runIDs: ["run_3006"])]),
      submission(
        id: "psub_04", status: "Rejected", amount: 5_400,
        created: d("2026-11-14"), submitted: d("2026-11-14"),
        reviewed: d("2026-11-17"),
        rejection: "Duplicate of PS-1041 — this run was already paid in October.",
        items: [item("pi_4", design: "Organza Dupatta",
                     quantity: 45, unit: 120, runIDs: ["run_3005"])]),
      submission(
        id: "psub_05", status: "Approved", amount: 22_000,
        created: d("2026-11-08"), submitted: d("2026-11-08"),
        reviewed: d("2026-11-12"),
        items: [item("pi_5", design: "Ajrakh Panel Jacket",
                     quantity: 110, unit: 200, runIDs: ["run_3007"])]),
      submission(
        id: "psub_06", status: "Pending", amount: 17_600,
        created: d("2026-11-03"), submitted: d("2026-11-03"),
        items: [item("pi_6", design: "Khadi Co-ord Set",
                     quantity: 80, unit: 220, runIDs: ["run_3008"])]),
      submission(
        id: "psub_07", status: "Paid", amount: 31_000,
        created: d("2026-10-24"), submitted: d("2026-10-24"),
        reviewed: d("2026-10-28"), paid: d("2026-11-01"),
        items: [item("pi_7", design: "Chanderi Silk Saree Set",
                     quantity: 100, unit: 310, runIDs: ["run_3009"])]),
      submission(
        id: "psub_08", status: "Paid", amount: 14_200,
        created: d("2026-10-10"), submitted: d("2026-10-10"),
        reviewed: d("2026-10-14"), paid: d("2026-10-18"),
        items: [item("pi_8", design: "Mul Cotton Wide-Leg Pants",
                     quantity: 80, unit: 177.5, runIDs: ["run_3010"])]),
    ],
    "count": 9,
  ]

  static let submissionDetail: [String: Any] = [
    "id": "psub_draft",
    "status": "Draft",
    "total_amount": 18_500,
    "currency": "inr",
    "created_at": d("2026-12-04"),
    "items": [
      [
        "id": "pi_d1", "source_type": "production_run",
        "design_id": "dsg_05", "design_name": "Mul Cotton Wide-Leg Pants",
        "amount": 18_500, "quantity": 100, "unit_amount": 185,
        "production_run_ids": ["run_3001"],
      ]
    ],
  ]

  private static func payable(
    run: String, designID: String, design: String, completed: String,
    quantity: Double, unit: Double, billing: String,
    open: Bool = false, derived: Bool = false
  ) -> [String: Any] {
    [
      "run_id": run, "design_id": designID, "design_name": design,
      "completed_at": completed, "payable_quantity": quantity,
      "unit_amount": unit, "unit_is_derived": derived,
      "amount": quantity * unit, "billing_status": billing,
      "design_has_open_submission": open,
    ]
  }

  static let payableRuns: [String: Any] = [
    "payable_runs": [
      payable(run: "run_3001", designID: "dsg_05",
              design: "Mul Cotton Wide-Leg Pants", completed: d("2026-11-27"),
              quantity: 100, unit: 185, billing: "clear"),
      payable(run: "run_3002", designID: "dsg_07",
              design: "Kalamkari Wrap Dress", completed: d("2026-11-26"),
              quantity: 120, unit: 200, billing: "clear"),
      payable(run: "run_3003", designID: "dsg_01",
              design: "Indigo Block Print Kurta", completed: d("2026-11-24"),
              quantity: 60, unit: 210, billing: "partly_billed"),
      payable(run: "run_3004", designID: "dsg_02",
              design: "Chanderi Silk Saree Set", completed: d("2026-11-21"),
              quantity: 100, unit: 310, billing: "billed"),
      payable(run: "run_3005", designID: "dsg_08",
              design: "Organza Dupatta", completed: d("2026-11-18"),
              quantity: 45, unit: 0, billing: "unknown"),
      payable(run: "run_3006", designID: "dsg_06",
              design: "Handloom Scarf Collection", completed: d("2026-11-15"),
              quantity: 80, unit: 122.5, billing: "clear", open: true),
    ]
  ]

  static let payments: [String: Any] = [
    "payments": [
      [
        "id": "pay_1", "amount": 31_000, "status": "completed",
        "payment_type": "payout", "payment_date": d("2026-11-01"),
        "currency_code": "inr", "created_at": d("2026-11-01"),
      ],
      [
        "id": "pay_2", "amount": 14_200, "status": "completed",
        "payment_type": "payout", "payment_date": d("2026-10-18"),
        "currency_code": "inr", "created_at": d("2026-10-18"),
      ],
    ],
    "count": 2,
  ]
}
#endif
