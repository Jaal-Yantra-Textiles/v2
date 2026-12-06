/**
 * Partner-originated production runs (roadmap #6, Phase 4).
 *
 * A partner creates a SELF-APPROVED production run for their own design and
 * makes it themselves. #2753 (founder 2026-12-05): `outsourced` is retired —
 * another maker makes a design through maker estimates — so the route refuses
 * it with a pointer there. Outsourced runs made before keep their read access.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-production-run-create
 */

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import designPartnersLink from "../../src/links/design-partners-link"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { createProductionRunWorkflow } from "../../src/workflows/production-runs/create-production-run"

const PARTNER_PASSWORD = "supersecret"
jest.setTimeout(180_000)

async function createPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `prun-${label}-${unique}@jyt.test`
  await api.post("/auth/partner/emailpass/register", {
    email,
    password: PARTNER_PASSWORD,
  })
  let login = await api.post("/auth/partner/emailpass", {
    email,
    password: PARTNER_PASSWORD,
  })
  let headers: Record<string, string> = {
    Authorization: `Bearer ${login.data.token}`,
  }
  const partnerRes = await api.post(
    "/partners",
    {
      name: `PRun ${label} ${unique}`,
      handle: `prun-${label}-${unique}`,
      admin: { email, first_name: "Test", last_name: "Partner" },
    },
    { headers }
  )
  expect(partnerRes.status).toBe(200)
  login = await api.post("/auth/partner/emailpass", {
    email,
    password: PARTNER_PASSWORD,
  })
  headers = { Authorization: `Bearer ${login.data.token}` }
  return { partnerId: partnerRes.data.partner.id as string, partnerHeaders: headers }
}

