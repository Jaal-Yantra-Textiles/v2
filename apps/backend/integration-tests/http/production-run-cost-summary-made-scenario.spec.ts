import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240000)

/**
 * A run's cost summary prices a PER-UNIT partner rate on the pieces MADE,
 * never above what was ordered (founder 2026-12-28) — the payout rule of
 * #3095/#3098.
 *
 * 🔴 It used to be rate × ORDERED: 10 ordered × ₹1,200 = ₹12,000 on a run that
 * made 8, and `cost_per_unit` (₹12,000 ÷ 8 = ₹1,500) priced the product 25%
 * high at approval. Now ₹9,600 and ₹1,200.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/production-run-cost-summary-made
 */
setupSharedTestSuite(() => {
  describe("run cost summary prices pieces made", () => {
    const { api, getContainer } = getSharedTestEnv()

    const loud = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn()
      } catch (e: any) {
        console.log(`[${label}] ${e.response?.status}`, JSON.stringify(e.response?.data))
        throw e
      }
    }

    async function setup() {
      const container = getContainer()
      const unique = Date.now()
      await createAdminUser(container)
      const adminHeaders = await getAuthHeaders(api)
      return { adminHeaders, unique }
    }

    async function createPartner(unique: number, tag: string) {
      const email = `cpm-${tag}-${unique}@jyt.test`
      const password = "supersecret"
      await api.post("/auth/partner/emailpass/register", { email, password })
      let login = await api.post("/auth/partner/emailpass", { email, password })
      const headers = { Authorization: `Bearer ${login.data.token}` }

      const res = await api.post(
        "/partners",
        {
          name: `Cpm Partner ${tag} ${unique}`,
          handle: `cpm-partner-${tag}-${unique}`,
          admin: { email, first_name: "Test", last_name: "Partner" },
        },
        { headers }
      )
      login = await api.post("/auth/partner/emailpass", { email, password })
      return {
        partnerId: res.data.partner.id,
        partnerHeaders: { Authorization: `Bearer ${login.data.token}` },
      }
    }

    async function createTemplate(adminHeaders: any, unique: number) {
      const name = `cpm-cutting-${unique}`
      await api.post(
        "/admin/task-templates",
        {
          name,
          description: "Cutting",
          priority: "medium",
          estimated_duration: 60,
          required_fields: {},
          eventable: false,
          notifiable: false,
          message_template: "",
          metadata: { workflow_type: "production_run" },
          category: `Cpm Test ${unique}`,
        },
        adminHeaders
      )
      return name
    }

    /**
     * A design costed with NO `cost_currency` — the state 45 of the 47 costed
     * designs on prod are in, and the one that made the guess reachable.
     */
    async function createUnstatedDesign(adminHeaders: any, unique: number, tag = "a") {
      const res = await api.post(
        "/admin/designs",
        {
          name: `Cpm Design ${tag} ${unique}`,
          description: "Design with no stated cost currency",
          design_type: "Original",
          status: "In_Development",
          priority: "Medium",
          estimated_cost: 850,
        },
        adminHeaders
      )
      expect(res.status).toBe(201)
      expect(res.data.design.cost_currency ?? null).toBeNull()
      return res.data.design.id
    }

    async function completeRun(runId: string, partnerHeaders: any, produced: number) {
      await api.post(`/partners/production-runs/${runId}/accept`, {}, { headers: partnerHeaders })
      await api.post(`/partners/production-runs/${runId}/start`, {}, { headers: partnerHeaders })
      await api.post(`/partners/production-runs/${runId}/finish`, {}, { headers: partnerHeaders })
      const res = await api.post(
        `/partners/production-runs/${runId}/complete`,
        // The 2 not made are recorded as rejected, so the shortfall is accounted for.
        { produced_quantity: produced, rejected_quantity: Math.max(0, 10 - produced) },
        { headers: partnerHeaders }
      )
      expect(res.data.production_run.status).toBe("completed")
    }

    async function oneAssignedRun(adminHeaders: any, unique: number, tag = "a") {
      const template = await createTemplate(adminHeaders, unique)
      const designId = await createUnstatedDesign(adminHeaders, unique, tag)
      const p = await createPartner(unique, tag)

      const createRes = await loud("create-runs", () =>
        api.post(
          `/admin/designs/${designId}/production-runs`,
          {
            quantity: 10,
            assignments: [
              { partner_id: p.partnerId, quantity: 10, template_names: [template] },
            ],
          },
          adminHeaders
        )
      )
      const children = createRes.data.children
      expect(children).toHaveLength(1)
      return { designId, runId: children[0].id as string, partnerHeaders: p.partnerHeaders }
    }

    const summary = async (adminHeaders: any, runId: string) =>
      (await api.get(`/admin/production-runs/${runId}/cost-summary`, adminHeaders)).data.cost_summary

    const rate = (adminHeaders: any, runId: string) =>
      loud("set-rate", () =>
        api.post(
          `/admin/production-runs/${runId}`,
          { partner_cost_estimate: 1200, cost_type: "per_unit", cost_currency: "inr" },
          adminHeaders
        )
      )

    it("8 made of 10 at ₹1,200 → ₹9,600, ₹1,200 a piece", async () => {
      const { adminHeaders, unique } = await setup()
      const { runId, partnerHeaders } = await oneAssignedRun(adminHeaders, unique, "made")
      await completeRun(runId, partnerHeaders, 8)
      await rate(adminHeaders, runId)

      const cs = await summary(adminHeaders, runId)
      expect(cs.quantity).toBe(10)
      expect(cs.produced_quantity).toBe(8)
      expect(cs.partner.total).toBe(9600)
      expect(cs.partner.quantity).toBe(8)
      expect(cs.partner.quantity_basis).toBe("made")
      expect(cs.grand_total).toBe(9600)
      expect(cs.cost_per_unit).toBe(1200)
    })

    it("before anything is made, the ordered quantity stands in and says so", async () => {
      const { adminHeaders, unique } = await setup()
      const { runId } = await oneAssignedRun(adminHeaders, unique, "ordered")
      await rate(adminHeaders, runId)

      const cs = await summary(adminHeaders, runId)
      expect(cs.produced_quantity ?? null).toBeNull()
      expect(cs.partner.total).toBe(12000)
      expect(cs.partner.quantity).toBe(10)
      expect(cs.partner.quantity_basis).toBe("ordered")
    })

    it("making more than ordered is never priced above the order", async () => {
      const { adminHeaders, unique } = await setup()
      const { runId, partnerHeaders } = await oneAssignedRun(adminHeaders, unique, "over")
      await completeRun(runId, partnerHeaders, 12)
      await rate(adminHeaders, runId)

      const cs = await summary(adminHeaders, runId)
      expect(cs.partner.total).toBe(12000)
      expect(cs.partner.quantity).toBe(10)
      expect(cs.partner.quantity_basis).toBe("made")
    })

    it("a fixed total is not multiplied by anything", async () => {
      const { adminHeaders, unique } = await setup()
      const { runId, partnerHeaders } = await oneAssignedRun(adminHeaders, unique, "total")
      await completeRun(runId, partnerHeaders, 8)
      await api.post(
        `/admin/production-runs/${runId}`,
        { partner_cost_estimate: 9000, cost_type: "total", cost_currency: "inr" },
        adminHeaders
      )
      const cs = await summary(adminHeaders, runId)
      expect(cs.partner.total).toBe(9000)
      expect(cs.partner.quantity_basis ?? null).toBeNull()
    })
  })
})
