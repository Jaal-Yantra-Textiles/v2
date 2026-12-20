import { describe, expect, it } from "vitest"

import { buildCoreRoutes, type WorkspaceType } from "../main-layout"
import {
  DESIGNER_COMMERCE_ROUTE_IDS,
  getSidebarPreset,
} from "../../../../hooks/api/layout-preferences"

// The route builder only reads `t` for labels; the assertions below key off the
// `to` paths, so a pass-through mock is enough.
const t = ((key: string, fallback?: string) => fallback ?? key) as any

const ordersEntry = (workspaceType: WorkspaceType | undefined) =>
  buildCoreRoutes(workspaceType, t).find((r) => r.to === "/orders")

// #2943 — the order kinds are tabs on the Orders page, not a sub-menu. Quotes
// and Buying requests are reached through those tabs
// (components/orders-area/orders-area-layout.tsx).
describe("buildCoreRoutes — Orders is one entry (#2943)", () => {
  it.each(["designer", "seller", "manufacturer", undefined] as const)(
    "Orders has no sub-menu for %s",
    (workspaceType) => {
      const orders = ordersEntry(workspaceType)
      expect(orders).toBeDefined()
      expect(orders?.items ?? []).toEqual([])
    }
  )

  it("individuals have no Orders entry", () => {
    expect(ordersEntry("individual")).toBeUndefined()
  })

  it("keeps the Orders entry visible for designers so Quotes stays reachable", () => {
    expect(DESIGNER_COMMERCE_ROUTE_IDS).not.toContain("/orders")
    expect(getSidebarPreset("designer")["/orders"]?.hidden).not.toBe(true)
  })
})
