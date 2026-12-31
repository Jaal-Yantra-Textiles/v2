import { FetchError } from "@medusajs/js-sdk"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { isMissingRoute, NEEDS_UPDATE_MESSAGE, pageNeedsUpdate } from "../needs-update"

const e404 = (message: string) => new FetchError(message, "Not Found", 404)

describe("telling a route the server lacks from a record it lacks (#343)", () => {
  it("a page name taken as a partner id, on an old server and a new one", () => {
    expect(isMissingRoute("/partners/email-templates", e404("Partner not found"))).toBe(true)
    expect(isMissingRoute("/partners/email-templates?limit=5", e404("Partner not found"))).toBe(true)
    expect(isMissingRoute("/partners/new-page", e404('This server has no partner page "new-page".'))).toBe(true)
  })
  it("a deeper path answers with the web server's bare 404", () => {
    expect(isMissingRoute("/partners/email-templates/order-placed", e404("Not Found"))).toBe(true)
    expect(isMissingRoute("/partners/providers/sp_1/default", e404(""))).toBe(true)
  })
  it("a missing record, and any other failure, is left alone", () => {
    expect(isMissingRoute("/partners/products/prod_1", e404("Product with id: prod_1 was not found"))).toBe(false)
    expect(isMissingRoute("/partners/stores/store_1/regions", e404("Partner not found"))).toBe(false)
    expect(isMissingRoute("/partners/providers", new FetchError("Partner not found", "x", 400))).toBe(false)
    expect(isMissingRoute("/partners/providers", new TypeError("Failed to fetch"))).toBe(false)
    expect(isMissingRoute("/partners/providers", undefined)).toBe(false)
  })
})

describe("the portal's one way to call a server", () => {
  const fetchMock = vi.fn()
  const store = new Map<string, string>()
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, statusText: status === 404 ? "Not Found" : "OK", headers: { "content-type": "application/json" } })
  /** What the shop's server and JYT each answer. */
  const answer = (shop: () => Response, jyt: () => Response = () => json(500, { message: "not JYT's" })) =>
    fetchMock.mockImplementation(async (url: any) => (String(url).startsWith("https://shop.example") ? shop() : jyt()))
  let sdk: any
  let page = "/settings/emails"

  beforeEach(async () => {
    const localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    }
    vi.stubGlobal("window", { localStorage, location: { get pathname() { return page } } })
    vi.stubGlobal("localStorage", localStorage)
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("__BACKEND_URL__", "https://jyt.example")
    vi.stubGlobal("__AUTH_TYPE__", "jwt")
    vi.stubGlobal("__JWT_TOKEN_STORAGE_KEY__", "t")
    fetchMock.mockReset()
    sdk = (await import("../client")).sdk
    ;(await import("../instance")).__setInstanceState({ status: "connected", api_url: "https://shop.example" })
  })
  afterEach(() => vi.unstubAllGlobals())
  const call = (path: string, init: any = { method: "GET" }) =>
    sdk.client.fetch(path, init).then((v: any) => v, (e: any) => e)

  it("says the server needs an update, on that page only, until the route answers", async () => {
    page = "/settings/emails"
    answer(() => json(404, { type: "not_found", message: "Partner not found" }))
    const e = await call("/partners/email-templates")
    expect(e).toMatchObject({ status: 404, message: NEEDS_UPDATE_MESSAGE })
    expect(pageNeedsUpdate("/settings/emails")).toBe(true)
    expect(pageNeedsUpdate("/settings/providers")).toBe(false)

    answer(() => json(200, { email_templates: [] }))
    expect(await call("/partners/email-templates")).toEqual({ email_templates: [] })
    expect(pageNeedsUpdate("/settings/emails")).toBe(false)
  })

  it("a slow answer is pinned on the page that asked, not the one open now", async () => {
    page = "/settings/providers"
    let release = () => {}
    const wait = new Promise<void>((r) => (release = r))
    fetchMock.mockImplementation(async () => (await wait, new Response("<pre>Cannot GET</pre>", { status: 404, statusText: "Not Found" })))
    const asked = call("/partners/providers/sp_1/test", { method: "POST" })
    page = "/orders"
    release()
    expect((await asked).message).toBe(NEEDS_UPDATE_MESSAGE)
    expect([pageNeedsUpdate("/settings/providers"), pageNeedsUpdate("/orders")]).toEqual([true, false])
  })

  it("a missing product stays a missing product", async () => {
    page = "/products/prod_1"
    answer(() => json(404, { message: "Product with id: prod_1 was not found" }))
    expect((await call("/partners/products/prod_1")).message).toBe("Product with id: prod_1 was not found")
    expect(pageNeedsUpdate("/products/prod_1")).toBe(false)
  })

  it("an order the shop's server does not know is still asked of JYT", async () => {
    page = "/orders/order_1"
    answer(() => json(404, {}), () => json(200, { order: { id: "order_1" } }))
    expect(await call("/partners/orders/order_1")).toEqual({ order: { id: "order_1" } })
    expect(pageNeedsUpdate("/orders/order_1")).toBe(false)
  })

  it("JYT's own 404 is never blamed on the shop's server", async () => {
    page = "/designs"
    answer(() => json(500, {}), () => json(404, { message: "Partner not found" }))
    expect((await call("/partners/designs")).message).toBe("Partner not found")
    expect(pageNeedsUpdate("/designs")).toBe(false)
  })
})
