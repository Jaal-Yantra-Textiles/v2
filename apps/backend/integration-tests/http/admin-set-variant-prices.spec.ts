import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createStoresWorkflow } from "@medusajs/medusa/core-flows"

import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { FX_RATES_MODULE } from "../../src/modules/fx_rates"
import { fanoutVariantPrices } from "../../src/workflows/fx/fanout-variant-prices"

/** Set some of a variant's prices and keep the rest (#1966). */
jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Admin set variant prices", () => {
    let admin: any
    let storeId: string
    let product: any
    let variantId: string

    const failed = (p: Promise<any>) => p.then(() => { throw new Error("expected a refusal") }, (e: any) => e.response)
    const set = (body: any, variant = variantId, prod = product.id) => api.post(`/admin/products/${prod}/variants/${variant}/prices`, body, admin)
    const read = async () => {
      const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
        entity: "product_variants",
        filters: { id: variantId },
        fields: ["price_set.prices.id", "price_set.prices.amount", "price_set.prices.currency_code", "price_set.prices.min_quantity", "price_set.prices.fx_price_meta.id"],
      })
      return ((data[0].price_set?.prices ?? []) as any[])
        .map((p) => ({ id: p.id, c: p.currency_code, a: Number(p.amount), min: p.min_quantity == null ? null : Number(p.min_quantity), auto: !!p.fx_price_meta?.id }))
        .sort((a, b) => `${a.c}${a.min}`.localeCompare(`${b.c}${b.min}`))
    }
    const shape = async () => (await read()).map(({ id, ...rest }) => rest)
    /** First conversion, by hand: core asks for none when a product is made. */
    const convert = async () => {
      const inr = (await read()).find((p) => p.c === "inr" && p.min === null)!
      await fanoutVariantPrices(getContainer(), { storeId, priceIds: [inr.id] })
    }

    /** After a save the worker's own job converts; wait for it, never run a second one beside it. */
    const eventually = async (row: any) => {
      const until = Date.now() + 20_000
      while (Date.now() < until) {
        if ((await shape()).some((p) => JSON.stringify(p) === JSON.stringify(row))) return
        await new Promise((done) => setTimeout(done, 250))
      }
      expect(await shape()).toContainEqual(row)
    }
    const quiet = () => new Promise((done) => setTimeout(done, 1500))

    // A job still running when the database goes away would fail in the next test.
    afterEach(quiet)

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      admin = await getAuthHeaders(api)
      const fx: any = container.resolve(FX_RATES_MODULE)
      fx.setProvider({ fetchRates: async () => ({ base_currency: "usd", fetched_at: new Date(), source: "test", rates: { usd: 1, inr: 100, eur: 0.5 } }) })
      await fx.refreshRatesFromProvider()
      const channel = (await api.post("/admin/sales-channels", { name: `Prices ${Date.now()}` }, admin)).data.sales_channel
      const { result } = await createStoresWorkflow(container).run({
        input: { stores: [{ name: `Prices ${Date.now()}`, default_sales_channel_id: channel.id, supported_currencies: [{ currency_code: "inr", is_default: true }, { currency_code: "usd" }, { currency_code: "eur" }] }] },
      })
      storeId = result[0].id
      product = (
        await api.post("/admin/products", {
          title: `Priced ${Date.now()}`,
          status: "draft",
          options: [{ title: "Size", values: ["One", "Two"] }],
          variants: [{ title: "One", options: { Size: "One" }, prices: [{ amount: 1000, currency_code: "inr" }, { amount: 50, currency_code: "eur" }, { amount: 800, currency_code: "inr", min_quantity: 50 }] }],
          sales_channels: [{ id: channel.id }],
        }, admin)
      ).data.product
      variantId = product.variants[0].id
    })

    it("🔴 changes one currency by its own row and keeps every other price", async () => {
      const before = await read()
      const res = await set({ prices: [{ amount: 2000, currency_code: "INR" }] })
      expect(res.data.update).toEqual([expect.objectContaining({ currency_code: "inr", from: 1000, to: 2000 })])
      expect(res.data.conversion.queued).toBe(true)
      const after = await read()
      for (const old of before) {
        const now = after.find((p) => p.id === old.id)!
        expect(now.a).toBe(old.c === "inr" && old.min === null ? 2000 : old.a)
      }
    })

    it("a preview writes nothing", async () => {
      const before = await shape()
      const res = await set({ prices: [{ amount: 5, currency_code: "inr" }, { amount: 7, currency_code: "usd" }], preview: true })
      expect(res.data).toMatchObject({ preview: true, add: [{ amount: 7, currency_code: "usd" }] })
      expect(await shape()).toEqual(before)
    })

    it("converted prices follow a new base price; one set by hand stops following", async () => {
      await convert()
      expect(await shape()).toContainEqual({ c: "usd", a: 10, min: null, auto: true })
      const res = await set({ prices: [{ amount: 3000, currency_code: "inr" }] })
      expect(res.data.will_reconvert).toEqual(["usd"])
      await eventually({ c: "usd", a: 30, min: null, auto: true })

      await set({ prices: [{ amount: 33, currency_code: "usd" }] })
      await set({ prices: [{ amount: 4000, currency_code: "inr" }] })
      await quiet()
      const rows = await shape()
      expect(rows).toContainEqual({ c: "usd", a: 33, min: null, auto: false })
      expect(rows.filter((r) => r.c === "usd" && r.min === null)).toHaveLength(1)
      expect(rows).toContainEqual({ c: "eur", a: 50, min: null, auto: false })
    })

    it("prices a variant that was made with no price", async () => {
      const bare = (await api.post(`/admin/products/${product.id}/variants`, { title: "Two", options: { Size: "Two" }, prices: [] }, admin)).data.product.variants.find((v: any) => v.title === "Two")
      variantId = bare.id
      // The state older partner products are in: no price set at all.
      const container = getContainer()
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      const { data } = await (container.resolve(ContainerRegistrationKeys.QUERY) as any).graph({ entity: "product_variants", filters: { id: bare.id }, fields: ["price_set.id"] })
      if (data[0].price_set?.id) await link.dismiss({ product: { variant_id: bare.id }, pricing: { price_set_id: data[0].price_set.id } })
      expect((await set({ prices: [{ amount: 900, currency_code: "inr" }] }, bare.id)).data.add).toEqual([{ amount: 900, currency_code: "inr" }])
      expect(await shape()).toContainEqual({ c: "inr", a: 900, min: null, auto: false })
    })

    it("refuses a zero price, a repeated currency and a variant of another product", async () => {
      const before = await shape()
      expect((await failed(set({ prices: [{ amount: 0, currency_code: "inr" }] }))).status).toBe(400)
      expect((await failed(set({ prices: [{ amount: 1, currency_code: "inr" }, { amount: 2, currency_code: "INR" }] }))).status).toBe(400)
      expect((await failed(set({ prices: [{ amount: 1, currency_code: "inr" }] }, variantId, "prod_other"))).status).toBe(404)
      expect(await shape()).toEqual(before)
    })

    it("🔴 a bulk update refuses prices, and names any other field it left out", async () => {
      const bulk = (update: any) => api.post("/admin/products/bulk-update", { products: [{ product_id: product.id, variants: [{ variant_id: variantId, update }] }] }, admin)
      const refused = await failed(bulk({ prices: [{ amount: 1, currency_code: "inr" }] }))
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/Prices cannot be set in bulk/)
      const res = await bulk({ title: "Renamed", colour: "red" })
      expect(res.data.warnings.join(" ")).toMatch(/colour/)
    })
  })
})
