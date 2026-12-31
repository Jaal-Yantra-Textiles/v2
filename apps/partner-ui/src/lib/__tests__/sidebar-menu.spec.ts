import { describe, expect, it } from "vitest"

import { buildCoreRoutes, type WorkspaceType } from "../../components/layout/main-layout/main-layout"
import { DESIGNER_COMMERCE_ROUTE_IDS, getSidebarPreset } from "../../hooks/api/layout-preferences"
import { contextualSidebarPreset, mergePresets } from "../sidebar-fit"
import {
  CUSTOMERS_GROUP_ID,
  MEDIA_GROUP_ID,
  STOCK_GROUP_ID,
  activeMenuPath,
  carryOverSidebar,
  customizeChildren,
  menuId,
  visibleMenu,
} from "../sidebar-menu"

const t = ((key: string) => key.replace("app.nav.main.", "")) as any

type Saved = Record<string, { hidden?: boolean; order?: number }>

const menu = (
  persona: WorkspaceType | undefined,
  signals: { sellsDirect: boolean; dropshipListed: boolean },
  saved: Saved = {}
) =>
  visibleMenu(
    buildCoreRoutes(persona, t),
    carryOverSidebar(saved),
    mergePresets(contextualSidebarPreset(signals), getSidebarPreset(persona))
  )

const ALL = { sellsDirect: true, dropshipListed: true }
const STORE = { sellsDirect: true, dropshipListed: false }
const NO_STORE = { sellsDirect: false, dropshipListed: false }
const DROPSHIP = { sellsDirect: false, dropshipListed: true }

/** "Label → address [items]" per row: what the partner reads. */
const read = (rows: ReturnType<typeof menu>) =>
  rows.map((r) => (r.items?.length ? `${r.label} [${r.items.map((i) => i.label).join(", ")}]` : r.label))

const PERSONAS = ["designer", "seller", "manufacturer", "individual", undefined] as const

describe("the menu each partner gets", () => {
  it("a seller with a store", () => {
    expect(read(menu("seller", ALL))).toEqual([
      "home",
      "assistant",
      "media [allMedia, sharedFolders]",
      "products [categories, collections, productTypes, madeByYou]",
      "stockAndBuying [stock, buyHandwoven, findDropshipMakers]",
      "orders [quotesAndRequests]",
      "customers [coupons, campaigns.domain, storeCredit]",
      "webStore [content, theme, analytics]",
    ])
  })

  it("a maker with no JYT store sees plain Stock, not a group of one", () => {
    const rows = menu("manufacturer", NO_STORE)
    expect(read(rows)).toEqual([
      "home",
      "assistant",
      "orders [quotesAndRequests]",
      "tasks",
      "media [allMedia, sharedFolders]",
      "products",
      "stock",
    ])
    expect(rows.at(-1)).toMatchObject({ to: "/products/inventory", items: undefined })
  })

  it("a drop-ship maker keeps Made by you under Products", () => {
    expect(read(menu("manufacturer", DROPSHIP))).toContain("products [madeByYou]")
  })

  it("a designer opens without the commerce rows, and gets all of them back at once", () => {
    expect(read(menu("designer", STORE))).toEqual([
      "home",
      "assistant",
      "orders [quotesAndRequests]",
      "tasks",
      "media [allMedia, sharedFolders]",
    ])
    const shown = Object.fromEntries(DESIGNER_COMMERCE_ROUTE_IDS.map((id) => [id, { hidden: false }]))
    expect(read(menu("designer", STORE, shown)).slice(5)).toEqual([
      "products [categories, collections, productTypes]",
      "stockAndBuying [stock, buyHandwoven, findDropshipMakers]",
      "customers [coupons, campaigns.domain, storeCredit]",
      "webStore [content, theme, analytics]",
    ])
  })

  it("an individual has Media with both items", () => {
    expect(read(menu("individual", NO_STORE))).toEqual([
      "home",
      "assistant",
      "tasks",
      "media [allMedia, sharedFolders]",
    ])
  })

  it.each(PERSONAS)("every widget id is used once and nothing is lost from the old menu (%s)", (persona) => {
    const routes = buildCoreRoutes(persona, t)
    const ids = routes.flatMap((r) => [
      menuId(r),
      ...(customizeChildren(r) ?? []).map((c) => c.id).filter((id) => id !== menuId(r)),
    ])
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain("/shared-folders")
    if (persona !== "individual") {
      for (const id of [
        "/products/inventory",
        "/orders/purchases",
        "/products/dropship-makers",
        "/products/made-by-you",
        "/customers",
        "/promotions",
        "/campaigns",
        "/store-credits",
      ]) {
        expect(ids).toContain(id)
      }
    }
  })
})

