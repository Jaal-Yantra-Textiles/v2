import XCTest
@testable import JYTPartner

final class AdvancedProductFormTests: XCTestCase {
  private let colour = SharedOption(id: "opt_colour", title: "Colour", values: [
    .init(id: "v_ivory", value: "Ivory"),
    .init(id: "v_rust", value: "Rust"),
  ])

  // MARK: linkSharedOptions — the cases of partner-ui link-shared-options.test.ts

  func testFindSharedMatchesTrimmedCaseBlindNeverEmpty() {
    XCTAssertEqual(AdvancedProductForm.findShared(" colour ", in: [colour])?.id, "opt_colour")
    XCTAssertNil(AdvancedProductForm.findShared("Fabric", in: [colour]))
    XCTAssertNil(AdvancedProductForm.findShared("", in: [colour]))
  }

  func testLinksASharedOptionByIdWithOnlyThePickedValues() {
    let r = AdvancedProductForm.linkSharedOptions([("Colour", ["Rust"])], variants: [], shared: [colour])
    XCTAssertEqual(r.options, [.linked(id: "opt_colour", valueIDs: ["v_rust"])])
  }

  func testLeavesThePartnersOwnOptionAsTitleAndValues() {
    let r = AdvancedProductForm.linkSharedOptions([("Fabric", ["Silk"])], variants: [], shared: [colour])
    XCTAssertEqual(r.options, [.own(title: "Fabric", values: ["Silk"])])
  }

  func testDoesNotLinkWhenAValueIsNotOnTheSharedOption() {
    let r = AdvancedProductForm.linkSharedOptions([("Colour", ["Rust", "Neon"])], variants: [], shared: [colour])
    XCTAssertEqual(r.options, [.own(title: "Colour", values: ["Rust", "Neon"])])
  }

  func testRenamesVariantKeysAndValuesToTheSharedSpelling() {
    let r = AdvancedProductForm.linkSharedOptions(
      [("colour", ["ivory"]), ("Fabric", ["Silk"])],
      variants: [["colour": "ivory", "Fabric": "Silk"]], shared: [colour])
    XCTAssertEqual(r.variants[0], ["Colour": "Ivory", "Fabric": "Silk"])
  }

  func testDropsUntitledPlaceholderOptions() {
    let r = AdvancedProductForm.linkSharedOptions([("", [])], variants: [], shared: [colour])
    XCTAssertEqual(r.options, [])
  }

