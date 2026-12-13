/**
 * "What's in the price": a brief step can name the fibre inside its price
 * (pashmina yarn, tracked per kg on a raw material) and the grams one piece
 * uses. The buyer sees the fibre's share; the estimate does not change. An
 * admin edits a live step without changing the buyer's link.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-fibre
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

  describe("brief step fibre", () => {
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

    const yarn = (perKg: number) =>
      getContainer()
        .resolve<any>("raw_materials")
        .createRawMaterials({
          name: `Pashmina yarn, mill spun ${Date.now()}`,
          composition: "100% pashmina",
          unit_of_measure: "Kilogram",
          unit_cost: perKg,
          cost_currency: "inr",
          status: "Active",
          metadata: { rate_source: "test listing" },
        })

    it("shows the fibre's share of a step's price to the buyer, without changing the estimate", async () => {
      const { brief, token } = await openBrief()
      const stoleStep = brief.options[0].steps[0]
      const material = await yarn(18720)

      const res = await post(
        `/admin/quote-briefs/${brief.id}/steps/${stoleStep.id}`,
        { fibre_material_id: material.id, fibre_grams: 115, note: "Woven in Srinagar" },
        headers
      )
      expect(res.status).toBe(200)
      const step = res.data.brief.options[0].steps[0]
      expect(step.note).toBe("Woven in Srinagar")
      expect(step.fibre).toMatchObject({ material_id: material.id, per_kg: 18720, grams: 115, cost: 2152.8, currency_code: "inr", source: "test listing" })
      expect(res.data.brief.options[0].estimate.per_piece_low).toBe(5000)

      // Read the row back.
      const [row] = await getContainer().resolve<any>(PARTNER_QUOTE_MODULE).listPartnerQuoteBriefSteps({ id: stoleStep.id })
      expect(row.fibre_material_id).toBe(material.id)
      expect(row.fibre_grams).toBe(115)

      // The buyer's link shows it too.
      const view = await api.get(`/store/b2b/briefs/${token}`, { headers: storeHeaders })
      expect(view.data.brief.options[0].steps[0].fibre).toMatchObject({ cost: 2152.8 })
      expect(view.data.brief.options[0].estimate.per_piece_low).toBe(5000)

      // null clears it.
      const cleared = await post(`/admin/quote-briefs/${brief.id}/steps/${stoleStep.id}`, { fibre_material_id: null }, headers)
      expect(cleared.data.brief.options[0].steps[0].fibre).toBeNull()
    })

    it("refuses a fibre that is not a raw material", async () => {
      const { brief } = await openBrief()
      const res = await api
        .post(`/admin/quote-briefs/${brief.id}/steps/${brief.options[0].steps[0].id}`, { fibre_material_id: "rawmat_nope", fibre_grams: 100 }, headers)
        .catch((e: any) => e.response)
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.data)).toContain("Unknown raw material")
    })

    it("treats a step from another brief as not found", async () => {
      const a = await openBrief()
      const b = await openBrief()
      const res = await api
        .post(`/admin/quote-briefs/${a.brief.id}/steps/${b.brief.options[0].steps[0].id}`, { note: "Stray" }, headers)
        .catch((e: any) => e.response)
      expect(res.status).toBe(404)
    })
  })
})