describe("choices saved before the menu was regrouped", () => {
  // Customize wrote every top-level row, in the order shown.
  const oldSave = (hidden: string[], order: string[]): Saved =>
    Object.fromEntries(order.map((id, i) => [id, { order: i, hidden: hidden.includes(id) }]))
  const SELLER_ROWS = [
    "/", "/assistant", "/shared-folders", "/products", "/orders",
    "/customers", "/promotions", "/store-credits", "/content",
  ]

  it.each([
    ["/shared-folders", "sharedFolders"],
    ["/promotions", "coupons"],
    ["/store-credits", "storeCredit"],
  ])("a hidden %s stays hidden in its new place", (id, label) => {
    const text = read(menu("seller", STORE, oldSave([id], SELLER_ROWS))).join(" ")
    expect(text).not.toContain(label)
  })

  it("someone who hid Coupons does not get Campaigns instead; their own choice wins", () => {
    const hid = { "/promotions": { hidden: true } }
    expect(read(menu("seller", STORE, hid)).join(" ")).not.toContain("campaigns")
    expect(read(menu("seller", STORE, { ...hid, "/campaigns": { hidden: false } })).join(" ")).toContain("campaigns")
  })

  it("hidden stock and buying items stay hidden", () => {
    const saved = { "/orders/purchases": { hidden: true }, "/products/dropship-makers": { hidden: true } }
    const rows = read(menu("seller", STORE, saved))
    expect(rows).toContain("stock")
    expect(rows.join(" ")).not.toContain("buyHandwoven")
  })

  it("hiding Shared folders does not hide the new library", () => {
    expect(read(menu("individual", NO_STORE, { "/shared-folders": { hidden: true, order: 3 } }))).toContain("allMedia")
  })

  it("hiding Products hid the stock items too, so the new group stays hidden", () => {
    const text = read(menu("seller", STORE, oldSave(["/products"], SELLER_ROWS))).join(" ")
    expect(text).not.toContain("stock")
    expect(text).not.toContain("products")
  })

  it("hiding Customers leaves Coupons and Store credit reachable", () => {
    const rows = menu("seller", STORE, oldSave(["/customers"], SELLER_ROWS))
    const group = rows.find((r) => menuId(r) === CUSTOMERS_GROUP_ID)
    expect(group).toMatchObject({ to: "/promotions" })
    expect(group?.items?.map((i) => i.to)).toEqual(["/promotions", "/campaigns", "/store-credits"])
  })

  it("keeps the saved order, new groups beside the row they came from", () => {
    const order = [
      "/content", "/customers", "/products", "/shared-folders", "/orders",
      "/", "/assistant", "/promotions", "/store-credits",
    ]
    expect(menu("seller", STORE, oldSave([], order)).map(menuId)).toEqual([
      "/content", CUSTOMERS_GROUP_ID, "/products", STOCK_GROUP_ID, MEDIA_GROUP_ID, "/orders", "/", "/assistant",
    ])
  })

  it("a designer who had shown the commerce tools still sees them, coupons included", () => {
    const saved = { "/products": { hidden: false }, "/customers": { hidden: false }, "/content": { hidden: false } }
    const rows = read(menu("designer", STORE, saved))
    expect(rows).toContain("stockAndBuying [stock, buyHandwoven, findDropshipMakers]")
    expect(rows).toContain("customers [coupons, campaigns.domain, storeCredit]")
  })

  it("a choice made on the new menu wins over anything carried over", () => {
    const saved = {
      ...oldSave(["/products"], SELLER_ROWS),
      [STOCK_GROUP_ID]: { hidden: false, order: 0 },
    }
    expect(read(menu("seller", STORE, saved)).join(" ")).toContain("stockAndBuying")
    expect(carryOverSidebar(saved)[STOCK_GROUP_ID]).toEqual({ hidden: false, order: 0 })
  })

  it("does not change what was saved, and nothing saved stays nothing", () => {
    const saved = oldSave(["/products"], SELLER_ROWS)
    const copy = JSON.parse(JSON.stringify(saved))
    carryOverSidebar(saved)
    expect(saved).toEqual(copy)
    expect(carryOverSidebar({})).toEqual({})
  })
})

describe("groups", () => {
  it("a grouping row with every item hidden is not drawn", () => {
    const saved = { "/media": { hidden: true }, "/shared-folders": { hidden: true } }
    expect(menu("seller", STORE, saved).map(menuId)).not.toContain(MEDIA_GROUP_ID)
  })

  it("hiding the group hides everything in it", () => {
    const text = read(menu("seller", STORE, { [MEDIA_GROUP_ID]: { hidden: true } })).join(" ")
    expect(text).not.toContain("edia")
    expect(text).not.toContain("sharedFolders")
  })

  it("a header never opens a hidden page", () => {
    const rows = menu("seller", STORE, { "/products/inventory": { hidden: true } })
    expect(rows.find((r) => menuId(r) === STOCK_GROUP_ID)?.to).toBe("/orders/purchases")
  })

  it("Customize can hide the customer list apart from the group", () => {
    const customers = buildCoreRoutes("seller", t).find((r) => menuId(r) === CUSTOMERS_GROUP_ID)!
    expect(customizeChildren(customers)).toEqual([
      { id: "/customers", label: "allCustomers" },
      { id: "/promotions", label: "coupons" },
      { id: "/campaigns", label: "campaigns.domain" },
      { id: "/store-credits", label: "storeCredit" },
    ])
  })
})

describe("which menu entry the page belongs to", () => {
  const routes = buildCoreRoutes("seller", t)
  it.each([
    ["/", "/"],
    ["/products", "/products"],
    ["/products/prod_1", "/products"],
    ["/products/inventory", "/products/inventory"],
    ["/products/inventory/iitem_1", "/products/inventory"],
    ["/products/inventory-report", "/products"],
    ["/products/dropship-makers", "/products/dropship-makers"],
    ["/products/made-by-you/x", "/products/made-by-you"],
    ["/orders/purchases", "/orders/purchases"],
    ["/orders/purchases/po_1", "/orders/purchases"],
    ["/orders/order_1", "/orders"],
    ["/orders/quotes/new", "/orders/quotes"],
    ["/media/abc", "/media"],
    ["/media", "/media"],
    ["/shared-folders/f1", "/shared-folders"],
    ["/promotions/create", "/promotions"],
    ["/store-credits", "/store-credits"],
    ["/customers/c1", "/customers"],
    ["/webstore/theme", "/webstore/theme"],
    ["/settings", null],
  ])("%s → %s", (page, entry) => {
    expect(activeMenuPath(routes, page)).toBe(entry)
  })
})
