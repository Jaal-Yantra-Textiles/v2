import { describe, expect, it } from "vitest"

import { describeVariantSale, productSaleWarnings } from "./how-it-will-sell"

const ctx = {
  currency: "inr",
  items: { iitem_cone: { title: "Cotton cone", available: 30 } },
}
const priced = { prices: { inr: 1000 } }

describe("describeVariantSale (cases proved in the local run)", () => {
  it("a. stock not tracked: always buyable, no limit", () => {
    const s = describeVariantSale({ title: "A", manage_inventory: false, ...priced }, ctx)
    expect(s).toMatchObject({ stock: { key: "notTracked" }, canBuy: true, available: null, price: 1000 })
  })

  it("b/c. tracked, no backorder: starts at 0, sold out", () => {
    const s = describeVariantSale({ title: "B", manage_inventory: true }, ctx)
    expect(s).toMatchObject({ stock: { key: "startsAtZero" }, canBuy: false, available: 0 })
  })

  it("tracked with stock typed at create: N in stock, buyable, limit N", () => {
    const s = describeVariantSale({ title: "C", manage_inventory: true, stock_quantity: "3" }, ctx)
    expect(s).toMatchObject({ stock: { key: "inStock", params: { count: 3 } }, canBuy: true, available: 3 })
  })

  it("stock typed as 0 or blank still starts sold out", () => {
    for (const q of [0, "", "0", null]) {
      expect(describeVariantSale({ title: "C", manage_inventory: true, stock_quantity: q }, ctx).stock.key).toBe(
        "startsAtZero"
      )
    }
  })

  it("stock typed on a kit is ignored: the kit's items decide", () => {
    const s = describeVariantSale(
      {
        title: "E",
        manage_inventory: true,
        inventory_kit: true,
        stock_quantity: 50,
        inventory: [{ inventory_item_id: "iitem_cone", required_quantity: 12 }],
      },
      ctx
    )
    expect(s).toMatchObject({ stock: { key: "kit" }, available: 2 })
  })

  it("backorder with stock: says how many are held", () => {
    const s = describeVariantSale(
      { title: "D", manage_inventory: true, allow_backorder: true, stock_quantity: 2 },
      ctx
    )
    expect(s).toMatchObject({ stock: { key: "backorderInStock", params: { count: 2 } }, canBuy: true })
  })

  it("d. tracked + backorder: buyable at 0", () => {
    const s = describeVariantSale({ title: "D", manage_inventory: true, allow_backorder: true }, ctx)
    expect(s).toMatchObject({ stock: { key: "backorder" }, canBuy: true, available: null })
  })

  it("e. kit of 12 from 30 held: 2 can be sold", () => {
    const s = describeVariantSale(
      {
        title: "E",
        manage_inventory: true,
        inventory_kit: true,
        inventory: [{ inventory_item_id: "iitem_cone", required_quantity: 12 }],
      },
      ctx
    )
    expect(s.stock).toEqual({ key: "kit", params: { uses: "12 × Cotton cone", count: 2 } })
    expect(s.canBuy).toBe(true)
  })

  it("e. kit with too little stock: sold out", () => {
    const s = describeVariantSale(
      {
        title: "E",
        manage_inventory: true,
        inventory_kit: true,
        inventory: [{ inventory_item_id: "iitem_cone", required_quantity: 31 }],
      },
      ctx
    )
    expect(s).toMatchObject({ available: 0, canBuy: false })
  })

  it("f. kit ticked, nothing picked: its own item at 0, sold out", () => {
    const s = describeVariantSale(
      { title: "F", manage_inventory: true, inventory_kit: true, inventory: [{ inventory_item_id: "", required_quantity: "" }] },
      ctx
    )
    expect(s).toMatchObject({ stock: { key: "kitEmpty" }, canBuy: false })
  })

  it("g. kit + backorder: buyable past the item's stock", () => {
    const s = describeVariantSale(
      {
        title: "G",
        manage_inventory: true,
        inventory_kit: true,
        allow_backorder: true,
        inventory: [{ inventory_item_id: "iitem_cone", required_quantity: 12 }],
      },
      ctx
    )
    expect(s).toMatchObject({ stock: { key: "kitBackorder" }, canBuy: true })
  })

  it("kit ticked with stock NOT tracked is ignored (not tracked)", () => {
    const s = describeVariantSale({ title: "x", manage_inventory: false, inventory_kit: true }, ctx)
    expect(s.stock.key).toBe("notTracked")
  })

  it("kit item we cannot read: count unknown, not a guess", () => {
    const s = describeVariantSale(
      { title: "x", manage_inventory: true, inventory_kit: true, inventory: [{ inventory_item_id: "iitem_other", required_quantity: 2 }] },
      ctx
    )
    expect(s).toMatchObject({ stock: { key: "kitUnknown" }, canBuy: null, available: null })
  })
})

