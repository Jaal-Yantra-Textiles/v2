/**
 * Brief extras follow the buyer across styles, and a per-colour extra is
 * charged once for the order, not once per stole (Richa's brief, #2608).
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-extras-carry
 */
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("brief extras across styles", () => {
    let seed: QuoteFixture
    let headers: Record<string, any>
    let storeHeaders: Record<string, string>

    const rate = (low: number, technique: string, unit = "piece") =>
      getContainer()
        .resolve<any>(PARTNER_CAPABILITY_MODULE)
        .createPartnerCapabilityRates({
          partner_id: seed.partnerId,
          technique,
          unit,
          price_low: low,
          price_high: null,
          currency_code: "inr",
          tax_basis: "unknown",
          source: "partner_quoted",
          status: "confirmed",
          observed_at: new Date(),
        })

    beforeAll(async () => {
      await createAdminUser(getContainer())
      headers = await getAuthHeaders(api)
      seed = await setupQuoteFixture(api, getContainer)
      storeHeaders = { "x-publishable-api-key": seed.publishableKey }
      // A buyer link is built on the lead partner's own shop address.
      await getContainer()
        .resolve<any>(PARTNER_MODULE)
        .updatePartners({ id: seed.partnerId, storefront_domain: `brief-${seed.unique}.cicilabel.com` })
    })

    /** POST that shows the server's message when it refuses, instead of a bare "status code 400". */
    const post = async (url: string, body: any, opts: any) => {
      const res = await api.post(url, body, opts).catch((e: any) => e.response)
      if (res.status >= 400) throw new Error(`${url} → ${res.status}: ${JSON.stringify(res.data)}`)
      return res
    }

    /** Two styles, each a stole plus "Your colour" (once per order) and a GI extra. Opened. */
    const openBrief = async () => {
      const plain = await rate(5000, "handloom_weaving")
      const hand = await rate(9000, "handloom_weaving")
      const colour = await rate(500, "natural_dyeing", "colour")
      const gi = await rate(500, "finishing")
      const extras = [
        { label: "Your colour", technique: "natural_dyeing", optional: true, per_order: true, choices: [{ partner_id: seed.partnerId, rate_id: colour.id }] },
        { label: "GI tag and certificate", technique: "finishing", optional: true, choices: [{ partner_id: seed.partnerId, rate_id: gi.id }] },
      ]
      const created = await post(
        "/admin/quote-briefs",
        {
          partner_id: seed.partnerId,
          title: `Stoles ${Date.now()}`,
          destination_country_code: "in",
          currency_code: "inr",
          options: [
            { title: "Mill spun", steps: [{ label: "Plain stole", technique: "handloom_weaving", choices: [{ partner_id: seed.partnerId, rate_id: plain.id }] }, ...extras] },
            { title: "Hand spun", steps: [{ label: "Hand spun stole", technique: "handloom_weaving", choices: [{ partner_id: seed.partnerId, rate_id: hand.id }] }, ...extras] },
          ],
        },
        headers
      )
      const brief = created.data.brief
      const opened = await post(`/admin/quote-briefs/${brief.id}/open`, {}, headers)
      const token = String(opened.data.url).split("/briefs/")[1]
      expect(token).toBeTruthy()
      return { brief, token }
    }

    const step = (option: any, label: string) => option.steps.find((s: any) => s.label === label)

    it("ticks the same extra on every style, and unticks it everywhere", async () => {
      const { brief, token } = await openBrief()
      const [mill, hand] = brief.options
      const on = await post(`/store/b2b/briefs/${token}`, { step_included: { [step(mill, "Your colour").id]: true } }, { headers: storeHeaders })
      const [onMill, onHand] = on.data.brief.options
      expect(step(onMill, "Your colour").included).toBe(true)
      expect(step(onHand, "Your colour").included).toBe(true)
      // A different extra is left alone.
      expect(step(onHand, "GI tag and certificate").included).toBe(false)

      // Read the rows back.
      const rows = await getContainer().resolve<any>(PARTNER_QUOTE_MODULE).listPartnerQuoteBriefSteps({ id: [step(mill, "Your colour").id, step(hand, "Your colour").id] })
      expect(rows.map((r: any) => r.buyer_included)).toEqual([true, true])

      const off = await post(`/store/b2b/briefs/${token}`, { step_included: { [step(hand, "Your colour").id]: false } }, { headers: storeHeaders })
      for (const o of off.data.brief.options) expect(step(o, "Your colour").included).toBe(false)
    })

    it("does not touch another brief's extras", async () => {
      const a = await openBrief()
      const b = await openBrief()
      await post(`/store/b2b/briefs/${a.token}`, { step_included: { [step(a.brief.options[0], "Your colour").id]: true } }, { headers: storeHeaders })
      const rows = await getContainer().resolve<any>(PARTNER_QUOTE_MODULE).listPartnerQuoteBriefSteps({ id: b.brief.options.map((o: any) => step(o, "Your colour").id) })
      expect(rows.every((r: any) => r.buyer_included === false)).toBe(true)
    })

    it("charges the colour once for the order, not per stole", async () => {
      const { brief, token } = await openBrief()
      const res = await post(
        `/store/b2b/briefs/${token}`,
        { answers: { quantity: 5 }, step_included: { [step(brief.options[0], "Your colour").id]: true } },
        { headers: storeHeaders }
      )
      const e = res.data.brief.options[0].estimate
      expect(e.per_piece_low).toBe(5000)
      expect(e.once_low).toBe(500)
      expect(e.total_low).toBe(5000 * 5 + 500)
      expect(step(res.data.brief.options[0], "Your colour").per_order).toBe(true)
    })

    it("lets an admin switch a live step to once per order", async () => {
      const { brief } = await openBrief()
      const gi = step(brief.options[0], "GI tag and certificate")
      const res = await post(`/admin/quote-briefs/${brief.id}/steps/${gi.id}`, { per_order: true }, headers)
      expect(step(res.data.brief.options[0], "GI tag and certificate").per_order).toBe(true)
      const [row] = await getContainer().resolve<any>(PARTNER_QUOTE_MODULE).listPartnerQuoteBriefSteps({ id: gi.id })
      expect(row.per_order).toBe(true)
    })
  })
})
