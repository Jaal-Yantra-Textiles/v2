import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ProductStatus } from "@medusajs/framework/utils"

jest.setTimeout(240 * 1000)

/**
 * `GET /partners/products` and `GET /partners/products/:id`, and the partner
 * MCP tools that wrap them (`list_products`, `get_product`), CALLED.
 *
 * ## Why this file exists
 *
 * The two tools shipped pointing at routes that were never there. A partner's
 * assistant searched their own catalogue and was told **404 "Partner not
 * found"**: `GET /partners/products` had no handler, so the request landed on
 * `GET /partners/:id` with id = "products". Every partner, every call.
 *
 * `tools/list` showed both tools the whole time. So the last block here does a
 * real `tools/call` through the dispatcher, and the rest pins the one thing a
 * new catalogue route must never get wrong: whose products it returns.
 */

const TEST_PARTNER_PASSWORD = "supersecret"

/** Streamable HTTP wants both content types; the transport answers JSON. */
const MCP_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
}

const rpc = (method: string, params: Record<string, unknown>, id = 1) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
})

type Seeded = {
  headers: Record<string, string>
  partnerId: string
  storeId: string
  products: Array<{ id: string; title: string }>
}

async function seedPartner(
  api: any,
  adminHeaders: Record<string, any>,
  tag: string,
  titles: string[]
): Promise<Seeded> {
  const unique = `${tag}${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const email = `partner-cat-${unique}@medusa-test.com`

  await api.post("/auth/partner/emailpass/register", {
    email,
    password: TEST_PARTNER_PASSWORD,
  })
  const login1 = await api.post("/auth/partner/emailpass", {
    email,
    password: TEST_PARTNER_PASSWORD,
  })
  let headers: Record<string, string> = {
    Authorization: `Bearer ${login1.data.token}`,
  }

  const partnerRes = await api.post(
    "/partners",
    {
      name: `Catalog ${unique}`,
      handle: `catalog-${unique}`,
      admin: { email, first_name: "Admin", last_name: "Cat" },
    },
    { headers }
  )
  const partnerId = partnerRes.data.partner.id

  const login2 = await api.post("/auth/partner/emailpass", {
    email,
    password: TEST_PARTNER_PASSWORD,
  })
  headers = { Authorization: `Bearer ${login2.data.token}` }

  const currenciesRes = await api.get("/admin/currencies", adminHeaders)
  const currencies = currenciesRes.data.currencies || []
  const usd = currencies.find((c: any) => c.code?.toLowerCase() === "usd")
  const currencyCode = String((usd || currencies[0]).code).toLowerCase()

  const storeRes = await api.post(
    "/partners/stores",
    {
      store: {
        name: `CatStore ${unique}`,
        supported_currencies: [{ currency_code: currencyCode, is_default: true }],
      },
      sales_channel: { name: `CatChannel ${unique}`, description: "Default" },
      region: { name: "Default Region", currency_code: currencyCode, countries: ["us"] },
      location: {
        name: "Warehouse",
        address: { address_1: "1 Main St", city: "NY", postal_code: "10001", country_code: "US" },
      },
    },
    { headers }
  )
  const storeId = storeRes.data.store.id

  const products: Seeded["products"] = []
  for (const [i, title] of titles.entries()) {
    const res = await api.post(
      "/partners/products",
      {
        store_id: storeId,
        product: {
          title,
          handle: `cat-${unique}-${i}`.toLowerCase(),
          status: ProductStatus.PUBLISHED,
          options: [{ title: "Size", values: ["S"] }],
          variants: [
            {
              title: "Small",
              sku: `CAT-${unique}-${i}`,
              options: { Size: "S" },
              prices: [{ amount: 1000 + i, currency_code: currencyCode }],
            },
          ],
        },
      },
      { headers }
    )
    products.push({ id: res.data.product.id, title })
  }

  return { headers, partnerId, storeId, products }
}

setupSharedTestSuite(() => {
  describe("GET /partners/products — the partner's own catalogue", () => {
    let mine: Seeded
    let theirs: Seeded

    beforeAll(async () => {
      const { api, getContainer } = getSharedTestEnv()
      await createAdminUser(getContainer())
      const adminHeaders = await getAuthHeaders(api)
      mine = await seedPartner(api, adminHeaders, "a", [
        "Indigo Handloom Shawl",
        "Madder Block Print Stole",
      ])
      theirs = await seedPartner(api, adminHeaders, "b", ["Indigo Rival Scarf"])
    })

    const get = (path: string, headers?: Record<string, string>) => {
      const { api } = getSharedTestEnv()
      return api.get(path, { headers, validateStatus: () => true })
    }

    it("🔴 lists only the caller's products, never another partner's", async () => {
      const res = await get("/partners/products", mine.headers)
      expect(res.status).toBe(200)

      const ids: string[] = res.data.products.map((p: any) => p.id)
      expect(ids.sort()).toEqual(mine.products.map((p) => p.id).sort())
      expect(ids).not.toContain(theirs.products[0].id)
      expect(res.data.count).toBe(2)
      expect(res.data.partner_id).toBe(mine.partnerId)

      // …and the other partner sees theirs, and only theirs.
      const other = await get("/partners/products", theirs.headers)
      expect(other.status).toBe(200)
      expect(other.data.products.map((p: any) => p.id)).toEqual([
        theirs.products[0].id,
      ])
    })

    it("returns the same row shape as the store listing", async () => {
      const all = await get("/partners/products", mine.headers)
      const store = await get(
        `/partners/stores/${mine.storeId}/products`,
        mine.headers
      )
      expect(store.status).toBe(200)

      const byId = (rows: any[]) =>
        Object.fromEntries(rows.map((r) => [r.id, Object.keys(r).sort()]))
      expect(byId(all.data.products)).toEqual(byId(store.data.products))

      const row = all.data.products[0]
      expect(row.variants?.[0]?.prices?.[0]?.amount).toBeGreaterThan(0)
      expect(Array.isArray(row.sales_channels)).toBe(true)
    })

    it("q filters within the caller's own products", async () => {
      const madder = await get("/partners/products?q=madder", mine.headers)
      expect(madder.status).toBe(200)
      expect(madder.data.products.map((p: any) => p.title)).toEqual([
        "Madder Block Print Stole",
      ])
      expect(madder.data.count).toBe(1)

      // 🔴 "indigo" matches a product of BOTH partners. Only the caller's comes back.
      const indigo = await get("/partners/products?q=INDIGO", mine.headers)
      expect(indigo.data.products.map((p: any) => p.title)).toEqual([
        "Indigo Handloom Shawl",
      ])

      // The handle is searched too (both of the caller's handles start "cat-a").
      const handle = await get("/partners/products?q=CAT-A", mine.headers)
      expect(handle.data.count).toBe(2)

      const none = await get("/partners/products?q=no-such-cloth", mine.headers)
      expect(none.status).toBe(200)
      expect(none.data.products).toEqual([])
      expect(none.data.count).toBe(0)
    })

    it("limit and offset page the list; count stays the total", async () => {
      const first = await get("/partners/products?limit=1&offset=0", mine.headers)
      const second = await get("/partners/products?limit=1&offset=1", mine.headers)
      expect(first.data.products).toHaveLength(1)
      expect(second.data.products).toHaveLength(1)
      expect(first.data.count).toBe(2)
      expect(first.data.limit).toBe(1)
      expect(second.data.offset).toBe(1)
      expect(first.data.products[0].id).not.toBe(second.data.products[0].id)

      const bad = await get("/partners/products?limit=0", mine.headers)
      expect(bad.status).toBe(400)
    })

    it("GET /partners/products/:id returns the caller's own product", async () => {
      const res = await get(
        `/partners/products/${mine.products[0].id}`,
        mine.headers
      )
      expect(res.status).toBe(200)
      expect(res.data.product.id).toBe(mine.products[0].id)
      expect(res.data.product.title).toBe("Indigo Handloom Shawl")
      expect(res.data.product.variants).toHaveLength(1)

      // Same body the store-scoped detail route serves.
      const viaStore = await get(
        `/partners/stores/${mine.storeId}/products/${mine.products[0].id}`,
        mine.headers
      )
      expect(viaStore.status).toBe(200)
      expect(Object.keys(res.data.product).sort()).toEqual(
        Object.keys(viaStore.data.product).sort()
      )
    })

    it("🔴 another partner's product id is 404, as is an id that does not exist", async () => {
      const stolen = await get(
        `/partners/products/${theirs.products[0].id}`,
        mine.headers
      )
      expect(stolen.status).toBe(404)
      expect(JSON.stringify(stolen.data)).not.toContain("Indigo Rival Scarf")

      const ghost = await get("/partners/products/prod_does_not_exist", mine.headers)
      expect(ghost.status).toBe(404)
    })

    it("unauthenticated is 401 on both routes", async () => {
      const list = await get("/partners/products")
      expect(list.status).toBe(401)

      const one = await get(`/partners/products/${mine.products[0].id}`)
      expect(one.status).toBe(401)
    })

    describe("through the MCP dispatcher (POST /partners/mcp)", () => {
      const call = async (
        name: string,
        args: Record<string, unknown>,
        headers: Record<string, string>
      ) => {
        const { api } = getSharedTestEnv()
        const res = await api.post(
          "/partners/mcp",
          rpc("tools/call", { name, arguments: args }),
          { headers: { ...MCP_HEADERS, ...headers } }
        )
        expect(res.status).toBe(200)
        const text = res.data?.result?.content?.[0]?.text
        if (typeof text !== "string") {
          throw new Error(
            `[${name}] no tool payload — ${JSON.stringify(res.data).slice(0, 600)}`
          )
        }
        return { payload: JSON.parse(text), raw: text }
      }

      it("🔴 list_products returns the partner's products, not 'Partner not found'", async () => {
        const { payload, raw } = await call("list_products", {}, mine.headers)

        expect(raw).not.toMatch(/Partner not found/i)
        expect(payload.ok).toBe(true)
        expect(payload.tool).toBe("list_products")
        expect(payload.data.products.map((p: any) => p.id).sort()).toEqual(
          mine.products.map((p) => p.id).sort()
        )
      })

      it("list_products forwards q, limit and offset", async () => {
        const { payload } = await call(
          "list_products",
          { q: "madder", limit: 5, offset: 0 },
          mine.headers
        )
        expect(payload.ok).toBe(true)
        expect(payload.data.products.map((p: any) => p.title)).toEqual([
          "Madder Block Print Stole",
        ])
        expect(payload.data.limit).toBe(5)
      })

      it("get_product returns the caller's product and refuses another partner's", async () => {
        const own = await call(
          "get_product",
          { id: mine.products[1].id },
          mine.headers
        )
        expect(own.payload.ok).toBe(true)
        expect(own.payload.data.product.id).toBe(mine.products[1].id)

        const stolen = await call(
          "get_product",
          { id: theirs.products[0].id },
          mine.headers
        )
        expect(stolen.payload.ok).toBe(false)
        expect(stolen.raw).not.toContain("Indigo Rival Scarf")
      })
    })
  })
})
