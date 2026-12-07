import { Modules } from "@medusajs/framework/utils"

import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { flushDesignNotices, queueDesignNotice } from "../../src/lib/design-notices"
import { DESIGN_MODULE } from "../../src/modules/designs"

jest.setTimeout(120 * 1000)

/**
 * One email per customer (founder 2026-12-05: Sreeni got two emails for two
 * designs). Attaching two designs to one customer queues two notices; the
 * flush sends ONE design-assigned email naming both.
 */
setupSharedTestSuite(() => {
  describe("design notices are batched per customer", () => {
    let adminHeaders: { headers: Record<string, string> }
    const { api, getContainer } = getSharedTestEnv()

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
      for (const key of ["design-assigned", "design-production-started"]) {
        await api
          .post(
            "/admin/email-templates",
            {
              name: key,
              template_key: key,
              subject: "{{design_name}}",
              html_content: "<p>{{customer_name}}: {{design_name}} ({{design_count}})</p>",
              from: "t@t.com",
              variables: {},
              template_type: "email",
            },
            adminHeaders
          )
          .catch(() => undefined)
      }
    })

    const design = async (name: string) =>
      (
        await api.post(
          "/admin/designs",
          { name, design_type: "Custom", status: "Approved", priority: "Medium" },
          adminHeaders
        )
      ).data.design.id as string

    const notices = async (customerId: string) => {
      const svc: any = getContainer().resolve(DESIGN_MODULE)
      return (await svc.listDesignNotices({ customer_id: customerId })) as any[]
    }

    it("queues instead of sending, then sends ONE email for the customer's designs", async () => {
      const customers: any = getContainer().resolve(Modules.CUSTOMER)
      const c = await customers.createCustomers({ email: `batch-${Date.now()}@jyt.test`, first_name: "Sreeni" })
      const a = await design(`Twill trouser ${Date.now()}`)
      const b = await design(`Tweed shirt ${Date.now()}`)

      for (const id of [a, b]) {
        const r = await api.post(`/admin/designs/${id}/customer`, { customer_id: c.id }, adminHeaders)
        expect(r.status).toBeLessThan(300)
      }

      // The design.assigned subscriber runs async — wait for both rows.
      let rows: any[] = []
      for (let i = 0; i < 40 && rows.length < 2; i++) {
        rows = await notices(c.id)
        if (rows.length < 2) await new Promise((r) => setTimeout(r, 250))
      }
      expect(rows.map((r) => r.design_id).sort()).toEqual([a, b].sort())
      expect(rows.every((r) => r.kind === "assigned" && r.sent_at == null)).toBe(true)

      // Not yet quiet → nothing sent.
      const early = await flushDesignNotices(getContainer(), { now: new Date(), quietMs: 60_000 })
      expect((await notices(c.id)).every((r) => r.sent_at == null)).toBe(true)
      expect(early.emails).toBe(0)

      // Quiet → one email for both.
      const later = new Date(Date.now() + 2 * 60_000)
      const flushed = await flushDesignNotices(getContainer(), { now: later })
      expect(flushed).toMatchObject({ emails: 1, designs: 2, failed: 0 })
      const after = await notices(c.id)
      expect(after.every((r) => r.sent_at != null)).toBe(true)
      expect(new Set(after.map((r) => r.batch_id)).size).toBe(1)

      // Nothing left to send.
      const again = await flushDesignNotices(getContainer(), { now: new Date(later.getTime() + 60_000) })
      expect(again.emails).toBe(0)
    })

    it("queues nothing for a design with no customer", async () => {
      const d = await design(`Orphan ${Date.now()}`)
      const r = await queueDesignNotice(getContainer(), {
        kind: "production_started",
        design_id: d,
        design_name: "Orphan",
      })
      expect(r).toEqual({ queued: false, customer_id: null })
    })
  })
})
