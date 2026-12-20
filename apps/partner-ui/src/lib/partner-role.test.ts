import { describe, expect, it } from "vitest"

import {
  createChoiceFits,
  hasHiddenOrdersTabs,
  ordersTabFits,
  PartnerRoleSignals,
  visibleCreateChoices,
  visibleOrdersTabs,
  visibleOrderTypes,
  visibleRequestSections,
} from "./partner-role"

const none: PartnerRoleSignals = {
  producer: false,
  maker: false,
  sells_direct: false,
  dropship_listed: false,
  has_design_work: false,
}
const producer = { ...none, producer: true }
const maker = { ...none, maker: true }
const store = { ...none, sells_direct: true }
const dropship = { ...none, dropship_listed: true }

describe("#2942 partner role rules (founder table 2026-12-20)", () => {
  it("a partner who has done nothing yet sees everything (that is how they get a role)", () => {
    expect(visibleOrdersTabs(none)).toHaveLength(8)
    expect(visibleCreateChoices(none)).toHaveLength(4)
    expect(hasHiddenOrdersTabs(none)).toBe(false)
    // dropship_listed alone is a default listing flag, not activity.
    expect(visibleCreateChoices(dropship)).toHaveLength(4)
  })

  it("an own store sees Retail and Inventory but not Design", () => {
    expect(visibleOrderTypes(store)).toEqual(["all", "retail", "inventory", "incoming"])
    expect(visibleRequestSections(store)).toEqual(["quotes"])
  })

  it("a producer sees Design and Buying requests, not Quotes or Ship for sellers", () => {
    expect(visibleOrderTypes(producer)).toEqual(["all", "retail", "design", "inventory", "incoming"])
    expect(visibleRequestSections(producer)).toEqual(["buying-requests"])
  })

  it("a maker sees Design, Quotes and Buying requests", () => {
    expect(visibleOrderTypes(maker)).toEqual(["all", "retail", "design", "inventory", "incoming"])
    expect(visibleRequestSections(maker)).toEqual(["quotes", "buying-requests"])
  })

  it("Incoming deliveries (production goods from admin) are for everyone", () => {
    expect(ordersTabFits("incoming", store)).toBe(true)
    expect(ordersTabFits("incoming", producer)).toBe(true)
  })

  it("Retail is shown to every partner (founder 2026-12-20, as the apps)", () => {
    expect(ordersTabFits("retail", store)).toBe(true)
    expect(ordersTabFits("retail", { ...maker, producer: true })).toBe(true)
  })

  it("Ship for sellers only for a drop-ship maker", () => {
    expect(ordersTabFits("ship-for-sellers", { ...maker, dropship_listed: true })).toBe(true)
    expect(ordersTabFits("ship-for-sellers", { ...maker, sells_direct: true })).toBe(false)
  })

  it("Quotes for an own store too", () => {
    expect(ordersTabFits("quotes", store)).toBe(true)
  })

  it("Create order choices follow the table", () => {
    expect(visibleCreateChoices(producer)).toEqual(["inventory", "design"])
    expect(visibleCreateChoices(maker)).toEqual(["quote", "design"])
    expect(visibleCreateChoices(store)).toEqual(["inventory", "quote", "draft"])
    expect(createChoiceFits("draft", { ...producer, maker: true })).toBe(false)
  })

  it("Show all reveals everything; the current tab always stays", () => {
    expect(visibleOrdersTabs(producer, { showAll: true })).toHaveLength(8)
    expect(visibleOrderTypes(producer, { showAll: true })).toHaveLength(6)
    expect(visibleOrdersTabs(producer, { current: "quotes" })).toContain("quotes")
    expect(visibleCreateChoices(producer, { showAll: true })).toHaveLength(4)
  })

  it("unknown signals (still loading) hide nothing", () => {
    expect(visibleOrdersTabs(null)).toHaveLength(8)
    expect(visibleCreateChoices(undefined)).toHaveLength(4)
    expect(hasHiddenOrdersTabs(null)).toBe(false)
  })

  it("says when Show all would reveal something", () => {
    expect(hasHiddenOrdersTabs(producer)).toBe(true)
    expect(
      hasHiddenOrdersTabs({
        producer: true,
        maker: true,
        sells_direct: true,
        dropship_listed: true,
        has_design_work: true,
      })
    ).toBe(false)
  })
})
