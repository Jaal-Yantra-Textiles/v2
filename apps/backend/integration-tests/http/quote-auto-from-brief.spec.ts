/**
 * A brief whose quote goes out by itself, and what the maker charges us (#2608).
 *
 * Nobody looks at such a quote before the buyer, so most of this tries to get
 * one sent that should have waited.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-auto-from-brief
 */
import { Modules } from "@medusajs/framework/utils"
import { createTaxRegionsWorkflow } from "@medusajs/medusa/core-flows"

import { autoQuoteBrief } from "../../src/lib/quotes/auto-quote"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { installStripeStub } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
jest.setTimeout(400_000)

const COST = 777.13

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("a quote that sends itself", () => {
    let seed: QuoteFixture
    let admin: any
    let partner: any
    let store: { headers: Record<string, string> }
    let n = 0
    const quotes = () => getContainer().resolve(PARTNER_QUOTE_MODULE) as any
    const rates = () => getContainer().resolve(PARTNER_CAPABILITY_MODULE) as any
    const settle = (p: Promise<any>) => p.catch((e: any) => e.response)
    const post = (url: string, body: any, opts: any = admin) => settle(api.post(url, body, opts))
    const get = (url: string, opts: any = admin) => settle(api.get(url, opts))
    const ok = async (p: Promise<any>) => {
      const res = await p
      if (res.status >= 400) throw new Error(`${res.status}: ${JSON.stringify(res.data)}`)
      return res.data
    }

    beforeEach(() => {
      process.env.QUOTE_BRIEF_AUTO_SEND = "true"
    })
    afterAll(() => {
      delete process.env.QUOTE_BRIEF_AUTO_SEND
    })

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
      partner = { headers: seed.headers }
      await (container.resolve(PARTNER_MODULE) as any).updatePartners({ id: seed.partnerId, storefront_domain: `auto-${seed.unique}.example.com` })
      const tax: any = container.resolve(Modules.TAX)
      const [region] = await tax.listTaxRegions({ country_code: "in", parent_id: null })
      if (region) await tax.updateTaxRegions({ id: region.id, provider_id: "tp_in-gst_in-gst" })
      else {
        await createTaxRegionsWorkflow(container).run({
          input: [{ country_code: "in", provider_id: "tp_in-gst_in-gst", default_tax_rate: { name: "India GST", code: "IN-GST", rate: 5 } } as any],
        })
      }
    })

    const rate = async (low: number, more: any = {}) =>
      (
        await rates().createPartnerCapabilityRates({
          partner_id: seed.partnerId, technique: "handloom_weaving", unit: "piece", price_low: low, currency_code: "inr",
          tax_basis: "gst_exclusive", source: "admin_estimate", status: "confirmed", observed_at: new Date(), kind: "sell", ...more,
        })
      ).id as string

    /** 24 stoles at 1,750 and a dye lot of 350: 42,350, and 44,467.50 with GST. Everything is set for it to go. */
    const brief = async (opts: { on?: boolean; weaving?: any; country?: string; terms?: any; part?: any } = {}) => {
      const tag = `${seed.unique}-a${++n}`
      const weavingRate = await rate(1750, opts.weaving)
      const { brief: made } = await ok(
        post("/admin/quote-briefs", {
          partner_id: seed.partnerId,
          title: `Stoles ${tag}`,
          buyer_email: `auto-${tag}@example.com`,
          recipient_name: "Test Buyer",
          destination_country_code: opts.country ?? "in",
          currency_code: "inr",
          options: [
            {
              title: "Plain",
              steps: [
                { label: "Weaving", choices: [{ partner_id: seed.partnerId, rate_id: weavingRate }] },
                { label: "Dye lot", per_order: true, choices: [{ partner_id: seed.partnerId, rate_id: await rate(350) }] },
              ],
            },
          ],
          questions: [
            { key: "plain_colours", label: "Colours", kind: "colours", required: true, options: ["Red #aa3344"] },
            { key: "notes", label: "Anything else?", kind: "long_text" },
          ],
        })
      )
      const at = `/admin/quote-briefs/${made.id}`
      const option = made.options[0]
      const { part_id } = await ok(
        post(`${at}/options/${option.id}/parts`, {
          title: `Plain ${tag}`, quantity: 24, min_quantity: 5, size: "70 x 200 cm", unit_weight_grams: 120, hs_code: "6214", handmade_shawl: true, ...opts.part,
        })
      )
      await ok(post(`${at}/steps/${option.steps[0].id}`, { part_id }))
      await ok(post(`${at}/questions/${made.questions[0].id}`, { part_id, must_add_up: true }))
      await ok(
        post(at, {
          gst_rate: 5, delivery_included: true, deposit_pct: 50, destination_postal_code: "400001", destination_city: "Mumbai",
          auto_quote: opts.on ?? true, auto_quote_max_total: 50000, ...opts.terms,
        })
      )
      const { url } = await ok(post(`${at}/open`, {}))
      const token = String(url).split("/briefs/")[1].split("?")[0]
      const page = async () => (await ok(get(`/store/b2b/briefs/${token}`, store))).brief
      const send = async (more: any = {}) =>
        post(
          `/store/b2b/briefs/${token}`,
          {
            answers: { plain_colours: [{ hex: "#aa3344", name: "Red", quantity: 24 }], ...more.answers },
            selected_option_ids: [option.id],
            price_version: "price_version" in more ? more.price_version : (await page()).price_version,
            submit: true,
          },
          store
        )
      return { id: made.id as string, at, tag, token, page, send, weavingRate, choiceId: option.steps[0].choices[0].id as string }
    }
    type Brief = Awaited<ReturnType<typeof brief>>

    const read = async (b: Brief) => (await ok(get(b.at))).brief
    /** The outcome staff see, once there is a new one. */
    const outcome = async (b: Brief, after?: string) => {
      for (let i = 0; i < 150; i++) {
        const { auto_quote_result } = await read(b)
        if (auto_quote_result && auto_quote_result.at !== after) return auto_quote_result
        await new Promise((r) => setTimeout(r, 200))
      }
      throw new Error("no outcome")
    }
    const made = async (b: Brief) => quotes().listPartnerQuotes({ brief_id: b.id })
    const bells = async (b: Brief) =>
      (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ channel: "feed" }, { take: 1000 })).filter(
        (x: any) => x.data?.metadata?.brief_id === b.id && String(x.data.metadata.kind).startsWith("auto_quote")
      )
    const expectHeld = async (b: Brief, reason: string, after?: string) => {
      const out = await outcome(b, after)
      expect(out.reasons.join("\n")).toContain(reason)
      expect(out.quote_id).toBeNull()
      expect((await read(b)).status).toBe("submitted")
      return out
    }

    it("is off unless staff turn it on", async () => {
      const b = await brief({ on: false })
      expect((await b.send()).status).toBe(200)
      expect(await autoQuoteBrief(getContainer(), b.id)).toBeNull()
      expect(await made(b)).toEqual([])
      expect(await read(b)).toMatchObject({ status: "submitted", auto_quote: false, auto_quote_result: null })
    })

    it("🔴 emails nobody until the server allows it, whatever the brief says", async () => {
      for (const value of [undefined, "", "false", "1"]) {
        if (value === undefined) delete process.env.QUOTE_BRIEF_AUTO_SEND
        else process.env.QUOTE_BRIEF_AUTO_SEND = value
        const b = await brief()
        await ok(b.send())
        expect(await outcome(b)).toMatchObject({ quote_id: null, reasons: ["Sending by itself is not switched on for JYT yet. Send this quote yourself."] })
        expect((await read(b)).status).toBe("submitted")
        expect(await quotes().listPartnerQuotes({ brief_id: b.id })).toEqual([])
      }
    })

    it("🔴 sends one quote at the prices the buyer saw, also when they press twice", async () => {
      const b = await brief()
      const seen = (await b.page()).options[0].order
      const both = await Promise.all([b.send(), b.send()])
      expect(both.map((r) => r.status)).toContain(200)
      const out = await outcome(b)
      const [quote, ...more] = await made(b)
      expect(more).toEqual([])
      expect(out.quote_id).toBe(quote.id)
      expect(Number(quote.quoted_landed_total)).toBeCloseTo(seen.total_low, 2)
      expect(seen.total_low).toBe(44467.5)
      expect(quote).toMatchObject({ status: "active", deposit_pct: 50, delivery_included: true, destination_postal_code: "400001", agreed_gst_rate: 5 })
      expect(await read(b)).toMatchObject({ status: "quoted", quote_id: quote.id })
      const [event] = await quotes().listPartnerQuoteEvents({ quote_id: quote.id, type: "minted" })
      expect(event).toMatchObject({ actor_type: "system", actor_id: null })

      expect(await autoQuoteBrief(getContainer(), b.id)).toBeNull()
      expect(await made(b)).toHaveLength(1)
      expect(await bells(b)).toEqual([expect.objectContaining({ data: expect.objectContaining({ title: expect.stringContaining("Quote sent by itself") }) })])
    })

    it("🔴 waits, and says why, whenever something is not certain", async () => {
      const cases: Array<[string, Parameters<typeof brief>[0], any?]> = [
        ["the rate is not marked as what we sell at", { weaving: { kind: null } }],
        ["has not confirmed this price", { weaving: { status: "proposed" } }],
        ["is old", { weaving: { observed_at: new Date(Date.now() - 200 * 86_400_000) } }],
        ["not marked as a price before GST", { weaving: { tax_basis: "gst_inclusive" } }],
        ["not marked as a price before GST", { weaving: { tax_basis: "unknown" } }],
        ["the price is in USD", { weaving: { currency_code: "usd" } }],
        ["the rate is not for 24 pieces", { weaving: { min_qty: 50 } }],
        ["the price depends on the maker", { weaving: { price_high: 2100 } }],
        ["above the highest total of 40000", { terms: { auto_quote_max_total: 40000 } }],
        ["no highest total", { terms: { auto_quote_max_total: null } }],
        ["no email address", { terms: { buyer_email: null } }],
        ["no delivery postcode", { terms: { destination_postal_code: null } }],
        ["no GST rate", { terms: { gst_rate: null } }],
        ["Delivery is not in the prices", { terms: { delivery_included: false } }],
        ["fill in the weight", { part: { unit_weight_grams: null } }],
        ["GST is 18% for this price", { weaving: { price_low: 2600 }, part: { handmade_shawl: false }, terms: { auto_quote_max_total: 90000 } }],
        ["wrote their own words", {}, { answers: { notes: "Please add a logo" } }],
        ["did not say which prices it showed", {}, { price_version: undefined }],
        ["A price changed after the buyer opened the page", {}, { price_version: `${"0".repeat(64)}:inr` }],
        ["The buyer saw prices in AUD", {}, { price_version: `${"0".repeat(64)}:aud` }],
      ]
      for (const [reason, opts, sent] of cases) {
        const b = await brief(opts)
        expect((await b.send(sent)).status).toBe(200)
        await expectHeld(b, reason)
        // No draft is left behind for staff to trip over.
        expect(await made(b)).toEqual([])
        expect(await bells(b)).toHaveLength(1)
      }
    })

    it("a rate that changes while the buyer reads the page is not the price they get", async () => {
      const b = await brief()
      const { price_version } = await b.page()
      await rates().updatePartnerCapabilityRates({ id: b.weavingRate, price_low: 1200 })
      await b.send({ price_version })
      const first = await expectHeld(b, "A price changed after the buyer opened the page")
      // They look again and send again: now both sides mean the same price.
      await b.send()
      expect((await outcome(b, first.at)).quote_id).toBeTruthy()
    })

    it("goes with notes when staff said so, and never copies them onto the quote", async () => {
      const b = await brief({ terms: { auto_quote_with_notes: true } })
      await b.send({ answers: { notes: "Our limit is 9999" } })
      expect((await outcome(b)).quote_id).toBeTruthy()
      expect(JSON.stringify(await made(b))).not.toContain("9999")
    })

    it("🔴 a brief sent again after its quote never gets a second one by itself", async () => {
      const b = await brief()
      await b.send()
      const first = await outcome(b)
      await ok(post(`/admin/quotes/${first.quote_id}/revoke`, {}))
      await ok(post(b.at, { status: "submitted", quote_id: null }))
      expect((await b.send()).status).toBe(200)
      await expectHeld(b, "already had a quote", first.at)
      expect(await made(b)).toHaveLength(1)
    })

    it("🔴 never ends another open quote of the same buyer", async () => {
      const first = await brief()
      await first.send()
      const { quote_id } = await outcome(first)
      const { email_sent_to } = await quotes().retrievePartnerQuote(quote_id)
      const second = await brief({ terms: { buyer_email: String(email_sent_to).toUpperCase() } })
      await second.send()
      await expectHeld(second, "This buyer has another open quote")
      expect((await quotes().retrievePartnerQuote(quote_id)).status).toBe("active")
    })

    it("leaves a draft staff are working on alone", async () => {
      const b = await brief({ on: false })
      await b.send()
      const { draft_id } = await ok(post(`${b.at}/quote`, {}))
      // A new draft starts with what staff typed on the brief.
      expect((await ok(get(`/admin/quotes/drafts/${draft_id}`))).draft).toMatchObject({ destination_postal_code: "400001", destination_city: "Mumbai", problems: [], gst_problems: [] })
      await ok(post(b.at, { auto_quote: true }))
      await b.send()
      await expectHeld(b, "A draft quote is already open")
      expect((await made(b)).map((q: any) => [q.id, q.status])).toEqual([[draft_id, "draft"]])
    })

    it("🔴 a quote that cannot be made leaves the brief sent, nothing half made, and tells staff", async () => {
      // No region sells to this country in rupees, so the last step refuses.
      const b = await brief({ country: "lk" })
      await b.send()
      await expectHeld(b, "The quote could not be made")
      expect(await made(b)).toEqual([])
      expect(await (getContainer().resolve(Modules.PRODUCT) as any).listProducts({ title: [`Plain ${b.tag}`] })).toEqual([])
      expect(await (getContainer().resolve(DESIGN_MODULE) as any).listDesigns({ name: [`Plain ${b.tag}`] })).toEqual([])
    })

    describe("what the maker charges us", () => {
      it("🔴 gives staff the margin, and reaches no page of the buyer", async () => {
        const b = await brief()
        const costId = await rate(COST, { kind: "maker_cost", notes: "SECRET-NOTE" })
        const { brief: saved } = await ok(post(`${b.at}/choices/${b.choiceId}`, { cost_rate_id: costId }))
        const [style] = saved.options
        expect(style.steps[0].choices[0]).toMatchObject({ cost_rate_id: costId, cost: { low: COST } })
        // The dye lot has no cost yet, so the margin is not the whole story.
        expect(style.margin).toMatchObject({ cost_low: 18651.12, margin_low: 23698.88, percent_low: 56, missing: ["Dye lot"] })

        const bodies: any[] = [await b.page()]
        bodies.push((await ok(get(`/store/b2b/briefs/${b.token}?country=au`, store))).brief)
        const sent = await b.send()
        expect(sent.status).toBe(200)
        bodies.push(sent.data)
        const file = { question_key: "nope", name: "a.png", type: "image/png", content_base64: "aGk=" }
        bodies.push((await post(`/store/b2b/briefs/${b.token}/files`, file, store)).data)
        const { quote_id } = await outcome(b)
        // The address of a quote is known once, at the mint, so staff make one more here.
        await ok(post(`/admin/quotes/${quote_id}/revoke`, {}))
        const { draft_id } = await ok(post(`${b.at}/quote`, {}))
        const { token } = await ok(post(`/admin/quotes/drafts/${draft_id}/mint`, {}))
        bodies.push(await ok(get(`/store/b2b/quotes/${token}`, store)))
        bodies.push(await ok(post(`/store/b2b/quotes/${token}/accept`, {}, store)))
        const secrets = [String(COST), "18651.12", costId, b.weavingRate, "SECRET-NOTE", "cost_rate", "margin", "maker_cost", "auto_quote", "seen_price", "tax_basis"]
        bodies.forEach((body, i) => {
          const text = JSON.stringify(body)
          // The quote's own pages do say where it goes and what a piece weighs.
          const found = [...secrets, ...(i < 4 ? ["400001", "unit_weight_grams", "handmade_shawl"] : [])].filter((x) => text.includes(x))
          expect([i, found]).toEqual([i, []])
        })
      })

      it("🔴 each number stays on its own side", async () => {
        const b = await brief()
        const cost = await rate(COST, { kind: "maker_cost" })
        const sell = await rate(4321, { kind: "sell" })
        const plain = await rate(1234, { kind: null })
        const choice = `${b.at}/choices/${b.choiceId}`
        expect((await post(choice, { rate_id: cost })).data.message).toContain("what the maker charges us")
        expect((await post(choice, { cost_rate_id: sell })).data.message).toContain("what we sell at")
        await ok(post(choice, { rate_id: plain, cost_rate_id: plain }))

        // Relabelled later: it leaves the buyer's page at once.
        await ok(post(`/admin/partners/${seed.partnerId}/capability-rates/${plain}`, { kind: "maker_cost" }))
        const page = await b.page()
        expect(page.options[0].steps[0].choices[0].estimate).toBeNull()
        expect(JSON.stringify(page)).not.toContain("1234")
        await ok(post(`/admin/partners/${seed.partnerId}/capability-rates/${plain}`, { kind: null }))

        // The maker sees and changes their own numbers, never ours.
        const own = (await ok(get("/partners/capabilities/rates", partner))).rates.map((r: any) => r.id)
        expect(own).toEqual(expect.arrayContaining([cost, plain]))
        expect(own).not.toContain(sell)
        expect((await post(`/partners/capabilities/rates/${sell}`, { price_low: 1 }, partner)).status).toBe(404)
        expect((await settle(api.delete(`/partners/capabilities/rates/${sell}`, partner))).status).toBe(404)
        expect(Number((await rates().retrievePartnerCapabilityRate(sell)).price_low)).toBe(4321)
        // Nor can they say what a number means.
        await post(`/partners/capabilities/rates/${plain}`, { price_low: 1235, kind: "sell" }, partner)
        expect((await rates().retrievePartnerCapabilityRate(plain)).kind).toBeNull()

        // Staff see every kind, and which it is.
        const listed = (await ok(get(`/admin/partners/${seed.partnerId}/capability-rates`))).rates
        expect(Object.fromEntries(listed.map((r: any) => [r.id, r.kind]))).toMatchObject({ [cost]: "maker_cost", [sell]: "sell", [plain]: null })
        const only = (await ok(get(`/admin/partners/${seed.partnerId}/capability-rates?kind=sell`))).rates
        expect(new Set(only.map((r: any) => r.kind))).toEqual(new Set(["sell"]))
        const found = (await ok(get("/admin/capabilities/search?technique=handloom_weaving"))).partners.find((p: any) => p.partner.id === seed.partnerId)
        expect(found.rates.find((r: any) => r.id === cost).kind).toBe("maker_cost")
      })
    })
  })
})
