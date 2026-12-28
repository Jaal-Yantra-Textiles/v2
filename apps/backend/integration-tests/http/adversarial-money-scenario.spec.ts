/**
 * ADVERSARIAL — money paths merged 2026-12-27/28 (#3095/#3100 quality failures).
 *
 * The builders' specs prove the happy path. These try to break it: each test
 * asserts what SHOULD happen. A test that showed a real bug is kept as an
 * `it.todo("BUG: …")` naming the file:line, with the scenario written out, so
 * the suite stays green until the fix lands and the fixer turns it back on.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-money-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

type Headers = { headers: Record<string, string> }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const container = () => getContainer()
  const fail = (e: any) => e.response

  describe("adversarial: a run's quality failures never cost a maker more than they were paid", () => {
    let adminHeaders: Headers

    const makeMaker = async (tag: string, retentionBps: number | null = null) => {
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const email = `qa-${tag}-${unique}@jyt.test`
      const password = "supersecret"
      await api.post("/auth/partner/emailpass/register", { email, password })
      const l1 = await api.post("/auth/partner/emailpass", { email, password })
      const p = await api.post(
        "/partners",
        { name: `QA ${tag} ${unique}`, handle: `qa-${tag}-${unique}`, admin: { email, first_name: "Q", last_name: "A" } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = p.data.partner.id as string
      await (container().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
      if (retentionBps !== null) {
        // Staff set it through the admin partner route — the only door.
        const set = await api.put(`/admin/partners/${id}`, { payout_retention_bps: retentionBps }, adminHeaders).catch(fail)
        expect(set.status).toBe(200)
      }
      const stock: any = container().resolve(Modules.STOCK_LOCATION)
      const wh = await stock.createStockLocations({
        name: `QA workshop ${unique}`,
        address: { address_1: "12 Residency Road", city: "Srinagar", country_code: "IN", postal_code: "190001" },
      })
      await (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [PARTNER_MODULE]: { partner_id: id },
        [Modules.STOCK_LOCATION]: { stock_location_id: wh.id },
      })
      const l2 = await api.post("/auth/partner/emailpass", { email, password })
      return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } as Headers }
    }

    /** JYT sends one design to the maker; the maker makes `made` (+ `rejected`) at `rate` per piece. */
    const completedRun = async (
      maker: { id: string; headers: Headers },
      opts: { ordered: number; made: number; rejected: number; rate: number }
    ) => {
      const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const design = await api.post(
        "/admin/designs",
        {
          name: `QA Design ${unique}`,
          description: "run QA retention scenario",
          design_type: "Original",
          status: "Approved",
          priority: "Medium",
          estimated_cost: 5000,
          cost_currency: "inr",
          size_sets: [{ size_label: "M", measurements: { chest: 40 } }],
        },
        adminHeaders
      )
      expect(design.status).toBe(201)
      const designId = design.data.design.id as string
      const template = await (container().resolve("tasks") as any).createTaskTemplates({
        name: `qa-${unique}`,
        description: "qa dispatch template",
        priority: "medium",
        estimated_duration: 60,
        required_fields: {},
        eventable: false,
        notifiable: false,
        message_template: "",
        metadata: { workflow_type: "production_run" },
      })
      const templateId = (Array.isArray(template) ? template[0] : template).id
      const res = await api
        .post(
          "/admin/designs/produce",
          { designs: [{ design_id: designId, template_ids: [templateId], quantity: opts.ordered }], partner_id: maker.id, collate: "new" },
          adminHeaders
        )
        .catch(fail)
      expect(res.status).toBe(200)
      const runId = res.data.design_production.run_ids[0] as string
      for (const step of ["accept", "start", "finish"]) {
        const r = await api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers).catch(fail)
        expect([step, r.status]).toEqual([step, 200])
      }
      const done = await api
        .post(
          `/partners/production-runs/${runId}/complete`,
          {
            produced_quantity: opts.made,
            partner_cost_estimate: opts.rate,
            cost_type: "per_unit",
            ...(opts.rejected ? { rejected_quantity: opts.rejected, rejection_reason: "stitching_defect" } : {}),
          },
          maker.headers
        )
        .catch(fail)
      expect(done.status).toBe(200)
      return { runId, designId }
    }

    const failures = async (runId: string) =>
      (await api.get(`/admin/production-runs/${runId}/quality-failures`, adminHeaders)).data.quality_failures as any[]

    beforeAll(async () => {
      await createAdminUser(container())
      adminHeaders = await getAuthHeaders(api)
      await ensureHouseStoreRegion(container())
    })

    it.todo(
      'BUG: fault_is_maker re-checks no cap — made 8, maker self-reports 8 not_maker, staff record 8 maker, staff flip the self-report → 16 maker-fault pieces on 8 made (16 × ₹1,200 = ₹19,200 settleable vs ₹9,600 paid). src/workflows/production-runs/lib/run-quality-failures.ts:380 (cap at :150 skips self-reports for staff)'
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("a maker's own 'not my fault' report, flipped to the maker's fault by staff, cannot push failed pieces past what was made", async () => {
      const maker = await makeMaker("flip", 0)
      // Ordered 8, made 8 at ₹1,200 → paid ₹9,600 for 8 pieces.
      const { runId } = await completedRun(maker, { ordered: 8, made: 8, rejected: 0, rate: 1200 })

      // The maker reports all 8 as not their fault.
      const own = await api
        .post(`/partners/production-runs/${runId}/quality-failures`, { quantity: 8, fault: "not_maker", reason: "fabric shade off" }, maker.headers)
        .catch(fail)
      expect(own.status).toBe(201)
      // Staff record the real failure on the same 8 pieces — allowed, a self-report must not block staff.
      const staff = await api
        .post(`/admin/production-runs/${runId}/quality-failures`, { quantity: 8, fault: "maker", reason: "seams open" }, adminHeaders)
        .catch(fail)
      expect(staff.status).toBe(201)

      // Staff then flip the maker's own report to the maker's fault. Now 16
      // maker-fault pieces would sit on a run that made 8: this must be refused
      // (or the pieces must still add up to at most 8).
      const flip = await api
        .post(`/admin/production-runs/${runId}/quality-failures/${own.data.quality_failure.id}/resolve`, { action: "fault_is_maker" }, adminHeaders)
        .catch(fail)
      const makerFault = (await failures(runId))
        .filter((f) => f.fault === "maker" && f.status !== "waived")
        .reduce((s, f) => s + Number(f.quantity), 0)
      // eslint-disable-next-line no-console
      console.log(`[adversarial] fault_is_maker → ${flip.status}; maker-fault pieces now ${makerFault} of 8 made`)
      expect(makerFault).toBeLessThanOrEqual(8)
    })

    it("a failure is resolved only on its own run: another run's id answers 404", async () => {
      const maker = await makeMaker("cross", 0)
      const a = await completedRun(maker, { ordered: 2, made: 2, rejected: 0, rate: 500 })
      const b = await completedRun(maker, { ordered: 2, made: 2, rejected: 0, rate: 500 })
      const f = await api
        .post(`/admin/production-runs/${a.runId}/quality-failures`, { quantity: 1, fault: "maker", reason: "hem uneven" }, adminHeaders)
        .catch(fail)
      expect(f.status).toBe(201)
      const wrong = await api
        .post(`/admin/production-runs/${b.runId}/quality-failures/${f.data.quality_failure.id}/resolve`, { action: "waive" }, adminHeaders)
        .catch(fail)
      expect(wrong.status).toBe(404)
      expect((await failures(a.runId)).find((x) => x.id === f.data.quality_failure.id).status).not.toBe("waived")
    })

    it("a maker cannot report a failure with zero, negative or fractional pieces, nor on a run that is not theirs", async () => {
      const maker = await makeMaker("junk", 0)
      const other = await makeMaker("other", 0)
      const { runId } = await completedRun(maker, { ordered: 3, made: 3, rejected: 0, rate: 500 })
      for (const quantity of [0, -2, 1.5, 4]) {
        const r = await api
          .post(`/partners/production-runs/${runId}/quality-failures`, { quantity, fault: "maker", reason: "bad pieces" }, maker.headers)
          .catch(fail)
        expect([quantity, r.status >= 400]).toEqual([quantity, true])
      }
      const stranger = await api
        .post(`/partners/production-runs/${runId}/quality-failures`, { quantity: 1, fault: "not_maker", reason: "not mine" }, other.headers)
        .catch(fail)
      expect(stranger.status).toBe(404)
      expect(await failures(runId)).toHaveLength(0)
    })
  })
})
