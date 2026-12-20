import { describe, expect, it } from "vitest"

import {
  createChoiceFits,
  hasHiddenOrdersTabs,
  ordersTabFits,
  PartnerRoleSignals,
  visibleCreateChoices,
  visibleOrdersTabs,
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
    expect(visibleOrdersTabs(none)).toHaveLength(6)
    expect(visibleCreateChoices(none)).toHaveLength(4)
    expect(hasHiddenOrdersTabs(none)).toBe(false)
    // dropship_listed alone is a default listing flag, not activity.
    expect(visibleCreateChoices(dropship)).toHaveLength(4)
  })

  it("an own store sees All and Inventory but not Design", () => {
    expect(visibleOrdersTabs(store)).toEqual(["all", "inventory", "quotes"])
  })

  it("a producer sees Design and Buying requests, not Quotes or Ship for sellers", () => {
    expect(visibleOrdersTabs(producer)).toEqual(["all", "design", "inventory", "buying-requests"])
  })

  it("a maker sees Design, Quotes and Buying requests", () => {
    expect(visibleOrdersTabs(maker)).toEqual([
      "all",
      "design",
      "inventory",
      "quotes",
      "buying-requests",
    ])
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
    expect(visibleOrdersTabs(producer, { showAll: true })).toHaveLength(6)
    expect(visibleOrdersTabs(producer, { current: "quotes" })).toContain("quotes")
    expect(visibleCreateChoices(producer, { showAll: true })).toHaveLength(4)
  })

  it("unknown signals (still loading) hide nothing", () => {
    expect(visibleOrdersTabs(null)).toHaveLength(6)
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
