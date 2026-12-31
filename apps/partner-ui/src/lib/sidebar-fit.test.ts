import { describe, expect, it } from "vitest"

import {
  contextualSidebarPreset,
  mergePresets,
  sidebarSignals,
} from "./sidebar-fit"
import { getSidebarPreset } from "../hooks/api/layout-preferences"

const hiddenIds = (preset: Record<string, { hidden?: boolean }>) =>
  Object.entries(preset)
    .filter(([, w]) => w.hidden)
    .map(([id]) => id)
    .sort()

describe("contextual sidebar preset (#2808)", () => {
  it("Loomcraft / Basil (drop-ship maker, no JYT store) hide the store and buying menus", () => {
    // Both partners' real fields on prod, 2026-12-08.
    const signals = sidebarSignals({
      vercel_linked: false,
      storefront_domain: null,
      dropship_listed: true,
    })
    expect(hiddenIds(contextualSidebarPreset(signals))).toEqual(
      [
        "/campaigns",
        "/categories",
        "/collections",
        "/content",
        "/customers",
        "/orders/purchases",
        "/product-types",
        "/promotions",
        "/store-credits",
        "/products/dropship-makers",
      ].sort()
    )
  })

  it("a partner with its own store, not drop-ship listed, hides only the drop-ship menus", () => {
    const signals = sidebarSignals({
      vercel_linked: true,
      storefront_domain: "x.cicilabel.com",
      dropship_listed: false,
    })
    expect(hiddenIds(contextualSidebarPreset(signals))).toEqual(
      ["/orders/ship-for-sellers", "/products/made-by-you"].sort()
    )
  })

  it("a store that is also drop-ship listed hides nothing", () => {
    const signals = sidebarSignals({
      vercel_linked: true,
      storefront_domain: "x.cicilabel.com",
      dropship_listed: true,
    })
    expect(contextualSidebarPreset(signals)).toEqual({})
  })

  it("a domain without Vercel linking is not a live store (same as the backend)", () => {
    expect(sidebarSignals({ vercel_linked: false, storefront_domain: "x.com" }).sellsDirect).toBe(false)
    expect(sidebarSignals(null)).toEqual({ sellsDirect: false, dropshipListed: false })
  })

  it("the persona preset wins over the fit for the same id", () => {
    const merged = mergePresets(
      { "/products": { hidden: true }, "/customers": { hidden: true } },
      { "/products": { hidden: false, order: 3 } }
    )
    expect(merged["/products"]).toEqual({ hidden: false, order: 3 })
    expect(merged["/customers"]).toEqual({ hidden: true })
  })

  it("designer keeps its own order on top of the fit", () => {
    const merged = mergePresets(
      contextualSidebarPreset({ sellsDirect: false, dropshipListed: false }),
      getSidebarPreset("designer")
    )
    expect(merged["/designs"]).toEqual({ order: 0 })
    expect(merged["/content"]?.hidden).toBe(true)
  })
})
