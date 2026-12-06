import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(() => {
  describe("Cancel Workflows — partner assignment and Production Runs", () => {

    async function setup() {
      const { api, getContainer } = getSharedTestEnv()
      const container = getContainer()
      const unique = Date.now()

      await createAdminUser(container)
      const adminHeaders = await getAuthHeaders(api)

      try {
        await api.post("/admin/email-templates", {
          name: "Admin Partner Created",
          template_key: "partner-created-from-admin",
          subject: "Partner account at {{partner_name}}",
          html_content: "<div>Partner {{partner_name}} created.</div>",
          from: "partners@jaalyantra.com",
          variables: { partner_name: "name", temp_password: "pwd" },
          template_type: "email",
        }, adminHeaders)
      } catch { /* ok */ }

      return { api, container, adminHeaders, unique }
    }

    async function createPartner(api: any, unique: number) {
      const email = `cancel-p-${unique}@jyt.test`
      const pw = "supersecret"
      await api.post("/auth/partner/emailpass/register", { email, password: pw })
      let lr = await api.post("/auth/partner/emailpass", { email, password: pw })
      let h = { Authorization: `Bearer ${lr.data.token}` }

      const res = await api.post("/partners", {
        name: `Cancel Partner ${unique}`,
        handle: `cancel-p-${unique}`,
        admin: { email, first_name: "T", last_name: "P" },
      }, { headers: h })
      expect(res.status).toBe(200)

      lr = await api.post("/auth/partner/emailpass", { email, password: pw })
      h = { Authorization: `Bearer ${lr.data.token}` }
      return { partnerId: res.data.partner.id, partnerHeaders: h }
    }

    async function createDesign(api: any, adminHeaders: any, unique: number) {
      const res = await api.post("/admin/designs", {
        name: `Cancel Design ${unique}`,
        description: "Cancel test",
        design_type: "Original",
        status: "Approved",
        priority: "Medium",
      }, adminHeaders)
      expect(res.status).toBe(201)
      return res.data.design.id
    }

    async function linkPartnerToDesign(container: any, designId: string, partnerId: string) {
      const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as any
      await remoteLink.create({
        design: { design_id: designId },
        partner: { partner_id: partnerId },
      })
    }

    /**
     * Create a production run WITHOUT dispatching (no async workflow hang).
     * Sets status to sent_to_partner directly for cancel testing.
     */
    async function createRunWithoutDispatch(
      api: any,
      adminHeaders: any,
      container: any,
      designId: string,
      partnerId: string
    ) {
      // Create run via admin API (no assignments = no dispatch)
      const res = await api.post("/admin/production-runs", {
        design_id: designId,
        partner_id: partnerId,
        quantity: 5,
      }, adminHeaders)
      expect(res.status).toBe(201)
      const runId = res.data.production_run.id

      // Manually set to sent_to_partner to simulate dispatched state
      const runService = container.resolve("production_runs") as any
      await runService.updateProductionRuns({
        id: runId,
        status: "sent_to_partner",
      })

      return runId
    }

    // ─── cancel-partner-assignment ──────────────────────────────────

    describe("cancel-partner-assignment", () => {
      it("should cancel the partner's active runs", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        await linkPartnerToDesign(container, designId, partnerId)
        const runId = await createRunWithoutDispatch(
          api, adminHeaders, container, designId, partnerId
        )

        const cancelRes = await api.post(
          `/admin/designs/${designId}/cancel-partner-assignment`,
          { partner_id: partnerId },
          adminHeaders
        )
        expect(cancelRes.status).toBe(200)
        expect(cancelRes.data.cancelled_runs).toBeGreaterThanOrEqual(1)
        expect(cancelRes.data.unlinked).toBe(false)

        const runDoc = await api.get(`/admin/production-runs/${runId}`, adminHeaders)
        expect(runDoc.data.production_run.status).toBe("cancelled")
      })

      it("should cancel and unlink when unlink=true", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        await linkPartnerToDesign(container, designId, partnerId)

        const cancelRes = await api.post(
          `/admin/designs/${designId}/cancel-partner-assignment`,
          { partner_id: partnerId, unlink: true },
          adminHeaders
        )
        expect(cancelRes.status).toBe(200)
        expect(cancelRes.data.unlinked).toBe(true)

        // Partner no longer linked
        const after = await api.get(
          `/admin/designs/${designId}?fields=partners.*`,
          adminHeaders
        )
        const partners = after.data.design.partners || []
        expect(partners.some((p: any) => p.id === partnerId)).toBe(false)
      })

      it("should reject cancel for unlinked partner", async () => {
        const { api, adminHeaders, unique } = await setup()
        const { partnerId } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        const res = await api
          .post(
            `/admin/designs/${designId}/cancel-partner-assignment`,
            { partner_id: partnerId },
            { ...adminHeaders, validateStatus: () => true }
          )
          .catch((e: any) => e.response)
        expect([400, 404]).toContain(res.status)
      })
    })

    // ─── Production Run Cancel Tests ────────────────────────────────

    describe("production-run cancel", () => {
      it("should cancel a sent_to_partner run", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        const runId = await createRunWithoutDispatch(
          api, adminHeaders, container, designId, partnerId
        )

        const cancelRes = await api.post(
          `/admin/production-runs/${runId}/cancel`,
          { reason: "Test cancel" },
          adminHeaders
        )
        expect(cancelRes.status).toBe(200)
        expect(cancelRes.data.production_run.status).toBe("cancelled")
      })

      it("should cancel an in_progress run", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        const runId = await createRunWithoutDispatch(
          api, adminHeaders, container, designId, partnerId
        )

        // Simulate accept + start
        const runService = container.resolve("production_runs") as any
        await runService.updateProductionRuns({
          id: runId,
          status: "in_progress",
          accepted_at: new Date(),
          started_at: new Date(),
        })

        const cancelRes = await api.post(
          `/admin/production-runs/${runId}/cancel`,
          { reason: "Requirements changed" },
          adminHeaders
        )
        expect(cancelRes.status).toBe(200)
        expect(cancelRes.data.production_run.status).toBe("cancelled")
      })

      it("should reject cancel on completed run", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        const runId = await createRunWithoutDispatch(
          api, adminHeaders, container, designId, partnerId
        )

        // Simulate completed
        const runService = container.resolve("production_runs") as any
        await runService.updateProductionRuns({
          id: runId,
          status: "completed",
          completed_at: new Date(),
        })

        const res = await api
          .post(`/admin/production-runs/${runId}/cancel`, {}, {
            ...adminHeaders,
            validateStatus: () => true,
          })
          .catch((e: any) => e.response)
        expect([400, 403, 405, 500]).toContain(res.status)
      })

      it("should be idempotent on already-cancelled run", async () => {
        const { api, adminHeaders, unique } = await setup()
        const designId = await createDesign(api, adminHeaders, unique)

        const createRes = await api.post("/admin/production-runs", {
          design_id: designId,
          quantity: 1,
        }, adminHeaders)
        expect(createRes.status).toBe(201)
        const runId = createRes.data.production_run.id

        const c1 = await api.post(`/admin/production-runs/${runId}/cancel`, {}, adminHeaders)
        expect(c1.status).toBe(200)

        const c2 = await api.post(`/admin/production-runs/${runId}/cancel`, {}, adminHeaders)
        expect(c2.status).toBe(200)
        expect(c2.data.message).toContain("Already cancelled")
      })
    })

    // ─── Transition: cancel → new production run ────────────────────

    describe("cancel → re-assign via new production run", () => {
      it("should cancel the assignment then create a new run for the same partner", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        await linkPartnerToDesign(container, designId, partnerId)
        await createRunWithoutDispatch(api, adminHeaders, container, designId, partnerId)

        // Cancel the assignment (keep linked)
        const cancelRes = await api.post(
          `/admin/designs/${designId}/cancel-partner-assignment`,
          { partner_id: partnerId, unlink: false },
          adminHeaders
        )
        expect(cancelRes.status).toBe(200)

        // Create a fresh production run (no dispatch to avoid async hang)
        const runRes = await api.post("/admin/production-runs", {
          design_id: designId,
          partner_id: partnerId,
          quantity: 5,
        }, adminHeaders)
        expect(runRes.status).toBe(201)
        expect(runRes.data.production_run.design_id).toBe(designId)
        expect(runRes.data.production_run.partner_id).toBe(partnerId)
      })
    })

    // ─── Partner visibility after cancel ────────────────────────────

    describe("Partner visibility after cancel", () => {
      it("should show cancelled status in partner design list", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId, partnerHeaders } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        await linkPartnerToDesign(container, designId, partnerId)
        await createRunWithoutDispatch(api, adminHeaders, container, designId, partnerId)

        // Admin cancels
        await api.post(
          `/admin/designs/${designId}/cancel-partner-assignment`,
          { partner_id: partnerId },
          adminHeaders
        )

        // Partner lists hide cancelled work by default (#2430)...
        const defaultRes = await api.get("/partners/designs", {
          headers: partnerHeaders,
        })
        expect(defaultRes.status).toBe(200)
        expect(
          defaultRes.data.designs?.find((d: any) => d.id === designId)
        ).toBeUndefined()

        // ...and show it, with its cancelled status, when the partner asks.
        for (const qs of ["include_cancelled=true", "bucket=cancelled"]) {
          const listRes = await api.get(`/partners/designs?${qs}`, {
            headers: partnerHeaders,
          })
          expect(listRes.status).toBe(200)
          const design = listRes.data.designs?.find((d: any) => d.id === designId)
          expect(design).toBeDefined()
          expect(design.partner_info.partner_status).toBe("cancelled")
        }
      })

      it("should show cancelled status in partner design detail", async () => {
        const { api, container, adminHeaders, unique } = await setup()
        const { partnerId, partnerHeaders } = await createPartner(api, unique)
        const designId = await createDesign(api, adminHeaders, unique)

        await linkPartnerToDesign(container, designId, partnerId)
        await createRunWithoutDispatch(api, adminHeaders, container, designId, partnerId)

        // Admin cancels
        await api.post(
          `/admin/designs/${designId}/cancel-partner-assignment`,
          { partner_id: partnerId },
          adminHeaders
        )

        // Partner detail should show cancelled status
        const detailRes = await api.get(
          `/partners/designs/${designId}`,
          { headers: partnerHeaders }
        )
        expect(detailRes.status).toBe(200)
        expect(detailRes.data.design.partner_info.partner_status).toBe("cancelled")
      })
    })
  })
})
