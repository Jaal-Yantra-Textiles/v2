/**
 * A quote whose price already includes delivery (#2608).
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-delivery-included
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"

import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { quoteTotalWithTax } from "../../src/modules/partner-quote/lib/quote-email"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

/** An odd number nothing else in a response can equal by chance. */
const ESTIMATE = 731.37

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("delivery included in a quote", () => {
    let seed: QuoteFixture
    let admin: any
    let store: { headers: Record<string, string> }
    let n = 0
    const quotes = () => getContainer().resolve(PARTNER_QUOTE_MODULE) as any
    const post = (url: string, body: any, opts: any) => api.post(url, body, opts).catch((e: any) => e.response)
    const get = (url: string, opts: any) => api.get(url, opts).catch((e: any) => e.response)
    const mint = (more: any = {}) =>
      post("/admin/quotes", { ...mintBody(seed, { buyer_email: `d${++n}-${seed.unique}@example.com` }), partner_id: seed.partnerId, ...more }, admin)
    const included = async (more: any = {}) => {
      const res = await mint({ delivery_included: true, courier_cost_estimate: ESTIMATE, ...more })
      if (res.status !== 201) throw new Error(JSON.stringify(res.data))
      return res.data
    }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      seed = await setupQuoteFixture(api, getContainer)
      store = { headers: { "x-publishable-api-key": seed.publishableKey } }
      // Freight is taxed too, so a lane priced again by mistake changes the total.
      const tax: any = getContainer().resolve(Modules.TAX)
      if (!(await tax.listTaxRegions({ country_code: "in" })).length) {
        await createTaxRegionsWorkflow(getContainer()).run({
          input: [{ country_code: "in", provider_id: "tp_system", default_tax_rate: { name: "GST", code: "IN-GST", rate: 18 } } as any],
        })
      }
    })

    it("freezes freight at 0 and keeps the estimate on the row", async () => {
      const { quote } = await included()
      const row = await quotes().retrievePartnerQuote(quote.id)
      expect(row).toMatchObject({ delivery_included: true, quoted_freight_source: "manual" })
      expect(Number(row.quoted_freight)).toBe(0)
      expect(Number(row.quoted_landed_total)).toBe(Number(row.quoted_subtotal))
      expect(Number(row.courier_cost_estimate)).toBe(ESTIMATE)
    })

    it("🔴 a corrected delivery price moves the tax with it, so the buyer can still accept", async () => {
      const { quote, token } = (await mint({ freight_override_amount: 700, freight_basis: "x" })).data
      const before = await quotes().retrievePartnerQuote(quote.id)
      expect(Number(before.quoted_tax_total)).toBeGreaterThan(0)
      for (const freight of [1500, 900]) {
        const res = await post(`/admin/quotes/${quote.id}/adjust`, { freight_amount: freight, freight_basis: "x" }, admin)
        expect([res.status, res.data.message]).toEqual([200, undefined])
      }
      const row = await quotes().retrievePartnerQuote(quote.id)
      const part = before.quoted_tax_inclusive ? 0.18 / 1.18 : 0.18
      expect(Number(row.quoted_tax_total)).toBeCloseTo(Number(before.quoted_tax_total) + 200 * part, 1)
      const accepted = await post(`/store/b2b/quotes/${token}/accept`, {}, store)
      expect([accepted.status, accepted.data.message]).toEqual([201, undefined])
      const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({ entity: "cart", fields: ["tax_total", "total"], filters: { id: accepted.data.acceptance.cart_id } })
      expect(Number(data[0].tax_total)).toBeCloseTo(Number(row.quoted_tax_total), 2)
      expect(Number(data[0].total)).toBeCloseTo(quoteTotalWithTax(row)!, 2)
    })

    it("🔴 a tax that cannot be worked out changes nothing", async () => {
      const { quote } = (await mint({ freight_override_amount: 700, freight_basis: "x" })).data
      const before = await quotes().retrievePartnerQuote(quote.id)
      const down = jest.spyOn(getContainer().resolve(Modules.TAX) as any, "getTaxLines").mockRejectedValue(new Error("down"))
      const res = await post(`/admin/quotes/${quote.id}/adjust`, { freight_amount: 900, freight_basis: "x" }, admin).finally(() => down.mockRestore())
      expect([res.status, res.data.message]).toEqual([400, expect.stringContaining("could not be worked out")])
      expect(await quotes().retrievePartnerQuote(quote.id)).toEqual(before)
    })

    it("🔴 never shows the estimate or a courier's rate to the buyer", async () => {
      const { token } = await included()
      const variant = seed.variantA.id
      for (const q of ["", `?lines=${variant}:30`]) {
        const res = await get(`/store/b2b/quotes/${token}${q}`, store)
        expect(res.status).toBe(200)
        const text = JSON.stringify(res.data)
        expect(text).not.toContain("courier_cost_estimate")
        expect(text).not.toContain(String(ESTIMATE))
        expect(res.data.quote).toMatchObject({ delivery_included: true, live_error: null })
        expect(res.data.quote.freight).toMatchObject({ options: [], error: null, rated_by: null, chosen: { name: "Delivery included", amount: 0 } })
        expect(res.data.quote.live.freight).toBe(0)
      }
      const accepted = await post(`/store/b2b/quotes/${token}/accept`, {}, store)
      expect(accepted.status).toBe(201)
      expect(JSON.stringify(accepted.data)).not.toMatch(new RegExp(`courier_cost_estimate|${ESTIMATE}`))
      const cart = await get(`/store/carts/${accepted.data.acceptance.cart_id}`, store)
      expect(JSON.stringify(cart.data)).not.toContain(String(ESTIMATE))
    })

    it("🔴 nor to the partner, on any of their quote routes", async () => {
      const { quote } = await included()
      const as = { headers: seed.headers }
      const answers = [
        await get("/partners/quotes?limit=100", as),
        await get(`/partners/quotes/${quote.id}`, as),
        await post(`/partners/quotes/${quote.id}/adjust`, { partner_note: "Ready in June" }, as),
        await post(`/partners/quotes/${quote.id}/revoke`, { notify_buyer: false }, as),
      ]
      for (const res of answers) {
        expect(res.status).toBe(200)
        expect(JSON.stringify(res.data)).toContain(quote.id)
        expect(JSON.stringify(res.data)).not.toContain("courier_cost_estimate")
      }
    })

    it("accepts at no freight, also after the buyer changes the quantities", async () => {
      const variant = seed.variantA.id
      for (const body of [{}, { lines: [{ variant_id: variant, quantity: 31 }] }]) {
        const { token } = await included()
        const res = await post(`/store/b2b/quotes/${token}/accept`, body, store)
        expect([res.status, res.data?.message]).toEqual([201, undefined])
        const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "cart",
          fields: ["shipping_methods.amount", "items.variant_id", "items.quantity"],
          filters: { id: res.data.acceptance.cart_id },
        })
        expect(data[0].shipping_methods).toHaveLength(1)
        expect(Number(data[0].shipping_methods[0].amount)).toBe(0)
        const line = data[0].items.find((i: any) => i.variant_id === variant)
        expect(Number(line.quantity)).toBe((body as any).lines ? 31 : 25)
      }
    })

    it("🔴 still refuses a plain 0, and delivery that is both included and charged", async () => {
      expect((await mint({ freight_override_amount: 0 })).status).toBe(400)
      const both = await mint({ delivery_included: true, freight_override_amount: 900 })
      expect(both.status).toBe(400)
      expect(both.data.message).toContain("not both")
    })

    it("🔴 a partner cannot set either field, and cannot start charging delivery later", async () => {
      for (const more of [{ delivery_included: true }, { courier_cost_estimate: 5 }]) {
        const res = await post("/partners/quotes", { ...mintBody(seed, { buyer_email: `p${++n}-${seed.unique}@example.com` }), ...more }, { headers: seed.headers })
        expect(res.status).toBe(400)
      }
      const { quote } = await included()
      const res = await post(`/partners/quotes/${quote.id}/adjust`, { freight_amount: 500 }, { headers: seed.headers })
      expect(res.status).toBe(400)
      expect(Number((await quotes().retrievePartnerQuote(quote.id)).quoted_freight)).toBe(0)
    })

    it("says so before minting when the store has no delivery option for the country", async () => {
      const { lines, currency_code, region_id } = mintBody(seed)
      const lane = { partner_id: seed.partnerId, lines, currency_code, region_id, destination_country_code: "de", destination_postal_code: "10115", delivery_included: true }
      const check = await post("/admin/quotes/readiness", lane, admin)
      expect(check.status).toBe(200)
      expect(check.data.readiness.issues).toContainEqual(expect.objectContaining({ code: "no_freight_option", severity: "blocking" }))
      const res = await post("/admin/quotes", { ...lane, buyer_email: `d${++n}-${seed.unique}@example.com` }, admin)
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("No freight option")
    })

    it("keeps the setting on a draft, and staff's drafts away from the partner", async () => {
      const { data } = await post(
        "/admin/quotes/drafts",
        { partner_id: seed.partnerId, destination_country_code: "in", currency_code: seed.currencyCode, delivery_included: true, courier_cost_estimate: ESTIMATE },
        admin
      )
      const id = data.draft.id
      expect((await get(`/admin/quotes/drafts/${id}`, admin)).data.draft.delivery_included).toBe(true)
      const as = { headers: seed.headers }
      expect((await get(`/partners/quotes/${id}`, as)).status).toBe(404)
      expect((await get("/partners/quotes?status=draft", as)).data.quotes).toEqual([])
      expect((await post(`/partners/quotes/${id}/revoke`, {}, as)).status).toBe(404)
    })
  })
})
