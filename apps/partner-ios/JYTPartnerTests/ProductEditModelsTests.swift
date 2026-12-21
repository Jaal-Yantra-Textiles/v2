import XCTest
@testable import JYTPartner

final class ProductEditModelsTests: XCTestCase {
  private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(T.self, from: Data(json.utf8))
  }

  // MARK: Decoding: old and new shapes

  func testOldProductShapeDecodes() throws {
    // A bare product: no rules, no FX, no inventory, no images.
    let r = try decode(ProductDetailResponse.self, """
    {"product":{"id":"prod_1","title":"Stole","variants":[{"id":"variant_1","prices":[{"amount":1800,"currency_code":"inr"}]}]}}
    """)
    XCTAssertEqual(r.product.id, "prod_1")
    let v = try XCTUnwrap(r.product.variants?.first)
    XCTAssertEqual(v.prices?.first?.amount, 1800)
    XCTAssertEqual(v.prices?.first?.isPlain, true)
    XCTAssertEqual(v.prices?.first?.hasFxMeta, false)
    XCTAssertEqual(VariantStockTarget.of(v), .notTracked)
    XCTAssertEqual(r.product.photoURLs, [])
  }

  func testNewFullProductShapeDecodes() throws {
    let r = try decode(ProductDetailResponse.self, """
    {"product":{"id":"prod_1","title":"Stole","status":"published","thumbnail":"https://x/a.jpg",
     "images":[{"id":"img_1","url":"https://x/a.jpg"},{"id":"img_2","url":"https://x/b.jpg"}],
     "options":[{"id":"opt_1","title":"Colour","values":[{"id":"optval_1","value":"Rust"}]}],
     "collection":{"id":"pcol_1","title":"Winter"},"type":{"id":"ptyp_1","value":"Stole"},
     "tags":[{"id":"ptag_1","value":"handloom"}],"production_runs":[],"unknown_new_field":{"a":1},
     "variants":[{"id":"variant_1","title":"Rust","sku":"ST-R","manage_inventory":true,"allow_backorder":false,
       "inventory_quantity":4,
       "options":[{"value":"Rust","option_id":"opt_1","option":{"title":"Colour"}}],
       "inventory_items":[{"inventory_item_id":"iitem_1","required_quantity":1,"inventory":{"id":"iitem_1","location_levels":[]}}],
       "prices":[
         {"id":"price_1","amount":"1800","currency_code":"inr","rules":{},"min_quantity":null,"max_quantity":null},
         {"id":"price_2","amount":21.5,"currency_code":"usd","rules":{},"fx_price_meta":{"rate":0.012}},
         {"id":"price_3","amount":1700,"currency_code":"inr","rules":{"region_id":"reg_1"}},
         {"id":"price_4","amount":1,"currency_code":"inr","rules":{"weird":5}},
         {"id":"price_5","amount":2,"currency_code":"inr","rules":{"nested":{"a":1}}}
       ]}]}}
    """)
    let v = try XCTUnwrap(r.product.variants?.first)
    XCTAssertEqual(v.prices?.count, 5)
    XCTAssertEqual(v.prices?[0].amount, 1800)
    XCTAssertEqual(v.prices?[1].hasFxMeta, true)
    XCTAssertEqual(v.prices?[2].rules, ["region_id": "reg_1"])
    XCTAssertEqual(v.prices?[2].isPlain, false)
    // A number rule is kept as text, so the price goes back as it was.
    XCTAssertEqual(v.prices?[3].rules, ["weird": "5"])
    XCTAssertEqual(v.prices?[3].isPlain, false)
    // A rule the app cannot read never fails the product, and blocks a price save
    // (sending the set back would drop that rule).
    XCTAssertEqual(v.prices?[4].rulesUnreadable, true)
    XCTAssertEqual(v.prices?[4].isPlain, false)
    XCTAssertFalse(VariantPriceSave.canSave(v.prices ?? []))
    XCTAssertTrue(VariantPriceSave.canSave(Array((v.prices ?? []).prefix(4))))
    XCTAssertEqual(VariantStockTarget.of(v), .item("iitem_1"))
    XCTAssertEqual(v.optionLine, "Colour: Rust")
    XCTAssertEqual(r.product.photoURLs, ["https://x/a.jpg", "https://x/b.jpg"])
  }

  func testAPriceWithNoAmountOpensButIsNeverSentBack() throws {
    let r = try decode(VariantDetailResponse.self, """
    {"variant":{"id":"v","prices":[{"id":"p","currency_code":"inr"},{"id":"q","amount":5,"currency_code":"inr","rules":[1]}]}}
    """)
    XCTAssertEqual(r.variant.prices?.map(\.rulesUnreadable), [true, true])
    XCTAssertFalse(VariantPriceSave.canSave(r.variant.prices ?? []))
  }

  func testShippingProfilePreviewIsOptional() throws {
    let old = try decode(ShippingProfilesPreviewResponse.self, #"{"shipping_profiles":[{"id":"sp_1","name":"x"}],"count":1}"#)
    XCTAssertNil(old.new_product_shipping_profile)
    XCTAssertNil(AdvancedProductForm.shippingProfileText(old.new_product_shipping_profile))
    let new = try decode(ShippingProfilesPreviewResponse.self, """
    {"shipping_profiles":[],"new_product_shipping_profile":{"id":"sp_1","name":"Partner Shipping Profile","side":"partner","visible":true}}
    """)
    XCTAssertEqual(AdvancedProductForm.shippingProfileText(new.new_product_shipping_profile)?.title, "Partner Shipping Profile")
    let house = ShippingProfilesPreviewResponse.Preview(id: "sp_h", name: nil, side: "house", visible: false)
    XCTAssertEqual(AdvancedProductForm.shippingProfileText(house)?.title, "Shipped by Jaal Yantra")
    let none = ShippingProfilesPreviewResponse.Preview(id: nil, name: nil, side: "partner", visible: false)
    XCTAssertEqual(AdvancedProductForm.shippingProfileText(none)?.title, "Partner Shipping Profile")
    XCTAssertEqual(AdvancedProductForm.shippingLine(none), HowItWillSell.shippingPending)
  }

  // MARK: Price save: the FULL set, always

  private let fresh: [VariantPrice] = [
    VariantPrice(id: "price_inr", amount: 1800, currency_code: "inr"),
    VariantPrice(id: "price_usd", amount: 21.5, currency_code: "usd", hasFxMeta: true),
    VariantPrice(id: "price_reg", amount: 1700, currency_code: "inr", rules: ["region_id": "reg_1"]),
    VariantPrice(id: "price_tier", amount: 1500, currency_code: "inr", min_quantity: FlexibleDoubleTest.make(10)),
  ]

  func testSaveSendsEveryPriceAndChangesOnlyThePlainOneOfThatCurrency() {
    let out = VariantPriceSave.prices(fresh: fresh, edits: ["inr": 2000])
    XCTAssertEqual(out.count, 4)
    XCTAssertEqual(out.map(\.id), ["price_inr", "price_usd", "price_reg", "price_tier"])
    XCTAssertEqual(out[0].amount, 2000)
    XCTAssertEqual(out[1].amount, 21.5)
    XCTAssertEqual(out[2].amount, 1700)
    XCTAssertEqual(out[2].rules, ["region_id": "reg_1"])
    XCTAssertEqual(out[3].amount, 1500)
    XCTAssertEqual(out[3].min_quantity, 10)
    XCTAssertNil(out[0].rules)
  }

  func testARegionOrTierPriceListedFirstIsNeverTheOneEdited() {
    let reordered = [fresh[2], fresh[3], fresh[1], fresh[0]]
    let out = VariantPriceSave.prices(fresh: reordered, edits: ["inr": 2000])
    XCTAssertEqual(out.map(\.id), ["price_reg", "price_tier", "price_usd", "price_inr"])
    XCTAssertEqual(out.map(\.amount), [1700, 1500, 21.5, 2000])
  }

  func testNoEditsSendsTheSetBackUnchanged() {
    let out = VariantPriceSave.prices(fresh: fresh, edits: [:])
    XCTAssertEqual(out.map(\.amount), [1800, 21.5, 1700, 1500])
  }

  func testACurrencyWithNoPlainPriceIsAdded() {
    let out = VariantPriceSave.prices(fresh: [fresh[0]], edits: ["gbp": 19])
    XCTAssertEqual(out.count, 2)
    XCTAssertEqual(out[1], VariantPriceInput(id: nil, currency_code: "gbp", amount: 19))
  }

  func testFxMarkerIsDetachedOnlyWhenAnAutoPriceChanged() {
    XCTAssertEqual(VariantPriceSave.fxToDetach(fresh: fresh, edits: ["usd": 25]), ["price_usd"])
    XCTAssertEqual(VariantPriceSave.fxToDetach(fresh: fresh, edits: ["usd": 21.5]), [])
    XCTAssertEqual(VariantPriceSave.fxToDetach(fresh: fresh, edits: ["inr": 1]), [])
  }

  func testFxMarkersComeFromTheProductReadByPriceId() {
    // The variant route returns no fx_price_meta; the product route does.
    let freshNoFx = [
      VariantPrice(id: "price_inr", amount: 1800, currency_code: "inr"),
      VariantPrice(id: "price_usd", amount: 21.5, currency_code: "usd"),
    ]
    let merged = VariantPriceSave.withFxMarkers(fresh: freshNoFx, from: fresh)
    XCTAssertEqual(merged.map(\.hasFxMeta), [false, true])
    XCTAssertEqual(VariantPriceSave.fxToDetach(fresh: merged, edits: ["usd": 25]), ["price_usd"])
    XCTAssertEqual(VariantPriceSave.fxToDetach(fresh: freshNoFx, edits: ["usd": 25]), [])
  }

  func testEditableRowsArePlainStoreCurrencyFirst() {
    let rows = VariantPriceSave.editableRows(fresh, storeCurrency: "usd")
    XCTAssertEqual(rows.map(\.id), ["price_usd", "price_inr"])
  }

  func testVariantBodyClearsSkuWithAnExplicitNull() throws {
    let body = VariantUpdateBody(sku: nil, manage_inventory: true, allow_backorder: false, prices: [])
    let json = String(data: try JSONEncoder().encode(body), encoding: .utf8) ?? ""
    XCTAssertTrue(json.contains("\"sku\":null"), json)
  }

  // MARK: Stock + status rules

  func testStockTarget() {
    func v(_ manage: Bool?, _ links: [(String?, Double?)]) -> ProductVariantDetail {
      ProductVariantDetail(
        id: "v", manage_inventory: manage,
        inventory_items: links.map { .init(inventory_item_id: $0.0, required_quantity: $0.1.map(FlexibleDoubleTest.make)) })
    }
    XCTAssertEqual(VariantStockTarget.of(v(false, [("i", 1)])), .notTracked)
    XCTAssertEqual(VariantStockTarget.of(v(nil, [])), .notTracked)
    XCTAssertEqual(VariantStockTarget.of(v(true, [])), .noItem)
    XCTAssertEqual(VariantStockTarget.of(v(true, [("i", 1)])), .item("i"))
    XCTAssertEqual(VariantStockTarget.of(v(true, [("i", nil)])), .item("i"))
    XCTAssertEqual(VariantStockTarget.of(v(true, [("i", 12)])), .kit)
    XCTAssertEqual(VariantStockTarget.of(v(true, [("i", 1), ("j", 1)])), .kit)
  }

  func testStatusChoicesNeverSkipReview() {
    XCTAssertEqual(ProductEditRules.statusChoices("draft"), ["draft", "published"])
    XCTAssertEqual(ProductEditRules.statusChoices("published"), ["draft", "published"])
    XCTAssertEqual(ProductEditRules.statusChoices("proposed"), [])
    XCTAssertEqual(ProductEditRules.statusChoices("rejected"), [])
    XCTAssertEqual(ProductEditRules.statusChoices(nil), [])
  }

  func testParseStockAndPrices() {
    XCTAssertEqual(ProductEditRules.parseStock(""), .success(nil))
    XCTAssertEqual(ProductEditRules.parseStock(" 12 "), .success(12))
    XCTAssertEqual(ProductEditRules.parseStock("1.5"), .failure(.notWhole))
    XCTAssertEqual(ProductEditRules.parseStock("-2"), .failure(.negative))
    XCTAssertEqual(ProductEditRules.priceEdits(["inr": "2,500", "usd": ""]), .success(["inr": 2500]))
    if case .success = ProductEditRules.priceEdits(["inr": "0"]) { XCTFail("zero price accepted") }
  }

  func testImagesKeepTheirIdsAndAddNewOnes() {
    let out = ProductEditRules.images(
      existing: [.init(id: "img_1", url: "a"), .init(id: "img_2", url: "b")],
      keptURLs: ["b", "a"], newURLs: ["c"])
    XCTAssertEqual(out, [.init(id: "img_2", url: "b"), .init(id: "img_1", url: "a"), .init(id: nil, url: "c")])
  }
}

enum FlexibleDoubleTest {
  static func make(_ d: Double) -> FlexibleDouble {
    // FlexibleDouble only has a decoder: build one from JSON.
    try! JSONDecoder().decode(FlexibleDouble.self, from: Data("\(d)".utf8))
  }
}
