import XCTest
@testable import JYTPartner

/// The same cases as partner-ui `src/lib/how-it-will-sell.test.ts` (#2992),
/// plus the app-only starting stock and the wording.
final class HowItWillSellTests: XCTestCase {
  private let items = ["iitem_cone": ItemStock(title: "Cotton cone", available: 30)]
  private let priced = ["inr": "1000"]

  private func sale(_ v: SellVariantInput) -> VariantSale {
    HowItWillSell.describeVariantSale(v, currency: "inr", items: items)
  }

  // MARK: describeVariantSale (cases proved in the local run)

  func testA_notTrackedAlwaysBuyable() {
    let s = sale(SellVariantInput(title: "A", manageInventory: false, prices: priced))
    XCTAssertEqual(s.stock, SellMsg(key: "notTracked"))
    XCTAssertEqual(s.canBuy, true)
    XCTAssertNil(s.available)
    XCTAssertEqual(s.price, 1000)
  }

  func testBC_trackedNoBackorderStartsAtZero() {
    let s = sale(SellVariantInput(title: "B", manageInventory: true))
    XCTAssertEqual(s.stock, SellMsg(key: "startsAtZero"))
    XCTAssertEqual(s.canBuy, false)
    XCTAssertEqual(s.available, 0)
  }

  func testD_trackedBackorderBuyableAtZero() {
    let s = sale(SellVariantInput(title: "D", manageInventory: true, allowBackorder: true))
    XCTAssertEqual(s.stock, SellMsg(key: "backorder"))
    XCTAssertEqual(s.canBuy, true)
    XCTAssertNil(s.available)
  }

  func testE_kitOf12From30Sells2() {
    let s = sale(SellVariantInput(
      title: "E", manageInventory: true, inventoryKit: true,
      inventory: [SellKitRow(itemID: "iitem_cone", requiredQuantity: "12")]))
    XCTAssertEqual(s.stock, SellMsg(key: "kit", params: ["uses": "12 × Cotton cone", "count": "2"]))
    XCTAssertEqual(s.canBuy, true)
  }

  func testE_kitWithTooLittleStockIsSoldOut() {
    let s = sale(SellVariantInput(
      title: "E", manageInventory: true, inventoryKit: true,
      inventory: [SellKitRow(itemID: "iitem_cone", requiredQuantity: "31")]))
    XCTAssertEqual(s.available, 0)
    XCTAssertEqual(s.canBuy, false)
  }

  func testF_kitTickedNothingPicked() {
    let s = sale(SellVariantInput(
      title: "F", manageInventory: true, inventoryKit: true,
      inventory: [SellKitRow(itemID: "", requiredQuantity: "")]))
    XCTAssertEqual(s.stock, SellMsg(key: "kitEmpty"))
    XCTAssertEqual(s.canBuy, false)
  }

  func testG_kitWithBackorder() {
    let s = sale(SellVariantInput(
      title: "G", manageInventory: true, allowBackorder: true, inventoryKit: true,
      inventory: [SellKitRow(itemID: "iitem_cone", requiredQuantity: "12")]))
    XCTAssertEqual(s.stock.key, "kitBackorder")
    XCTAssertEqual(s.canBuy, true)
  }

  func testKitTickedButNotTrackedIsIgnored() {
    let s = sale(SellVariantInput(title: "x", manageInventory: false, inventoryKit: true))
    XCTAssertEqual(s.stock.key, "notTracked")
  }

  func testKitItemWeCannotReadIsUnknownNotAGuess() {
    let s = sale(SellVariantInput(
      title: "x", manageInventory: true, inventoryKit: true,
      inventory: [SellKitRow(itemID: "iitem_other", requiredQuantity: "2")]))
    XCTAssertEqual(s.stock.key, "kitUnknown")
    XCTAssertNil(s.canBuy)
    XCTAssertNil(s.available)
  }

  // MARK: Stock typed at create (#2992)

  func testStockTypedAtCreateMakesATrackedVariantBuyable() {
    let s = sale(SellVariantInput(title: "C", manageInventory: true, stockQuantity: "3"))
    XCTAssertEqual(s.stock, SellMsg(key: "inStock", params: ["count": "3"]))
    XCTAssertEqual(s.canBuy, true)
    XCTAssertEqual(s.available, 3)
  }

  func testStockTypedOnAKitIsIgnored() {
    let s = sale(SellVariantInput(
      title: "E", manageInventory: true, inventoryKit: true,
      inventory: [SellKitRow(itemID: "iitem_cone", requiredQuantity: "12")], stockQuantity: "50"))
    XCTAssertEqual(s.stock.key, "kit")
    XCTAssertEqual(s.available, 2)
  }

  func testBackorderWithStockSaysHowManyAreHeld() {
    let s = sale(SellVariantInput(title: "D", manageInventory: true, allowBackorder: true, stockQuantity: "2"))
    XCTAssertEqual(s.stock, SellMsg(key: "backorderInStock", params: ["count": "2"]))
    XCTAssertEqual(s.canBuy, true)
    XCTAssertNil(s.available)
  }

  func testWarnsAboutZeroStockOnlyForVariantsLeftAtZero() {
    let w = HowItWillSell.productSaleWarnings(variants: [
      SellVariantInput(title: "Ivory", manageInventory: true, prices: priced, stockQuantity: "4"),
      SellVariantInput(title: "Rust", manageInventory: true, prices: priced),
    ], currency: "inr", items: [:], hasPhoto: true)
    XCTAssertEqual(w.map(\.key), ["soldOutAtStart"])
    XCTAssertEqual(w.first?.params, ["names": "Rust", "count": "1"])
  }

