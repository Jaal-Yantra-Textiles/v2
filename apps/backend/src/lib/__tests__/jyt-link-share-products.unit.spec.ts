import { lowestPrices, needsPush, shareableProduct, storefrontUrl, syncSharedProducts } from "../jyt-link-share-products"

jest.mock("../jyt-link", () => ({ isLinkConfigured: () => true, linkRequest: jest.fn() }))

describe("pure parts", () => {
  it("lowest price per currency", () => {
    expect(
      lowestPrices([
        { prices: [{ currency_code: "AUD", amount: 120 }, { currency_code: "inr", amount: 5000 }] },
        { prices: [{ currency_code: "aud", amount: 99 }] },
      ])
    ).toEqual([{ currency_code: "aud", amount: 99 }, { currency_code: "inr", amount: 5000 }])
  })
  it("a product the seller kept out, or a draft, is not shared", () => {
    const p = { id: "prod_1", handle: "robe", title: "Robe", status: "published", images: [{ url: "https://i/a.jpg" }], variants: [] }
    expect(shareableProduct(p, "https://sila.you/")?.url).toBe("https://sila.you/products/robe")
    expect(shareableProduct({ ...p, metadata: { jyt_share: false } }, "https://sila.you")).toBeNull()
    expect(shareableProduct({ ...p, status: "draft" }, "https://sila.you")).toBeNull()
  })
  it("pushes when changed or after 12 hours", () => {
    const now = new Date("2026-12-27T12:00:00Z")
    expect(needsPush(null, "h", now)).toBe(true)
    expect(needsPush({ pushed_at: "2026-12-27T06:00:00Z", hash: "h" }, "h", now)).toBe(false)
    expect(needsPush({ pushed_at: "2026-12-27T06:00:00Z", hash: "h" }, "other", now)).toBe(true)
    expect(needsPush({ pushed_at: "2026-12-26T23:00:00Z", hash: "h" }, "h", now)).toBe(true)
  })
  it("the shop address must be https", () => {
    expect(storefrontUrl({ JYT_LINK_STOREFRONT_URL: "https://sila.you" } as any)).toBe("https://sila.you")
    expect(storefrontUrl({ JYT_LINK_STOREFRONT_URL: "http://sila.you" } as any)).toBeNull()
  })
})

describe("syncSharedProducts", () => {
  const env = process.env.JYT_LINK_STOREFRONT_URL
  beforeEach(() => {
    process.env.JYT_LINK_STOREFRONT_URL = "https://sila.you"
  })
  afterAll(() => {
    process.env.JYT_LINK_STOREFRONT_URL = env
  })

  function store(settings: any) {
    const updates: any[] = []
    const row = { id: "jnet_1", share_products: false, report_sales: true, ...settings }
    const network = {
      listJytNetworkSettings: async () => [row],
      updateJytNetworkSettings: async (data: any) => updates.push(data),
    }
    const storeModule = { listStores: async () => [{ id: "store_1", default_sales_channel_id: "sc_1" }] }
    const query = {
      graph: async ({ entity }: any) =>
        entity === "partners"
          ? { data: [] }
          : entity === "product_sales_channel"
          ? { data: [{ product_id: "prod_1" }] }
          : { data: [{ id: "prod_1", handle: "robe", title: "Robe", status: "published", variants: [] }] },
    }
    const container: any = {
      resolve: (k: string) => (k === "query" ? query : k === "jyt_network" ? network : storeModule),
    }
    return { container, updates }
  }

  it("shares nothing until the seller switches it on", async () => {
    const request = jest.fn()
    const { container } = store({})
    expect(await syncSharedProducts(container, request as any)).toMatchObject({ reason: "sharing off" })
    expect(request).not.toHaveBeenCalled()
  })

  it("pushes the products when on, and records the push", async () => {
    const request = jest.fn(async () => ({ shared: 1, skipped: 0 }))
    const { container, updates } = store({ share_products: true })
    const r = await syncSharedProducts(container, request as any)
    expect(r.action).toBe("pushed")
    expect((request.mock.calls[0] as any)[0]).toBe("/link/listings")
    expect((request.mock.calls[0] as any)[1].body.products[0].url).toBe("https://sila.you/products/robe")
    expect(updates[0]).toMatchObject({ id: "jnet_1", shared_count: 1 })
    expect(updates[0].shared_at).toBeInstanceOf(Date)
  })

  it("tells JYT to remove them once the seller switches it off", async () => {
    const request = jest.fn(async () => ({ removed: 1 }))
    const { container, updates } = store({ share_products: false, shared_at: new Date(), shared_hash: "h" })
    expect((await syncSharedProducts(container, request as any)).action).toBe("withdrawn")
    expect((request.mock.calls[0] as any)[0]).toBe("/link/listings/withdraw")
    expect(updates[0]).toMatchObject({ shared_at: null })
  })
})