describe("productSaleWarnings", () => {
  const keys = (w: ReturnType<typeof productSaleWarnings>) => w.map((x) => x.key)

  it("warns about 0 stock, a missing price and no photo, each with its step", () => {
    const w = productSaleWarnings({
      variants: [{ title: "B", manage_inventory: true }],
      currency: "inr",
      items: {},
      hasPhoto: false,
    })
    expect(w.map((x) => [x.key, x.step])).toEqual([
      ["soldOutAtStart", "variants"],
      ["noPrice", "variants"],
      ["noPhoto", "details"],
    ])
  })

  it("warns about 0 stock only for variants left at 0", () => {
    const w = productSaleWarnings({
      variants: [
        { title: "Ivory", manage_inventory: true, stock_quantity: 4, ...priced },
        { title: "Rust", manage_inventory: true, ...priced },
      ],
      currency: "inr",
      items: {},
      hasPhoto: true,
    })
    expect(w).toEqual([
      expect.objectContaining({ key: "soldOutAtStart", params: { names: "Rust", count: 1 } }),
    ])
  })

  it("says nothing for a priced, untracked variant with a photo", () => {
    expect(
      productSaleWarnings({ variants: [{ title: "A", ...priced }], currency: "inr", items: {}, hasPhoto: true })
    ).toEqual([])
  })

  it("flags a kit with nothing picked, and a kit item with no quantity", () => {
    const w = productSaleWarnings({
      variants: [
        { title: "F", manage_inventory: true, inventory_kit: true, ...priced, inventory: [{ inventory_item_id: "", required_quantity: "" }] },
        { title: "H", manage_inventory: true, inventory_kit: true, ...priced, inventory: [{ inventory_item_id: "iitem_cone", required_quantity: "" }] },
      ],
      currency: "inr",
      items: ctx.items,
      hasPhoto: true,
    })
    expect(keys(w)).toEqual(["soldOutAtStart", "kitNothingPicked", "kitNoQuantity"])
    expect(w.find((x) => x.key === "kitNoQuantity")?.step).toBe("inventory")
  })

  it("flags two variants sharing a kit item when only one has backorder", () => {
    const kit = { inventory_kit: true, manage_inventory: true, ...priced, inventory: [{ inventory_item_id: "iitem_cone", required_quantity: 12 }] }
    const w = productSaleWarnings({
      variants: [{ title: "E", ...kit }, { title: "G", ...kit, allow_backorder: true }],
      currency: "inr",
      items: ctx.items,
      hasPhoto: true,
    })
    expect(w).toEqual([
      {
        key: "sharedKitBackorder",
        params: { item: "Cotton cone", backorder: "G", others: "E" },
        step: "variants",
        level: "warning",
      },
    ])
  })

  it("skips variants the partner unticked", () => {
    expect(
      productSaleWarnings({
        variants: [{ title: "B", manage_inventory: true, should_create: false }],
        currency: "inr",
        items: {},
        hasPhoto: true,
      })
    ).toEqual([])
  })
})
