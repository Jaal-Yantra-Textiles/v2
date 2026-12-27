import { PRODUCTION_EVENTS as E, productionEventsFor } from "../jyt-production-link"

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