  func testStartingStockZeroOrBlankStillStartsAtZero() {
    XCTAssertEqual(sale(SellVariantInput(title: "B", manageInventory: true, stockQuantity: "0")).stock.key, "startsAtZero")
    XCTAssertEqual(sale(SellVariantInput(title: "B", manageInventory: true, stockQuantity: " ")).stock.key, "startsAtZero")
  }

  func testFractionalStockCountsAsZero() {
    let s = sale(SellVariantInput(title: "C", manageInventory: true, stockQuantity: "2.5"))
    XCTAssertEqual(s.stock.key, "startsAtZero")
  }

  // MARK: productSaleWarnings

  private func keys(_ w: [SellWarning]) -> [String] { w.map(\.key) }

  func testWarnsAboutZeroStockMissingPriceAndNoPhotoEachWithItsStep() {
    let w = HowItWillSell.productSaleWarnings(
      variants: [SellVariantInput(title: "B", manageInventory: true)], currency: "inr", items: [:], hasPhoto: false)
    XCTAssertEqual(w.map { [$0.key, $0.step?.rawValue ?? ""] }, [
      ["soldOutAtStart", "variants"],
      ["noPrice", "variants"],
      ["noPhoto", "details"],
    ])
  }

  func testSaysNothingForAPricedUntrackedVariantWithAPhoto() {
    XCTAssertEqual(
      HowItWillSell.productSaleWarnings(
        variants: [SellVariantInput(title: "A", prices: priced)], currency: "inr", items: [:], hasPhoto: true),
      [])
  }

  func testFlagsAKitWithNothingPickedAndAKitItemWithNoQuantity() {
    let w = HowItWillSell.productSaleWarnings(
      variants: [
        SellVariantInput(title: "F", manageInventory: true, inventoryKit: true,
                         inventory: [SellKitRow(itemID: "", requiredQuantity: "")], prices: priced),
        SellVariantInput(title: "H", manageInventory: true, inventoryKit: true,
                         inventory: [SellKitRow(itemID: "iitem_cone", requiredQuantity: "")], prices: priced),
      ],
      currency: "inr", items: items, hasPhoto: true)
    XCTAssertEqual(keys(w), ["soldOutAtStart", "kitNothingPicked", "kitNoQuantity"])
    XCTAssertEqual(w.first { $0.key == "kitNoQuantity" }?.step, .inventory)
  }

  func testFlagsTwoVariantsSharingAKitItemWhenOnlyOneHasBackorder() {
    func kit(_ title: String, backorder: Bool) -> SellVariantInput {
      SellVariantInput(title: title, manageInventory: true, allowBackorder: backorder, inventoryKit: true,
                       inventory: [SellKitRow(itemID: "iitem_cone", requiredQuantity: "12")], prices: priced)
    }
    let w = HowItWillSell.productSaleWarnings(
      variants: [kit("E", backorder: false), kit("G", backorder: true)], currency: "inr", items: items, hasPhoto: true)
    XCTAssertEqual(w, [SellWarning(
      key: "sharedKitBackorder",
      params: ["item": "Cotton cone", "backorder": "G", "others": "E"],
      step: .variants, level: "warning")])
  }

  func testSkipsVariantsThePartnerUnticked() {
    XCTAssertEqual(
      HowItWillSell.productSaleWarnings(
        variants: [SellVariantInput(title: "B", shouldCreate: false, manageInventory: true)],
        currency: "inr", items: [:], hasPhoto: true),
      [])
  }

  func testStartingStockClearsTheSoldOutWarning() {
    let w = HowItWillSell.productSaleWarnings(
      variants: [SellVariantInput(title: "B", manageInventory: true, prices: priced, stockQuantity: "3")],
      currency: "inr", items: [:], hasPhoto: true)
    XCTAssertEqual(w, [])
  }

  // MARK: Wording (en.json)

  func testWordingMatchesTheWeb() {
    XCTAssertEqual(
      HowItWillSell.stockText(SellMsg(key: "kit", params: ["uses": "12 × Cotton cone", "count": "2"])),
      "Each sale uses 12 × Cotton cone. You can sell 2 with what you hold now.")
    XCTAssertEqual(
      HowItWillSell.stockText(SellMsg(key: "startsAtZero")),
      "Sold out: stock is 0. Type how many you have in the Stock box, or add stock after saving.")
    XCTAssertEqual(
      HowItWillSell.warningText(SellWarning(key: "noPrice", params: ["names": "B", "currency": "INR"], step: .variants)),
      "B has no INR price. Buyers in your store cannot add it to the cart without one.")
    XCTAssertEqual(HowItWillSell.fixIt(.inventory), "Fix in Inventory kits")
    XCTAssertEqual(HowItWillSell.badge(sale(SellVariantInput(title: "B", manageInventory: true, prices: priced))).text, "Sold out")
    XCTAssertEqual(HowItWillSell.badge(sale(SellVariantInput(title: "B"))).text, "No price")
    XCTAssertEqual(HowItWillSell.badge(sale(SellVariantInput(title: "A", prices: priced))).text, "Add to cart")
  }

  func testEveryKeyTheRulesEmitHasWording() {
    for key in ["notTracked", "startsAtZero", "backorder", "kit", "kitUnknown", "kitBackorder", "kitEmpty",
                "kitEmptyBackorder", "inStock", "backorderInStock"] {
      XCTAssertNotNil(HowItWillSell.stockTemplates[key], key)
    }
    for key in ["soldOutAtStart", "kitTooLittleStock", "noPrice", "kitNothingPicked", "kitNoQuantity",
                "sharedKitBackorder", "noPhoto"] {
      XCTAssertNotNil(HowItWillSell.warningTemplates[key], key)
    }
  }
}
