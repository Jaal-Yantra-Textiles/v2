import Foundation

/// The partner API client — the Swift counterpart of the partner-ui hooks
/// (`apps/partner-ui/src/hooks/api/*`). All requests run against the
/// `/partners/*` surface with the JWT from the Keychain.
///
/// Every authenticated request goes through `authorizedData(_:)`, the one
/// place that adds the bearer. A 401 there triggers one token refresh
/// (shared by every request that hit the 401 at the same time) and one
/// retry; if the token still can't be used, `.partnerSessionExpired` is
/// posted and AuthStore signs the partner out.
actor PartnerAPI {
  static let shared = PartnerAPI()

  private let decoder: JSONDecoder
  private let session: URLSession
  /// The refresh in flight, if any — concurrent 401s await this one task
  /// instead of each spending the old token on its own refresh.
  private var refreshTask: Task<String, Error>?
  /// #3016 — turning two-step on swaps the session: from the moment the
  /// server accepts the code, the old token is refused and the answer carries
  /// the new one. While that call is in flight no refresh may start on the old
  /// token (the server would refuse it and sign the partner out), and a
  /// request that comes back 401 waits for the new token instead. Android
  /// holds its refresh lock across the same call.
  private var tokenSwapTask: Task<[String], Error>?

  private init() {
    let d = JSONDecoder()
    // ISO 8601 (Medusa's own timestamps) or JS `Date.toString()`. The design
    // routes emit partner_started/finished/completed through
    // `String(new Date(...))` — "Wed Sep 23 2026 09:18:09 GMT+1000
    // (Australian Eastern Standard Time)" — server-locale formatted, so
    // parse it on its own terms (designs/[designId]/route.ts:216).
    d.dateDecodingStrategy = .custom { decoder in
      let container = try decoder.singleValueContainer()
      let raw = try container.decode(String.self)
      for formatter in [ISO8601DateFormatter.fractional, ISO8601DateFormatter.standard] {
        if let date = formatter.date(from: raw) {
          return date
        }
      }
      if let date = Self.parseJavaScriptDate(raw) {
        return date
      }
      throw DecodingError.dataCorruptedError(
        in: container,
        debugDescription: "Unparseable date: \(raw)")
    }
    self.decoder = d
    self.session = URLSession(configuration: .ephemeral)
  }

  /// JS `Date.toString()` — strip the trailing "(Timezone Name)" and parse
  /// "EEE MMM dd yyyy HH:mm:ss 'GMT'Z" with a POSIX locale.
  static let jsDateFormatter: DateFormatter = {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "EEE MMM dd yyyy HH:mm:ss 'GMT'Z"
    return f
  }()

  static func parseJavaScriptDate(_ raw: String) -> Date? {
    var candidate = raw
    if let paren = raw.range(of: " (") {
      candidate = String(raw[..<paren.lowerBound])
    }
    return jsDateFormatter.date(from: candidate)
  }

  // MARK: - Requests

  /// POST /auth/partner/emailpass — raw login so an unverified email
  /// surfaces as `verificationRequired` instead of an opaque 401.
  /// `twoStep` is set when a code is owed: NOT signed in, nothing stored.
  struct LoginOutcome {
    let verificationRequired: Bool
    let email: String
    var twoStep: TwoStepPending? = nil
  }

  func login(email: String, password: String) async throws -> LoginOutcome {
    #if DEBUG && DEMO_SCREENSHOTS
    Keychain.saveToken("demo-screenshot-token")
    SessionClock.markRefreshed()
    return LoginOutcome(verificationRequired: false, email: email)
    #else
    let parsed: [String: Any]?
    do {
      parsed = try await postSignIn("auth/partner/emailpass", body: ["email": email, "password": password])
    } catch let error as PartnerError where error.isUnauthorized {
      // Only here does a 401 mean the credentials were wrong.
      throw PartnerError.invalidCredentials
    }

    switch TwoStep.signInOutcome(parsed) {
    case .verifyEmail:
      return LoginOutcome(verificationRequired: true, email: email)
    case .codeOwed(let pending):
      return LoginOutcome(verificationRequired: false, email: email, twoStep: pending)
    case .signedIn(let token):
      Keychain.saveToken(token)
      SessionClock.markRefreshed()
      return LoginOutcome(verificationRequired: false, email: email)
    case .unusable:
      throw PartnerError.invalidResponse
    }
    #endif
  }

  /// POST /auth/partner/phone-pin — phone number + 6-digit PIN (#2320).
  /// The backend reads the number in any format and locks it after 5 wrong PINs.
  /// Returns the pending second step when two-step sign-in is on (the same
  /// person as email + password, so the same rule), else nil = signed in.
  @discardableResult
  func loginWithPhone(phone: String, pin: String) async throws -> TwoStepPending? {
    #if DEBUG && DEMO_SCREENSHOTS
    Keychain.saveToken("demo-screenshot-token")
    SessionClock.markRefreshed()
    return nil
    #else
    let parsed = try await postSignIn("auth/partner/phone-pin", body: ["phone": phone, "pin": pin])
    switch TwoStep.signInOutcome(parsed) {
    case .codeOwed(let pending):
      return pending
    case .signedIn(let token):
      Keychain.saveToken(token)
      SessionClock.markRefreshed()
      return nil
    case .verifyEmail, .unusable:
      throw PartnerError.invalidResponse
    }
    #endif
  }

  /// A sign-in request. Sends `x-jyt-two-step: 1`: this build can ask for the
  /// code, so the server answers with the challenge instead of the "use the
  /// website" refusal it gives older builds. No stored token is sent.
  static func signInRequest(_ path: String, body: [String: String]) throws -> URLRequest {
    var request = URLRequest(url: makeURL(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("1", forHTTPHeaderField: TwoStep.capableHeader)
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    return request
  }

  private func postSignIn(_ path: String, body: [String: String]) async throws -> [String: Any]? {
    let (data, response) = try await session.data(for: try Self.signInRequest(path, body: body))
    try Self.check(response, data: data)
    return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
  }

  /// The second step's request: the interim token rides on this one request only.
  static func twoStepVerifyRequest(_ pending: TwoStepPending, method: TwoStepMethod, code: String) throws -> URLRequest {
    var request = URLRequest(url: makeURL("auth/mfa/challenges/\(pending.challengeId)/verify"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(pending.interimToken)", forHTTPHeaderField: "Authorization")
    request.httpBody = try JSONSerialization.data(withJSONObject: [
      "method": method.rawValue,
      "code": code.trimmingCharacters(in: .whitespacesAndNewlines),
    ])
    return request
  }

  /// POST /auth/mfa/challenges/:id/verify — the second step. A session is
  /// stored only when the server accepts the code; a refusal throws
  /// `PartnerError.http` with the server's reason and stores nothing.
  func verifyTwoStep(_ pending: TwoStepPending, method: TwoStepMethod, code: String) async throws {
    let request = try Self.twoStepVerifyRequest(pending, method: method, code: code)
    let (data, response) = try await session.data(for: request)
    try Self.check(response, data: data)
    let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    guard let token = parsed?["token"] as? String, !token.isEmpty else {
      throw PartnerError.invalidResponse
    }
    Keychain.saveToken(token)
    SessionClock.markRefreshed()
  }

  // MARK: - Two-step sign-in set-up (Profile → Two-step sign-in)
  //
  // The twin of partner web's `hooks/api/two-step.tsx`: same routes, same
  // order. Nothing here logs: the secret, the QR address, the recovery codes
  // and the token only ever go back to the caller or into the Keychain.

  /// GET /partners/me/two-step — is it available, and is it on for me.
  func twoStepStatus() async throws -> TwoStepStatus {
    let response: TwoStepStatusResponse = try await get(path: "partners/me/two-step")
    return response.two_step
  }

  /// A JSON request with no bearer on it: `authorizedData` adds that.
  static func twoStepRequest(_ method: String, _ path: String, body: [String: String]) throws -> URLRequest {
    var request = URLRequest(url: makeURL(path))
    request.httpMethod = method
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    return request
  }

  /// Clears a half-finished set-up (no code is asked for one never turned on).
  static func twoStepClearRequest(factorId: String) throws -> URLRequest {
    try twoStepRequest("DELETE", "auth/mfa/factors/\(factorId)", body: [:])
  }

  /// `issuer` and `label` are what the authenticator app shows beside the code.
  static func twoStepStartRequest(label: String) throws -> URLRequest {
    try twoStepRequest(
      "POST", "auth/mfa/factors", body: ["provider": "totp", "issuer": TwoStepSetup.issuer, "label": label])
  }

  static func twoStepConfirmRequest(factorId: String, code: String) throws -> URLRequest {
    try twoStepRequest(
      "POST", "partners/me/two-step/confirm",
      body: ["factor_id": factorId, "code": code.trimmingCharacters(in: .whitespacesAndNewlines)])
  }

  static func twoStepTurnOffRequest(factorId: String, method: TwoStepMethod, code: String) throws -> URLRequest {
    try twoStepRequest(
      "DELETE", "auth/mfa/factors/\(factorId)",
      body: ["method": method.rawValue, "code": code.trimmingCharacters(in: .whitespacesAndNewlines)])
  }

  /// Since Medusa 2.24 the server asks for a current code (authenticator or
  /// recovery) before it replaces the recovery codes, so a stolen session
  /// alone cannot make codes that get past two-step sign-in. An empty body
  /// is a 400.
  static func twoStepNewCodesRequest(method: TwoStepMethod, code: String) throws -> URLRequest {
    try twoStepRequest(
      "POST", "auth/mfa/recovery-codes",
      body: ["method": method.rawValue, "code": code.trimmingCharacters(in: .whitespacesAndNewlines)])
  }

  /// Begin set-up: the server makes a secret and returns it with the QR
  /// address. A half-finished earlier attempt is cleared first (the server
  /// allows only one at a time, and its secret was never shown again anyway).
  func startTwoStep(label: String, pendingFactorId: String?) async throws -> TwoStepSetupStart {
    if let pendingFactorId {
      _ = try await authorizedData(try Self.twoStepClearRequest(factorId: pendingFactorId))
    }
    let data = try await authorizedData(try Self.twoStepStartRequest(label: label))
    let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    guard let id = (parsed?["mfa_factor"] as? [String: Any])?["id"] as? String, !id.isEmpty,
          let secret = parsed?["secret"] as? String, !secret.isEmpty,
          let address = parsed?["otpauth_url"] as? String, !address.isEmpty
    else {
      throw PartnerError.invalidResponse
    }
    return TwoStepSetupStart(factorId: id, secret: secret, otpauthURL: address)
  }

  /// POST /partners/me/two-step/confirm — finish set-up with the first code
  /// from the app. From the moment the server accepts it, the session this
  /// phone held is refused; the answer carries the one that replaces it. That
  /// token is stored BEFORE this returns (no suspension between reading the
  /// answer and storing it), so nothing runs on the old one in between.
  /// Returns the recovery codes, shown this once.
  ///
  /// A refresh already running finishes first; none starts until this ends.
  /// Not retried on 401 (like Android): the retry would refresh the token
  /// this call is replacing.
  func confirmTwoStep(factorId: String, code: String) async throws -> [String] {
    if let refreshTask {
      _ = try? await refreshTask.value
    }
    let request = try Self.twoStepConfirmRequest(factorId: factorId, code: code)
    let task = Task<[String], Error> {
      let (data, response) = try await self.session.data(for: Self.authorize(request, token: Keychain.loadToken()))
      try Self.check(response, data: data)
      return try Self.storeTwoStepConfirm(data)
    }
    tokenSwapTask = task
    defer { tokenSwapTask = nil }
    return try await task.value
  }

  /// Reads the confirm answer and stores its token: no suspension between
  /// reading it and storing it. No token back is an error.
  static func storeTwoStepConfirm(_ data: Data) throws -> [String] {
    let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    guard let token = parsed?["token"] as? String, !token.isEmpty else {
      throw TwoStepSetup.NoSession()
    }
    Keychain.saveToken(token)
    SessionClock.markRefreshed()
    return (parsed?["recovery_codes"] as? [String]) ?? []
  }

  /// POST /auth/mfa/recovery-codes — fresh recovery codes. The old ones stop
  /// working. The server asks for a current code and refuses a wrong one.
  func newTwoStepRecoveryCodes(method: TwoStepMethod, code: String) async throws -> [String] {
    let data = try await authorizedData(try Self.twoStepNewCodesRequest(method: method, code: code))
    let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    return (parsed?["recovery_codes"] as? [String]) ?? []
  }

  /// DELETE /auth/mfa/factors/:id — turn it off. The server asks for a
  /// current code (authenticator or recovery) and refuses a wrong one.
  func turnOffTwoStep(factorId: String, method: TwoStepMethod, code: String) async throws {
    _ = try await authorizedData(try Self.twoStepTurnOffRequest(factorId: factorId, method: method, code: code))
  }

  nonisolated func logout() {
    Keychain.clearToken()
    SessionClock.clear()
    Task { await self.clearRoleSignals() }
  }

  // MARK: - Role signals (#2942)

  /// What this partner does; read once per session (it changes only when
  /// the partner starts doing something new). Dropped on sign-out.
  private var roleSignalsCache: PartnerRoleSignals?

  func roleSignals() async throws -> PartnerRoleSignals {
    if let roleSignalsCache { return roleSignalsCache }
    let r: PartnerRoleSignalsResponse = try await get(path: "partners/role-signals")
    roleSignalsCache = r.signals
    return r.signals
  }

  func clearRoleSignals() {
    roleSignalsCache = nil
  }

  // MARK: - Token refresh

  /// POST /partners/auth/refresh — swaps the stored JWT (which may already
  /// be expired, up to 30 days) for a fresh one and saves it. Concurrent
  /// callers share one request. Throws `PartnerError.http(401)` when the
  /// token can't be refreshed; network/5xx errors propagate as they are.
  @discardableResult
  func refreshToken() async throws -> String {
    if let tokenSwapTask {
      _ = try? await tokenSwapTask.value
    }
    if let refreshTask {
      return try await refreshTask.value
    }
    guard let current = Keychain.loadToken() else {
      throw PartnerError.http(status: 401, message: "")
    }
    let task = Task { try await self.performRefresh(token: current) }
    refreshTask = task
    defer { refreshTask = nil }
    return try await task.value
  }

  private func performRefresh(token: String) async throws -> String {
    #if DEBUG && DEMO_SCREENSHOTS
    Keychain.saveToken("demo-screenshot-token")
    SessionClock.markRefreshed()
    return "demo-screenshot-token"
    #else
    var request = URLRequest(url: Self.makeURL("partners/auth/refresh"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    let (data, response) = try await session.data(for: request)
    try Self.check(response, data: data)
    let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    guard let fresh = parsed?["token"] as? String, !fresh.isEmpty else {
      throw PartnerError.invalidResponse
    }
    Keychain.saveToken(fresh)
    SessionClock.markRefreshed()
    return fresh
    #endif
  }

  func me() async throws -> PartnerMe {
    try await get(path: "partners/me")
  }

  func orders(
    kind: String = "design",
    limit: Int = 20,
    offset: Int = 0,
    query: String? = nil,
    status: String? = nil,
    extras: Bool = false
  ) async throws -> PartnerOrderListResponse {
    var path = "partners/orders?kind=\(kind)&limit=\(limit)&offset=\(offset)"
    // #2948 — also the rows that are not numbered orders (designs not ordered
    // yet, drop-ship, incoming deliveries). Only a screen that can show them asks.
    if extras { path += "&extras=true" }
    if let status, !status.isEmpty { path += "&status=\(status)" }
    if let query, !query.isEmpty {
      let encoded = query.addingPercentEncoding(
        withAllowedCharacters: .urlQueryAllowed) ?? query
      path += "&q=\(encoded)"
    }
    return try await get(path: path)
  }

  func order(id: String) async throws -> PartnerOrder {
    struct Wrapper: Codable { let order: PartnerOrder }
    let wrapper: Wrapper = try await get(path: "partners/orders/\(id)")
    return wrapper.order
  }

  // MARK: - Draft orders (a seller builds an order for a buyer)

  func createDraftOrder(_ body: CreateDraftOrderBody) async throws -> DraftOrder {
    let r: DraftOrderResponse = try await post(path: "partners/draft-orders", json: try JSONEncoder().encode(body))
    return r.draft_order
  }

  func draftOrder(id: String) async throws -> DraftOrder {
    let r: DraftOrderResponse = try await get(path: "partners/draft-orders/\(id)")
    return r.draft_order
  }

  func editDraftItems(id: String, _ body: EditDraftItemsBody) async throws -> DraftOrder {
    let r: DraftOrderResponse = try await post(path: "partners/draft-orders/\(id)/items", json: try JSONEncoder().encode(body))
    return r.draft_order
  }

  func convertDraftOrder(id: String) async throws -> ConvertedOrder {
    try await post(path: "partners/draft-orders/\(id)/convert")
  }

  func deleteDraftOrder(id: String) async throws {
    var request = URLRequest(url: Self.makeURL("partners/draft-orders/\(id)"))
    request.httpMethod = "DELETE"
    _ = try await authorizedData(request)
  }

  /// `preview` reads the amount; otherwise makes (or reuses) the link, and
  /// emails it only when `sendEmail`.
  func orderPaymentLink(orderID: String, preview: Bool, sendEmail: Bool = false) async throws -> PaymentLinkResult {
    struct Body: Encodable { var preview: Bool?; var confirm: Bool?; var send_email: Bool? }
    let body = preview ? Body(preview: true) : Body(confirm: true, send_email: sendEmail)
    return try await post(path: "partners/orders/\(orderID)/payment-link", json: try JSONEncoder().encode(body))
  }

  func markOrderPaid(orderID: String, preview: Bool) async throws -> MarkPaidResult {
    struct Body: Encodable { var preview: Bool?; var confirm: Bool? }
    let body = preview ? Body(preview: true) : Body(confirm: true)
    return try await post(path: "partners/orders/\(orderID)/mark-paid", json: try JSONEncoder().encode(body))
  }

  func storeCustomers(query: String?) async throws -> [StoreCustomer] {
    var path = "partners/customers?limit=30"
    if let query, !query.isEmpty {
      path += "&q=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? query)"
    }
    let r: StoreCustomerList = try await get(path: path)
    return r.customers ?? []
  }

  func orderShippingOptions(orderID: String) async throws -> [OrderShippingOption] {
    let r: OrderShippingOptionList = try await get(path: "partners/orders/\(orderID)/shipping-options")
    return r.shipping_options ?? []
  }

  /// Pack every line (one fulfilment) on the chosen option, then mark it
  /// shipped with the tracking number if there is one.
  func shipWholeOrder(orderID: String, items: [(id: String, quantity: Int)], shippingOptionID: String?, trackingNumber: String?, trackingURL: String?) async throws {
    struct Item: Encodable { let id: String; let quantity: Int }
    struct FulfilBody: Encodable { let items: [Item]; var shipping_option_id: String? }
    let fulfilled: FulfilledOrder = try await post(
      path: "partners/orders/\(orderID)/fulfillments",
      json: try JSONEncoder().encode(FulfilBody(items: items.map { Item(id: $0.id, quantity: $0.quantity) }, shipping_option_id: shippingOptionID)))
    let fulfillment = fulfilled.order
    struct Label: Encodable { let tracking_number: String; let tracking_url: String; let label_url: String }
    struct ShipBody: Encodable { let items: [Item]; var labels: [Label]? }
    let tracking = trackingNumber?.trimmingCharacters(in: .whitespaces) ?? ""
    let labels = tracking.isEmpty ? nil : [Label(tracking_number: tracking, tracking_url: trackingURL ?? "", label_url: "")]
    try await post(
      path: "partners/orders/\(orderID)/fulfillments/\(fulfillment.id)/shipment",
      json: try JSONEncoder().encode(ShipBody(items: items.map { Item(id: $0.id, quantity: $0.quantity) }, labels: labels)))
  }

  // MARK: - Designs & production runs

  func designs(limit: Int = 20, offset: Int = 0, query: String? = nil) async throws -> PartnerDesignListResponse {
    var path = "partners/designs?limit=\(limit)&offset=\(offset)"
    if let query, !query.isEmpty {
      path += "&q=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? query)"
    }
    return try await get(path: path)
  }

  func design(id: String) async throws -> DesignDetail {
    struct Wrapper: Codable { let design: DesignDetail }
    let wrapper: Wrapper = try await get(path: "partners/designs/\(id)")
    return wrapper.design
  }

  /// The design's moodboards from this partner's view: their own plus
  /// everyone else's (#2017). Same endpoint the Android app reads.
  func designMoodboards(id: String) async throws -> MoodboardBoardsResponse {
    try await get(path: "partners/designs/\(id)/moodboards")
  }

  /// GET /partners/designs/{id}/plan — the design's steps, read here for
  /// their parcels. Only the design's owner may read it (404 otherwise).
  func designPlan(id: String) async throws -> DesignPlan? {
    let response: DesignPlanResponse = try await get(path: "partners/designs/\(id)/plan")
    return response.plan
  }

  func productionRuns(designId: String? = nil, limit: Int = 20, offset: Int = 0) async throws -> ProductionRunListResponse {
    var path = "partners/production-runs?limit=\(limit)&offset=\(offset)"
    if let designId {
      path += "&design_id=\(designId)"
    }
    return try await get(path: path)
  }

  func productionRun(id: String) async throws -> ProductionRunDetail {
    try await get(path: "partners/production-runs/\(id)")
  }

  // MARK: - Send a run's goods onwards
  // See GoodsTransferModels.swift. The destination is the one JYT set on
  // the run; the app never sends one.

  /// The hops recorded for this run, newest first.
  func runGoodsTransfers(runId: String) async throws -> [RunGoodsTransfer] {
    try await runGoodsTransfersPage(runId: runId).goods_transfers ?? []
  }

  /// The hops, and with them whether India Post can be used for this run.
  func runGoodsTransfersPage(runId: String) async throws -> RunGoodsTransfersResponse {
    try await get(path: "partners/production-runs/\(runId)/transfers")
  }

  /// Book a courier to the run's destination, or (no carrier) record the
  /// hop without one.
  func createRunGoodsTransfer(
    runId: String, body: CreateRunTransferBody
  ) async throws -> CreatedRunTransfer {
    let response: CreateRunTransferResponse = try await post(
      path: "partners/production-runs/\(runId)/transfers",
      json: try JSONEncoder().encode(body)
    )
    return response.goods_transfer
  }

  // MARK: - Add a material (catalog pick or the partner's own)
  // See MaterialModels.swift. The partner's price is pending until an admin
  // approves it; nothing here moves a cost.

  /// The raw-material catalog, searchable. The partner's own local
  /// materials are included, other partners' are not.
  func catalogMaterials(query: String? = nil, limit: Int = 30, offset: Int = 0) async throws -> CatalogMaterialListResponse {
    var path = "partners/inventory-items/raw-materials?limit=\(limit)&offset=\(offset)"
    if let query, !query.isEmpty {
      path += "&q=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? query)"
    }
    return try await get(path: path)
  }

  /// Add a material to a run assigned to this partner. 404 when the run is
  /// not theirs; refused once the run is completed or cancelled (the
  /// server's message is thrown as is). The reply is read leniently: a 2xx
  /// is success even if its body has an odd shape.
  func addRunMaterial(runId: String, body: AddMaterialBody) async throws -> AddRunMaterialResponse? {
    let data = try await postData(
      path: "partners/production-runs/\(runId)/materials",
      json: try JSONEncoder().encode(body)
    )
    return try? decoder.decode(AddRunMaterialResponse.self, from: data)
  }

  /// Add a material to a design this partner owns. The caller refetches
  /// the design afterwards.
  func addDesignMaterial(designId: String, body: AddMaterialBody) async throws -> AddDesignMaterialResponse? {
    let data = try await postData(
      path: "partners/designs/\(designId)/materials",
      json: try JSONEncoder().encode(body)
    )
    return try? decoder.decode(AddDesignMaterialResponse.self, from: data)
  }

  // MARK: - Profit share (#2401)
  // A run made with our material can carry a deal: the partner owes us a
  // percent of what they sell its pieces for (#2322). Routes:
  // apps/backend/src/api/partners/production-runs/[id]/profit-share.

  func profitShare(runId: String) async throws -> ProfitShare {
    let wrapper: ProfitShareResponse =
      try await get(path: "partners/production-runs/\(runId)/profit-share")
    return wrapper.profit_share
  }

  /// Report pieces sold. Returns the refreshed profit share so the sheet
  /// redraws from the server's own sums.
  func recordProfitShareSale(
    runId: String,
    body: RecordProfitShareSaleBody
  ) async throws -> RecordProfitShareSaleResponse {
    try await postDecoding(
      path: "partners/production-runs/\(runId)/profit-share/sales",
      json: try JSONEncoder().encode(body)
    )
  }

  /// The run's cost rollup (partner rate/total, materials, cost per piece).
  func runCostSummary(id: String) async throws -> RunCostSummary {
    let wrapper: RunCostSummaryResponse =
      try await get(path: "partners/production-runs/\(id)/cost-summary")
    return wrapper.cost_summary
  }

  /// How many consumption logs the run has (only the count is fetched).
  func runConsumptionLogCount(id: String) async throws -> Int {
    let response: ConsumptionLogCountResponse =
      try await get(path: "partners/production-runs/\(id)/consumption-logs?limit=1")
    return response.count
  }

  // MARK: - Inventory orders
  // The raw-material purchase orders the partner is commissioned for —
  // the mobile counterpart of the partner-ui inventory-orders hooks
  // (apps/partner-ui/src/hooks/api/partner-inventory-orders.tsx).

  func inventoryOrders(
    limit: Int = 20,
    offset: Int = 0,
    status: String? = nil,
    query: String? = nil
  ) async throws -> PartnerInventoryOrderListResponse {
    var path = "partners/inventory-orders?limit=\(limit)&offset=\(offset)"
    if let status, !status.isEmpty {
      path += "&status=\(status.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? status)"
    }
    if let query, !query.isEmpty {
      path += "&q=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? query)"
    }
    return try await get(path: path)
  }

  // MARK: - Buying requests (#2856)

  /// GET /partners/enquiries — scoped by the server to this partner.
  /// role=buyer: what I asked for (with quotes); role=supplier: what I was
  /// invited to quote on (my own row only).
  func enquiries(role: EnquiryRole, limit: Int = 50, offset: Int = 0) async throws -> PartnerEnquiryListResponse {
    try await get(path: "partners/enquiries?role=\(role.rawValue)&limit=\(limit)&offset=\(offset)")
  }

  /// GET /partners/enquiries/{id} — 404 unless I'm the producer or invited.
  func enquiry(id: String) async throws -> PartnerEnquiryDetailResponse {
    try await get(path: "partners/enquiries/\(id)")
  }

  /// POST /partners/enquiries/{id}/decline — supplier, while my row is invited.
  func declineEnquiry(id: String) async throws {
    try await post(path: "partners/enquiries/\(id)/decline")
  }

  /// POST /partners/enquiries/{id}/quotes/{quoteId}/accept — the same accept
  /// as the public quote page; a second press returns the same cart. No
  /// checkout_url means the supplier has no shop: JYT emails a payment link.
  func acceptEnquiryQuote(enquiryID: String, quoteID: String) async throws -> AcceptEnquiryQuoteResponse {
    try await post(path: "partners/enquiries/\(enquiryID)/quotes/\(quoteID)/accept", json: Data("{}".utf8))
  }

  // MARK: Quotes (#1389) — partner-ui hooks/api/partner-quotes.tsx

  /// GET /partners/quotes — my own quotes, newest first (drafts excluded by
  /// the server). Empty when the partner has no store.
  func quotes(limit: Int = 20, offset: Int = 0) async throws -> PartnerQuoteListResponse {
    try await get(path: "partners/quotes?limit=\(limit)&offset=\(offset)")
  }

  /// GET /partners/quotes/{id} — with lines, activity and payment schedule.
  func quote(id: String) async throws -> PartnerQuote {
    let response: PartnerQuoteDetailResponse = try await get(path: "partners/quotes/\(id)")
    return response.quote
  }

  /// POST /partners/quotes/{id}/revoke — DESTRUCTIVE: deletes the buyer's
  /// price list and kills the link. The server refuses an accepted quote.
  func revokeQuote(id: String) async throws {
    try await post(path: "partners/quotes/\(id)/revoke", json: Data("{}".utf8))
  }

  /// POST /partners/quotes/readiness (#2856) — prices the basket and asks a
  /// carrier, writes nothing. The mint runs the same check server-side.
  func quoteReadiness(_ body: QuoteReadinessBody) async throws -> QuoteReadiness? {
    let r: QuoteReadinessResponse = try await post(
      path: "partners/quotes/readiness", json: try JSONEncoder().encode(body))
    return r.readiness
  }

  /// POST /partners/quotes (#2856) — send a quote on a buying request. The
  /// server addresses it to the producer (no buyer email with an enquiry id).
  func mintQuote(_ body: MintQuoteBody) async throws -> MintQuoteResponse {
    try await post(path: "partners/quotes", json: try JSONEncoder().encode(body))
  }

  func inventoryOrder(id: String) async throws -> PartnerInventoryOrder {
    struct Wrapper: Codable { let inventoryOrder: PartnerInventoryOrder }
    let wrapper: Wrapper = try await get(path: "partners/inventory-orders/\(id)")
    return wrapper.inventoryOrder
  }

  /// The applied charges + what they make the order payable to (#1737).
  func inventoryOrderCharges(id: String) async throws -> InventoryOrderChargesResponse {
    try await get(path: "partners/inventory-orders/\(id)/charges")
  }

  /// #1752/#2659 — PROPOSE the order's lines: edit quantities/prices, remove
  /// a line, add an item the order doesn't list, attach photos. Staged only;
  /// an admin approves before anything changes.
  func proposeInventoryOrderLines(id: String, body: ProposeOrderLinesBody) async throws {
    var request = URLRequest(url: Self.makeURL("partners/inventory-orders/\(id)/order-lines"))
    request.httpMethod = "PUT"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONEncoder().encode(body)
    _ = try await authorizedData(request)
  }

  /// #2659 — upload photos to storage (`POST /partners/uploads`, multipart
  /// `files`) and get their public URLs back.
  func uploadPartnerFiles(parts: [MediaPart]) async throws -> [UploadedFile] {
    let boundary = "JYTPartnerBoundary-\(UUID().uuidString)"
    var request = URLRequest(url: Self.makeURL("partners/uploads"))
    request.httpMethod = "POST"
    request.setValue(
      "multipart/form-data; boundary=\(boundary)",
      forHTTPHeaderField: "Content-Type"
    )
    request.httpBody = Self.multipartBody(boundary: boundary, parts: parts)
    let data = try await authorizedData(request)
    do {
      return try decoder.decode(UploadFilesResponse.self, from: data).files
    } catch let error as DecodingError {
      throw PartnerError.decoding(Self.summarize(error))
    } catch {
      throw PartnerError.invalidResponse
    }
  }

  // MARK: - Store + products (#2717)

  func partnerDetails() async throws -> PartnerDetailsResponse.Partner {
    let r: PartnerDetailsResponse = try await get(path: "partners/details")
    return r.partner
  }

  /// The currency a partner types a NEW amount in when the record names none:
  /// their store's, or INR for a partner without a store.
  func newAmountCurrency() async -> String {
    let store = try? await partnerStores().first
    return currencyCode(store?.defaultCurrency) ?? "INR"
  }

  func partnerStores() async throws -> [PartnerStoresResponse.Store] {
    let r: PartnerStoresResponse = try await get(path: "partners/stores")
    return r.stores ?? []
  }

  func storeProducts(storeID: String) async throws -> StoreProductListResponse {
    try await get(path: "partners/stores/\(storeID)/products")
  }

  /// One price and a stock count: the quick route prices it in the store's
  /// currency, publishes it and seeds the stock at the store's warehouse.
  func createQuickProduct(storeID: String, body: QuickProductBody) async throws -> StoreProduct {
    let r: CreateProductResponse = try await post(
      path: "partners/stores/\(storeID)/products/quick", json: try JSONEncoder().encode(body))
    return r.product
  }

  /// Sizes/colours, or made to order: one variant per combination.
  func createProductWithOptions(storeID: String, body: OptionsProductBody) async throws -> StoreProduct {
    let r: CreateProductResponse = try await post(
      path: "partners/stores/\(storeID)/products", json: try JSONEncoder().encode(body))
    return r.product
  }

  // MARK: Open + edit a product, advanced create (#2992 steps)

  func storeProduct(storeID: String, productID: String) async throws -> ProductDetail {
    let r: ProductDetailResponse = try await get(path: "partners/stores/\(storeID)/products/\(productID)")
    return r.product
  }

  /// One variant, read fresh: a price save must start from what is on file.
  func storeVariant(storeID: String, productID: String, variantID: String) async throws -> ProductVariantDetail {
    let r: VariantDetailResponse = try await get(
      path: "partners/stores/\(storeID)/products/\(productID)/variants/\(variantID)")
    return r.variant
  }

  func updateStoreProduct(storeID: String, productID: String, body: ProductUpdateBody) async throws {
    try await post(path: "partners/stores/\(storeID)/products/\(productID)", json: try JSONEncoder().encode(body))
  }

  /// 🔴 `body.prices` must be the variant's FULL price set (see VariantPriceSave).
  func updateStoreVariant(storeID: String, productID: String, variantID: String, body: VariantUpdateBody) async throws {
    try await post(
      path: "partners/stores/\(storeID)/products/\(productID)/variants/\(variantID)",
      json: try JSONEncoder().encode(body))
  }

  /// A price the partner set by hand stops following the daily FX re-rate.
  func detachPriceFxMeta(storeID: String, priceID: String) async throws {
    var request = URLRequest(url: Self.makeURL("partners/stores/\(storeID)/prices/\(priceID)/fx-meta"))
    request.httpMethod = "DELETE"
    _ = try await authorizedData(request)
  }

  /// Levels at the partner's own location only (the route scopes it).
  func inventoryLevels(itemID: String) async throws -> [InventoryLevelsResponse.Level] {
    let r: InventoryLevelsResponse = try await get(path: "partners/inventory-items/\(itemID)/levels")
    return r.inventory_levels ?? []
  }

  /// Set the stock of an item at a level the partner already has.
  func setInventoryLevel(itemID: String, locationID: String, stocked: Int) async throws {
    struct Body: Encodable { let stocked_quantity: Int }
    try await post(
      path: "partners/inventory-items/\(itemID)/levels/\(locationID)",
      json: try JSONEncoder().encode(Body(stocked_quantity: stocked)))
  }

  /// No level yet: the batch route puts it at the partner's own location.
  func createInventoryLevel(itemID: String, stocked: Int) async throws {
    struct Row: Encodable { let stocked_quantity: Int }
    struct Body: Encodable { let create: [Row] }
    try await post(
      path: "partners/inventory-items/\(itemID)/levels/batch",
      json: try JSONEncoder().encode(Body(create: [Row(stocked_quantity: stocked)])))
  }

  /// Stock level of one item at the partner's warehouse: update if it has a
  /// level there, else create it.
  func writeStock(itemID: String, stocked: Int) async throws {
    if let level = try await inventoryLevels(itemID: itemID).first {
      try await setInventoryLevel(itemID: itemID, locationID: level.location_id, stocked: stocked)
    } else {
      try await createInventoryLevel(itemID: itemID, stocked: stocked)
    }
  }

  func optionPalettes() async throws -> [OptionPalettesResponse.Palette] {
    let r: OptionPalettesResponse = try await get(path: "partners/option-palettes")
    return r.palettes ?? []
  }

  /// nil on a backend without #2992: the shipping box then hides.
  func newProductShippingProfile() async throws -> ShippingProfilesPreviewResponse.Preview? {
    let r: ShippingProfilesPreviewResponse = try await get(path: "partners/shipping-profiles")
    return r.new_product_shipping_profile
  }

  func productTypes() async throws -> [OrganizeChoice] {
    let r: ProductTypesResponse = try await get(path: "partners/product-types?limit=100")
    return r.choices
  }

  func productCollections() async throws -> [OrganizeChoice] {
    let r: ProductCollectionsResponse = try await get(path: "partners/product-collections?limit=100")
    return r.choices
  }

  func productCategories() async throws -> [OrganizeChoice] {
    let r: ProductCategoriesResponse = try await get(path: "partners/product-categories?limit=100")
    return r.choices
  }

  func productTags() async throws -> [OrganizeChoice] {
    let r: ProductTagsResponse = try await get(path: "partners/product-tags?limit=100")
    return r.choices
  }

  /// The partner's stock items, products included: a kit can be made of
  /// another product's stock.
  func partnerInventoryItems() async throws -> PartnerInventoryItemsResponse {
    try await get(path: "partners/inventory-items?limit=1000&include_products=true")
  }

  /// nil = the server has no drop-ship route (an older backend): hide it.
  func dropshipState(productID: String) async throws -> DropshipStateResponse? {
    do {
      let r: DropshipStateResponse = try await get(path: "partners/products/\(productID)/dropship")
      return r
    } catch PartnerError.http(let status, _) where status == 404 {
      return nil
    }
  }

  func dropshipMakers(query: String = "") async throws -> DropshipMakersResponse {
    let q = query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
    return try await get(path: "partners/dropship-makers?q=\(q)")
  }

  /// No `supplier_pay`: the server keeps the current rule (default 20% cut).
  func enableDropship(productID: String, supplierID: String) async throws -> DropshipEnableResponse {
    struct Body: Encodable { let supplier_partner_id: String }
    return try await post(
      path: "partners/products/\(productID)/dropship",
      json: try JSONEncoder().encode(Body(supplier_partner_id: supplierID)))
  }

  /// Change what the maker is paid: the web's own call, the same maker with
  /// a new `supplier_pay`. The server validates the rule and answers with
  /// the state it stored.
  func saveMakerPay(productID: String, supplierID: String, pay: MakerPayRule) async throws -> DropshipEnableResponse {
    struct Body: Encodable {
      let supplier_partner_id: String
      let supplier_pay: MakerPayRule
    }
    return try await post(
      path: "partners/products/\(productID)/dropship",
      json: try JSONEncoder().encode(Body(supplier_partner_id: supplierID, supplier_pay: pay)))
  }

  func disableDropship(productID: String) async throws {
    var request = URLRequest(url: Self.makeURL("partners/products/\(productID)/dropship"))
    request.httpMethod = "DELETE"
    _ = try await authorizedData(request)
  }

  func createAdvancedProduct(storeID: String, body: AdvancedProductBody) async throws -> StoreProduct {
    let r: CreateProductResponse = try await post(
      path: "partners/stores/\(storeID)/products", json: try JSONEncoder().encode(body))
    return r.product
  }

  /// Upload ONE file straight to storage through presigned URLs — the
  /// initiate → presigned parts → PUT → complete flow the shared folders use
  /// on Android and the web. Returns the file's public URL. Only small JSON
  /// calls go through our API; the bytes never meet Cloudflare's 100 MB proxy
  /// cap, which turned a row of full-size photos into a bare 403 (#2659).
  func uploadToStorage(filename: String, mimeType: String, data: Data) async throws -> String {
    // 1. Initiate.
    let initBody = try JSONSerialization.data(withJSONObject: [
      "name": filename, "type": mimeType, "size": data.count,
    ])
    let initData = try await authorizedData(Self.jsonPost("partners/medias/uploads/initiate", body: initBody))
    guard let initObj = try JSONSerialization.jsonObject(with: initData) as? [String: Any],
          let uploadId = initObj["uploadId"] as? String,
          let key = initObj["key"] as? String else {
      throw PartnerError.invalidResponse
    }
    let partSize = max((initObj["partSize"] as? Int) ?? 0, 5 * 1024 * 1024)
    let totalParts = max(1, (data.count + partSize - 1) / partSize)

    // 2–4. Presign every part, PUT each, keep the ETags (unquoted).
    var parts: [[String: Any]] = []
    var partNumber = 1
    while partNumber <= totalParts {
      let batch = Array(partNumber...min(partNumber + 3, totalParts))
      let partsBody = try JSONSerialization.data(withJSONObject: [
        "uploadId": uploadId, "key": key, "partNumbers": batch,
      ])
      let partsData = try await authorizedData(Self.jsonPost("partners/medias/uploads/parts", body: partsBody))
      guard let partsObj = try JSONSerialization.jsonObject(with: partsData) as? [String: Any],
            let urls = partsObj["urls"] as? [[String: Any]] else {
        throw PartnerError.invalidResponse
      }
      for pn in batch {
        guard let urlString = urls.first(where: { ($0["partNumber"] as? Int) == pn })?["url"] as? String,
              let url = URL(string: urlString) else {
          throw PartnerError.invalidResponse
        }
        let start = (pn - 1) * partSize
        let chunk = data.subdata(in: start..<min(start + partSize, data.count))
        var put = URLRequest(url: url)
        put.httpMethod = "PUT"
        put.timeoutInterval = 300
        // No Authorization header: the URL's signature is the credential.
        let (_, response) = try await session.upload(for: put, from: chunk)
        let status = Self.statusCode(response) ?? 0
        guard (200..<300).contains(status) else {
          throw PartnerError.http(status: status, message: "Upload to storage failed")
        }
        let etag = ((response as? HTTPURLResponse)?.value(forHTTPHeaderField: "ETag") ?? "")
          .replacingOccurrences(of: "\"", with: "")
        parts.append(["PartNumber": pn, "ETag": etag])
      }
      partNumber += batch.count
    }

    // 5. Complete — returns the public URL.
    let completeBody = try JSONSerialization.data(withJSONObject: [
      "uploadId": uploadId, "key": key, "parts": parts,
      "name": filename, "type": mimeType, "size": data.count,
    ])
    let completeData = try await authorizedData(Self.jsonPost("partners/medias/uploads/complete", body: completeBody))
    guard let completeObj = try JSONSerialization.jsonObject(with: completeData) as? [String: Any],
          let s3 = completeObj["s3"] as? [String: Any],
          let location = s3["location"] as? String else {
      throw PartnerError.invalidResponse
    }
    return location
  }

  private static func jsonPost(_ path: String, body: Data) -> URLRequest {
    var request = URLRequest(url: makeURL(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = body
    return request
  }

  /// Pending → Processing — the partner acknowledges the commission.
  func startInventoryOrder(id: String) async throws {
    try await post(path: "partners/inventory-orders/\(id)/start")
  }

  /// Partial → Ready for Delivery — goods packed (#790). The backend allows
  /// it ONLY from Partial: a delivery must be recorded first, and a full
  /// delivery already moves the order to Shipped.
  func markInventoryOrderReadyForDelivery(id: String) async throws {
    try await post(path: "partners/inventory-orders/\(id)/ready-for-delivery")
  }

  /// Courier options for the order's shipment, cheapest first is the
  /// caller's job. `weightGrams`/dimensions refine the quote.
  func inventoryOrderShippingRates(
    id: String,
    carrier: String,
    weightGrams: Int?,
    dimensions: InventoryShipmentDimensions?
  ) async throws -> InventoryShippingRatesResponse {
    var path = "partners/inventory-orders/\(id)/shiprocket-rates?carrier=\(carrier)"
    if let weightGrams { path += "&weight_grams=\(weightGrams)" }
    if let length = dimensions?.length { path += "&length=\(CompletionSplit.format(length))" }
    if let breadth = dimensions?.breadth { path += "&breadth=\(CompletionSplit.format(breadth))" }
    if let height = dimensions?.height { path += "&height=\(CompletionSplit.format(height))" }
    return try await get(path: path)
  }

  /// The carriers the partner can book for this order — which ones take
  /// rates, a pickup date, or are booked manually by our team.
  func inventoryOrderShipmentCarriers(id: String) async throws -> [InventoryShipmentCarrier] {
    try await inventoryOrderShipmentOptions(id: id).carriers
  }

  /// The carriers plus `open_booking`: set when the order already has a
  /// booking that is not cancelled and not yet picked up.
  func inventoryOrderShipmentOptions(id: String) async throws -> InventoryShipmentCarriersResponse {
    try await get(path: "partners/inventory-orders/\(id)/shipment-carriers")
  }

  /// Book a carrier shipment (AWB + label, optional pickup) for the order.
  /// For a manual carrier (India Post) nothing is booked: the response is
  /// the `booking_pending` request row.
  func createInventoryOrderShipment(
    id: String,
    body: CreateInventoryShipmentBody
  ) async throws -> CreatedInventoryShipment {
    let response: CreateInventoryShipmentResponse = try await post(
      path: "partners/inventory-orders/\(id)/shipment",
      json: try JSONEncoder().encode(body)
    )
    return response.shipment
  }

  /// A fresh printable label for a shipment (Delhivery's link expires after 24h).
  func inventoryShipmentLabel(orderID: String, shipmentID: String) async throws -> InventoryShipmentLabel {
    try await get(path: "partners/inventory-orders/\(orderID)/shipments/\(shipmentID)/label")
  }

  /// Book the courier pickup for a shipment that has none yet.
  func bookInventoryShipmentPickup(
    orderID: String, shipmentID: String, body: BookInventoryPickupBody
  ) async throws -> InventoryPickupBooking {
    let response: BookInventoryPickupResponse = try await post(
      path: "partners/inventory-orders/\(orderID)/shipments/\(shipmentID)/pickup",
      json: try JSONEncoder().encode(body)
    )
    return response.pickup
  }

  // MARK: - Incoming deliveries (#2286)
  // Goods delivered TO this partner's warehouse, whoever supplies them —
  // the receiving side of inventory orders (no prices).

  /// Default: only orders with something outstanding; `all` adds the
  /// fully received ones. There is no single-delivery route.
  func incomingDeliveries(all: Bool = false) async throws -> IncomingDeliveriesResponse {
    try await get(path: all ? "partners/incoming-deliveries?all=true" : "partners/incoming-deliveries")
  }

  /// The receiving partner states what arrived, per line (0 allowed).
  func receiveIncomingDelivery(orderId: String, body: ReceiveIncomingBody) async throws {
    try await post(
      path: "partners/incoming-deliveries/\(orderId)/receive",
      json: try JSONEncoder().encode(body)
    )
  }

  /// The goods receipt: what was actually delivered, per line, with the
  /// delivery date and tracking number.
  func completeInventoryOrder(
    id: String,
    body: CompleteInventoryOrderBody
  ) async throws {
    try await post(
      path: "partners/inventory-orders/\(id)/complete",
      json: try JSONEncoder().encode(body)
    )
  }

  // MARK: - Assigned tasks (individual persona)
  // The /partners/assigned-tasks surface — same endpoints the partner-ui
  // Tasks pages ride on. A partner sees the tasks linked to them, moves
  // them accept → finish, completes subtasks and keeps a comment thread.

  /// Every task assigned to this partner, subtasks included, with the
  /// production run each is done for (when it has one).
  func assignedTasks() async throws -> PartnerTaskListResponse {
    try await get(path: "partners/assigned-tasks")
  }

  func assignedTask(taskId: String) async throws -> PartnerTask {
    let wrapper: PartnerTaskDetailResponse =
      try await get(path: "partners/assigned-tasks/\(taskId)")
    return wrapper.task
  }

  /// pending/assigned → accepted. A 409 means the task moved already.
  func acceptTask(taskId: String) async throws -> PartnerTaskActionResponse {
    try await postDecoding(path: "partners/assigned-tasks/\(taskId)/accept")
  }

  /// accepted/in_progress → finished. The cost is optional; when given it
  /// is recorded in `currency`, the one the form showed the partner.
  func finishTask(
    taskId: String,
    actualCost: Double?,
    currency: String
  ) async throws -> PartnerTaskActionResponse {
    let cost = (actualCost ?? 0) > 0 ? actualCost : nil
    let body = FinishTaskBody(
      actual_cost: cost,
      cost_type: nil,
      cost_currency: cost == nil ? nil : currency.lowercased()
    )
    return try await postDecoding(
      path: "partners/assigned-tasks/\(taskId)/finish",
      json: try JSONEncoder().encode(body)
    )
  }

  func taskComments(taskId: String) async throws -> TaskCommentsResponse {
    try await get(path: "partners/assigned-tasks/\(taskId)/comments")
  }

  func addTaskComment(
    taskId: String,
    comment: String
  ) async throws -> PartnerTaskActionResponse {
    try await postDecoding(
      path: "partners/assigned-tasks/\(taskId)/comments",
      json: try JSONEncoder().encode(AddTaskCommentBody(comment: comment))
    )
  }

  /// Marks one subtask done; the parent may complete itself server-side.
  func completeTaskSubtask(taskId: String, subtaskId: String) async throws {
    try await post(
      path: "partners/assigned-tasks/\(taskId)/subtasks/\(subtaskId)/complete")
  }

  // MARK: - Album reviews (#2909)
  // Photos JYT asked this partner about: spinning + ₹ ranges per piece.

  // MARK: - #3041 Waiting on you + the bell

  func asks() async throws -> PartnerAsksResponse {
    try await get(path: "partners/asks")
  }

  func notifications(limit: Int = 30, offset: Int = 0) async throws -> PartnerNotificationListResponse {
    try await get(path: "partners/notifications?limit=\(limit)&offset=\(offset)")
  }

  func unreadNotifications() async throws -> PartnerNotificationsUnread {
    try await get(path: "partners/notifications/unread")
  }

  /// Marks every bell row read (one last-seen time per partner).
  func markNotificationsRead() async throws {
    try await post(path: "partners/notifications/read")
  }

  func albumReviews() async throws -> AlbumReviewListResponse {
    try await get(path: "partners/album-review-links")
  }

  func albumReview(linkId: String) async throws -> AlbumReviewDetail {
    try await get(path: "partners/album-review-links/\(linkId)")
  }

  /// Saves one piece (all its photos get the answer) and returns the whole review.
  func saveAlbumCard(linkId: String, body: SaveAlbumCardBody) async throws -> AlbumReviewDetail {
    try await postDecoding(
      path: "partners/album-review-links/\(linkId)/cards",
      json: try JSONEncoder().encode(body))
  }

  // MARK: - Shared folders (individual persona)
  // Media folders assigned to this partner: list them, browse their files,
  // and add media through the S3 multipart presigned flow below.

  func sharedFolders() async throws -> SharedFolderListResponse {
    try await get(path: "partners/shared-folders")
  }

  func sharedFolder(folderId: String) async throws -> SharedFolder {
    let wrapper: SharedFolderDetailResponse =
      try await get(path: "partners/shared-folders/\(folderId)")
    return wrapper.shared_folder
  }

  func folderMediaComments(
    folderId: String,
    mediaId: String
  ) async throws -> FolderMediaCommentsResponse {
    try await get(
      path: "partners/shared-folders/\(folderId)/media/\(mediaId)/comments")
  }

  func addFolderMediaComment(
    folderId: String,
    mediaId: String,
    content: String
  ) async throws {
    try await post(
      path: "partners/shared-folders/\(folderId)/media/\(mediaId)/comments",
      json: try JSONEncoder().encode(AddFolderCommentBody(content: content))
    )
  }

  /// A file to land in a folder: a display name, its MIME type, and its
  /// bytes. The data is sliced per part for the presigned PUTs.
  struct FolderUploadInput: Sendable {
    let filename: String
    let mimeType: String
    let data: Data
  }

  /// The full folder upload, the Swift counterpart of the partner-ui's
  /// SharedFolderDetail handler: initiate → presigned part URLs → PUT the
  /// parts to S3 → complete → register against the folder. `onProgress`
  /// reports 0…100 across all parts. The S3 PUTs carry no auth header — the
  /// URL's signature is the credential.
  func uploadToSharedFolder(
    folderId: String,
    file: FolderUploadInput,
    onProgress: @escaping (Int) -> Void = { _ in }
  ) async throws -> SharedFolderMediaFile? {
    struct InitiateBody: Codable {
      let name: String
      let type: String
      let size: Int
    }
    struct PartsBody: Codable {
      let uploadId: String
      let key: String
      let partNumbers: [Int]
    }

    let size = file.data.count
    onProgress(0)

    // 1. Initiate the multipart session.
    let initiated: InitiateUploadResponse = try await postDecoding(
      path: "partners/medias/uploads/initiate",
      json: try JSONEncoder().encode(
        InitiateBody(name: file.filename, type: file.mimeType, size: size))
    )
    let partSize = (initiated.partSize ?? 0) > 0
      ? initiated.partSize!
      : 8 * 1024 * 1024
    let totalParts = size <= 0
      ? 1
      : max(1, (size + partSize - 1) / partSize)

    // 2–4. Presign parts in batches, PUT each to S3, keep the ETags.
    var etags: [Int: String] = [:]
    let batchSize = 4
    var partNumber = 1
    while partNumber <= totalParts {
      let batch = Array(partNumber...min(partNumber + batchSize - 1, totalParts))
      let partsResponse: UploadPartsResponse = try await postDecoding(
        path: "partners/medias/uploads/parts",
        json: try JSONEncoder().encode(
          PartsBody(
            uploadId: initiated.uploadId,
            key: initiated.key,
            partNumbers: batch))
      )
      let urlByPart = Dictionary(
        uniqueKeysWithValues: (partsResponse.urls ?? []).map { ($0.partNumber, $0.url) }
      )
      for pn in batch {
        guard let url = urlByPart[pn] else { throw PartnerError.invalidResponse }
        let start = (pn - 1) * partSize
        let end = min(start + partSize, size)
        let chunk = file.data.subdata(in: start..<end)
        etags[pn] = try await putToStorage(url: url, data: chunk)
        onProgress((etags.count * 100) / totalParts)
      }
      partNumber += batchSize
    }

    // 5. Complete the multipart session.
    let complete: CompleteUploadResponse = try await postDecoding(
      path: "partners/medias/uploads/complete",
      json: try JSONEncoder().encode(
        CompleteUploadBody(
          uploadId: initiated.uploadId,
          key: initiated.key,
          parts: etags.keys.sorted().map {
            UploadedPart(PartNumber: $0, ETag: etags[$0] ?? "")
          },
          name: file.filename,
          type: file.mimeType,
          size: size))
    )

    // 6. Register the file against the folder.
    let registered: RegisterFolderUploadResponse = try await postDecoding(
      path: "partners/shared-folders/\(folderId)/upload",
      json: try JSONEncoder().encode(
        RegisterFolderUploadBody(
          key: complete.s3.key,
          url: complete.s3.location,
          filename: file.filename,
          mimeType: file.mimeType,
          size: size))
    )
    onProgress(100)
    return registered.media_file
  }

  /// PUT a part to its presigned URL and return the S3 ETag, unquoted — the
  /// complete call rejects the quoted form.
  private func putToStorage(url: String, data: Data) async throws -> String {
    guard let target = URL(string: url) else { throw PartnerError.invalidResponse }
    var request = URLRequest(url: target)
    request.httpMethod = "PUT"
    request.httpBody = data
    // Parts can be ~8 MB; a slow uplink needs minutes, not seconds.
    request.timeoutInterval = 600
    let (_, response) = try await session.data(for: request)
    guard let http = response as? HTTPURLResponse,
          (200...299).contains(http.statusCode) else {
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      throw PartnerError.http(status: status, message: "Upload to storage failed")
    }
    return (http.value(forHTTPHeaderField: "ETag") ?? "")
      .replacingOccurrences(of: "\"", with: "")
  }

  // MARK: - Payments
  // What the partner has asked to be paid for (submissions), what has been
  // paid out (internal payments), and the completed runs they can claim.

  /// The partner's payment requests, newest first, each with its items.
  func paymentSubmissions(limit: Int = 50) async throws -> PaymentSubmissionListResponse {
    try await get(path: "partners/payment-submissions?limit=\(limit)")
  }

  func paymentSubmission(id: String) async throws -> PaymentSubmission {
    let wrapper: PaymentSubmissionResponse =
      try await get(path: "partners/payment-submissions/\(id)")
    return wrapper.payment_submission
  }

  /// Draft → Pending. Only a Draft can be submitted.
  func submitPaymentSubmission(id: String, notes: String?) async throws {
    let trimmed = notes?.trimmingCharacters(in: .whitespacesAndNewlines)
    try await post(
      path: "partners/payment-submissions/\(id)/submit",
      json: try JSONEncoder().encode(
        SubmitPaymentBody(notes: (trimmed?.isEmpty == false) ? trimmed : nil))
    )
  }

  /// Completed runs with what each would bill, including blocked ones.
  func payableRuns() async throws -> PayableRunsResponse {
    try await get(path: "partners/payment-submissions/payable-runs")
  }

  /// Lands as Pending (a partner-created request is submitted at once).
  func createPaymentSubmission(_ body: CreatePaymentSubmissionBody) async throws {
    try await post(
      path: "partners/payment-submissions",
      json: try JSONEncoder().encode(body)
    )
  }

  /// Payouts made to this partner. The id must be the signed-in partner's.
  func partnerPayments(
    partnerId: String,
    limit: Int = 50
  ) async throws -> PartnerPaymentsResponse {
    try await get(path: "partners/\(partnerId)/payments?limit=\(limit)")
  }

  // MARK: - Seller terms, plan and billing (#2732)

  /// The `terms` block of GET /partners/details — whether the partner still
  /// has to accept the current seller and maker terms.
  func termsStatus() async throws -> SellerTermsStatus? {
    try await allTermsStatus().terms
  }

  /// Both terms blocks of GET /partners/details in one read: `terms`
  /// (seller and maker) and `supply_terms` (making for JYT, may be absent).
  func allTermsStatus() async throws -> PartnerDetailsTermsResponse {
    try await get(path: "partners/details")
  }

  /// POST /partners/terms/accept — the version must be the server's
  /// `current_version`; a stale one is refused with a message.
  /// The server requires an explicit `accepted: true` next to the version
  /// (backend api/partners/terms/validators.ts); the version alone is a 400.
  /// `kind` says which document: "seller" (seller and maker terms) or
  /// "supply" (making and supplying for JYT). All three fields are always
  /// encoded; `kind` is never null.
  struct AcceptTermsBody: Encodable {
    let version: String
    var accepted = true
    let kind: String
  }

  func acceptTerms(version: String, kind: String = "seller") async throws -> SellerTermsStatus {
    let response: TermsAcceptResponse = try await post(
      path: "partners/terms/accept",
      json: try JSONEncoder().encode(AcceptTermsBody(version: version, kind: kind)))
    return response.terms
  }

  func subscription() async throws -> PartnerSubscriptionResponse {
    try await get(path: "partners/subscription")
  }

  func billing() async throws -> PartnerBillingResponse {
    try await get(path: "partners/billing")
  }

  // MARK: - Push device tokens
  // The push leg of the partner notification system — the backend's
  // notification-push provider fans out to whatever the app registers here
  // (apps/backend/src/api/partners/device-tokens/).

  func registerDeviceToken(
    token: String,
    platform: String,
    appVersion: String? = nil
  ) async throws {
    struct Body: Codable {
      let token: String
      let platform: String
      var app_version: String?
    }
    try await post(
      path: "partners/device-tokens",
      json: try JSONEncoder().encode(
        Body(token: token, platform: platform, app_version: appVersion)
      )
    )
  }

  func unregisterDeviceToken(token: String) async throws {
    struct Body: Codable { let token: String }
    var request = URLRequest(url: Self.makeURL("partners/device-tokens"))
    request.httpMethod = "DELETE"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONEncoder().encode(Body(token: token))
    _ = try await authorizedData(request)
  }

  // MARK: - Run lifecycle actions
  // POST /partners/production-runs/:id/{accept,start,finish,complete} —
  // the same mutations the partner-ui milestone hooks wrap
  // (apps/partner-ui/src/hooks/api/partner-production-runs.tsx:128).

  func acceptRun(id: String) async throws {
    try await post(path: "partners/production-runs/\(id)/accept")
  }

  func startRun(id: String) async throws {
    try await post(path: "partners/production-runs/\(id)/start")
  }

  /// `finish` takes an optional notes field (the FinishRunForm's textarea).
  func finishRun(id: String, notes: String?) async throws {
    struct Body: Codable { let notes: String? }
    try await post(
      path: "partners/production-runs/\(id)/finish",
      json: try JSONEncoder().encode(Body(notes: notes))
    )
  }

  /// `complete` — output, cost, and the materials consumed (logged with the
  /// completion, as the web CompleteRunForm does).
  struct ConsumptionEntry: Codable {
    var inventory_item_id: String?
    var quantity: Double
    /// What `quantity` measures: "total" (all this run used) or "per_piece".
    /// Without it the server never takes the material off stock.
    var quantity_basis: String? = nil
    var unit_cost: Double?
    var unit_of_measure: String?
    var consumption_type: String?
    var notes: String?
  }

  struct CompleteRunBody: Codable {
    var produced_quantity: Double?
    var rejected_quantity: Double?
    var rejection_reason: String?
    var rejection_notes: String?
    var partner_cost_estimate: Double?
    var cost_type: String?
    var allow_shortfall: Bool?
    var notes: String?
    var consumptions: [ConsumptionEntry]?
    /// Which sizes/colours were made — required when the run is for several (#2271).
    var produced_output: [OutputLine]?
  }

  func completeRun(id: String, body: CompleteRunBody) async throws {
    try await post(
      path: "partners/production-runs/\(id)/complete",
      json: try JSONEncoder().encode(body)
    )
  }

  // MARK: - Media upload
  // POST /partners/production-runs/:id/media (multipart `files`) uploads to
  // the storage provider; .../media/attach then merges the URLs into the
  // design's media_files. Same two-step the partner-ui runs.

  struct MediaPart {
    let filename: String
    let mimeType: String
    let data: Data
  }

  func uploadRunMedia(
    runId: String,
    parts: [MediaPart]
  ) async throws -> [UploadedFile] {
    let boundary = "JYTPartnerBoundary-\(UUID().uuidString)"
    var request = URLRequest(url: Self.makeURL("partners/production-runs/\(runId)/media"))
    request.httpMethod = "POST"
    request.setValue(
      "multipart/form-data; boundary=\(boundary)",
      forHTTPHeaderField: "Content-Type"
    )
    request.httpBody = Self.multipartBody(boundary: boundary, parts: parts)

    let data = try await authorizedData(request)
    do {
      let decoded = try decoder.decode(UploadFilesResponse.self, from: data)
      return decoded.files
    } catch let error as DecodingError {
      throw PartnerError.decoding(Self.summarize(error))
    } catch {
      throw PartnerError.invalidResponse
    }
  }

  /// Attach freshly uploaded files to the run's design (isThumbnail left
  /// unset — the flagged thumbnail is chosen elsewhere, like the web).
  func attachRunMedia(runId: String, files: [UploadedFile]) async throws {
    let body = AttachMediaBody(
      media_files: files.map { AttachMediaFile(id: $0.id, url: $0.url, isThumbnail: nil) }
    )
    try await post(
      path: "partners/production-runs/\(runId)/media/attach",
      json: try JSONEncoder().encode(body)
    )
  }

  static func multipartBody(boundary: String, parts: [MediaPart]) -> Data {
    var body = Data()
    let line = { (s: String) in body.append(Data(s.utf8)) }
    for part in parts {
      line("--\(boundary)\r\n")
      line("Content-Disposition: form-data; name=\"files\"; filename=\"\(part.filename)\"\r\n")
      line("Content-Type: \(part.mimeType)\r\n\r\n")
      body.append(part.data)
      line("\r\n")
    }
    line("--\(boundary)--\r\n")
    return body
  }

  private func post(path: String, json: Data? = nil) async throws {
    _ = try await postData(path: path, json: json)
  }

  /// POST and hand back the raw body, for routes whose reply the caller reads.
  private func postData(path: String, json: Data? = nil) async throws -> Data {
    var request = URLRequest(url: Self.makeURL(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if let json {
      request.httpBody = json
    }
    return try await authorizedData(request)
  }

  private func post<T: Decodable>(path: String, json: Data? = nil) async throws -> T {
    let data = try await postData(path: path, json: json)
    return try decode(data)
  }

  // MARK: - Assistant (chat)

  /// POST /partners/assistant/chat — opens the AI SDK UI-message stream and
  /// hands back its lines (SSE framing is left to `SSEDecoder`). Cancelling
  /// the consuming task ends the stream and cancels the request (Stop).
  /// A 401 is refreshed and retried once, exactly like `authorizedData`.
  func assistantChatLines(body: Data) async throws -> AsyncThrowingStream<String, Error> {
    #if DEBUG && DEMO_SCREENSHOTS
    return DemoBackend.assistantStream(body: body)
    #else
    var request = URLRequest(url: Self.makeURL("partners/assistant/chat"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
    request.httpBody = body
    // Idle time between bytes; the server writes a keep-alive every 15 s.
    request.timeoutInterval = 120

    let token = Keychain.loadToken()
    var (bytes, response) = try await session.bytes(for: Self.authorize(request, token: token))
    if Self.statusCode(response) == 401, let token {
      bytes.task.cancel()
      let fresh = try await freshTokenAfter401(sent: token)
      (bytes, response) = try await session.bytes(for: Self.authorize(request, token: fresh))
      if Self.statusCode(response) == 401 {
        bytes.task.cancel()
        Self.signalSessionExpired()
        throw PartnerError.sessionExpired
      }
    }
    guard let http = response as? HTTPURLResponse else {
      bytes.task.cancel()
      throw PartnerError.invalidResponse
    }
    guard (200...299).contains(http.statusCode) else {
      var data = Data()
      for try await byte in bytes {
        data.append(byte)
        if data.count > 64_000 { break }
      }
      throw PartnerError.http(status: http.statusCode, message: Self.errorMessage(from: data))
    }
    return Self.lines(from: bytes)
    #endif
  }

  /// Split a byte stream into lines on "\n" (a trailing "\r" is left for
  /// the SSE decoder). Unlike `AsyncBytes.lines`, blank lines are kept —
  /// they are what end an SSE event.
  private static func lines(from bytes: URLSession.AsyncBytes) -> AsyncThrowingStream<String, Error> {
    AsyncThrowingStream { continuation in
      let task = Task {
        do {
          var buffer: [UInt8] = []
          for try await byte in bytes {
            if byte == 0x0A {
              continuation.yield(String(decoding: buffer, as: UTF8.self))
              buffer.removeAll(keepingCapacity: true)
            } else {
              buffer.append(byte)
            }
          }
          if !buffer.isEmpty {
            continuation.yield(String(decoding: buffer, as: UTF8.self))
          }
          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }
      continuation.onTermination = { _ in task.cancel() }
    }
  }

  /// The token to retry with after `sent` drew a 401: one another request
  /// already refreshed, else a shared refresh. A refused refresh signs out.
  private func freshTokenAfter401(sent token: String) async throws -> String {
    if let stored = Keychain.loadToken(), stored != token {
      return stored
    }
    do {
      return try await refreshToken()
    } catch let error as PartnerError where Self.refreshWasRefused(error) {
      Self.signalSessionExpired()
      throw PartnerError.sessionExpired
    }
  }

  /// POST /partners/assistant/conversations — create on the first finished
  /// turn, carrying the thread key (`metadata.thread_key`) so a reopened
  /// chat still finds the photos shared in it. Returns the new id.
  func createAssistantConversation(title: String, messages: [[String: Any]], threadKey: String) async throws -> String {
    let body: [String: Any] = [
      "title": title,
      "messages": messages,
      "metadata": ["thread_key": threadKey],
    ]
    let data = try await postData(
      path: "partners/assistant/conversations",
      json: try JSONSerialization.data(withJSONObject: body))
    let parsed = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    guard let id = (parsed?["conversation"] as? [String: Any])?["id"] as? String else {
      throw PartnerError.invalidResponse
    }
    return id
  }

  /// PATCH /partners/assistant/conversations/:id — the whole thread again.
  func updateAssistantConversation(id: String, messages: [[String: Any]]) async throws {
    var request = URLRequest(url: Self.makeURL("partners/assistant/conversations/\(id)"))
    request.httpMethod = "PATCH"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONSerialization.data(withJSONObject: ["messages": messages])
    _ = try await authorizedData(request)
  }

  // MARK: - Authenticated transport

  /// The ONE place a bearer is added. On a 401: refresh once (shared with
  /// any concurrent 401s), retry once. If the token still isn't accepted,
  /// post `.partnerSessionExpired` and throw `.sessionExpired`. A refresh
  /// that fails on the network or a 5xx is thrown as is — the partner stays
  /// signed in and can retry.
  private func authorizedData(_ request: URLRequest) async throws -> Data {
    #if DEBUG && DEMO_SCREENSHOTS
    // Screenshot builds never touch the network for API calls: every
    // request is answered from DemoFixtures so the real views render real
    // models against realistic data. Unmatched paths fall through and are
    // answered with a 404 by the local server, which the UI already shows
    // as an empty/error state.
    if let demo = DemoBackend.data(for: request) {
      return demo
    }
    #endif
    let token = Keychain.loadToken()
    let (data, response) = try await session.data(for: Self.authorize(request, token: token))
    guard Self.statusCode(response) == 401, let token else {
      try Self.check(response, data: data)
      return data
    }

    // Two-step being turned on right now: its new token is the one to use.
    if let tokenSwapTask {
      _ = try? await tokenSwapTask.value
    }
    let fresh: String
    if let stored = Keychain.loadToken(), stored != token {
      // Another request refreshed while this one was in flight.
      fresh = stored
    } else {
      do {
        fresh = try await refreshToken()
      } catch let error as PartnerError where Self.refreshWasRefused(error) {
        Self.signalSessionExpired()
        throw PartnerError.sessionExpired
      }
    }

    let (retryData, retryResponse) = try await session.data(
      for: Self.authorize(request, token: fresh))
    if Self.statusCode(retryResponse) == 401 {
      Self.signalSessionExpired()
      throw PartnerError.sessionExpired
    }
    try Self.check(retryResponse, data: retryData)
    return retryData
  }

  /// A refresh failure that means "this token is finished": any 4xx (401,
  /// or a 404 while the route isn't deployed — the original call was already
  /// refused). 5xx, network and parse failures are NOT a refusal.
  private static func refreshWasRefused(_ error: PartnerError) -> Bool {
    switch error {
    case .sessionExpired, .invalidCredentials: return true
    case .http(let status, _): return (400..<500).contains(status)
    default: return false
    }
  }

  private static func authorize(_ request: URLRequest, token: String?) -> URLRequest {
    var request = request
    if let token {
      request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    }
    return request
  }

  private static func statusCode(_ response: URLResponse) -> Int? {
    (response as? HTTPURLResponse)?.statusCode
  }

  private static func signalSessionExpired() {
    Task { @MainActor in
      NotificationCenter.default.post(name: .partnerSessionExpired, object: nil)
    }
  }

  /// `post` that keeps and decodes the response body — `post` above
  /// discards it, which suits the milestone calls but not a mutation whose
  /// result the screen redraws from.
  private func postDecoding<T: Decodable>(path: String, json: Data? = nil) async throws -> T {
    var request = URLRequest(url: Self.makeURL(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    if let token = Keychain.loadToken() {
      request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    }
    if let json {
      request.httpBody = json
    }
    let (data, response) = try await session.data(for: request)
    try Self.check(response, data: data)
    do {
      return try decoder.decode(T.self, from: data)
    } catch let error as DecodingError {
      throw PartnerError.decoding(Self.summarize(error))
    } catch {
      throw PartnerError.invalidResponse
    }
  }

  // MARK: - Plumbing

  /// Build a request URL from "path" or "path?query".
  ///
  /// `URL.appending(path:)` must NOT be used here: it percent-encodes the
  /// `?` of a query string (`orders%3Fkind=design`), turning every
  /// parameterised request into a 404. Path and query are separated
  /// explicitly and set through URLComponents instead.
  static func makeURL(_ path: String) -> URL {
    var components = URLComponents()
    components.scheme = Config.backendURL.scheme
    components.host = Config.backendURL.host
    components.port = Config.backendURL.port

    if let questionMark = path.firstIndex(of: "?") {
      components.path =
        Config.backendURL.path + "/" + String(path[..<questionMark])
      components.query = String(path[path.index(after: questionMark)...])
    } else {
      components.path = Config.backendURL.path + "/" + path
    }
    return components.url ?? Config.backendURL
  }

  private func get<T: Decodable>(path: String) async throws -> T {
    var request = URLRequest(url: Self.makeURL(path))
    request.httpMethod = "GET"
    let data = try await authorizedData(request)
    return try decode(data)
  }

  private func decode<T: Decodable>(_ data: Data) throws -> T {
    do {
      return try decoder.decode(T.self, from: data)
    } catch let error as DecodingError {
      throw PartnerError.decoding(Self.summarize(error))
    } catch {
      throw PartnerError.invalidResponse
    }
  }

  /// A one-line digest of a decoding failure — keyPath + reason, enough to
  /// name the offending field without dumping the whole context.
  static func summarize(_ error: DecodingError) -> String {
    switch error {
    case .keyNotFound(let key, let context):
      return "missing \(key.stringValue) in \(context.debugDescription.split(separator: " from ").first ?? "")"
    case .typeMismatch(let type, let context):
      return "expected \(type) at \(context.codingPath.map(\.stringValue).joined(separator: "."))"
    case .dataCorrupted(let context):
      let path = context.codingPath.map(\.stringValue).joined(separator: ".")
      return "corrupted value at \(path): \(context.debugDescription.prefix(80))"
    case .valueNotFound(let type, let context):
      return "null \(type) at \(context.codingPath.map(\.stringValue).joined(separator: "."))"
    @unknown default:
      return String(describing: error).prefix(120).description
    }
  }

  private static func check(_ response: URLResponse, data: Data) throws {
    guard let http = response as? HTTPURLResponse else {
      throw PartnerError.invalidResponse
    }
    guard !(200...299).contains(http.statusCode) else { return }
    throw PartnerError.http(status: http.statusCode, message: errorMessage(from: data))
  }

  /// The error text a route sent: `message`, else `error`, else empty (the
  /// caller then shows a generic line). Never the raw body — an HTML error
  /// page or a stack trace is not something to put in front of a partner.
  static func errorMessage(from data: Data) -> String {
    guard let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      return ""
    }
    for key in ["message", "error"] {
      if let text = parsed[key] as? String,
         !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        return text
      }
    }
    return ""
  }
}

extension Notification.Name {
  /// Posted when the token was refused and could not be refreshed.
  /// AuthStore signs out and the login screen says why.
  static let partnerSessionExpired = Notification.Name("partnerSessionExpired")
}

private extension ISO8601DateFormatter {
  static let standard: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime]
    return f
  }()

  static let fractional: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
  }()
}
