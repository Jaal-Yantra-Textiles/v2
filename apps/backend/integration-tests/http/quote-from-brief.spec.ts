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
import { retireOldQuoteProducts, retireQuoteProducts } from "../../src/lib/quotes/quote-only-products"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { quoteAmountDue } from "../../src/modules/partner-quote/lib/quote-amount-due"
import { buyer, depositEnv, giveWebsite, openShop } from "../helpers/buying-request-world"
import { completeCartFromExternalPayment } from "../../src/api/store/payu/lib/complete-from-external"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { installStripeStub, stripeFake } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
/** Every request a test let through to PayU. Set before `depositEnv`, which goes back to this one. */
const strayPayu: string[] = []
const realFetch = global.fetch
global.fetch = (async (url: any, init: any) => {
  if (!/payu\.in/.test(String(url))) return realFetch(url, init)
  strayPayu.push(String(url))
  throw new Error("This spec never calls PayU")
}) as any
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

    afterAll(() => expect(strayPayu).toEqual([]))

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
    const brief = async (opts: { submit?: boolean; prices?: number[] } = {}) => {
      const [weaving, small, packing, dye] = opts.prices ?? [3000, 1500, 10, 400]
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
              steps: [await step("Weaving", weaving), await step("Small weaving", small), await step("Packing", packing), await step("Dye lot", dye, { per_order: true })],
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

    it("🔴 what staff typed stays with its own piece when two have one name and the first is hidden", async () => {
      const b = await ready()
      const [plain, custom] = (await get(b.at)).data.brief.options[0].parts
      await ok(post(`${b.at}/parts/${custom.id}`, { title: plain.title }))
      await ok(post(`${b.at}/quote`, { refill: true }))
      const { made_to_order_lines: lines } = fill(await draftOf(b.draft_id))
      expect(lines[1]).toMatchObject({ title: plain.title, size: custom.size })
      lines[1].unit_weight_grams = 90
      await ok(patch(b.url, { made_to_order_lines: lines }))
      await ok(post(`${b.at}/parts/${plain.id}`, { hidden: true }))
      await ok(post(`${b.at}/quote`, { refill: true }))
      const left = (await draftOf(b.draft_id)).lines
      expect(left[0]).toMatchObject({ title: plain.title, size: custom.size, quoted_unit_weight_grams: 90 })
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
        expect(next.agreed_gst_rate).toBe(5)
        expect((await quotes().listPartnerQuoteLines({ quote_id: next.id })).filter((l: any) => l.charged_once).map((l: any) => l.quantity)).toEqual([1])
        expect((await quotes().retrievePartnerQuote(first.quote.id)).status).toBe("superseded")
        // The new quote sells the same pieces, so they stay.
        expect(await statusOf(line.product_id ?? (await lineOf(next.id)).product_id)).toBe("published")
        const page = (await ok(get(`/store/b2b/quotes/${revision.token}`, store))).quote
        expect(page).toMatchObject({ quantities_fixed: true, delivery_included: true })
        expect(page.compare.explanation).toBe("The price has not changed since this quote was sent.")
      } finally {
        env.restore()
      }
    })

    it("🔴 the draft takes off the deposit the buyer paid with a request, as the quote page does", async () => {
      env.install()
      try {
        await giveWebsite(getContainer, seed)
        await openShop(api, admin.headers, seed)
        const b = await ready()
        expect(b.draft.already_paid).toBe(0)
        const email = `buyer-${b.tag}@example.com`
        const asha = buyer(api, getContainer, env, seed)
        const { id } = await asha.sendPaid({ email })
        // Paid, but no quote answers the request yet: this one would not take it off.
        expect((await draftOf(b.draft_id)).already_paid).toBe(0)
        await ok(post("/partners/quotes", mintBody(seed, { buyer_email: email.toUpperCase(), enquiry_id: id }), { headers: seed.headers }))
        const paid = Number((await asha.depositOf(id)).amount)
        const draft = await draftOf(b.draft_id)
        expect([paid > 0, draft.already_paid]).toEqual([true, paid])

        const { token } = await ok(post(`${b.url}/mint`, {}))
        const { acceptance } = (await ok(get(`/store/b2b/quotes/${token}`, store))).quote
        const total = Math.round(draft.lines.reduce((s: number, l: any) => s + Number(l.agreed_unit_amount) * l.quantity, 0) * 105) / 100
        const { deposit_amount, balance_amount } = quoteAmountDue({ total, already_paid: draft.already_paid, deposit_pct: draft.deposit_pct })
        expect(acceptance).toMatchObject({ total_due: total, already_paid: paid, deposit_amount, balance_amount })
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

    const container = () => getContainer()
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const lineOf = async (quoteId: string, quantity = 20) =>
      (await quotes().listPartnerQuoteLines({ quote_id: quoteId })).find((l: any) => l.quantity === quantity)
    const statusOf = async (productId: string) =>
      (await (container().resolve(Modules.PRODUCT) as any).retrieveProduct(productId, { select: ["id", "status"] })).status
    const sent = async (more: any = {}) => {
      const b = await ready()
      const out = await ok(post(`${b.url}/mint`, {}))
      return { ...b, ...more, quote: out.quote, quoteToken: out.token as string, line: await lineOf(out.quote.id) }
    }
    const again = async (b: { at: string }) => {
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      const url = `/admin/quotes/drafts/${draft_id}`
      await ok(patch(url, { ...fill(await draftOf(draft_id)), destination_postal_code: "400001" }))
      return ok(post(`${url}/mint`, {}))
    }

    it("🔴 a piece made for one buyer is in no partner's discover list, and cannot be copied", async () => {
      const b = await sent()
      const channels: any = container().resolve(Modules.SALES_CHANNEL)
      const link: any = container().resolve(ContainerRegistrationKeys.LINK)
      const partner = { headers: seed.headers }
      const other = await channels.createSalesChannels({ name: `Other shop ${b.tag}` })
      const onSale = (id: string) =>
        link.create({ [Modules.PRODUCT]: { product_id: id }, [Modules.SALES_CHANNEL]: { sales_channel_id: other.id } })
      const make = async (title: string, status = "published") =>
        (
          await ok(
            post("/admin/products", {
              title: `${title} ${b.tag}`, status, options: [{ title: "Size", values: ["One"] }],
              variants: [{ title: "One", options: { Size: "One" }, prices: [{ currency_code: "inr", amount: 900 }] }],
            })
          )
        ).product
      const shown = await make("Shown")
      const hidden = await make("Unlisted")
      const draft = await make("Draft", "draft")
      for (const p of [shown, draft]) await onSale(p.id)

      const discover = async () => {
        const res = await ok(get("/partners/discover/products?limit=50", partner))
        // The list is shuffled, so all of it must be on this page.
        expect(res.count).toBeLessThanOrEqual(50)
        return res.products.map((p: any) => p.id)
      }
      const copy = async (id: string) => (await post(`/partners/discover/products/${id}/copy`, {}, partner)).status
      const mine = [b.line.product_id, hidden.id, draft.id]
      expect((await discover()).filter((id: string) => [...mine, shown.id].includes(id))).toEqual([shown.id])
      expect(await Promise.all(mine.map(copy))).toEqual([404, 404, 404])
      expect(await copy(seed.productId)).toBe(404)
      // Also when somebody puts the piece on sale in a shop.
      await onSale(b.line.product_id)
      expect(await discover()).not.toContain(b.line.product_id)
      expect(await copy(b.line.product_id)).toBe(404)
      expect((await ok(post(`/partners/discover/products/${shown.id}/copy`, {}, partner))).copied_from).toBe(shown.id)
    })

    it("🔴 a save that is refused loses no line and changes nothing", async () => {
      const b = await ready()
      const read = async (id: string) => {
        const d = await draftOf(id)
        return [d.partner_note, d.lines.map((l: any) => [l.title, l.variant_id, l.quantity, l.quoted_unit_weight_grams])]
      }
      const { draft } = await ok(patch(b.url, fill(b.draft, { unit_weight_grams: 180.5 })))
      expect(draft.lines[0].quoted_unit_weight_grams).toBe(181)
      const before = await read(b.draft_id)
      expect((await patch(b.url, { ...fill(b.draft, { quantity: 3_000_000_000 }), partner_note: "Changed" })).status).toBeGreaterThanOrEqual(400)
      expect(await read(b.draft_id)).toEqual(before)

      const plain = (await ok(post("/admin/quotes/drafts", { partner_id: seed.partnerId, destination_country_code: "in", currency_code: "inr" }))).draft
      const url = `/admin/quotes/drafts/${plain.id}`
      const item = { variant_id: seed.variantA.id, quantity: 2, unit_weight_grams: 180.5 }
      expect((await ok(patch(url, { lines: [item] }))).draft.lines[0].quoted_unit_weight_grams).toBe(181)
      const kept = await read(plain.id)
      expect((await patch(url, { lines: [{ ...item, quantity: 3_000_000_000 }], partner_note: "Changed" })).status).toBeGreaterThanOrEqual(400)
      expect(await read(plain.id)).toEqual(kept)
      expect((await patch(b.url, { currency_code: "usd" })).data.message).toContain("agreed in the brief's currency")
      expect((await patch(b.url, { currency_code: "INR" })).status).toBe(200)
    })

    it("🔴 is not sent when the buyer changed the brief since, unless staff say so", async () => {
      const b = await ready()
      await b.send("#112233")
      const res = await post(`${b.url}/mint`, {})
      expect([res.status, res.data.message]).toEqual([400, expect.stringContaining("The buyer changed the brief")])
      expect(await quotes().listPartnerQuotes({ brief_id: b.id, status: "active" })).toEqual([])
      expect(await leftovers(b.tag)).toEqual([0, 0])
      const out = await ok(post(`${b.url}/mint`, { brief_changed_ok: true }))
      expect((await lineOf(out.quote.id)).note).toContain("#aa3344")
    })

    it("🔴 a save, a refill, a discard and the buyer's own save wait until a quote is sent", async () => {
      const b = await ready()
      const locking: any = container().resolve(Modules.LOCKING)
      const waits = async (key: string, run: () => Promise<any>, unchanged: () => Promise<any>, meanwhile = async () => {}) => {
        const before = await unchanged()
        let done = false
        let call!: Promise<any>
        await locking.execute(key, async () => {
          call = run().finally(() => (done = true))
          await pause(1500)
          expect([key, done]).toEqual([key, false])
          expect(await unchanged()).toEqual(before)
          await meanwhile()
        })
        return call
      }
      const draftNow = async () => {
        const d = await draftOf(b.draft_id)
        return [d.partner_note, d.brief_fingerprint, d.lines.map((l: any) => l.id)]
      }
      const key = `quote-draft:${b.draft_id}`
      expect((await waits(key, () => patch(b.url, { partner_note: "Later" }), draftNow)).status).toBe(200)
      expect((await waits(key, () => post(`${b.at}/quote`, { refill: true }), draftNow)).status).toBe(200)
      expect((await waits(key, () => settle(api.delete(b.url, admin)), draftNow)).status).toBe(200)

      const briefNow = async () => (await quotes().retrievePartnerQuoteBrief(b.id)).status
      const late = await waits(
        `quote-brief:${b.id}`,
        () => b.send("#445566").catch((e) => e),
        briefNow,
        () => quotes().updatePartnerQuoteBriefs({ id: b.id, status: "quoted" })
      )
      expect(String(late)).toContain("can no longer be changed")
      expect(await briefNow()).toBe("quoted")
    })

    it("🔴 a draft that could not be removed is still sent only once", async () => {
      const b = await ready()
      const stuck = jest.spyOn(quotes(), "deleteQuoteWithLines").mockRejectedValue(new Error("no"))
      const log = jest.spyOn(container().resolve(ContainerRegistrationKeys.LOGGER) as any, "error")
      let first: any
      try {
        first = await post(`${b.url}/mint`, {})
        expect(first.status).toBe(201)
        expect(log.mock.calls.map(([m]) => String(m))).toContain(`[quote] draft ${b.draft_id} was sent but could not be removed: no`)
        for (const res of [await post(`${b.url}/mint`, {}), await patch(b.url, { partner_note: "x" }), await get(b.url)]) {
          expect([res.status, res.data.message]).toEqual([400, "This draft was already sent as a quote."])
        }
      } finally {
        stuck.mockRestore()
        log.mockRestore()
      }
      expect((await quotes().listPartnerQuotes({ brief_id: b.id, status: "active" })).map((q: any) => q.id)).toEqual([first.data.quote.id])
      // The next quote starts from a fresh draft.
      const next = await post(`${b.at}/quote`, {})
      expect([next.status, next.data.draft_id === b.draft_id]).toEqual([201, false])
    })

    it("🔴 no spelling of the status shows a partner a draft", async () => {
      const b = await ready()
      const partner = { headers: seed.headers }
      const seen = async (q: string) => (await ok(get(`/partners/quotes?limit=100${q}`, partner))).quotes
      for (const q of ["&status=draft", "&status=%20draft", "&status[]=draft", "&status=draft%20", "&status[]=draft&status[]=active", ""]) {
        expect([q, (await seen(q)).filter((x: any) => x.status === "draft")]).toEqual([q, []])
      }
      for (const path of ["", "/adjust", "/revoke"]) {
        const url = `/partners/quotes/${b.draft_id}${path}`
        expect([path, (await (path ? post(url, { partner_note: "x" }, partner) : get(url, partner))).status]).toEqual([path, 404])
      }
      await ok(post(`${b.url}/mint`, {}))
      expect((await seen("&status=active")).some((x: any) => x.brief_id === b.id)).toBe(true)
    })

    it("🔴 its pieces go into a cart only by accepting the quote, also while it is open", async () => {
      const b = await sent()
      const items = [{ variant_id: b.line.variant_id, quantity: 1 }]
      const message = "This piece was made for one quote. Open that quote to order it."
      const refused = async (res: any) => expect(JSON.stringify([res.status, res.data])).toContain(message)
      await refused(await post("/store/carts", { region_id: seed.regionId, items }, store))
      // What a request says about itself opens nothing.
      await refused(await post("/store/carts", { region_id: seed.regionId, items, additional_data: { accepting: true, quote_id: b.quote.id } }, store))
      const { cart } = await ok(post("/store/carts", { region_id: seed.regionId }, store))
      await refused(await post(`/store/carts/${cart.id}/line-items`, items[0], store))
      process.env.STORE_MCP_ENABLE_WRITE = "true"
      const mcp = await post(
        "/store/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_line_item", arguments: { id: cart.id, ...items[0], confirm: true } } },
        { headers: { ...store.headers, accept: "application/json, text/event-stream" } }
      )
      delete process.env.STORE_MCP_ENABLE_WRITE
      expect(JSON.stringify(mcp.data)).toContain(message)
      await ok(post(`/admin/products/${b.line.product_id}/spec`, { accepting_custom_orders: true, options: [{ key: "logo", label: "Logo", values: [{ label: "None" }] }] }))
      await refused(await post(`/store/carts/${cart.id}/made-to-spec`, { ...items[0], options: { logo: "None" } }, store))
      expect((await query().graph({ entity: "cart", fields: ["items.id"], filters: { id: cart.id } })).data[0].items ?? []).toHaveLength(0)
      // Another product still goes in.
      await ok(post(`/store/carts/${cart.id}/line-items`, { variant_id: seed.variantA.id, quantity: 1 }, store))
      await ok(post(`/store/b2b/quotes/${b.quoteToken}/accept`, {}, store))
    })

    it("🔴 takes the pieces of an old quote off sale, but not those of an accepted one", async () => {
      const replaced = await sent()
      const next = await again(replaced)
      expect(await statusOf(replaced.line.product_id)).toBe("draft")
      const newer = await lineOf(next.quote.id)
      expect(await statusOf(newer.product_id)).toBe("published")

      await ok(post(`/admin/quotes/${next.quote.id}/revoke`, { notify_buyer: false }))
      expect(await statusOf(newer.product_id)).toBe("draft")

      const expired = await sent()
      const accepted = await sent()
      await ok(post(`/store/b2b/quotes/${accepted.quoteToken}/accept`, {}, store))
      const late = new Date(Date.now() + 400 * 86400_000)
      await retireOldQuoteProducts(container())
      expect(await statusOf(expired.line.product_id)).toBe("published")
      await retireOldQuoteProducts(container(), null, late)
      expect(await statusOf(expired.line.product_id)).toBe("draft")
      // Accepted after the list was read: the check under its own lock is what keeps it.
      expect(await retireQuoteProducts(container(), accepted.quote.id, late)).toEqual([])
      expect(await statusOf(accepted.line.product_id)).toBe("published")
      await again(accepted)
      expect(await statusOf(accepted.line.product_id)).toBe("published")
    })

    it("🔴 two presses on accept make one cart, and a quote being taken back is not accepted", async () => {
      const b = await sent()
      const accept = () => post(`/store/b2b/quotes/${b.quoteToken}/accept`, {}, store)
      const both = await Promise.all([accept(), accept()])
      expect(both.map((r) => r.status)).toEqual([201, 201])
      expect(both[0].data.acceptance.cart_id).toBe(both[1].data.acceptance.cart_id)
      expect((await query().graph({ entity: "cart", fields: ["id"], filters: { email: `buyer-${b.tag}@example.com` } })).data).toHaveLength(1)

      const c = await sent()
      const locking: any = container().resolve(Modules.LOCKING)
      let late!: Promise<any>
      await locking.execute(`partner-quote:${c.quote.id}`, async () => {
        late = post(`/store/b2b/quotes/${c.quoteToken}/accept`, {}, store)
        await pause(1500)
        await quotes().updatePartnerQuotes({ id: c.quote.id, status: "revoked" })
      })
      const res = await late
      expect([res.status, res.data.message]).toEqual([400, expect.stringContaining("revoked")])
    })

    it("a buyer who accepted the old quote can still pay it, at its own price, after a new one is sent", async () => {
      const b = await sent()
      const { acceptance } = await ok(post(`/store/b2b/quotes/${b.quoteToken}/accept`, {}, store))
      await again(b)
      expect(await quotes().retrievePartnerQuote(b.quote.id)).toMatchObject({ status: "superseded" })
      const cartId = acceptance.cart_id
      const address = { first_name: "Asha", last_name: "Rao", address_1: "1 Test Road", city: "Mumbai", province: "Maharashtra", postal_code: "400001", country_code: "in" }
      await ok(post(`/store/carts/${cartId}`, { shipping_address: address }, store))
      const { data } = await query().graph({ entity: "cart", fields: ["total"], filters: { id: cartId } })
      expect(Number(data[0].total)).toBeCloseTo(20 * 3160.5 + 3 * 1585.5 + 420, 1)
      const pc = await ok(post("/store/payment-collections", { cart_id: cartId }, store))
      await ok(post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" }, store))
      await markSystemSessionPaidOutOfBand(container(), pc.payment_collection.id)
      expect((await ok(post(`/store/carts/${cartId}/complete`, {}, store))).type).toBe("order")
    })

    it("🔴 comes to exactly the total the buyer saw on the brief, also with prices that do not divide", async () => {
      const b = await brief({ prices: [3001.11, 1500.37, 10, 401.03] })
      const page = (await ok(get(`/store/b2b/briefs/${b.token}`, store))).brief.options[0].order
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      const url = `/admin/quotes/drafts/${draft_id}`
      await ok(patch(url, { ...fill(await draftOf(draft_id)), destination_postal_code: "400001" }))
      const { quote, token } = await ok(post(`${url}/mint`, {}))
      const row = await quotes().retrievePartnerQuote(quote.id)
      const cents = (n: unknown) => Math.round(Number(n) * 100) / 100
      expect(page.quantity).toBe(23)
      expect(cents(row.quoted_landed_total)).toBe(page.total_low)
      const { acceptance } = await ok(post(`/store/b2b/quotes/${token}/accept`, {}, store))
      const { data } = await query().graph({ entity: "cart", fields: ["total"], filters: { id: acceptance.cart_id } })
      expect(cents(data[0].total)).toBe(page.total_low)
    })

    it("🔴 a mint that fails after the quote was written leaves nothing of it, and the old quote on offer", async () => {
      const b = await sent()
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      const url = `/admin/quotes/drafts/${draft_id}`
      await ok(patch(url, { ...fill(await draftOf(draft_id)), destination_postal_code: "400001" }))
      const broken = jest.spyOn(quotes(), "updatePartnerQuoteBriefs").mockRejectedValueOnce(new Error("no"))
      try {
        expect((await post(`${url}/mint`, {})).status).toBeGreaterThanOrEqual(400)
        expect(broken).toHaveBeenCalled()
      } finally {
        broken.mockRestore()
      }
      const left = await quotes().listPartnerQuotes({ brief_id: b.id })
      expect(left.map((q: any) => [q.id, q.status]).sort()).toEqual([[b.quote.id, "active"], [draft_id, "draft"]].sort())
      expect(await statusOf(b.line.product_id)).toBe("published")
      expect(await leftovers(b.tag)).toEqual([2, 2])
      expect((await post(`${url}/mint`, {})).status).toBe(201)
    })

    it("refuses a typed delivery price when delivery is included", async () => {
      const b = await ready()
      const res = await post(`${b.url}/mint`, { freight_override_amount: 500 })
      expect([res.status, res.data.message]).toEqual([400, expect.stringContaining("either included in the price or charged on top")])
      expect(await leftovers(b.tag)).toEqual([0, 0])
    })

    it("🔴 keeps what staff typed on the right line when two lines have the same name", async () => {
      const b = await ready()
      const [plain, custom, once] = fill(b.draft).made_to_order_lines
      await quotes().updatePartnerQuoteBriefParts(
        (await quotes().listPartnerQuoteBriefParts({ title: [plain.title, custom.title] })).map((p: any) => ({ id: p.id, title: "Stole" }))
      )
      const typed = [{ ...plain, title: "Stole", unit_weight_grams: 150 }, { ...custom, title: "Stole", unit_weight_grams: 90, hs_code: "6117" }, once]
      await ok(patch(b.url, { made_to_order_lines: typed }))
      await ok(post(`${b.at}/quote`, { refill: true }))
      expect((await draftOf(b.draft_id)).lines.map((l: any) => [l.title, l.quoted_unit_weight_grams, l.hs_code])).toEqual([
        ["Stole", 150, "6214"], ["Stole", 90, "6117"], ["Dye lot", null, null],
      ])
    })

    const AGREED = "The pieces of this order were agreed in your quote."
    const accept = async (token: string) => (await ok(post(`/store/b2b/quotes/${token}/accept`, {}, store))).acceptance.cart_id as string
    const cartOf = async (id: string) =>
      (await query().graph({ entity: "cart", fields: ["id", "total", "region_id", "items.id", "items.variant_id", "items.quantity", "shipping_methods.*"], filters: { id } })).data[0]
    const pieces = async (id: string) => (await cartOf(id)).items.map((i: any) => [i.variant_id, Number(i.quantity)]).sort()
    const tool = async (name: string, args: any) => {
      process.env.STORE_MCP_ENABLE_WRITE = "true"
      const res = await post(
        "/store/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { ...args, confirm: true } } },
        { headers: { ...store.headers, accept: "application/json, text/event-stream" } }
      )
      delete process.env.STORE_MCP_ENABLE_WRITE
      return res
    }
    const says = async (res: any, message: string) => expect(JSON.stringify([res.status, res.data])).toContain(message)
    /** A quote that has nothing to do with a brief. */
    const ordinary = async (more: any = {}) =>
      ok(post("/partners/quotes", mintBody(seed, { buyer_email: `plain-${seed.unique}-${++n}@example.com`, freight_override_amount: 700, freight_basis: "x", ...more }), { headers: seed.headers }))

    it("🔴 nobody adds, changes or removes a piece of an accepted quote, with or without a brief", async () => {
      const { createTestCustomer, getCustomerAuthHeaders } = require("../helpers/create-customer")
      await createTestCustomer(container())
      const buyer = await getCustomerAuthHeaders()
      const other = await ordinary()
      for (const token of [(await sent()).quoteToken, other.token]) {
        const id = await accept(token)
        const before = await pieces(id)
        expect(before.length).toBeGreaterThan(0)
        // The buyer can write the metadata, so clearing it must open nothing.
        await ok(post(`/store/carts/${id}`, { metadata: { quote_id: null } }, store))
        const item = (await cartOf(id)).items[0].id
        const extra = { variant_id: seed.variantA.id, quantity: 1 }
        const line = `/store/carts/${id}/line-items`
        await says(await post(line, extra, store), AGREED)
        await says(await post(`${line}/${item}`, { quantity: 1 }, store), AGREED)
        await says(await post(`${line}/${item}`, { quantity: 0 }, store), AGREED)
        await says(await settle(api.delete(`${line}/${item}`, store)), AGREED)
        await says(await tool("add_line_item", { id, ...extra }), AGREED)
        await says(await tool("update_line_item", { id, line_id: item, quantity: 1 }), AGREED)
        await says(await tool("remove_line_item", { id, line_id: item }), AGREED)
        await ok(post(`/admin/products/${seed.productId}/spec`, { accepting_custom_orders: true, options: [{ key: "logo", label: "Logo", values: [{ label: "None" }] }] }))
        await says(await post(`/store/carts/${id}/made-to-spec`, { ...extra, options: { logo: "None" } }, store), AGREED)
        await says(await post("/store/custom/designs/any/checkout", { cart_id: id }, buyer), AGREED)
        const { region } = await ok(post("/admin/regions", { name: `Other ${++n}`, currency_code: "inr", countries: [] }))
        await says(await post(`/store/carts/${id}`, { region_id: region.id }, store), AGREED)
        expect(await pieces(id)).toEqual(before)
      }
      // A line of the quote's cart cannot be reached through another cart either.
      const mine = await accept((await sent()).quoteToken)
      const { cart } = await ok(post("/store/carts", { region_id: seed.regionId, items: [{ variant_id: seed.variantA.id, quantity: 1 }] }, store))
      const theirs = (await cartOf(mine)).items[0].id
      expect((await settle(api.delete(`/store/carts/${cart.id}/line-items/${theirs}`, store))).status).toBeGreaterThanOrEqual(400)
      expect(await pieces(mine)).toHaveLength(3)
      // An ordinary cart is as free as before.
      await ok(settle(api.delete(`/store/carts/${cart.id}/line-items/${cart.items[0].id}`, store)))
    })

    it("🔴 its cart shows and takes only the delivery that was quoted, by a name the buyer can read", async () => {
      const options = async (id: string) => (await ok(get(`/store/shipping-options?cart_id=${id}`, store))).shipping_options
      const { cart } = await ok(post("/store/carts", { region_id: seed.regionId, shipping_address: { country_code: "in" }, items: [{ variant_id: seed.variantA.id, quantity: 1 }] }, store))
      expect((await options(cart.id)).map((o: any) => o.id)).toContain(seed.shippingOptionId)
      for (const [token, name, amount] of [
        [(await sent()).quoteToken, "Delivery included", 0],
        [(await ordinary()).token, "Delivery", 700],
      ] as const) {
        const id = await accept(token)
        const shown = await options(id)
        expect(shown.map((o: any) => [o.name, Number(o.amount)])).toEqual([[name, amount]])
        expect(JSON.stringify((await ok(get(`/ucp/checkout-sessions/${id}`, { headers: { ...store.headers, "UCP-Agent": "profile=\"https://agent.example/profile\"" } }))))).not.toContain(seed.shippingOptionId)
        await says(await post(`/store/carts/${id}/shipping-methods`, { option_id: seed.shippingOptionId }, store), "Delivery was agreed in your quote")
        await says(await tool("add_shipping_method", { id, option_id: seed.shippingOptionId }), "Delivery was agreed in your quote")
        await ok(post(`/store/carts/${id}/shipping-methods`, { option_id: shown[0].id }, store))
        expect((await cartOf(id)).shipping_methods.map((m: any) => [m.name, Number(m.amount)])).toEqual([[name, amount]])
      }
    })

    const startPaying = async (cartId: string, provider_id = "pp_system_default") => {
      const pc = await post("/store/payment-collections", { cart_id: cartId }, store)
      if (pc.status >= 400) return pc
      return post(`/store/payment-collections/${pc.data.payment_collection.id}/payment-sessions`, { provider_id }, store)
    }
    /** The payment page was opened a while ago (two days, unless said), and left. */
    const leaveOpen = async (cartId: string, set: Record<string, unknown> = {}, minutes = 2 * 24 * 60) => {
      const { data } = await query().graph({ entity: "cart", fields: ["payment_collection.payment_sessions.id"], filters: { id: cartId } })
      const old = new Date(Date.now() - minutes * 60_000)
      await (container().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any)("payment_session")
        .where({ id: data[0].payment_collection.payment_sessions[0].id })
        .update({ created_at: old, updated_at: old, ...set })
    }
    const sessionsOf = async (cartId: string) =>
      (await query().graph({ entity: "cart", fields: ["payment_collection.payment_sessions.*"], filters: { id: cartId } })).data[0].payment_collection?.payment_sessions ?? []
    const complete = (cartId: string) => post(`/store/carts/${cartId}/complete`, {}, store)
    const withAddress = (cartId: string) =>
      ok(post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", last_name: "Rao", address_1: "1 Test Road", city: "Mumbai", province: "Maharashtra", postal_code: "400001", country_code: "in" } }, store))
    const REPLACED = "You accepted a newer quote for these pieces"

    it("🔴 once the newer quote is accepted, the older one can no longer be paid", async () => {
      const b = await sent()
      const old = await accept(b.quoteToken)
      await withAddress(old)
      expect((await startPaying(old)).status).toBe(200)
      await leaveOpen(old)
      const next = await again(b)
      expect((await ok(get(`/store/carts/${old}/quote-terms`, store))).quote_terms.replaced).toBe(false)
      const cart = await accept(next.token)
      expect(await sessionsOf(old)).toEqual([])
      expect((await ok(get(`/store/carts/${old}/quote-terms`, store))).quote_terms.replaced).toBe(true)
      await says(await startPaying(old), REPLACED)
      // PayU's own two ways to start a payment. Neither reaches PayU here: the check comes first.
      const env = { PAYU_CLIENT_ID: "x", PAYU_CLIENT_SECRET: "x", PAYU_MERCHANT_ID: "x" }
      const had = { ...process.env }
      Object.assign(process.env, env)
      try {
        await says(await post("/store/payu/payment-link", { cart_id: old }, store), REPLACED)
        await says(await post("/store/payu/intent", { cart_id: old }, store), REPLACED)
      } finally {
        for (const k of Object.keys(env)) {
          if (had[k] === undefined) delete process.env[k]
          else process.env[k] = had[k]
        }
      }
      // A session that slipped in: the cash provider would say yes to it without any money.
      const { data } = await query().graph({ entity: "cart", fields: ["payment_collection.*"], filters: { id: old } })
      const { id: collection, amount, currency_code } = data[0].payment_collection
      await (container().resolve(Modules.PAYMENT) as any).createPaymentSession(collection, { provider_id: "pp_system_default", amount, currency_code, data: {} })
      await says(await complete(old), REPLACED)
      expect((await ok(get(`/store/carts/${cart}/quote-terms`, store))).quote_terms.replaced).toBe(false)
      expect((await startPaying(cart)).status).toBe(200)
      // The same press again still answers.
      expect(await accept(next.token)).toBe(cart)
    })

    it("🔴 while the older quote may be being paid, or was, no other quote of the brief is sent or accepted", async () => {
      const b = await sent()
      const old = await accept(b.quoteToken)
      await withAddress(old)
      const next = await again(b)
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      const url = `/admin/quotes/drafts/${draft_id}`
      await ok(patch(url, { ...fill(await draftOf(draft_id)), destination_postal_code: "400001" }))

      expect((await startPaying(old)).status).toBe(200)
      const tryAccept = () => post(`/store/b2b/quotes/${next.token}/accept`, {}, store)
      const refusedBoth = async (staff: string, buyer: string) => {
        const [mint, taken] = [await post(`${url}/mint`, {}), await tryAccept()]
        expect([mint.status, mint.data.message, taken.status, taken.data.message]).toEqual([400, expect.stringContaining(staff), 400, expect.stringContaining(buyer)])
        // Nothing of the try is left, so the older one can still be paid.
        expect(await quotes().retrievePartnerQuote(next.quote.id)).toMatchObject({ status: "active", accepted_cart_id: null, accepted_at: null })
        expect((await ok(get(`/store/carts/${old}/quote-terms`, store))).quote_terms.replaced).toBe(false)
      }
      await refusedBoth("may be paying", "may be under way")

      await markSystemSessionPaidOutOfBand(container(), (await query().graph({ entity: "cart", fields: ["payment_collection.id"], filters: { id: old } })).data[0].payment_collection.id)
      const { order } = await ok(complete(old))
      await refusedBoth("already ordered", "already ordered")

      await ok(post(`/admin/orders/${order.id}/cancel`, {}))
      expect((await tryAccept()).status).toBe(201)
    })

    it("🔴 a payment that starts while the newer quote is being accepted is seen", async () => {
      const b = await sent()
      const old = await accept(b.quoteToken)
      await startPaying(old)
      await leaveOpen(old)
      const next = await again(b)
      let late!: Promise<any>
      await (container().resolve(Modules.LOCKING) as any).execute(old, async () => {
        late = post(`/store/b2b/quotes/${next.token}/accept`, {}, store)
        await pause(2500)
        await (container().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any)("payment_session")
          .where({ id: (await sessionsOf(old))[0].id })
          .update({ updated_at: new Date() })
      })
      const res = await late
      expect([res.status, res.data.message]).toEqual([400, expect.stringContaining("may be under way")])
    })

    it("🔴 money that arrives late on the older quote still becomes an order, and staff hear of it", async () => {
      const b = await sent()
      const old = await accept(b.quoteToken)
      await withAddress(old)
      await startPaying(old)
      // PayU cannot take a payment page back.
      await leaveOpen(old, { provider_id: "pp_payu_payu" })
      const next = await again(b)
      await accept(next.token)
      expect(await sessionsOf(old)).toHaveLength(1)
      // The money arrives: this is what PayU's webhook for a paid link runs.
      await leaveOpen(old, { provider_id: "pp_system_default" })
      process.env.PAYU_LINK_COMPLETE_PROVIDER = "pp_system_default"
      const { order_id } = await completeCartFromExternalPayment(container(), old, { source: "payu_link" }).finally(() => {
        delete process.env.PAYU_LINK_COMPLETE_PROVIDER
      })
      expect(order_id).toBeTruthy()
      let told: any[] = []
      for (let i = 0; i < 40 && !told.length; i++) {
        await pause(250)
        told = await (container().resolve(Modules.NOTIFICATION) as any).listNotifications({ idempotency_key: `replaced-quote-order:${order_id}` })
      }
      expect(told).toHaveLength(1)
      expect(told[0]).toMatchObject({ channel: "feed", data: { title: "An order was paid on a replaced quote" } })
    })

    /** PayU's answer about one payment. No request leaves this machine. */
    const payuSays = (answer: (txnid: string) => any) => {
      const real = global.fetch
      const asked: string[] = []
      // Another test may have taken these away again.
      Object.assign(process.env, { PAYU_MERCHANT_KEY: "it_payu_key", PAYU_MERCHANT_SALT: "it_payu_salt" })
      global.fetch = (async (url: any, init: any) => {
        if (!/payu\.in/.test(String(url))) return real(url, init)
        const txnid = new URLSearchParams(init.body).get("var1")!
        asked.push(txnid)
        return new Response(JSON.stringify(answer(txnid)), { status: 200 })
      }) as any
      return {
        asked,
        stop: () => {
          global.fetch = real
        },
      }
    }
    const answered = (status: string) => (txnid: string) => ({ status: 1, transaction_details: { [txnid]: { status, transaction_amount: "1.00" } } })
    const nobodyTried = (txnid: string) => ({ status: 0, msg: "0 out of 1 Transactions Fetched Successfully", transaction_details: { [txnid]: { mihpayid: "Not Found", status: "Not Found" } } })

    it("🔴 a checkout the buyer opened and left does not stop a corrected quote, when PayU says nothing was paid", async () => {
      const b = await sent()
      const old = await accept(b.quoteToken)
      const next = await again(b)
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      const url = `/admin/quotes/drafts/${draft_id}`
      await ok(patch(url, { ...fill(await draftOf(draft_id)), destination_postal_code: "400001" }))
      await startPaying(old)

      const cases: [string, number, (txnid: string) => any, string, string][] = [
        ["unpaid and fresh", 29, nobodyTried, "Try again in 30 minutes.", "may be under way"],
        ["pending", 40, answered("pending"), "could not say", "may be under way"],
        ["dropped at the bank", 40, answered("dropped"), "could not say", "may be under way"],
        ["paid", 40, answered("success"), "The buyer paid", "already paid"],
        ["an answer that is an error", 40, () => ({ status: 0, msg: "Invalid Hash." }), "could not say", "may be under way"],
        ["not reached", 40, () => { throw new Error("connect timeout") }, "could not say", "may be under way"],
      ]
      for (const [what, minutes, answer, staff, buyer] of cases) {
        await leaveOpen(old, { provider_id: "pp_payu_payu", data: JSON.stringify({ txnid: "medusa_1" }) }, minutes)
        const payu = payuSays(answer)
        try {
          const [mint, taken] = [await post(`${url}/mint`, {}), await post(`/store/b2b/quotes/${next.token}/accept`, {}, store)]
          expect([what, mint.status, mint.data.message]).toEqual([what, 400, expect.stringContaining(staff)])
          expect([what, taken.status, taken.data.message]).toEqual([what, 400, expect.stringContaining(buyer)])
          expect([what, mint.data.message]).toEqual([what, expect.not.stringContaining("tomorrow")])
          expect([what, payu.asked.length > 0]).toEqual([what, !["unpaid and fresh"].includes(what)])
        } finally {
          payu.stop()
        }
        expect(await sessionsOf(old)).toHaveLength(1)
      }
      // No account to ask with: that is no answer either.
      delete process.env.PAYU_MERCHANT_KEY
      expect((await post(`${url}/mint`, {})).data.message).toContain("could not say")

      const payu = payuSays(nobodyTried)
      try {
        const sentNow = await ok(post(`${url}/mint`, {}))
        expect((await post(`/store/b2b/quotes/${sentNow.token}/accept`, {}, store)).status).toBe(201)
        expect(payu.asked).toEqual(["medusa_1", "medusa_1"])
      } finally {
        payu.stop()
      }
      // PayU cannot take its page back, so its session stays for money that still comes.
      expect(await sessionsOf(old)).toHaveLength(1)
      await says(await startPaying(old), REPLACED)
    })

    it("🔴 a card page left open is cancelled at Stripe before the newer quote takes over, unless it was just charged", async () => {
      const b = await sent()
      const old = await accept(b.quoteToken)
      const next = await again(b)
      const tryAccept = () => post(`/store/b2b/quotes/${next.token}/accept`, {}, store)
      expect((await startPaying(old, "pp_stripe_stripe")).status).toBe(200)
      const intent = (await sessionsOf(old))[0].data.id
      const states: [string, number, string][] = [
        ["requires_payment_method", 10, "may be under way"],
        ["requires_action", 40, "may be under way"],
        ["processing", 40, "may be under way"],
        ["succeeded", 40, "already paid"],
      ]
      for (const [status, minutes, message] of states) {
        await leaveOpen(old, {}, minutes)
        stripeFake.get(intent).status = status as any
        const res = await tryAccept()
        expect([status, res.status, res.data.message]).toEqual([status, 400, expect.stringContaining(message)])
        expect([status, stripeFake.get(intent).status]).toEqual([status, status])
      }
      // The card goes through between our question and the cancel.
      stripeFake.get(intent).status = "requires_payment_method"
      const providers = (container().resolve(Modules.PAYMENT) as any).paymentProviderService_
      const race = jest.spyOn(providers, "cancelPayment").mockImplementationOnce(async () => {
        stripeFake.succeed(intent)
        return {}
      })
      // Our Connect provider deletes a session without a word when its cancel failed.
      const silent = jest.spyOn(providers, "deleteSession").mockImplementationOnce(async () => ({}))
      const raced = await tryAccept()
      race.mockRestore()
      silent.mockRestore()
      expect([raced.status, raced.data.message]).toEqual([400, expect.stringContaining("may be under way")])
      expect((await sessionsOf(old)).map((x: any) => x.data.id)).toEqual([intent])

      stripeFake.get(intent).status = "requires_payment_method"
      const taken = await tryAccept()
      expect([taken.status, taken.data.message]).toEqual([201, undefined])
      expect(stripeFake.get(intent).status).toBe("canceled")
      expect(await sessionsOf(old)).toEqual([])
    })

    it("🔴 names the open quotes a new one will end, before it is sent", async () => {
      const b = await ready()
      expect(b.draft.ends_quotes).toEqual([])
      const email = `buyer-${b.tag}@example.com`
      const open = await ordinary({ buyer_email: email.toUpperCase() })
      await ordinary()
      const shown = (await draftOf(b.draft_id)).ends_quotes
      expect(shown.map((q: any) => [q.id, q.title, q.currency_code])).toEqual([[open.quote.id, null, "inr"]])
      expect(shown[0].total).toBeGreaterThan(0)
      await ok(post(`${b.url}/mint`, {}))
      expect((await quotes().retrievePartnerQuote(open.quote.id)).status).toBe("superseded")
      // The next quote of this brief says it ends this one, by the brief's name.
      const next = (await ok(post(`${b.at}/quote`, {}))).draft_id
      expect((await draftOf(next)).ends_quotes.map((q: any) => q.title)).toEqual([`Stoles ${b.tag}`])
    })
  })
})
