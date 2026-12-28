import { GONE_ON_JYT, isProductionRegression, PRODUCTION_EVENTS as E, productionEventsFor } from "../jyt-production-link"

describe("productionEventsFor (#3062 slice 4, store side)", () => {
  it("fires nothing when nothing changed", () => {
    expect(productionEventsFor("with_maker", "with_maker")).toEqual([])
  })
  it("every change fires status_changed; the steps that need the store add their own", () => {
    expect(productionEventsFor(null, "awaiting_payment")).toEqual([E.STATUS_CHANGED])
    expect(productionEventsFor("with_maker", "awaiting_check")).toEqual([E.STATUS_CHANGED, E.QUALITY_CHECK_DUE])
    expect(productionEventsFor("checked", "shipped")).toEqual([E.STATUS_CHANGED, E.GOODS_SHIPPED])
    expect(productionEventsFor("shipped", "received")).toEqual([E.STATUS_CHANGED, E.GOODS_RECEIVED])
  })
  it("a sync that skips 'shipped' still says the goods shipped before they arrived", () => {
    expect(productionEventsFor("checked", "received")).toEqual([E.STATUS_CHANGED, E.GOODS_SHIPPED, E.GOODS_RECEIVED])
  })
})

describe("isProductionRegression (store sync)", () => {
  it("ignores a step backwards once the maker has the job", () => {
    expect(isProductionRegression("shipped", "with_maker")).toBe(true)
    expect(isProductionRegression("received", "shipped")).toBe(true)
    expect(isProductionRegression("checked", "awaiting_check")).toBe(true)
  })
  it("applies forward steps, rework loops, a new round, cancelled and gone", () => {
    expect(isProductionRegression("with_maker", "awaiting_check")).toBe(false)
    expect(isProductionRegression("awaiting_check", "rework")).toBe(false)
    expect(isProductionRegression("rework", "awaiting_check")).toBe(false)
    expect(isProductionRegression("with_maker", "estimates_in")).toBe(false)
    expect(isProductionRegression("shipped", "cancelled")).toBe(false)
    expect(isProductionRegression("shipped", GONE_ON_JYT)).toBe(false)
    expect(isProductionRegression(null, "shipped")).toBe(false)
    expect(isProductionRegression("shipped", "shipped")).toBe(false)
  })
})
