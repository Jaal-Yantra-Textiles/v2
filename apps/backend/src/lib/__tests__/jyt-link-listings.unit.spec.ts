import {
  cleanSharedProduct,
  isListingLive,
  listListings,
  registeredStoreHosts,
  replaceListings,
  withdrawListings,
} from "../jyt-link-listings"

const INSTANCE = JSON.stringify([
  {
    partner_id: "partner_sila",
    audience: "sila",
    api_url: "https://sila-api.jaalyantra.com",
    storefront_hosts: ["sila.you", "https://www.sila.you/"],
  },
  { partner_id: "partner_nohost", audience: "nohost", api_url: "https://x.example" },
])

function container(seed: any[] = []) {
  let rows = [...seed]
  let n = 0
  const svc = {
    listLinkListings: jest.fn(async (f: any) => rows.filter((r) => r.partner_id === f.partner_id)),
    createLinkListings: jest.fn(async (input: any[]) => {
      for (const r of input) rows.push({ id: `llst_${++n}`, ...r })
    }),
    updateLinkListings: jest.fn(async (input: any[]) => {
      for (const u of input) rows = rows.map((r) => (r.id === u.id ? { ...r, ...u } : r))
    }),
    deleteLinkListings: jest.fn(async (ids: string[]) => {
      rows = rows.filter((r) => !ids.includes(r.id))
    }),
  }
  return { c: { resolve: () => svc } as any, svc, rows: () => rows }
}

const product = (over: any = {}) => ({
  product_ref: "prod_1",
  handle: "robe",
  title: "Handwoven Robe",
  url: "https://sila.you/products/robe",
  thumbnail: "https://cdn.example/robe.jpg",
  images: ["https://cdn.example/a.jpg", "http://plain.example/b.jpg"],
  prices: [{ currency_code: "AUD", amount: 120 }, { currency_code: "xx", amount: 1 }],
  ...over,
})

describe("registeredStoreHosts", () => {
  it("reads bare hosts from the registry entry", () => {
    expect(registeredStoreHosts({ storefront_hosts: ["sila.you", "https://www.sila.you/", "a.b:8080"] })).toEqual([
      "sila.you",
      "www.sila.you",
      "a.b",
    ])
    expect(registeredStoreHosts(null)).toEqual([])
  })
})

describe("cleanSharedProduct", () => {
  const hosts = ["sila.you", "www.sila.you"]
  it("keeps a good product, https images only, valid prices only", () => {
    const c = cleanSharedProduct(product(), hosts)!
    expect(c.images).toEqual(["https://cdn.example/a.jpg"])
    expect(c.prices).toEqual([{ currency_code: "aud", amount: 120 }])
  })
  it("refuses a link to any site but the seller's own store", () => {
    expect(cleanSharedProduct(product({ url: "https://evil.example/products/robe" }), hosts)).toBeNull()
    expect(cleanSharedProduct(product({ url: "https://sila.you.evil.example/x" }), hosts)).toBeNull()
  })
  it("refuses a plain-http link and a product with no title", () => {
    expect(cleanSharedProduct(product({ url: "http://sila.you/products/robe" }), hosts)).toBeNull()
    expect(cleanSharedProduct(product({ title: "  " }), hosts)).toBeNull()
  })
})

describe("replaceListings / withdrawListings", () => {
  const before = process.env.JYT_DEDICATED_INSTANCES
  beforeEach(() => {
    process.env.JYT_DEDICATED_INSTANCES = INSTANCE
  })
  afterAll(() => {
    process.env.JYT_DEDICATED_INSTANCES = before
  })

  it("creates, updates and removes to match the store's set", async () => {
    const { c, rows } = container([
      { id: "llst_a", partner_id: "partner_sila", product_ref: "prod_1", title: "Old" },
      { id: "llst_b", partner_id: "partner_sila", product_ref: "prod_gone", title: "Gone" },
      { id: "llst_c", partner_id: "partner_other", product_ref: "prod_gone", title: "Not mine" },
    ])
    const r = await replaceListings(c, "partner_sila", {
      products: [product(), product({ product_ref: "prod_2", handle: "scarf", url: "https://www.sila.you/products/scarf" }), product({ product_ref: "prod_bad", url: "https://evil.example/x" })],
    })
    expect(r).toEqual({ shared: 2, created: 1, updated: 1, removed: 1, skipped: 1 })
    expect(rows().find((x) => x.id === "llst_a")?.title).toBe("Handwoven Robe")
    expect(rows().some((x) => x.id === "llst_b")).toBe(false)
    // Another seller's listing is never touched.
    expect(rows().some((x) => x.id === "llst_c")).toBe(true)
  })

  it("refuses a seller with no registered store address", async () => {
    const { c, svc } = container()
    await expect(replaceListings(c, "partner_nohost", { products: [product()] })).rejects.toThrow(/no store address/)
    expect(svc.createLinkListings).not.toHaveBeenCalled()
  })

  it("refuses more than 500 products", async () => {
    const { c } = container()
    await expect(replaceListings(c, "partner_sila", { products: new Array(501).fill(product()) })).rejects.toThrow(/at most 500/)
  })

  it("withdraw removes only the caller's listings", async () => {
    const { c, rows } = container([
      { id: "llst_a", partner_id: "partner_sila", product_ref: "p1" },
      { id: "llst_c", partner_id: "partner_other", product_ref: "p1" },
    ])
    expect(await withdrawListings(c, "partner_sila")).toEqual({ removed: 1 })
    expect(rows().map((r) => r.id)).toEqual(["llst_c"])
  })
})

describe("isListingLive / listListings", () => {
  const now = new Date("2026-12-27T12:00:00Z")
  it("hides a store that has been quiet for more than 3 days", () => {
    expect(isListingLive({ synced_at: "2026-12-25T12:00:00Z" }, now)).toBe(true)
    expect(isListingLive({ synced_at: "2026-12-24T11:00:00Z" }, now)).toBe(false)
    expect(isListingLive({ synced_at: null }, now)).toBe(false)
  })
  it("liveOnly leaves stale listings out", async () => {
    const { c } = container([
      { id: "1", partner_id: "p", title: "fresh", synced_at: "2026-12-27T00:00:00Z" },
      { id: "2", partner_id: "p", title: "stale", synced_at: "2026-12-01T00:00:00Z" },
    ])
    const all = await listListings(c, "p", { now })
    const live = await listListings(c, "p", { liveOnly: true, now })
    expect(all.count).toBe(2)
    expect(all.live).toBe(1)
    expect(live.listings.map((l) => l.title)).toEqual(["fresh"])
  })
})
