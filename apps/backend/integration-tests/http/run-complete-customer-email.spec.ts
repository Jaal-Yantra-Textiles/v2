import { Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { DESIGN_MODULE } from "../../src/modules/designs"

jest.setTimeout(120 * 1000)

/**
 * Founder 2026-12-19, Sreeni's trouser: the run was completed from the ADMIN
 * and the customer never got "Production complete" — only the partner's
 * last-task path sent it. Every completion now queues it, once per order line,
 * and the admin can see or (re)send it at /notify-customer.
 */
setupSharedTestSuite(() => {
  describe("run completion emails the design's customer", () => {
    const { api, getContainer } = getSharedTestEnv()
    let adminHeaders: { headers: Record<string, string> }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    const createPartner = async (unique: number) => {
      const email = `run-notice-${unique}@jyt.test`
      const password = "supersecret"
      await api.post("/auth/partner/emailpass/register", { email, password })
      const login = await api.post("/auth/partner/emailpass", { email, password })
      const res = await api.post(
        "/partners",
        { name: `Run Notice ${unique}`, handle: `run-notice-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      expect(res.status).toBe(200)
      return res.data.partner.id as string
    }

    const completedRunFor = async (withCustomer: boolean) => {
      const unique = Date.now() + Math.floor(Math.random() * 1000)
      const partnerId = await createPartner(unique)
      const design = await api.post(
        "/admin/designs",
        { name: `Trouser ${unique}`, design_type: "Custom", status: "Approved", priority: "Medium" },
        adminHeaders
      )
      const designId = design.data.design.id as string

      let customerId: string | null = null
      if (withCustomer) {
        const customers: any = getContainer().resolve(Modules.CUSTOMER)
        const c = await customers.createCustomers({ email: `sreeni-${unique}@jyt.test`, first_name: "Sreeni" })
        customerId = c.id
        const r = await api.post(`/admin/designs/${designId}/customer`, { customer_id: c.id }, adminHeaders)
        expect(r.status).toBeLessThan(300)
      }

      const created = await api.post(
        "/admin/production-runs",
        { design_id: designId, partner_id: partnerId, quantity: 1 },
        adminHeaders
      )
      const runId = created.data.production_run.id as string
      const runs: any = getContainer().resolve("production_runs")
      await runs.updateProductionRuns({ id: runId, status: "in_progress", accepted_at: new Date() })

      const done = await api.post(
        `/admin/production-runs/${runId}/complete`,
        { produced_quantity: 1 },
        { ...adminHeaders, validateStatus: () => true }
      )
      expect(done.status).toBe(200)
      return { runId, designId, customerId }
    }

    const completedNotices = async (designId: string) => {
      const svc: any = getContainer().resolve(DESIGN_MODULE)
      return ((await svc.listDesignNotices({ design_id: designId })) as any[]).filter(
        (n) => n.kind === "production_completed"
      )
    }

    const waitFor = async (designId: string, n: number) => {
      let rows: any[] = []
      for (let i = 0; i < 40 && rows.length < n; i++) {
        rows = await completedNotices(designId)
        if (rows.length < n) await new Promise((r) => setTimeout(r, 250))
      }
      return rows
    }

    it("an ADMIN completion queues one 'Production complete' email to the customer", async () => {
      const { runId, designId, customerId } = await completedRunFor(true)

      const rows = await waitFor(designId, 1)
      expect(rows).toHaveLength(1)
      expect(rows[0].customer_id).toBe(customerId)
      expect(rows[0].payload?.production_run_id).toBe(runId)

      // The admin view agrees, and asking again does not queue a second one.
      const view = await api.get(`/admin/production-runs/${runId}/notify-customer`, adminHeaders)
      expect(["already_queued", "already_sent"]).toContain(view.data.notice.status)
      expect(view.data.notice.customer.email).toMatch(/^sreeni-/)

      const again = await api.post(`/admin/production-runs/${runId}/notify-customer`, {}, adminHeaders)
      expect(["already_queued", "already_sent"]).toContain(again.data.notice.status)
      expect(await completedNotices(designId)).toHaveLength(1)

      // force = send it again on purpose.
      const forced = await api.post(`/admin/production-runs/${runId}/notify-customer`, { force: true }, adminHeaders)
      expect(forced.data.notice.status).toBe("queued")
      expect(await completedNotices(designId)).toHaveLength(2)
    })

    it("no customer on the design → nothing queued, and the admin is told why", async () => {
      const { runId, designId } = await completedRunFor(false)
      await new Promise((r) => setTimeout(r, 1500))
      expect(await completedNotices(designId)).toHaveLength(0)

      const view = await api.get(`/admin/production-runs/${runId}/notify-customer`, adminHeaders)
      expect(view.data.notice.status).toBe("no_customer")

      const send = await api.post(`/admin/production-runs/${runId}/notify-customer`, {}, adminHeaders)
      expect(send.data.notice.status).toBe("no_customer")
      expect(await completedNotices(designId)).toHaveLength(0)
    })
  })
})
