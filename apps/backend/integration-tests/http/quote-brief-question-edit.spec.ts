/**
 * Rewording a question on a live brief (#2608: the old "GI tag and Pashmina
 * certificate, about ₹500 a stole" question was wrong once GI and the fibre
 * certificate split). Same link; her answer stays; key and kind never change.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-question-edit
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

  describe("editing a brief question", () => {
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

    /** A brief with one style: a ₹5,000 stole plus an optional ₹500 colour. Opened, so it has a link. */
    const openBrief = async () => {
      const stole = await rate(5000, "handloom_weaving")
      const colour = await rate(500, "natural_dyeing", "colour")
      const created = await post(
        "/admin/quote-briefs",
        {
          partner_id: seed.partnerId,
          title: `Stoles ${Date.now()}`,
          destination_country_code: "in",
          currency_code: "inr",
          options: [
            {
              title: "Plain",
              steps: [
                { label: "Plain stole", technique: "handloom_weaving", choices: [{ partner_id: seed.partnerId, rate_id: stole.id }] },
                { label: "Your colour", technique: "natural_dyeing", optional: true, choices: [{ partner_id: seed.partnerId, rate_id: colour.id }] },
              ],
            },
          ],
        },
        headers
      )
      expect(created.status).toBe(201)
      const brief = created.data.brief
      const opened = await post(`/admin/quote-briefs/${brief.id}/open`, {}, headers)
      const token = String(opened.data.url).split("/briefs/")[1]
      expect(token).toBeTruthy()
      return { brief, token, url: opened.data.url as string }
    }

    const questionNamed = (brief: any, key: string) => brief.questions.find((q: any) => q.key === key)

    it("rewords a question on her link and keeps her answer", async () => {
      const { brief, token } = await openBrief()
      const quantity = questionNamed(brief, "quantity")
      expect(quantity).toBeTruthy()
      await post(`/store/b2b/briefs/${token}`, { answers: { quantity: 7 } }, { headers: storeHeaders })

      const res = await post(
        `/admin/quote-briefs/${brief.id}/questions/${quantity.id}`,
        { label: "How many stoles in all?", help: "One stole minimum." },
        headers
      )
      expect(questionNamed(res.data.brief, "quantity")).toMatchObject({ label: "How many stoles in all?", help: "One stole minimum." })

      const view = await api.get(`/store/b2b/briefs/${token}`, { headers: storeHeaders })
      expect(questionNamed(view.data.brief, "quantity")).toMatchObject({ label: "How many stoles in all?", answer: 7 })
    })

    it("a question limited to one style hides from the others and never blocks sending them", async () => {
      // Two styles: a ready piece (quantity only) and a made-to-order one.
      const created = await post(
        "/admin/quote-briefs",
        {
          partner_id: seed.partnerId,
          title: `Two styles ${Date.now()}`,
          destination_country_code: "in",
          currency_code: "inr",
          options: [
            { title: "Ready", steps: [{ label: "Ready stole", choices: [{ partner_id: seed.partnerId }] }] },
            { title: "Made for you", steps: [{ label: "Woven stole", choices: [{ partner_id: seed.partnerId }] }] },
          ],
          questions: [
            { key: "quantity", label: "How many?", kind: "number", required: true },
            { key: "colour", label: "Which colour?", kind: "text", required: true },
          ],
        },
        headers
      )
      const brief = created.data.brief
      const [ready, made] = brief.options
      const opened = await post(`/admin/quote-briefs/${brief.id}/open`, {}, headers)
      const token = String(opened.data.url).split("/briefs/")[1]

      const colour = questionNamed(brief, "colour")
      const res = await post(`/admin/quote-briefs/${brief.id}/questions/${colour.id}`, { option_ids: [made.id] }, headers)
      expect(questionNamed(res.data.brief, "colour").option_ids).toEqual([made.id])

      // Ready style: colour is not hers to answer, so quantity alone sends it.
      const sent = await post(
        `/store/b2b/briefs/${token}`,
        { answers: { quantity: 5 }, selected_option_ids: [ready.id], submit: true },
        { headers: storeHeaders }
      )
      expect(sent.data.brief.status).toBe("submitted")

      // Made-to-order style: colour is required again.
      const blocked = await api
        .post(`/store/b2b/briefs/${token}`, { selected_option_ids: [made.id], submit: true }, { headers: storeHeaders })
        .catch((e: any) => e.response)
      expect(blocked.status).toBe(400)
      expect(JSON.stringify(blocked.data)).toContain("Which colour?")

      // A style from another brief is refused.
      const foreign = await api
        .post(`/admin/quote-briefs/${brief.id}/questions/${colour.id}`, { option_ids: ["qbopt_not_mine"] }, headers)
        .catch((e: any) => e.response)
      expect(foreign.status).toBe(400)
    })

    it("the hand work inside a step's price shows as days at a day rate, and never moves the estimate", async () => {
      const { brief, token } = await openBrief()
      const stoleStep = brief.options[0].steps[0]
      const set = await post(
        `/admin/quote-briefs/${brief.id}/steps/${stoleStep.id}`,
        { work_label: "Hand embroidery", work_days: 6, work_day_rate: 450 },
        headers
      )
      const adminStep = set.data.brief.options[0].steps[0]
      expect(adminStep.work).toEqual({ label: "Hand embroidery", days: 6, per_day: 450, cost: 2700, currency_code: "inr" })
      expect(set.data.brief.options[0].estimate.per_piece_low).toBe(5000)

      const view = await api.get(`/store/b2b/briefs/${token}`, { headers: storeHeaders })
      expect(view.data.brief.options[0].steps[0].work).toMatchObject({ days: 6, per_day: 450, cost: 2700 })
      expect(view.data.brief.options[0].estimate.per_piece_low).toBe(5000)

      const cleared = await post(`/admin/quote-briefs/${brief.id}/steps/${stoleStep.id}`, { work_days: null }, headers)
      expect(cleared.data.brief.options[0].steps[0].work).toBeNull()
    })

    it("a hidden step leaves her page and every figure, and comes back when shown", async () => {
      const { brief, token } = await openBrief()
      const colourStep = brief.options[0].steps[1]
      await post(`/store/b2b/briefs/${token}`, { step_included: { [colourStep.id]: true } }, { headers: storeHeaders })

      const hid = await post(`/admin/quote-briefs/${brief.id}/steps/${colourStep.id}`, { hidden: true }, headers)
      const adminStep = hid.data.brief.options[0].steps.find((s: any) => s.id === colourStep.id)
      expect(adminStep.hidden).toBe(true)
      expect(hid.data.brief.options[0].estimate.per_piece_low).toBe(5000)

      const view = await api.get(`/store/b2b/briefs/${token}`, { headers: storeHeaders })
      expect(view.data.brief.options[0].steps.map((s: any) => s.id)).not.toContain(colourStep.id)
      expect(view.data.brief.options[0].estimate.per_piece_low).toBe(5000)

      const shown = await post(`/admin/quote-briefs/${brief.id}/steps/${colourStep.id}`, { hidden: false }, headers)
      expect(shown.data.brief.options[0].estimate.per_piece_low).toBe(5500)
    })

    it("refuses choices on a non-choice question, and a question from another brief", async () => {
      const a = await openBrief()
      const b = await openBrief()
      const qa = questionNamed(a.brief, "quantity")

      const wrongKind = await api
        .post(`/admin/quote-briefs/${a.brief.id}/questions/${qa.id}`, { options: ["1", "2"] }, headers)
        .catch((e: any) => e.response)
      expect(wrongKind.status).toBe(400)

      const otherBrief = await api
        .post(`/admin/quote-briefs/${b.brief.id}/questions/${qa.id}`, { label: "x" }, headers)
        .catch((e: any) => e.response)
      expect(otherBrief.status).toBe(404)

      const empty = await api
        .post(`/admin/quote-briefs/${a.brief.id}/questions/${qa.id}`, {}, headers)
        .catch((e: any) => e.response)
      expect(empty.status).toBe(400)
    })
  })
})
