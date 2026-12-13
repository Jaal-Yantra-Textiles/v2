/**
 * Brief extras: an OPTIONAL step (her own colour, a GI certificate) counts in
 * the estimate only when the buyer turns it on, and an admin can add one to a
 * brief she already has without changing her link.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-optional-step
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

  describe("optional brief steps", () => {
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

    it("leaves an optional step out of the estimate until the buyer turns it on, and back out when she turns it off", async () => {
      const { brief, token } = await openBrief()
      const option = brief.options[0]
      const colourStep = option.steps[1]
      expect(colourStep).toMatchObject({ optional: true, included: false })
      expect(option.estimate.per_piece_low).toBe(5000)

      const on = await post(`/store/b2b/briefs/${token}`, { step_included: { [colourStep.id]: true } }, { headers: storeHeaders })
      expect(on.status).toBe(200)
      const onOption = on.data.brief.options[0]
      expect(onOption.steps[1]).toMatchObject({ optional: true, included: true })
      expect(onOption.estimate.per_piece_low).toBe(5500)
      expect(onOption.story.points.map((p: any) => p.label)).toContain("Your colour")

      // Read the row back.
      const [row] = await getContainer().resolve<any>(PARTNER_QUOTE_MODULE).listPartnerQuoteBriefSteps({ id: colourStep.id })
      expect(row.buyer_included).toBe(true)

      const off = await post(`/store/b2b/briefs/${token}`, { step_included: { [colourStep.id]: false } }, { headers: storeHeaders })
      expect(off.data.brief.options[0].estimate.per_piece_low).toBe(5000)
      expect(off.data.brief.options[0].story.points.map((p: any) => p.label)).not.toContain("Your colour")
    })

    it("refuses to switch off a required step", async () => {
      const { brief, token } = await openBrief()
      const stoleStep = brief.options[0].steps[0]
      const res = await api
        .post(`/store/b2b/briefs/${token}`, { step_included: { [stoleStep.id]: false } }, { headers: storeHeaders })
        .catch((e: any) => e.response)
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("can't be removed")
    })

    it("adds an optional step to a live brief at a chosen slot, keeping the link", async () => {
      const { brief, token, url } = await openBrief()
      const option = brief.options[0]
      const cert = await rate(500, "finishing")

      const res = await post(
        `/admin/quote-briefs/${brief.id}/options/${option.id}/steps`,
        {
          label: "GI tag and certificate",
          technique: "finishing",
          optional: true,
          position: 1,
          choices: [{ partner_id: seed.partnerId, rate_id: cert.id }],
        },
        headers
      )
      expect(res.status).toBe(201)
      const labels = res.data.brief.options[0].steps.map((s: any) => s.label)
      expect(labels).toEqual(["Plain stole", "GI tag and certificate", "Your colour"])
      expect(res.data.brief.options[0].estimate.per_piece_low).toBe(5000)

      // Her link still works and shows the new extra.
      const view = await api.get(`/store/b2b/briefs/${token}`, { headers: storeHeaders })
      expect(view.status).toBe(200)
      expect(view.data.brief.options[0].steps.find((s: any) => s.id === res.data.step_id)).toMatchObject({ optional: true, included: false })
      expect(url).toContain(token)
    })

    it("treats an option from another brief as not found", async () => {
      const a = await openBrief()
      const b = await openBrief()
      const res = await api
        .post(`/admin/quote-briefs/${a.brief.id}/options/${b.brief.options[0].id}/steps`, { label: "Stray" }, headers)
        .catch((e: any) => e.response)
      expect(res.status).toBe(404)
    })
  })
})
