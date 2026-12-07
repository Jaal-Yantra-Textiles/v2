/**
 * #2608 — add a partner to a step of a brief that already exists (a workshop
 * found after the buyer has the link). Same brief, same link, same answers.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-add-partner
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("POST /admin/quote-briefs/:id/steps/:stepId/choices", () => {
    let headers: Record<string, any>
    let briefId: string
    let emptyStepId: string
    let stitchStepId: string
    let otherBriefStepId: string
    const ids: Record<string, string> = {}

    const rate = (partner_id: string, technique: string, low: number, high: number | null) =>
      getContainer()
        .resolve<any>(PARTNER_CAPABILITY_MODULE)
        .createPartnerCapabilityRates({
          partner_id,
          technique,
          unit: "piece",
          price_low: low,
          price_high: high,
          currency_code: "inr",
          tax_basis: "unknown",
          source: "partner_quoted",
          status: "confirmed",
          observed_at: new Date(),
        })

    const createBrief = async (title: string) => {
      const res = await api.post(
        "/admin/quote-briefs",
        {
          partner_id: ids.lead,
          title,
          destination_country_code: "in",
          options: [
            {
              title: "Digitally printed",
              steps: [
                // No workshop yet: "we're still finding a workshop".
                { label: "Digital print", technique: "digital_print", choices: [] },
                { label: "Bag stitching", technique: "stitching", choices: [{ partner_id: ids.sharlho }] },
              ],
            },
          ],
        },
        headers
      )
      expect(res.status).toBe(201)
      return res.data.brief
    }

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      headers = await getAuthHeaders(api)
      const u = Date.now().toString(36)

      const partners: any = container.resolve(PARTNER_MODULE)
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      for (const name of ["lead", "sharlho", "printer", "other"]) {
        const p = await partners.createPartners({ name: `${name} ${u}`, handle: `${name}-${u}`, status: "active" })
        ids[name] = p.id
      }
      const store = await container.resolve<any>(Modules.STORE).createStores({ name: `lead store ${u}` })
      await link.create({ [PARTNER_MODULE]: { partner_id: ids.lead }, [Modules.STORE]: { store_id: store.id } })

      const brief = await createBrief(`Bags ${u}`)
      briefId = brief.id
      emptyStepId = brief.options[0].steps[0].id
      stitchStepId = brief.options[0].steps[1].id
      otherBriefStepId = (await createBrief(`Other ${u}`)).options[0].steps[0].id
    })

    it("adds a workshop with its rate to an empty step, on the same brief", async () => {
      const r = await rate(ids.printer, "digital_print", 300, 450)
      const res = await api.post(
        `/admin/quote-briefs/${briefId}/steps/${emptyStepId}/choices`,
        { partner_id: ids.printer, rate_id: r.id, note: "Found 7 Dec" },
        headers
      )
      expect(res.status).toBe(201)
      expect(res.data.brief.id).toBe(briefId)

      const step = res.data.brief.options[0].steps[0]
      expect(step.choices).toHaveLength(1)
      expect(step.choices[0]).toMatchObject({ id: res.data.choice_id, rate_id: r.id, note: "Found 7 Dec" })
      expect(step.choices[0].partner.id).toBe(ids.printer)
      expect(step.choices[0].estimate).toMatchObject({ low: 300, high: 450 })

      // Read the row back.
      const [row] = await getContainer()
        .resolve<any>(PARTNER_QUOTE_MODULE)
        .listPartnerQuoteBriefChoices({ id: res.data.choice_id })
      expect(row.partner_id).toBe(ids.printer)
    })

    it("appends after the existing partners of a step", async () => {
      const res = await api.post(`/admin/quote-briefs/${briefId}/steps/${stitchStepId}/choices`, { partner_id: ids.other }, headers)
      expect(res.status).toBe(201)
      const partnersOnStep = res.data.brief.options[0].steps[1].choices.map((c: any) => c.partner.id)
      expect(partnersOnStep).toEqual([ids.sharlho, ids.other])
    })

    it("refuses a partner already on the step", async () => {
      const res = await api
        .post(`/admin/quote-briefs/${briefId}/steps/${stitchStepId}/choices`, { partner_id: ids.sharlho }, headers)
        .catch((e: any) => e.response)
      expect(res.status).toBeGreaterThanOrEqual(400)
      expect(res.data.message).toContain("already on this step")
    })

    it("refuses another workshop's rate under this partner's name", async () => {
      const r = await rate(ids.other, "digital_print", 300, null)
      const res = await api
        .post(`/admin/quote-briefs/${briefId}/steps/${emptyStepId}/choices`, { partner_id: ids.printer, rate_id: r.id }, headers)
        .catch((e: any) => e.response)
      expect(res.status).toBe(400)
      const rows = await getContainer().resolve<any>(PARTNER_QUOTE_MODULE).listPartnerQuoteBriefChoices({ step_id: emptyStepId })
      expect(rows).toHaveLength(0)
    })

    it("treats a step from another brief as not found", async () => {
      const res = await api
        .post(`/admin/quote-briefs/${briefId}/steps/${otherBriefStepId}/choices`, { partner_id: ids.printer }, headers)
        .catch((e: any) => e.response)
      expect(res.status).toBe(404)
    })

    it("refuses an unknown partner and a closed brief", async () => {
      const unknown = await api
        .post(`/admin/quote-briefs/${briefId}/steps/${emptyStepId}/choices`, { partner_id: "nope" }, headers)
        .catch((e: any) => e.response)
      expect(unknown.status).toBe(404)

      await getContainer().resolve<any>(PARTNER_QUOTE_MODULE).updatePartnerQuoteBriefs({ id: briefId, status: "closed" })
      const closed = await api
        .post(`/admin/quote-briefs/${briefId}/steps/${emptyStepId}/choices`, { partner_id: ids.printer }, headers)
        .catch((e: any) => e.response)
      expect(closed.status).toBe(400)
    })
  })
})
