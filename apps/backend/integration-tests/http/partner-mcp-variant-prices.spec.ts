import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"

/** A partner's assistant changes one price of a variant: the others stay (#1966). */
jest.setTimeout(120 * 1000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner MCP update_product_variant prices", () => {
    let headers: Record<string, string>
    let storeId: string
    let productId: string
    let variantId: string

    const path = () => `/partners/stores/${storeId}/products/${productId}/variants/${variantId}`

    const call = async (args: Record<string, unknown>) => {
      const res = await api.post(
        "/partners/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "update_product_variant", arguments: { id: storeId, productId, variantId, ...args } } },
        { headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers } }
      )
      return { text: String(res.data?.result?.content?.[0]?.text), isError: !!res.data?.result?.isError }
    }

    const read = async () => {
      const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
        entity: "product_variants",
        filters: { id: variantId },
        fields: ["title", "price_set.prices.id", "price_set.prices.amount", "price_set.prices.currency_code", "price_set.prices.min_quantity"],
      })
      const prices = ((data[0].price_set?.prices ?? []) as any[])
        .map((p) => ({ id: p.id, c: p.currency_code, a: Number(p.amount), min: p.min_quantity == null ? null : Number(p.min_quantity) }))
        .sort((a, b) => `${a.c}${a.min}`.localeCompare(`${b.c}${b.min}`))
      return { title: data[0].title, prices }
    }

    // A conversion job still running when the database goes away would fail in the next test.
    afterEach(() => new Promise((done) => setTimeout(done, 1500)))

    beforeEach(async () => {
      await createAdminUser(getContainer())
      await getAuthHeaders(api)
      const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const email = `partner-prices-${unique}@medusa-test.com`
      const login = async () => ({ Authorization: `Bearer ${(await api.post("/auth/partner/emailpass", { email, password: PASSWORD })).data.token}` })
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      await api.post("/partners", { name: `Prices ${unique}`, handle: `prices-${unique}`, admin: { email, first_name: "A", last_name: "B" } }, { headers: await login() })
      headers = await login()
      const store = await api.post(
        "/partners/stores",
        {
          store: { name: `Prices ${unique}`, supported_currencies: [{ currency_code: "usd", is_default: true }] },
          sales_channel: { name: `Prices ${unique}`, description: "Default" },
          region: { name: "Default Region", currency_code: "usd", countries: ["us"] },
          location: { name: "Warehouse", address: { address_1: "1 Main St", city: "NY", postal_code: "10001", country_code: "US" } },
        },
        { headers }
      )
      storeId = store.data.store.id
      const made = await api.post(
        "/partners/products",
        {
          store_id: storeId,
          product: {
            title: `Priced ${unique}`,
            handle: `priced-${unique}`,
            status: "published",
            options: [{ title: "Size", values: ["One"] }],
            variants: [
              {
                title: "One",
                options: { Size: "One" },
                prices: [
                  { amount: 1000, currency_code: "usd" },
                  { amount: 50, currency_code: "eur" },
                  { amount: 800, currency_code: "usd", min_quantity: 50 },
                ],
              },
            ],
          },
        },
        { headers }
      )
      productId = made.data.product.id
      variantId = made.data.product.variants[0].id
    })

    it("🔴 naming one currency keeps every other price, and saves the other fields", async () => {
      const before = await read()
      expect(before.prices).toHaveLength(3)
      const { text, isError } = await call({ title: "Renamed", prices: [{ amount: 2000.5, currency_code: "USD" }] })
      expect(isError).toBe(false)
      const after = await read()
      expect(after.title).toBe("Renamed")
      for (const old of before.prices) {
        // Same row, not a new one in its place.
        expect(after.prices.find((p) => p.id === old.id)?.a).toBe(old.c === "usd" && old.min === null ? 2000.5 : old.a)
      }
      expect(text).toContain('"kept"')
    })

    it("a refused price changes nothing, not even the other fields", async () => {
      const before = await read()
      for (const prices of [
        [{ amount: 0, currency_code: "usd" }],
        [{ amount: 1, currency_code: "usd" }, { amount: 2, currency_code: "USD" }],
        [{ amount: 1, currency_code: "usd", min_quantity: 5 }],
      ]) {
        expect((await call({ title: "Never", prices })).isError).toBe(true)
      }
      expect(await read()).toEqual(before)
    })

    it("a call without prices leaves them alone", async () => {
      const before = await read()
      expect((await call({ title: "Only the name" })).isError).toBe(false)
      expect(await read()).toEqual({ ...before, title: "Only the name" })
    })

    it("the apps' own save still sends the complete list, so a price can be removed", async () => {
      const { prices } = await read()
      const usd = prices.find((p) => p.c === "usd" && p.min === null)!
      const res = await api.post(path(), { prices: [{ id: usd.id, amount: 1100, currency_code: "usd" }] }, { headers })
      expect(res.status).toBe(200)
      const after = (await read()).prices
      expect(after.find((p) => p.id === usd.id)?.a).toBe(1100)
      expect(after.some((p) => p.min !== null)).toBe(false)
    })
  })
})