  func testLinkedOptionEncodesIdAndValueIds() throws {
    let data = try JSONEncoder().encode([PayloadOption.linked(id: "opt_colour", valueIDs: ["v_rust"])])
    let obj = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [[String: Any]])
    XCTAssertEqual(obj[0]["id"] as? String, "opt_colour")
    XCTAssertEqual(obj[0]["value_ids"] as? [String], ["v_rust"])
    XCTAssertNil(obj[0]["title"])
  }

  // MARK: Variant grid

  func testNoOptionsGivesOneDefaultVariantNamedAfterTheProduct() {
    let v = AdvancedProductForm.regenerate(options: [], productTitle: "Stole", keeping: [])
    XCTAssertEqual(v.count, 1)
    XCTAssertEqual(v[0].title, "Stole")
    XCTAssertEqual(v[0].options, [AddProductForm.defaultOption: AddProductForm.defaultValue])
  }

  func testRegenerateMakesEveryCombinationAndKeepsWhatWasTyped() {
    let size = OptionDraft(title: "Size", values: ["S", "M"])
    let col = OptionDraft(title: "Colour", values: ["Rust"], sharedID: "opt_colour")
    var first = AdvancedProductForm.regenerate(options: [size, col], productTitle: "Stole", keeping: [])
    XCTAssertEqual(first.map(\.title), ["S / Rust", "M / Rust"])
    first[1].price = "1800"
    first[1].sku = "ST-M"
    var col2 = col
    col2.values = ["Rust", "Ivory"]
    let second = AdvancedProductForm.regenerate(options: [size, col2], productTitle: "Stole", keeping: first)
    XCTAssertEqual(second.map(\.title), ["S / Rust", "S / Ivory", "M / Rust", "M / Ivory"])
    XCTAssertEqual(second.first { $0.title == "M / Rust" }?.price, "1800")
    XCTAssertEqual(second.first { $0.title == "M / Rust" }?.sku, "ST-M")
  }

  // MARK: Create body

  private func draft() -> AdvancedProductDraft {
    var d = AdvancedProductDraft()
    d.title = " Stole "
    d.options = [
      OptionDraft(title: "Colour", values: ["Rust", "Ivory"], sharedID: "opt_colour"),
      OptionDraft(title: "Border", values: ["Plain"]),
    ]
    d.variants = AdvancedProductForm.regenerate(options: d.options, productTitle: "Stole", keeping: [])
    return d
  }

  func testBodyLinksSharedOptionsAndPricesInStoreCurrency() {
    var d = draft()
    d.variants[0].price = "1,800"
    d.variants[1].shouldCreate = false
    let b = AdvancedProductForm.body(d, currency: "INR", photoURLs: ["u1", "u2"], publish: false, shared: [colour])
    XCTAssertEqual(b.title, "Stole")
    XCTAssertEqual(b.status, "draft")
    XCTAssertEqual(b.thumbnail, "u1")
    XCTAssertEqual(b.images.map(\.url), ["u1", "u2"])
    XCTAssertEqual(b.options, [
      .linked(id: "opt_colour", valueIDs: ["v_rust", "v_ivory"]),
      .own(title: "Border", values: ["Plain"]),
    ])
    XCTAssertEqual(b.variants.count, 1)
    XCTAssertEqual(b.variants[0].options, ["Colour": "Rust", "Border": "Plain"])
    XCTAssertEqual(b.variants[0].prices, [StoreProduct.Price(amount: 1800, currency_code: "inr")])
    XCTAssertNil(b.tags)
  }

  func testKitRowsAreSentOnlyForAManagedKitAndRowsWithoutQuantityDropped() {
    var d = draft()
    d.variants[0].manageInventory = true
    d.variants[0].inventoryKit = true
    d.variants[0].kit = [KitRowDraft(itemID: "iitem_cone", quantity: "12"), KitRowDraft(itemID: "iitem_x", quantity: "")]
    d.variants[1].manageInventory = false
    d.variants[1].inventoryKit = true
    d.variants[1].kit = [KitRowDraft(itemID: "iitem_cone", quantity: "2")]
    let b = AdvancedProductForm.body(d, currency: "inr", photoURLs: [], publish: true, shared: [colour])
    XCTAssertEqual(b.variants[0].inventory_items, [.init(inventory_item_id: "iitem_cone", required_quantity: 12)])
    XCTAssertNil(b.variants[1].inventory_items)
    XCTAssertEqual(b.status, "published")
  }

  func testStartingStockOnlyForTrackedNonKitVariants() {
    var d = draft()
    d.variants[0].manageInventory = true
    d.variants[0].stock = "5"
    d.variants[1].manageInventory = true
    d.variants[1].inventoryKit = true
    d.variants[1].stock = "9"
    XCTAssertEqual(AdvancedProductForm.startingStock(d), ["Rust / Plain": 5])
  }

  func testStillNeeded() {
    var d = AdvancedProductDraft()
    XCTAssertEqual(AdvancedProductForm.stillNeeded(d), ["Give the product a name (Details)."])
    d.title = "Stole"
    d.options = [OptionDraft(title: "Colour", values: [], sharedID: "opt_colour")]
    XCTAssertEqual(AdvancedProductForm.stillNeeded(d), ["Pick at least one Colour value (Options)."])
    d.options = [OptionDraft(title: "Border", values: ["Plain"])]
    d.variants = AdvancedProductForm.regenerate(options: d.options, productTitle: "Stole", keeping: [])
    d.variants[0].manageInventory = true
    d.variants[0].stock = "2.5"
    XCTAssertEqual(AdvancedProductForm.stillNeeded(d), ["Plain: Stock must be a whole number, for example 10. (Variants)"])
    d.variants[0].stock = ""
    d.variants[0].shouldCreate = false
    XCTAssertEqual(AdvancedProductForm.stillNeeded(d), ["Pick at least one variant to sell (Variants)."])
  }

  func testKitStepOnlyWhenAVariantAsks() {
    var d = draft()
    XCTAssertFalse(AdvancedProductForm.needsKitStep(d))
    d.variants[0].manageInventory = true
    d.variants[0].inventoryKit = true
    XCTAssertTrue(AdvancedProductForm.needsKitStep(d))
    d.variants[0].shouldCreate = false
    XCTAssertFalse(AdvancedProductForm.needsKitStep(d))
  }

  func testInventoryItemStockIsHeldMinusReserved() throws {
    let r = try JSONDecoder().decode(PartnerInventoryItemsResponse.self, from: Data("""
    {"inventory_items":[{"id":"iitem_cone","title":"Cotton cone","stocked_quantity":30,"reserved_quantity":6},{"id":"iitem_b","sku":"B-1"}]}
    """.utf8))
    XCTAssertEqual(r.itemStock["iitem_cone"], ItemStock(title: "Cotton cone", available: 24))
    XCTAssertEqual(r.itemStock["iitem_b"], ItemStock(title: "B-1", available: 0))
  }
}
