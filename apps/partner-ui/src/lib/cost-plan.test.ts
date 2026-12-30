import { describe, expect, it } from "vitest"

import { fabricLink, typedNumber } from "./cost-plan"

const offer = { from: "jyt", seller: "JYT", unit_price: 100, currency_code: "inr", available: 200, pack: null, location_id: "sloc_1", earmark_id: null } as const
const buy = { quantity: 105, amount: 1, packs: 0, minimum: false, in_stock: true, action: "take" } as const
const f = { inventory_item_id: "iitem_1", offer, buy, per_piece: 1.75 }

describe("getting a fabric from the plan", () => {
  it("in stock: the take screen, at the place it was priced from, with the amount", () => {
    expect(fabricLink("d1", f, 60)).toEqual({
      action: "take",
      to: "/designs/d1/add-inventory?item=iitem_1%3Asloc_1&per_piece=1.75&pieces=60&quantity=105",
    })
    expect(fabricLink("d1", { ...f, offer: { ...offer, earmark_id: "em_1" } }, 60)!.to).toContain("iitem_1%3Aem_1")
  })
  it("too little: the question to JYT, with the amount", () => {
    expect(fabricLink("d1", { ...f, buy: { ...buy, in_stock: false, action: "ask" } }, 60)).toEqual({
      action: "ask",
      to: "/designs/d1/add-inventory?ask=iitem_1&quantity=105",
    })
  })
  it("whole packs not in stock are asked for, though the metres are there", () => {
    expect(fabricLink("d1", f, 60, { quantity: 108, in_stock: false })).toEqual({
      action: "ask",
      to: "/designs/d1/add-inventory?ask=iitem_1&quantity=108",
    })
  })
  it("🔴 somebody else's fabric is never offered as JYT's", () => {
    expect(fabricLink("d1", { ...f, buy: { ...buy, action: null } }, 60)).toBeNull()
    expect(fabricLink("d1", { ...f, buy: null }, 60)).toBeNull()
  })
  it("typed figures", () => {
    expect([typedNumber(""), typedNumber(" 1.5 "), typedNumber("-1"), typedNumber("abc"), typedNumber("0")]).toEqual([null, 1.5, undefined, undefined, 0])
  })
})
