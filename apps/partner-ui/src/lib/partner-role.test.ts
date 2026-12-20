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
  it("everyone sees All and Inventory", () => {
    expect(visibleOrdersTabs(none)).toEqual(["all", "inventory"])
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
    expect(ordersTabFits("ship-for-sellers", dropship)).toBe(true)
    expect(ordersTabFits("ship-for-sellers", { ...maker, sells_direct: true })).toBe(false)
  })

  it("Quotes for an own store too", () => {
    expect(ordersTabFits("quotes", store)).toBe(true)
  })

  it("Create order choices follow the table", () => {
    expect(visibleCreateChoices(producer)).toEqual(["inventory"])
    expect(visibleCreateChoices(maker)).toEqual(["quote"])
    expect(visibleCreateChoices(store)).toEqual(["inventory", "quote", "draft"])
    expect(visibleCreateChoices(none)).toEqual([])
    expect(createChoiceFits("draft", { ...producer, maker: true })).toBe(false)
  })

  it("Show all reveals everything; the current tab always stays", () => {
    expect(visibleOrdersTabs(none, { showAll: true })).toHaveLength(6)
    expect(visibleOrdersTabs(none, { current: "quotes" })).toContain("quotes")
    expect(visibleCreateChoices(none, { showAll: true })).toHaveLength(3)
  })

  it("unknown signals (still loading) hide nothing", () => {
    expect(visibleOrdersTabs(null)).toHaveLength(6)
    expect(visibleCreateChoices(undefined)).toHaveLength(3)
    expect(hasHiddenOrdersTabs(null)).toBe(false)
  })

  it("says when Show all would reveal something", () => {
    expect(hasHiddenOrdersTabs(none)).toBe(true)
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
