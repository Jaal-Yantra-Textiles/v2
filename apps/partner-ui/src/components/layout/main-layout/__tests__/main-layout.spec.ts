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

// #2948 — Orders is one list; its only sub-item is Quotes & requests.
describe("buildCoreRoutes — Orders › Quotes & requests (#2948)", () => {
  it.each(["designer", "seller", "manufacturer", undefined] as const)(
    "Orders has exactly one sub-item, Quotes & requests, for %s",
    (workspaceType) => {
      const orders = ordersEntry(workspaceType)
      expect(orders).toBeDefined()
      expect(orders?.items?.map((i) => [i.label, i.to])).toEqual([
        ["app.nav.main.quotesAndRequests", "/orders/quotes"],
      ])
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

describe("buildCoreRoutes — menu clean-up (#2944)", () => {
  const allPaths = (workspaceType: WorkspaceType | undefined) =>
    buildCoreRoutes(workspaceType, t).flatMap((r) => [
      r.to,
      ...(r.items ?? []).map((i) => i.to),
    ])

  it.each(["designer", "seller", "manufacturer", "individual", undefined] as const)(
    "keeps Payment submissions and What can you make? out of the main menu for %s",
    (workspaceType) => {
      const paths = allPaths(workspaceType)
      expect(paths).not.toContain("/payment-submissions")
      expect(paths).not.toContain("/inquiries")
    }
  )

  it.each(["designer", "manufacturer", "individual", undefined] as const)(
    "gives Tasks its own top-level item for %s, not a Designs sub-item",
    (workspaceType) => {
      const routes = buildCoreRoutes(workspaceType, t)
      expect(routes.map((r) => r.to)).toContain("/tasks")
      const designs = routes.find((r) => r.to === "/designs")
      expect(designs?.items?.map((i) => i.to) ?? []).not.toContain("/tasks")
    }
  )
})

describe("buildCoreRoutes — Designs live inside Orders (#2943)", () => {
  it.each(["designer", "seller", "manufacturer", "individual", undefined] as const)(
    "has no Designs menu entry for %s",
    (workspaceType) => {
      expect(buildCoreRoutes(workspaceType, t).map((r) => r.to)).not.toContain("/designs")
    }
  )
})
