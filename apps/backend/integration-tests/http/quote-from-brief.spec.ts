/**
 * "Make a quote" on a brief the buyer sent (#2608): the draft, the pieces made
 * to order at the agreed price, the mint, and the order it becomes.
 *
 * Runs on the real `in-gst` provider, with prices that include GST, as in India.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-from-brief
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"

import { attachStorefrontAttribution } from "../../src/api/store/ai/search/storefront-attribution"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { depositEnv, giveWebsite, openShop } from "../helpers/buying-request-world"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { installStripeStub } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()
jest.setTimeout(400_000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("a quote made from a brief", () => {
    let seed: QuoteFixture
    let admin: any
    let store: { headers: Record<string, string> }
    let n = 0
    const quotes = () => getContainer().resolve(PARTNER_QUOTE_MODULE) as any
    const query = () => getContainer().resolve(ContainerRegistrationKeys.QUERY) as any
    const settle = (p: Promise<any>) => p.catch((e: any) => e.response)
    const post = (url: string, body: any, opts: any = admin) => settle(api.post(url, body, opts))
    const patch = (url: string, body: any, opts: any = admin) => settle(api.patch(url, body, opts))
    const get = (url: string, opts: any = admin) => settle(api.get(url, opts))
    const ok = async (p: Promise<any>) => {
      const res = await p
      if (res.status >= 400) throw new Error(`${res.status}: ${JSON.stringify(res.data)}`)
      return res.data
    }

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(container)
      admin = await getAuthHeaders(api)
      const pricing: any = container.resolve(Modules.PRICING)
      const [pref] = await pricing.listPricePreferences({ attribute: "currency_code", value: "inr" })
      if (pref) await pricing.updatePricePreferences(pref.id, { is_tax_inclusive: true })
      else await pricing.createPricePreferences({ attribute: "currency_code", value: "inr", is_tax_inclusive: true })
      seed = await setupQuoteFixture(api, getContainer)
      store = { headers: { "x-publishable-api-key": seed.publishableKey } }
      await (container.resolve(PARTNER_MODULE) as any).updatePartners({ id: seed.partnerId, storefront_domain: `make-${seed.unique}.example.com` })
      const tax: any = container.resolve(Modules.TAX)
      const [region] = await tax.listTaxRegions({ country_code: "in", parent_id: null })
      if (region) await tax.updateTaxRegions({ id: region.id, provider_id: "tp_in-gst_in-gst" })
      else {
        await createTaxRegionsWorkflow(container).run({
          input: [{ country_code: "in", provider_id: "tp_in-gst_in-gst", default_tax_rate: { name: "India GST", code: "IN-GST", rate: 5 } } as any],
        })
      }
    })

    const rate = async (low: number) =>
      (
        await (getContainer().resolve(PARTNER_CAPABILITY_MODULE) as any).createPartnerCapabilityRates({
          partner_id: seed.partnerId, technique: "handloom_weaving", unit: "piece", price_low: low, price_high: null, currency_code: "inr",
          tax_basis: "unknown", source: "partner_quoted", status: "confirmed", observed_at: new Date(),
        })
      ).id as string
    const step = async (label: string, low: number, more: any = {}) => ({
      label, choices: [{ partner_id: seed.partnerId, rate_id: await rate(low) }], ...more,
    })

    /** 20 plain stoles at 3,010 and 3 custom ones at 1,510, plus 400 once: 65,130 before GST. */
    const brief = async (opts: { submit?: boolean } = {}) => {
      const tag = `${seed.unique}-${++n}`
      const { brief } = await ok(
        post("/admin/quote-briefs", {
          partner_id: seed.partnerId,
          title: `Stoles ${tag}`,
          buyer_email: `buyer-${tag}@example.com`,
          recipient_name: "Test Buyer",
          destination_country_code: "in",
          currency_code: "inr",
          options: [
            {
              title: "Plain",
              steps: [await step("Weaving", 3000), await step("Small weaving", 1500), await step("Packing", 10), await step("Dye lot", 400, { per_order: true })],
            },
          ],
          questions: [
            { key: "plain_colours", label: "Colours", kind: "colours", required: true },
            { key: "budget", label: "Your budget", kind: "text" },
          ],
        })
      )
      const at = `/admin/quote-briefs/${brief.id}`
      const option = brief.options[0]
      const stepId = (label: string) => option.steps.find((s: any) => s.label === label).id
      const part = async (body: any) => (await ok(post(`${at}/options/${option.id}/parts`, body))).part_id
      const plain = await part({ title: `Plain ${tag}`, quantity: 20, size: "70 x 200 cm" })
      const custom = await part({ title: `Custom ${tag}`, quantity: 3, size: "60 x 190 cm" })
      await ok(post(`${at}/steps/${stepId("Weaving")}`, { part_id: plain }))
      await ok(post(`${at}/steps/${stepId("Small weaving")}`, { part_id: custom }))
      await ok(post(`${at}/questions/${brief.questions[0].id}`, { part_id: plain, must_add_up: true }))
      await ok(post(at, { gst_rate: 5, delivery_included: true, deposit_pct: 50, balance_trigger: "dispatch" }))
      const { url } = await ok(post(`${at}/open`, {}))
      const token = String(url).split("/briefs/")[1].split("?")[0]
      const send = (hex: string) =>
        ok(
          post(
            `/store/b2b/briefs/${token}`,
            {
              answers: { plain_colours: [{ hex, name: null, quantity: 20 }], budget: "Not above 2500 each" },
              selected_option_ids: [option.id],
              submit: true,
            },
            store
          )
        )
      if (opts.submit !== false) await send("#aa3344")
      return { id: brief.id as string, at, tag, token, send }
    }

    const draftOf = async (id: string) => (await ok(get(`/admin/quotes/drafts/${id}`))).draft
    /** What staff type in: the weight, the HSN and the handmade mark. */
    const fill = (draft: any, more: any = {}) => ({
      made_to_order_lines: draft.lines.map((l: any) => ({
        title: l.title, size: l.size, quantity: l.quantity, agreed_unit_amount: Number(l.agreed_unit_amount), charged_once: l.charged_once, note: l.note,
        ...(l.charged_once ? {} : { unit_weight_grams: 120, hs_code: "6214", handmade_shawl: true }),
        ...more,
      })),
    })
    const ready = async () => {
      const b = await brief()
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      const url = `/admin/quotes/drafts/${draft_id}`
      const { draft } = await ok(patch(url, { ...fill(await draftOf(draft_id)), destination_postal_code: "400001", destination_city: "Mumbai" }))
      return { ...b, draft, draft_id, url }
    }
    const leftovers = async (tag: string) => {
      const products = await (getContainer().resolve(Modules.PRODUCT) as any).listProducts({ title: [`Plain ${tag}`, `Custom ${tag}`] })
      const designs = await (getContainer().resolve(DESIGN_MODULE) as any).listDesigns({ name: [`Plain ${tag}`, `Custom ${tag}`] })
      return [products.length, designs.length]
    }

    it("refuses a brief the buyer has not sent", async () => {
      const b = await brief({ submit: false })
      const res = await post(`${b.at}/quote`, {})
      expect([res.status, res.data.message]).toEqual([400, "The buyer has not sent this brief yet."])
    })

    it("fills one draft with what the buyer sent, also when two people press together", async () => {
      const b = await brief()
      const both = await Promise.all([post(`${b.at}/quote`, {}), post(`${b.at}/quote`, {})])
      expect(both.map((r) => r.status).sort()).toEqual([200, 201])
      expect(both[0].data.draft_id).toBe(both[1].data.draft_id)
      expect((await quotes().listPartnerQuotes({ brief_id: b.id })).length).toBe(1)

      const draft = await draftOf(both[0].data.draft_id)
      expect(draft).toMatchObject({
        brief_id: b.id, partner_id: seed.partnerId, email_sent_to: `buyer-${b.tag}@example.com`, recipient_name: "Test Buyer", currency_code: "inr",
        destination_country_code: "in", delivery_included: true, agreed_gst_rate: 5, deposit_pct: 50, balance_trigger: "dispatch",
        region_id: seed.regionId, partner_note: null, brief: { id: b.id, status: "submitted", changed: false, message: "Your budget: Not above 2500 each" },
      })
      expect(draft.created_by).toBeTruthy()
      expect(draft.lines.map((l: any) => [l.title, l.size, l.quantity, Number(l.agreed_unit_amount), l.charged_once])).toEqual([
        [`Plain ${b.tag}`, "70 x 200 cm", 20, 3010, false],
        [`Custom ${b.tag}`, "60 x 190 cm", 3, 1510, false],
        ["Dye lot", null, 1, 400, true],
      ])
      expect(draft.lines[0].note).toContain("Colours: #aa3344 × 20")
      expect(draft.problems).toEqual([`Plain ${b.tag}: fill in the weight of one piece.`, `Custom ${b.tag}: fill in the weight of one piece.`])
      expect(draft.gst_problems).toEqual([`Plain ${b.tag}: GST is 18% for this price and HSN, and 5% was agreed.`])

      // The partner sees nothing of it, and nobody was told.
      expect((await get(`/partners/quotes/${draft.id}`, { headers: seed.headers })).status).toBe(404)
      expect((await (await get(b.at)).data.brief).status).toBe("submitted")
    })

    it("says when the buyer changed the brief, and takes the new answers without losing what staff typed", async () => {
      const b = await ready()
      expect(b.draft.brief.changed).toBe(false)
      await b.send("#112233")
      expect((await draftOf(b.draft_id)).brief.changed).toBe(true)
      expect((await ok(post(`${b.at}/quote`, {}))).draft_id).toBe(b.draft_id)
      expect((await draftOf(b.draft_id)).lines[0].note).toContain("#aa3344")
      await ok(post(`${b.at}/quote`, { refill: true }))
      const draft = await draftOf(b.draft_id)
      expect(draft.brief.changed).toBe(false)
      expect(draft.lines[0]).toMatchObject({ quoted_unit_weight_grams: 120, hs_code: "6214", handmade_shawl: true })
      expect(draft.lines[0].note).toContain("#112233")
      expect(draft.problems).toEqual([])
    })

    it("🔴 a mint that is refused sends nothing, leaves the brief and the draft, and no product behind", async () => {
      const b = await ready()
      const refused = async (body: any, message: string) => {
        await ok(patch(b.url, body))
        const res = await post(`${b.url}/mint`, {})
        expect(res.status).toBe(400)
        expect(res.data.message).toContain(message)
        expect(await leftovers(b.tag)).toEqual([0, 0])
        expect((await get(b.at)).data.brief).toMatchObject({ status: "submitted", quote_id: null })
        expect((await draftOf(b.draft_id)).lines).toHaveLength(3)
        expect(await quotes().listPartnerQuotes({ brief_id: b.id, status: "active" })).toEqual([])
      }
      const line = (more: any) => fill(b.draft, more)
      await refused(line({ unit_weight_grams: null }), "fill in the weight")
      await refused(line({ agreed_unit_amount: null }), "fill in the price")
      await refused(line({ hs_code: "6202" }), "a handmade shawl needs HSN")
      // Over 2,500 and not marked: the tax is 18%, not the 5% the buyer was told.
      await refused(line({ handmade_shawl: false }), "5% was agreed")
      await refused({ ...line({}), agreed_gst_rate: 18 }, "18% was agreed")
      await refused({ agreed_gst_rate: null }, "Set the GST rate first")
    })

    it("mints once, at the agreed price, and the buyer can order it", async () => {
      const b = await ready()
      const both = await Promise.all([post(`${b.url}/mint`, {}), post(`${b.url}/mint`, {})])
      expect(both.map((r) => r.status).sort()).toEqual([201, 404])
      const { quote, token } = both.find((r) => r.status === 201)!.data
      const row = await quotes().retrievePartnerQuote(quote.id)
      expect(row).toMatchObject({ brief_id: b.id, delivery_included: true, deposit_pct: 50, balance_trigger: "dispatch", agreed_gst_rate: 5 })
      expect(row.created_by).toBeTruthy()
      // 65,130 before GST; 5% on every rounded piece.
      const goods = 20 * 3160.5 + 3 * 1585.5 + 420
      expect(Number(row.quoted_landed_total)).toBeCloseTo(goods, 2)
      expect((await get(b.at)).data.brief).toMatchObject({ status: "quoted", quote_id: quote.id })
      expect((await get(b.url)).status).toBe(404)

      // Off the shop: this price was agreed with one buyer.
      expect(await leftovers(b.tag)).toEqual([2, 2])
      const lines = await quotes().listPartnerQuoteLines({ quote_id: quote.id })
      const listed = await ok(get("/store/products?limit=100&fields=id,title", store))
      expect(JSON.stringify(listed)).not.toContain(b.tag)
      for (const l of lines) expect((await get(`/store/products/${l.product_id}`, store)).status).toBe(404)

      const found = await attachStorefrontAttribution(
        (await query().graph({ entity: "product", fields: ["id", "handle", "description", "status", "sales_channels.id"], filters: { id: lines.map((l: any) => l.product_id) } })).data,
        getContainer()
      )
      expect(found).toEqual([])

      const page = (await ok(get(`/store/b2b/quotes/${token}`, store))).quote
      expect(page).toMatchObject({ quantities_fixed: true, delivery_included: true })
      const seen = JSON.stringify(page)
      for (const secret of ["Not above 2500", "brief_fingerprint", "agreed_unit_amount", "courier_cost"]) expect(seen).not.toContain(secret)

      const first = lines.find((l: any) => l.quantity === 20)
      const dialled = await post(`/store/b2b/quotes/${token}/accept`, { lines: [{ variant_id: first.variant_id, quantity: 1 }] }, store)
      expect([dialled.status, dialled.data.message]).toEqual([400, expect.stringContaining("for the pieces in your brief")])
      const dialledPage = (await ok(get(`/store/b2b/quotes/${token}?lines=${encodeURIComponent(JSON.stringify([{ variant_id: first.variant_id, quantity: 1 }]))}`, store))).quote
      expect(dialledPage.live.landed_total).toBe(page.live.landed_total)

      const accepted = await ok(post(`/store/b2b/quotes/${token}/accept`, {}, store))
      const cartId = accepted.acceptance.cart_id
      const read = async (entity: string, id: string) =>
        (await query().graph({ entity, fields: ["id", "total", "tax_total", "items.quantity", "items.unit_price", "items.tax_lines.rate"], filters: { id } })).data[0]
      const cart = await read("cart", cartId)
      expect(Number(cart.total)).toBeCloseTo(goods, 1)
      expect(cart.items.flatMap((i: any) => i.tax_lines.map((t: any) => Number(t.rate)))).toEqual([5, 5, 5])

      const address = { first_name: "Asha", last_name: "Rao", address_1: "1 Test Road", city: "Mumbai", province: "Maharashtra", postal_code: "400001", country_code: "in" }
      await ok(post(`/store/carts/${cartId}`, { shipping_address: address }, store))
      const pc = await ok(post("/store/payment-collections", { cart_id: cartId }, store))
      await ok(post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" }, store))
      await markSystemSessionPaidOutOfBand(getContainer(), pc.payment_collection.id)
      const placed = await ok(post(`/store/carts/${cartId}/complete`, {}, store))
      expect(placed.type).toBe("order")
      expect(Number((await read("order", placed.order.id)).total)).toBeCloseTo(goods, 1)
    })

    it("a second quote on the same brief replaces the first, also for another address", async () => {
      const b = await ready()
      const first = (await ok(post(`${b.url}/mint`, {}))).quote
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      expect(draft_id).not.toBe(b.draft_id)
      const url = `/admin/quotes/drafts/${draft_id}`
      await ok(patch(url, { ...fill(await draftOf(draft_id)), buyer_email: `other-${b.tag}@example.com`, destination_postal_code: "400001" }))
      const second = (await ok(post(`${url}/mint`, {}))).quote
      expect((await quotes().retrievePartnerQuote(first.id)).status).toBe("superseded")
      expect((await get(b.at)).data.brief).toMatchObject({ status: "quoted", quote_id: second.id })
    })

    it("a new price after the buyer asked for one keeps the brief, the delivery and the pieces", async () => {
      env.install()
      try {
        await giveWebsite(getContainer, seed)
        await openShop(api, admin.headers, seed)
        const b = await ready()
        await ok(patch(b.url, { courier_cost_estimate: 640 }))
        const first = await ok(post(`${b.url}/mint`, {}))
        await ok(post(`/store/b2b/quotes/${first.token}/price-ask`, { amount: 60000, basis: "total", note: "Our limit" }, store))
        const [ask] = (await ok(get(`/admin/price-asks?quote_id=${first.quote.id}&status=open`))).price_asks
        const line = ask.quote.lines.find((l: any) => l.quantity === 20)
        const { revision } = await ok(post(`/admin/price-asks/${ask.id}/revise`, { lines: [{ variant_id: line.variant_id, unit_amount: 3000 }] }))
        const next = await quotes().retrievePartnerQuote(revision.quote_id)
        expect(next).toMatchObject({ brief_id: b.id, delivery_included: true, deposit_pct: 50, status: "active" })
        expect([Number(next.quoted_freight), Number(next.courier_cost_estimate)]).toEqual([0, 640])
        expect((await get(b.at)).data.brief).toMatchObject({ status: "quoted", quote_id: next.id })
        expect((await quotes().retrievePartnerQuote(first.quote.id)).status).toBe("superseded")
        const page = (await ok(get(`/store/b2b/quotes/${revision.token}`, store))).quote
        expect(page).toMatchObject({ quantities_fixed: true, delivery_included: true })
        expect(page.compare.explanation).toBe("The price has not changed since this quote was sent.")
      } finally {
        env.restore()
      }
    })

    it("🔴 takes an agreed price nowhere else", async () => {
      const line = { title: "Mine", quantity: 1, agreed_unit_amount: 1 }
      const body = (more: any) => mintBody(seed, { buyer_email: `x${++n}-${seed.unique}@example.com`, ...more })
      const partner = { headers: seed.headers }
      const priced = { lines: [{ variant_id: seed.variantA.id, quantity: 1, agreed_unit_amount: 1 }] }
      for (const [url, more, as] of [
        ["/partners/quotes", { made_to_order_lines: [line] }, partner],
        ["/partners/quotes", { brief_id: "x" }, partner],
        ["/partners/quotes", { agreed: { gst_rate: 5, goods_total: 1 } }, partner],
        ["/admin/quotes", { partner_id: seed.partnerId, made_to_order_lines: [line] }, admin],
        ["/admin/quotes", { partner_id: seed.partnerId, brief_id: "x" }, admin],
      ] as const) {
        const res = await post(url, body(more), as)
        expect([url, Object.keys(more), res.status]).toEqual([url, Object.keys(more), 400])
      }
      // Inside a line an unknown field is dropped: the catalogue's price stands.
      const catalogue = await ok(post("/partners/quotes", body(priced), partner))
      expect(Number(catalogue.quote.quoted_subtotal)).toBe(35000)
      const b = await brief()
      expect((await post(`/store/b2b/briefs/${b.token}`, { made_to_order_lines: [line] }, store)).status).toBe(400)
      expect((await post(`${b.at}/quote`, {}, partner)).status).toBe(401)

      // An ordinary draft takes no agreed price, and a brief's draft no catalogue lines.
      const plain = (await ok(post("/admin/quotes/drafts", { partner_id: seed.partnerId, destination_country_code: "in", currency_code: "inr" }))).draft
      expect((await patch(`/admin/quotes/drafts/${plain.id}`, { made_to_order_lines: [line] })).status).toBe(400)
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      expect((await patch(`/admin/quotes/drafts/${draft_id}`, { lines: [{ variant_id: seed.variantA.id, quantity: 1 }] })).status).toBe(400)
      expect((await draftOf(draft_id)).lines).toHaveLength(3)
    })
  })
})