/** #2753 — only an active partner who takes work from other partners can be a run's maker. */
async function openAsMaker(container: any, partnerId: string) {
  await container.resolve(PARTNER_MODULE).updatePartners({ id: partnerId, status: "active", accepts_partner_work: true })
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner-originated production runs (roadmap 6, Phase 4)", () => {
    let adminHeaders: Record<string, any>

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      adminHeaders = await getAuthHeaders(api)
      try {
        await api.post(
          "/admin/email-templates",
          {
            name: "Admin Partner Created",
            template_key: "partner-created-from-admin",
            subject: "s",
            html_content: "<div>ok</div>",
            from: "t@t.com",
            variables: {},
            template_type: "email",
          },
          adminHeaders
        )
      } catch {
        /* pre-existing */
      }
    })

    async function ownDesign(partnerHeaders: any) {
      const res = await api.post(
        "/partners/designs",
        { name: "Run Design", design_type: "Original" },
        { headers: partnerHeaders }
      )
      expect(res.status).toBe(201)
      return res.data.design.id as string
    }

    it("creates a self-approved in_house run owned by the partner", async () => {
      const { partnerId, partnerHeaders } = await createPartner(api, "inhouse")
      const designId = await ownDesign(partnerHeaders)

      const res = await api.post(
        `/partners/designs/${designId}/production-runs`,
        { quantity: 5, execution_mode: "in_house" },
        { headers: partnerHeaders }
      )
      expect(res.status).toBe(201)
      const run = res.data.production_run
      // Self-approved + self-started → in_progress (ready to work).
      expect(run.status).toBe("in_progress")
      expect(run.execution_mode).toBe("in_house")
      expect(run.partner_id).toBe(partnerId)
      expect(run.sub_partner_id == null).toBe(true)
      expect(Number(run.quantity)).toBe(5)

      // The run shows up in the partner's own run list.
      const list = await api.get("/partners/production-runs?limit=100", {
        headers: partnerHeaders,
      })
      expect(
        (list.data.production_runs || list.data.productionRuns || []).map(
          (r: any) => r.id
        )
      ).toContain(run.id)
    })

    it("refuses outsourced (retired, #2753): points to maker estimates, creates nothing", async () => {
      const { partnerHeaders: owner } = await createPartner(api, "owner")
      const { partnerId: subId } = await createPartner(api, "vendor")
      await openAsMaker(getContainer(), subId)
      const designId = await ownDesign(owner)

      for (const body of [
        { quantity: 2, execution_mode: "outsourced", sub_partner_id: subId },
        { quantity: 2, execution_mode: "outsourced" },
        { quantity: 2, execution_mode: "in_house", sub_partner_id: subId },
      ]) {
        const res = await api.post(`/partners/designs/${designId}/production-runs`, body, {
          headers: owner,
          validateStatus: () => true,
        })
        expect(res.status).toBe(400)
        expect(JSON.stringify(res.data)).toMatch(/Ask makers/)
      }

      const runs: any = getContainer().resolve("production_runs")
      expect(await runs.listProductionRuns({ design_id: designId })).toHaveLength(0)
    })

    /**
     * #2028 item 5. The sub-partner is the one actually making the garment, and
     * `cost-summary` + `transfers` already admitted them — run-detail did not,
     * so the same actor got a 404 on the resource whose cost they could read.
     * Founder's call (2026-09-13): the executor may see the run they execute.
     *
     * The second assertion is the one that matters. The route scopes its
     * `query.graph` by partner, and keying that on `partner_id` for a
     * sub-partner returns NOTHING — the handler then falls back to a bare
     * retrieve, which has no `tasks` and no `order.id`. That failure is silent:
     * a 200 with a thinner body. So this asserts the SHAPE, not just the status.
     */
    it("lets the outsourced sub-partner read the run they are executing", async () => {
      const { partnerId: ownerId, partnerHeaders: owner } = await createPartner(api, "src")
      const { partnerId: subId, partnerHeaders: sub } = await createPartner(
        api,
        "exec"
      )
      const { partnerHeaders: stranger } = await createPartner(api, "outsider")
      await openAsMaker(getContainer(), subId)
      const designId = await ownDesign(owner)

      // Made the way the retired route used to (#2753): runs like this exist.
      const { result: legacy } = await createProductionRunWorkflow(getContainer()).run({
        input: {
          design_id: designId,
          partner_id: ownerId,
          quantity: 1,
          run_type: "production",
          status: "in_progress",
          execution_mode: "outsourced",
          sub_partner_id: subId,
          metadata: { source: "partner.self_serve" },
        } as any,
      })
      const runId = (legacy as any).id as string

      const asSub = await api.get(`/partners/production-runs/${runId}`, {
        headers: sub,
        validateStatus: () => true,
      })
      expect(asSub.status).toBe(200)
      const seen = asSub.data.production_run || asSub.data.productionRun
      expect(seen.id).toBe(runId)
      expect(seen.sub_partner_id).toBe(subId)
      // The full graph payload, not the bare-retrieve fallback.
      expect(seen).toHaveProperty("tasks")

      // The originator still reads it.
      const asOwner = await api.get(`/partners/production-runs/${runId}`, {
        headers: owner,
        validateStatus: () => true,
      })
      expect(asOwner.status).toBe(200)

      // An unrelated partner is still shut out — widening the scope to the
      // executor must not widen it to everyone.
      const asStranger = await api.get(`/partners/production-runs/${runId}`, {
        headers: stranger,
        validateStatus: () => true,
      })
      expect([401, 403, 404]).toContain(asStranger.status)
    })

    /**
     * #2028 item 5, end to end. A partner cannot self-pay, so their own
     * production is an EXPENSE they carry — visible, priced, filterable — and
     * never a row that can be ticked into a platform payout.
     *
     * Both halves are asserted because either alone is a false pass: present in
     * the expense bucket while ALSO sitting in `payable_runs` is exactly the
     * bug, and absent from `payable_runs` while invisible everywhere is the
     * silent drop the bucket exists to prevent.
     */
    it("files a partner's own completed production as an expense, not a payable", async () => {
      const { partnerId, partnerHeaders } = await createPartner(api, "ownexp")
      const designId = await ownDesign(partnerHeaders)

      const created = await api.post(
        `/partners/designs/${designId}/production-runs`,
        { quantity: 2, execution_mode: "in_house" },
        { headers: partnerHeaders }
      )
      expect(created.status).toBe(201)
      const runId = created.data.production_run.id as string
      expect(created.data.production_run.metadata?.source).toBe("partner.self_serve")

      // A self-approved run lands `in_progress` with no `started_at`, so the
      // lifecycle still has to be walked: start, then finish, then complete.
      const started = await api.post(
        `/partners/production-runs/${runId}/start`,
        {},
        { headers: partnerHeaders, validateStatus: () => true }
      )
      expect(started.status).toBeLessThan(300)
      const finished = await api.post(
        `/partners/production-runs/${runId}/finish`,
        {},
        { headers: partnerHeaders, validateStatus: () => true }
      )
      expect(finished.status).toBeLessThan(300)
      const done = await api.post(
        `/partners/production-runs/${runId}/complete`,
        {
          produced_quantity: 2,
          partner_cost_estimate: 500,
          cost_type: "per_unit",
        },
        { headers: partnerHeaders, validateStatus: () => true }
      )
      expect(done.status).toBeLessThan(300)

      const res = await api.get("/partners/payment-submissions/payable-runs", {
        headers: partnerHeaders,
        validateStatus: () => true,
      })
      expect(res.status).toBe(200)

      // Their own cost, stated — 2 x 500.
      const expenses = res.data.partner_expense_runs || []
      expect(expenses.map((r: any) => r.run_id)).toContain(runId)
      const row = expenses.find((r: any) => r.run_id === runId)
      expect(row.amount).toBe(1000)
      expect(row.costed).toBe(true)
      expect(res.data.partner_expense_total).toBe(1000)

      // And nowhere the platform could pay it from.
      expect(
        (res.data.payable_runs || []).map((r: any) => r.run_id)
      ).not.toContain(runId)
      // Not an "exclusion" either — it is real work, just not ours.
      expect(
        (res.data.excluded_runs || []).map((r: any) => r.run_id)
      ).not.toContain(runId)

      // ⚠️ The admin twin is NOT asserted here: admin auth does not work in
      // this spec. A control (`GET /admin/partners`) with freshly-fetched
      // headers 401s at this point too, so it is the scaffolding, not the
      // route — the existing email-template POST above swallows the same 401
      // in a try/catch, which is why nobody had noticed. Agreement between the
      // two screens is instead guaranteed structurally: both call the same pure
      // `partner-expense-runs` helper, which is unit-tested directly. That is
      // why it was extracted rather than the logic being written twice.
    })

    it("blocks non-owners", async () => {
      const { partnerHeaders: owner } = await createPartner(api, "validate")
      const { partnerHeaders: intruder } = await createPartner(api, "intruder")
      const designId = await ownDesign(owner)

      // Non-owner can't create a run on someone else's design.
      const intruderRes = await api.post(
        `/partners/designs/${designId}/production-runs`,
        { execution_mode: "in_house" },
        { headers: intruder, validateStatus: () => true }
      )
      expect([400, 401, 403]).toContain(intruderRes.status)
    })
  })
})
