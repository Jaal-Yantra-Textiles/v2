/**
 * #3095 — quality failures after a run, rework, retention and what a maker owes.
 *
 * Founder, 2026-12-27:
 *  · Rework first: a failure that is the maker's fault asks the maker to
 *    remake the pieces; reworked pieces cost them nothing.
 *  · Retention: part of each run payout is HELD until quality is known — 15%
 *    for every maker until staff mark them trusted (0%). The held part is
 *    released after 14 days if no maker-fault failure is still open.
 *  · Rework failed or refused: failed pieces × the run's rate come off the held
 *    part first; anything beyond is recorded as OWED (an Open partner credit)
 *    that staff apply to a later payout or cancel (write off).
 *  · A failure that is not the maker's fault never touches their pay.
 *  · Staff and the maker can both record a failure.
 *
 * Every step goes through the REAL HTTP routes (partner complete, admin and
 * partner quality-failure routes, the partner task finish route, the admin
 * resolve, credit and review routes), and every payout and credit is read
 * back through the admin routes in rupees. A service call is used ONLY for
 * state no route can set — moving a hold's date into the past, and running the
 * daily release job (by its default export, as the scheduler does) — and each
 * such place says so. The DB is restored before every test, so
 * each test builds its own maker and run; only `beforeAll` state survives.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { PARTNER_MODULE } from "../../src/modules/partner"
import releaseHeldRunPayoutsJob from "../../src/jobs/release-held-run-payouts"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

type Headers = { headers: Record<string, string> }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const container = () => getContainer()
  const fail = (e: any) => e.response
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

  describe("a run's quality failures: rework first, a held part, and what is owed", () => {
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

    /**
     * The run's pay-now payout (its line claims the run) and its held payout,
     * read through the admin list route — waiting for the completion
     * subscriber, which drafts after the complete route answers.
     */
    const payouts = async (partnerId: string, runId: string, wantHeld = true) => {
      let payNow: any = null
      let held: any[] = []
      for (let i = 0; i < 40; i++) {
        const list = (await api.get(`/admin/payment-submissions?partner_id=${partnerId}&limit=100`, adminHeaders)).data
          .payment_submissions as any[]
        payNow = list.find((s) => (s.items || []).some((it: any) => (it.production_run_ids || []).includes(runId))) ?? null
        held = list.filter((s) => s.hold_reason === "retention" && s.held_for_run_id === runId)
        // The split writes the held payout first, then lowers the pay-now line:
        // wait until the pay-now line carries its retention note too.
        const lines = (payNow?.items || []) as any[]
        const settledTotal =
          Math.abs(lines.reduce((a: number, it: any) => a + Number(it.amount), 0) - Number(payNow?.total_amount)) < 0.01
        const split = lines.some((it: any) => it.cost_breakdown?.retention) && settledTotal
        if (payNow && (!wantHeld || (held.length && split))) break
        await sleep(250)
      }
      return { payNow, held }
    }
    const readPayout = async (id: string) =>
      (await api.get(`/admin/payment-submissions/${id}`, adminHeaders)).data.payment_submission
    const payableRow = async (partnerId: string, runId: string) =>
      ((await api.get(`/admin/payment-submissions/payable-runs?partner_id=${partnerId}`, adminHeaders)).data.payable_runs as any[]).find(
        (r) => r.run_id === runId
      )
    const addBankAccount = async (partnerId: string) => {
      const r = await api
        .post(
          `/admin/payments/partners/${partnerId}/methods`,
          { type: "bank_account", account_name: "QA", account_number: "123456", bank_name: "PNB", ifsc_code: "PUNB0000001" },
          adminHeaders
        )
        .catch(fail)
      expect(r.status).toBeLessThan(300)
    }
    const credits = async (partnerId: string) =>
      (await api.get(`/admin/partners/${partnerId}/credits`, adminHeaders)).data.credits as any[]
    const failures = async (runId: string) =>
      (await api.get(`/admin/production-runs/${runId}/quality-failures`, adminHeaders)).data.quality_failures as any[]
    const resolve = (runId: string, failureId: string, action: string) =>
      api.post(`/admin/production-runs/${runId}/quality-failures/${failureId}/resolve`, { action }, adminHeaders).catch(fail)
    const recordAsStaff = (runId: string, body: Record<string, unknown>) =>
      api.post(`/admin/production-runs/${runId}/quality-failures`, body, adminHeaders).catch(fail)

    /** The maker's bell, through the partner notifications route, filtered to one title. */
    const bells = async (maker: { headers: Headers }, title: string, want = 1) => {
      let out: any[] = []
      for (let i = 0; i < 20; i++) {
        const feed = (await api.get(`/partners/notifications?channel=feed&limit=100`, maker.headers)).data.notifications as any[]
        out = feed.filter((r) => r.data?.title === title)
        if (out.length >= want) break
        await sleep(250)
      }
      return out
    }
    /** SERVICE CALL — no route moves a hold's date; this stands in for 14 days passing. */
    const endHold = async (heldId: string) =>
      (container().resolve("payment_submissions") as any).updatePaymentSubmissions({
        id: heldId,
        held_until: new Date(Date.now() - 60 * 1000),
      })
    /** SERVICE CALL — the daily job, run by its default export exactly as the scheduler runs it. */
    const runReleaseJob = async () => releaseHeldRunPayoutsJob(container() as any)
    const statusOf = async (id: string) => (await readPayout(id)).status as string
    const reconciliationOf = async (submissionId: string) =>
      ((await api.get(`/admin/payment_reports/reconciliation`, adminHeaders)).data.reconciliations as any[]).find(
        (r) => r.reference_id === submissionId
      )
    const owedRow = async (partnerId: string) =>
      (
        (await api.get(`/admin/payment-submissions/partners-owed?include_test=true&include_settled=true`, adminHeaders)).data
          .partners_owed as any[]
      ).find((r) => r.partner_id === partnerId)
    /** Every live (not Rejected) payout that bills this run — its own line, or held for it. */
    const liveRunTotal = async (partnerId: string, runId: string) => {
      const list = (await api.get(`/admin/payment-submissions?partner_id=${partnerId}&limit=100`, adminHeaders)).data
        .payment_submissions as any[]
      return list
        .filter((s) => s.status !== "Rejected")
        .filter(
          (s) =>
            s.held_for_run_id === runId || (s.items || []).some((it: any) => (it.production_run_ids || []).includes(runId))
        )
        .reduce((acc, s) => acc + Number(s.total_amount), 0)
    }

    beforeAll(async () => {
      await createAdminUser(container())
      adminHeaders = await getAuthHeaders(api)
      // "Send to Production" makes a work order, which needs the house store's region.
      await ensureHouseStoreRegion(container())
    })

    it("a new maker: 15% of the run payout is held, it cannot move before its date, and the daily job releases it after", async () => {
      const maker = await makeMaker("new")
      // Ordered 10, made 8, 2 rejected, at ₹1,200 → ₹9,600 for what was made.
      const { runId, designId } = await completedRun(maker, { ordered: 10, made: 8, rejected: 2, rate: 1200 })

      const { payNow, held } = await payouts(maker.id, runId)
      // ₹9,600 = ₹8,160 to pay now + ₹1,440 held (15%).
      expect(payNow.status).toBe("Draft")
      expect(Number(payNow.total_amount)).toBe(8160)
      const line = payNow.items.find((i: any) => (i.production_run_ids || []).includes(runId))
      expect([Number(line.amount), Number(line.quantity)]).toEqual([8160, 8])
      expect(held).toHaveLength(1)
      expect(held[0]).toMatchObject({ status: "Draft", hold_reason: "retention", held_for_run_id: runId, partner_id: maker.id })
      expect(Number(held[0].total_amount)).toBe(1440)
      expect(held[0].items.map((i: any) => [i.source_type, Number(i.amount), i.design_id, i.production_run_ids])).toEqual([
        ["retention", 1440, null, []],
      ])
      const days = (new Date(held[0].held_until).getTime() - Date.now()) / 86400000
      expect(days).toBeGreaterThan(13.9)
      expect(days).toBeLessThan(14.1)

      // 🔑 The pair is ONE claim on the run: the payable screen says billed,
      // nothing is left to bill, and a hand-made payout for any piece is refused.
      const row = await payableRow(maker.id, runId)
      expect(row).toEqual(expect.objectContaining({ billing_status: "billed", billable_remaining: 0, amount: 9600 }))
      const extra = await api
        .post(
          "/admin/payment-submissions",
          {
            partner_id: maker.id,
            design_ids: [designId],
            quantities: { [designId]: 1 },
            unit_amounts: { [designId]: 1200 },
            production_run_ids: { [designId]: [runId] },
          },
          adminHeaders
        )
        .catch(fail)
      expect(extra.status).toBe(400)

      // Not before its date — neither submitted nor approved.
      const early = await api.post(`/admin/payment-submissions/${held[0].id}/submit`, {}, adminHeaders).catch(fail)
      expect(early.status).toBeGreaterThanOrEqual(400)
      expect(String(early.data.message)).toMatch(/hold has not ended/)
      expect((await readPayout(held[0].id)).status).toBe("Draft")

      // The job before the date releases nothing.
      await runReleaseJob()
      expect(await statusOf(held[0].id)).toBe("Draft")

      // After the date it is released for payment, and the maker is told once.
      await endHold(held[0].id)
      await runReleaseJob()
      const released = await readPayout(held[0].id)
      expect([released.status, Number(released.total_amount)]).toEqual(["Pending", 1440])
      expect(await bells(maker, "Held payment released")).toHaveLength(1)
      // Running the job again neither re-releases nor re-tells.
      await runReleaseJob()
      expect(await statusOf(held[0].id)).toBe("Pending")
      await sleep(500)
      expect(await bells(maker, "Held payment released")).toHaveLength(1)

      await addBankAccount(maker.id)
      const approved = await api
        .post(`/admin/payment-submissions/${held[0].id}/review`, { action: "approve" }, adminHeaders)
        .catch(fail)
      expect(approved.status).toBe(200)
      expect((await readPayout(held[0].id)).status).toBe("Approved")
    })

    it("rework first (no money), then a failed rework comes off the held part, and the rest is recorded as owed", async () => {
      const maker = await makeMaker("rework")
      const stranger = await makeMaker("stranger")
      const { runId } = await completedRun(maker, { ordered: 10, made: 8, rejected: 2, rate: 1200 })
      const { held } = await payouts(maker.id, runId)
      const heldId = held[0].id as string
      expect(Number(held[0].total_amount)).toBe(1440)

      // Another partner can neither record nor see failures on this run.
      const intrude = await api
        .post(`/partners/production-runs/${runId}/quality-failures`, { quantity: 1, fault: "maker", reason: "hem uneven" }, stranger.headers)
        .catch(fail)
      expect(intrude.status).toBe(404)
      expect((await api.get(`/partners/production-runs/${runId}/quality-failures`, stranger.headers).catch(fail)).status).toBe(404)

      // 1. The maker reports 1 piece, their fault → rework at once, a task for them.
      const first = await api
        .post(`/partners/production-runs/${runId}/quality-failures`, { quantity: 1, fault: "maker", reason: "hem uneven" }, maker.headers)
        .catch(fail)
      expect(first.status).toBe(201)
      const f1 = first.data.quality_failure
      expect(f1).toMatchObject({ status: "rework", rework_tries: 1, recorded_by_type: "partner", quantity: 1 })
      expect(Number(f1.rate)).toBe(1200)
      expect(Number(f1.amount)).toBe(1200)
      expect(f1.rework_task_id).toBeTruthy()
      expect(await bells(maker, "Rework needed")).toHaveLength(1)

      // While it is open, the held part may not move even after its date.
      await endHold(heldId)
      const blocked = await api.post(`/admin/payment-submissions/${heldId}/submit`, {}, adminHeaders).catch(fail)
      expect(blocked.status).toBeGreaterThanOrEqual(400)
      expect(String(blocked.data.message)).toMatch(/quality failure/)
      await runReleaseJob()
      expect(await statusOf(heldId)).toBe("Draft")

      // The maker finishes the rework task → reworked, nothing moves.
      const finished = await api.post(`/partners/assigned-tasks/${f1.rework_task_id}/finish`, {}, maker.headers).catch(fail)
      expect(finished.status).toBe(200)
      expect((await failures(runId)).find((f) => f.id === f1.id)).toMatchObject({ status: "reworked" })
      expect(Number((await readPayout(heldId)).total_amount)).toBe(1440)
      expect(await bells(maker, "Rework recorded")).toHaveLength(1)

      // 2. Staff record another piece; the rework fails → ₹1,200 off the held part (₹240 left).
      const second = await recordAsStaff(runId, { quantity: 1, fault: "maker", reason: "colour bled" })
      expect(second.status).toBe(201)
      expect(second.data.quality_failure).toMatchObject({ status: "rework", recorded_by_type: "admin" })
      const s2 = await resolve(runId, second.data.quality_failure.id, "rework_failed")
      expect(s2.status).toBe(200)
      expect(s2.data.settlement).toMatchObject({ from_held: 1200, to_credit: 0, credit_id: null })
      expect(s2.data.quality_failure).toMatchObject({ status: "deducted" })
      const heldAfter2 = await readPayout(heldId)
      expect([heldAfter2.status, Number(heldAfter2.total_amount), Number(heldAfter2.items[0].amount)]).toEqual(["Draft", 240, 240])
      // Settling twice is refused, and changes nothing.
      expect((await resolve(runId, second.data.quality_failure.id, "rework_failed")).status).toBeGreaterThanOrEqual(400)
      expect(Number((await readPayout(heldId)).total_amount)).toBe(240)
      expect(await bells(maker, "Deduction for pieces that could not be reworked")).toHaveLength(1)

      // 3. Three more pieces fail and cannot be reworked: ₹3,600 → the last ₹240
      //    held, and ₹3,360 recorded as owed. The held payout is used up.
      const third = await recordAsStaff(runId, { quantity: 3, fault: "maker", reason: "wrong size" })
      expect(third.status).toBe(201)
      // More pieces than were made (8): 1 reworked is cleared, 1 + 3 still count → 4 more = 8 ok, 5 more refused.
      expect((await recordAsStaff(runId, { quantity: 5, fault: "maker", reason: "too many" })).status).toBe(400)
      const s3 = await resolve(runId, third.data.quality_failure.id, "rework_failed")
      expect(s3.status).toBe(200)
      expect(s3.data.settlement).toMatchObject({ from_held: 240, to_credit: 3360 })
      expect((await readPayout(heldId)).status).toBe("Rejected")
      const owed = (await credits(maker.id)).filter((c) => c.source_type === "adjustment")
      expect(owed.map((c) => [c.status, Number(c.amount)])).toEqual([["Open", 3360]])
      expect(owed[0].id).toBe(s3.data.settlement.credit_id)

      // 4. The owed ₹3,360 comes off the maker's next payout. A trusted second
      //    run so its payout is one figure: 5 × ₹1,200 = ₹6,000.
      await api.put(`/admin/partners/${maker.id}`, { payout_retention_bps: 0 }, adminHeaders)
      const next = await completedRun(maker, { ordered: 5, made: 5, rejected: 0, rate: 1200 })
      const { payNow: nextPayout, held: nextHeld } = await payouts(maker.id, next.runId, false)
      expect(nextHeld).toHaveLength(0)
      expect(Number(nextPayout.total_amount)).toBe(6000)
      const applied = await api
        .post(`/admin/partners/${maker.id}/credits/${owed[0].id}/apply`, { submission_id: nextPayout.id }, adminHeaders)
        .catch(fail)
      expect(applied.status).toBe(200)
      const after = (await credits(maker.id)).find((c) => c.id === owed[0].id)
      expect(after).toMatchObject({ status: "Applied", applied_to_submission_id: nextPayout.id })
      // What the ledger still says JYT owes on that payout: ₹6,000 − ₹3,360.
      const ledger = (await api.get(`/admin/payments/partners/${maker.id}/ledger`, adminHeaders)).data
      const entry = (ledger.entries as any[]).find((e) => e.kind === "payout" && (e.id === nextPayout.id || e.submission_id === nextPayout.id))
      expect(Number(ledger.totals.credited)).toBe(3360)
      if (entry && entry.outstanding !== undefined) expect(Number(entry.outstanding)).toBe(2640)

      // 🔴 The credit lowers the money actually PAID, not only the ledger.
      // "Who to pay" agrees first: run 1's ₹8,160 + ₹6,000 − ₹3,360 = ₹10,800.
      expect(Number((await owedRow(maker.id)).billed_unpaid)).toBe(10800)
      expect((await api.post(`/admin/payment-submissions/${nextPayout.id}/submit`, {}, adminHeaders).catch(fail)).status).toBe(200)
      await addBankAccount(maker.id)
      const approvedNext = await api
        .post(`/admin/payment-submissions/${nextPayout.id}/review`, { action: "approve" }, adminHeaders)
        .catch(fail)
      expect(approvedNext.status).toBe(200)
      const recon = await reconciliationOf(nextPayout.id)
      expect([Number(recon.expected_amount), Number(recon.actual_amount), recon.status]).toEqual([2640, 2640, "Matched"])
      const settledRecon = await api.post(`/admin/payment_reports/reconciliation/${recon.id}/settle`, {}, adminHeaders).catch(fail)
      expect(settledRecon.status).toBe(200)
      expect(Number(settledRecon.data.reconciliation.actual_amount)).toBe(2640)
      expect(await statusOf(nextPayout.id)).toBe("Paid")
    })

    it("a trusted maker (0%): one payout, nothing held — a failed rework is all recorded as owed, and staff can write it off", async () => {
      const maker = await makeMaker("trusted", 0)
      const { runId } = await completedRun(maker, { ordered: 10, made: 8, rejected: 2, rate: 1200 })
      const { payNow, held } = await payouts(maker.id, runId, false)
      expect(held).toHaveLength(0)
      expect(Number(payNow.total_amount)).toBe(9600)

      const rec = await recordAsStaff(runId, { quantity: 2, fault: "maker", reason: "torn seam" })
      expect(rec.status).toBe(201)
      const settled = await resolve(runId, rec.data.quality_failure.id, "rework_failed")
      expect(settled.status).toBe(200)
      expect(settled.data.settlement).toMatchObject({ from_held: 0, to_credit: 2400 })
      // The pay-now payout is untouched: nothing is taken from it without staff applying the credit.
      expect(Number((await readPayout(payNow.id)).total_amount)).toBe(9600)
      const [owed] = (await credits(maker.id)).filter((c) => c.source_type === "adjustment")
      expect([owed.status, Number(owed.amount)]).toEqual(["Open", 2400])

      // A maker who gets no more work: staff decide — here, write it off.
      const noReason = await api.post(`/admin/partners/${maker.id}/credits/${owed.id}/cancel`, {}, adminHeaders).catch(fail)
      expect(noReason.status).toBe(400)
      const cancelled = await api
        .post(`/admin/partners/${maker.id}/credits/${owed.id}/cancel`, { reason: "maker stopped working with us; written off" }, adminHeaders)
        .catch(fail)
      expect(cancelled.status).toBe(200)
      expect((await credits(maker.id)).find((c) => c.id === owed.id)?.status).toBe("Cancelled")
      expect((await api.post(`/admin/partners/${maker.id}/credits/${owed.id}/cancel`, { reason: "again" }, adminHeaders).catch(fail)).status).toBe(400)
      // Another partner's id in the URL cannot reach it.
      const other = await makeMaker("other", 0)
      expect((await api.post(`/admin/partners/${other.id}/credits/${owed.id}/cancel`, { reason: "nope" }, adminHeaders).catch(fail)).status).toBe(404)

      // A credit applied AFTER approval still comes off what is sent: ₹9,600 − ₹500.
      expect((await api.post(`/admin/payment-submissions/${payNow.id}/submit`, {}, adminHeaders).catch(fail)).status).toBe(200)
      await addBankAccount(maker.id)
      expect(
        (await api.post(`/admin/payment-submissions/${payNow.id}/review`, { action: "approve" }, adminHeaders).catch(fail)).status
      ).toBe(200)
      expect(Number((await reconciliationOf(payNow.id)).actual_amount)).toBe(9600)
      const late = await api
        .post(`/admin/partners/${maker.id}/credits`, { amount: 500, source_type: "adjustment", reason: "owed from an earlier job" }, adminHeaders)
        .catch(fail)
      expect(late.status).toBe(201)
      const lateApplied = await api
        .post(`/admin/partners/${maker.id}/credits/${late.data.credit.id}/apply`, { submission_id: payNow.id }, adminHeaders)
        .catch(fail)
      expect(lateApplied.status).toBe(200)
      const recon = await reconciliationOf(payNow.id)
      expect([Number(recon.expected_amount), Number(recon.actual_amount)]).toEqual([9100, 9100])
      const settled2 = await api.post(`/admin/payment_reports/reconciliation/${recon.id}/settle`, {}, adminHeaders).catch(fail)
      expect(Number(settled2.data.reconciliation.actual_amount)).toBe(9100)
    })

    it("an explicit amount_override is the final amount paid; credits as large as the payout are refused", async () => {
      const maker = await makeMaker("override", 0)
      await addBankAccount(maker.id)
      const newCredit = async (amount: number) => {
        const c = await api
          .post(`/admin/partners/${maker.id}/credits`, { amount, source_type: "adjustment", reason: "owed for failed pieces" }, adminHeaders)
          .catch(fail)
        expect(c.status).toBe(201)
        return c.data.credit.id as string
      }
      const apply = (creditId: string, submissionId: string) =>
        api.post(`/admin/partners/${maker.id}/credits/${creditId}/apply`, { submission_id: submissionId }, adminHeaders).catch(fail)

      // ₹6,000 payout, ₹3,360 owed applied, staff still type the reduced ₹2,640: paid ₹2,640, not ₹2,640 − ₹3,360.
      const a = await completedRun(maker, { ordered: 5, made: 5, rejected: 0, rate: 1200 })
      const { payNow: pa } = await payouts(maker.id, a.runId, false)
      expect(Number(pa.total_amount)).toBe(6000)
      expect((await apply(await newCredit(3360), pa.id)).status).toBe(200)
      expect((await api.post(`/admin/payment-submissions/${pa.id}/submit`, {}, adminHeaders).catch(fail)).status).toBe(200)
      const okA = await api
        .post(`/admin/payment-submissions/${pa.id}/review`, { action: "approve", amount_override: 2640 }, adminHeaders)
        .catch(fail)
      expect(okA.status).toBe(200)
      const ra = await reconciliationOf(pa.id)
      expect([Number(ra.expected_amount), Number(ra.actual_amount), ra.status]).toEqual([2640, 2640, "Matched"])

      // A payout lowered after its credit was applied: ₹3,360 credit on a ₹3,000 payout is refused, never paid as ₹0 or less.
      const b = await completedRun(maker, { ordered: 5, made: 5, rejected: 0, rate: 1200 })
      const { payNow: pb } = await payouts(maker.id, b.runId, false)
      expect((await apply(await newCredit(3360), pb.id)).status).toBe(200)
      const lineB = pb.items.find((i: any) => (i.production_run_ids || []).includes(b.runId))
      expect((await api.patch(`/admin/payment-submissions/${pb.id}/items/${lineB.id}`, { amount: 3000 }, adminHeaders).catch(fail)).status).toBe(200)
      expect(Number((await readPayout(pb.id)).total_amount)).toBe(3000)
      expect((await api.post(`/admin/payment-submissions/${pb.id}/submit`, {}, adminHeaders).catch(fail)).status).toBe(200)
      const refused = await api.post(`/admin/payment-submissions/${pb.id}/review`, { action: "approve" }, adminHeaders).catch(fail)
      expect(refused.status).toBe(400)
      expect(String(refused.data.message)).toMatch(/nothing would be left to pay/)
      expect(await statusOf(pb.id)).toBe("Pending")
      expect(await reconciliationOf(pb.id)).toBeUndefined()
    })

    it("the held part goes with its pay-now half: reject, delete or re-price can never pay a run more than its figure", async () => {
      const maker = await makeMaker("pair")
      const { runId, designId } = await completedRun(maker, { ordered: 10, made: 8, rejected: 2, rate: 1200 })
      const { payNow, held } = await payouts(maker.id, runId)
      expect([Number(payNow.total_amount), Number(held[0].total_amount)]).toEqual([8160, 1440])
      const payLine = payNow.items.find((i: any) => (i.production_run_ids || []).includes(runId))

      // Re-pricing one half alone is refused (either half).
      const repriced = await api
        .patch(`/admin/payment-submissions/${payNow.id}/items/${payLine.id}`, { unit_amount: 1200 }, adminHeaders)
        .catch(fail)
      expect(repriced.status).toBe(400)
      const heldEdit = await api
        .patch(`/admin/payment-submissions/${held[0].id}/items/${held[0].items[0].id}`, { amount: 9600 }, adminHeaders)
        .catch(fail)
      expect(heldEdit.status).toBe(400)
      expect(Number((await readPayout(payNow.id)).total_amount)).toBe(8160)
      expect(Number((await readPayout(held[0].id)).total_amount)).toBe(1440)

      // Reject the pay-now half → the held half is rejected with it.
      expect((await api.post(`/admin/payment-submissions/${payNow.id}/submit`, {}, adminHeaders).catch(fail)).status).toBe(200)
      const rejected = await api
        .post(`/admin/payment-submissions/${payNow.id}/review`, { action: "reject", rejection_reason: "wrong figure" }, adminHeaders)
        .catch(fail)
      expect(rejected.status).toBe(200)
      expect(await statusOf(held[0].id)).toBe("Rejected")
      expect(await liveRunTotal(maker.id, runId)).toBe(0)

      // The run is billed again as ONE figure: 8 × ₹1,200 = ₹9,600, never ₹9,600 + ₹1,440.
      const rebill = await api
        .post(
          "/admin/payment-submissions",
          {
            partner_id: maker.id,
            design_ids: [designId],
            quantities: { [designId]: 8 },
            unit_amounts: { [designId]: 1200 },
            production_run_ids: { [designId]: [runId] },
          },
          adminHeaders
        )
        .catch(fail)
      expect(rebill.status).toBe(201)
      expect(Number(rebill.data.payment_submission.total_amount)).toBe(9600)
      expect(await liveRunTotal(maker.id, runId)).toBe(9600)
      // The old held part cannot be released on top.
      await endHold(held[0].id)
      await runReleaseJob()
      expect(await statusOf(held[0].id)).toBe("Rejected")

      // Deleting a pay-now Draft takes its held half too.
      const second = await completedRun(maker, { ordered: 2, made: 2, rejected: 0, rate: 1000 })
      const pair2 = await payouts(maker.id, second.runId)
      expect([Number(pair2.payNow.total_amount), Number(pair2.held[0].total_amount)]).toEqual([1700, 300])
      expect((await api.delete(`/admin/payment-submissions/${pair2.payNow.id}`, adminHeaders).catch(fail)).status).toBe(200)
      expect(await statusOf(pair2.held[0].id)).toBe("Rejected")
      expect(await liveRunTotal(maker.id, second.runId)).toBe(0)
    })

    it("two settles at once share the held part (never both take from the same ₹1,440); failures cap at the pieces PAID", async () => {
      const maker = await makeMaker("race")
      const { runId } = await completedRun(maker, { ordered: 10, made: 8, rejected: 2, rate: 1200 })
      const { held } = await payouts(maker.id, runId)
      const heldId = held[0].id as string
      const a = await recordAsStaff(runId, { quantity: 1, fault: "maker", reason: "hole" })
      const b = await recordAsStaff(runId, { quantity: 1, fault: "maker", reason: "stain" })
      expect([a.status, b.status]).toEqual([201, 201])
      const [ra, rb] = await Promise.all([
        resolve(runId, a.data.quality_failure.id, "rework_failed"),
        resolve(runId, b.data.quality_failure.id, "rework_failed"),
      ])
      expect([ra.status, rb.status]).toEqual([200, 200])
      const fromHeld = [ra.data.settlement.from_held, rb.data.settlement.from_held].sort((x, y) => x - y)
      expect(fromHeld).toEqual([240, 1200])
      expect((await readPayout(heldId)).status).toBe("Rejected")
      const owed = (await credits(maker.id)).filter((c) => c.source_type === "adjustment")
      expect(owed.map((c) => [c.status, Number(c.amount)])).toEqual([["Open", 960]])

      // Ordered 10, made 12: only 10 were paid for, so at most 10 can fail.
      const over = await completedRun(maker, { ordered: 10, made: 12, rejected: 0, rate: 100 })
      expect((await recordAsStaff(over.runId, { quantity: 11, fault: "not_maker", reason: "too many" })).status).toBe(400)
      expect((await recordAsStaff(over.runId, { quantity: 10, fault: "not_maker", reason: "dye batch" })).status).toBe(201)
    })

    it("a maker's own 'not my fault' report alerts staff once, cannot block staff, and staff can change the fault", async () => {
      const maker = await makeMaker("selfreport")
      const { runId } = await completedRun(maker, { ordered: 10, made: 8, rejected: 2, rate: 1200 })
      await payouts(maker.id, runId)
      const own = await api
        .post(`/partners/production-runs/${runId}/quality-failures`, { quantity: 8, fault: "not_maker", reason: "fabric was bad" }, maker.headers)
        .catch(fail)
      expect(own.status).toBe(201)
      const fid = own.data.quality_failure.id as string
      expect(own.data.quality_failure).toMatchObject({ fault: "not_maker", status: "open", recorded_by_type: "partner" })

      // Staff are told once, on the admin feed.
      let alerts: any[] = []
      for (let i = 0; i < 20 && !alerts.length; i++) {
        const feed = (await api.get(`/admin/notifications?channel=feed&limit=200`, adminHeaders)).data.notifications as any[]
        alerts = feed.filter((n) => n.data?.metadata?.run_quality_failure_id === fid)
        if (!alerts.length) await sleep(250)
      }
      expect(alerts).toHaveLength(1)
      expect(alerts[0].data.metadata.kind).toBe("run_quality_failure_self_not_maker")

      // The maker's 8 do not stop staff recording what they found.
      const staff = await recordAsStaff(runId, { quantity: 1, fault: "maker", reason: "loose seam" })
      expect(staff.status).toBe(201)

      // The maker's 8 + staff's 1 would be 9 maker-fault pieces on 8 made: the
      // change is refused until staff waive their own (the same pieces).
      const tooMany = await resolve(runId, fid, "fault_is_maker")
      expect(tooMany.status).toBe(400)
      expect(String(tooMany.data.message)).toMatch(/too many/)
      expect((await resolve(runId, staff.data.quality_failure.id, "waive")).status).toBe(200)

      // Staff change the maker's report to the maker's fault → it goes to rework.
      const changed = await resolve(runId, fid, "fault_is_maker")
      expect(changed.status).toBe(200)
      expect(changed.data.quality_failure).toMatchObject({ fault: "maker", status: "rework", rework_tries: 1 })
      expect(changed.data.quality_failure.rework_task_id).toBeTruthy()
      expect((await resolve(runId, fid, "fault_is_maker")).status).toBeGreaterThanOrEqual(400)
    })

    /** Maker-fault pieces that still count (not waived, not reworked) and the money settled on the run. */
    const countedMakerPieces = async (runId: string) =>
      (await failures(runId))
        .filter((f) => f.fault === "maker" && !["waived", "reworked"].includes(f.status))
        .reduce((s, f) => s + Number(f.quantity), 0)
    const settledOnRun = async (runId: string) =>
      (await failures(runId))
        .filter((f) => f.status === "deducted")
        .reduce((s, f) => s + Number(f.deducted_from_held || 0) + Number(f.credited_amount || 0), 0)

    it("#3131: changing a maker's own report to the maker's fault cannot push failed pieces past what was made, and settling never takes more than was paid", async () => {
      // Ordered 8, made 8 at ₹1,200, nothing held → ₹9,600 paid for 8 pieces.
      const maker = await makeMaker("flipcap", 0)
      const { runId } = await completedRun(maker, { ordered: 8, made: 8, rejected: 0, rate: 1200 })

      const own = await api
        .post(`/partners/production-runs/${runId}/quality-failures`, { quantity: 8, fault: "not_maker", reason: "fabric shade off" }, maker.headers)
        .catch(fail)
      expect(own.status).toBe(201)
      // Staff record the real failure on the same 8 — a self-report must not block staff.
      const staff = await recordAsStaff(runId, { quantity: 8, fault: "maker", reason: "seams open" })
      expect(staff.status).toBe(201)

      // Changing the maker's 8 to the maker's fault would make 16 on 8 made: refused.
      const flip = await resolve(runId, own.data.quality_failure.id, "fault_is_maker")
      expect(flip.status).toBe(400)
      expect(await countedMakerPieces(runId)).toBe(8)
      expect((await failures(runId)).find((f) => f.id === own.data.quality_failure.id)).toMatchObject({ fault: "not_maker", status: "open" })

      // Staff's 8 cannot be reworked → settled: exactly 8 × ₹1,200, never more than the ₹9,600 paid.
      const settled = await resolve(runId, staff.data.quality_failure.id, "rework_failed")
      expect(settled.status).toBe(200)
      expect(settled.data.settlement.from_held + settled.data.settlement.to_credit).toBe(9600)
      // The maker's own report still cannot become a second 8 after the settle.
      expect((await resolve(runId, own.data.quality_failure.id, "fault_is_maker")).status).toBe(400)
      expect(await settledOnRun(runId)).toBe(9600)
      const owed = (await credits(maker.id)).filter((c) => c.source_type === "adjustment")
      expect(owed.reduce((s, c) => s + Number(c.amount), 0)).toBe(9600)
    })

    it("#3131: a reworked failure sent back to rework, or settled, must still fit beside failures recorded since", async () => {
      const maker = await makeMaker("reopencap", 0)
      const { runId } = await completedRun(maker, { ordered: 8, made: 8, rejected: 0, rate: 1200 })

      // 8 fail, the maker reworks them → cleared, they no longer count.
      const first = await recordAsStaff(runId, { quantity: 8, fault: "maker", reason: "hems uneven" })
      expect(first.status).toBe(201)
      const fid = first.data.quality_failure.id as string
      expect((await api.post(`/partners/assigned-tasks/${first.data.quality_failure.rework_task_id}/finish`, {}, maker.headers).catch(fail)).status).toBe(200)
      expect((await failures(runId)).find((f) => f.id === fid)).toMatchObject({ status: "reworked" })

      // Staff then find 8 more failed (allowed: the first 8 were cleared).
      const second = await recordAsStaff(runId, { quantity: 8, fault: "maker", reason: "stains" })
      expect(second.status).toBe(201)

      // Sending the first 8 back to rework, or settling them, would count 16 on 8 made: refused.
      expect((await resolve(runId, fid, "rework_again")).status).toBe(400)
      expect((await resolve(runId, fid, "rework_failed")).status).toBe(400)
      expect((await failures(runId)).find((f) => f.id === fid)).toMatchObject({ status: "reworked" })
      expect(await countedMakerPieces(runId)).toBe(8)

      // Settle the second 8: ₹9,600 at most, never ₹19,200.
      expect((await resolve(runId, second.data.quality_failure.id, "rework_failed")).status).toBe(200)
      expect(await settledOnRun(runId)).toBe(9600)
      expect((await credits(maker.id)).filter((c) => c.source_type === "adjustment").reduce((s, c) => s + Number(c.amount), 0)).toBe(9600)
    })

    it("not the maker's fault never touches their pay; a waived failure moves nothing; rework is capped at two tries", async () => {
      const maker = await makeMaker("notmaker")
      const { runId } = await completedRun(maker, { ordered: 10, made: 8, rejected: 2, rate: 1200 })
      const { held } = await payouts(maker.id, runId)
      const heldId = held[0].id as string

      // Fabric came in bad — not the maker's fault: no rework, no deduction, no hold.
      const nm = await recordAsStaff(runId, { quantity: 2, fault: "not_maker", reason: "fabric flaw from supplier" })
      expect(nm.status).toBe(201)
      expect(nm.data.quality_failure).toMatchObject({ status: "open", rework_tries: 0, rework_task_id: null })
      expect((await resolve(runId, nm.data.quality_failure.id, "rework_failed")).status).toBeGreaterThanOrEqual(400)
      expect(await bells(maker, "Quality problem noted (not your fault)")).toHaveLength(1)

      // A maker-fault failure, sent for rework twice, then a third try is refused.
      const mf = await recordAsStaff(runId, { quantity: 1, fault: "maker", reason: "loose button" })
      const fid = mf.data.quality_failure.id as string
      const task1 = mf.data.quality_failure.rework_task_id as string
      expect((await api.post(`/partners/assigned-tasks/${task1}/finish`, {}, maker.headers).catch(fail)).status).toBe(200)
      const again = await resolve(runId, fid, "rework_again")
      expect(again.status).toBe(200)
      expect(again.data.quality_failure).toMatchObject({ status: "rework", rework_tries: 2 })
      const task2 = again.data.quality_failure.rework_task_id as string
      expect(task2).toBeTruthy()
      expect(task2).not.toBe(task1)
      // The OLD task finishing again does nothing: only the current one counts.
      await api.post(`/partners/assigned-tasks/${task1}/finish`, {}, maker.headers).catch(fail)
      expect((await failures(runId)).find((f) => f.id === fid)).toMatchObject({ status: "rework" })
      expect((await api.post(`/partners/assigned-tasks/${task2}/finish`, {}, maker.headers).catch(fail)).status).toBe(200)
      expect((await resolve(runId, fid, "rework_again")).status).toBeGreaterThanOrEqual(400)

      // Staff waive it: nothing moves.
      const waived = await resolve(runId, fid, "waive")
      expect(waived.status).toBe(200)
      expect(waived.data.quality_failure.status).toBe("waived")
      expect(Number((await readPayout(heldId)).total_amount)).toBe(1440)
      expect((await credits(maker.id)).filter((c) => c.source_type === "adjustment")).toHaveLength(0)

      // With only a not-maker failure open, the held part is released on time.
      await endHold(heldId)
      await runReleaseJob()
      const released = await readPayout(heldId)
      expect([released.status, Number(released.total_amount)]).toEqual(["Pending", 1440])

      // Released, but a NEW maker-fault failure arrives before staff approve:
      // approval is refused until it is decided (it may take from this money).
      await addBankAccount(maker.id)
      const late = await recordAsStaff(runId, { quantity: 1, fault: "maker", reason: "stain found at packing" })
      expect(late.status).toBe(201)
      const refused = await api
        .post(`/admin/payment-submissions/${heldId}/review`, { action: "approve" }, adminHeaders)
        .catch(fail)
      expect(refused.status).toBeGreaterThanOrEqual(400)
      expect(String(refused.data.message)).toMatch(/quality failure/)
      expect(await statusOf(heldId)).toBe("Pending")
      // Staff waive it; now the ₹1,440 is approved.
      expect((await resolve(runId, late.data.quality_failure.id, "waive")).status).toBe(200)
      const ok = await api.post(`/admin/payment-submissions/${heldId}/review`, { action: "approve" }, adminHeaders).catch(fail)
      expect(ok.status).toBe(200)
      const approved = await readPayout(heldId)
      expect([approved.status, Number(approved.total_amount)]).toEqual(["Approved", 1440])

      // A partner cannot set their own retention; staff values out of range are refused.
      await api.put(`/partners/update`, { name: "QA notmaker", payout_retention_bps: 0 }, maker.headers).catch(fail)
      const row: any = await (container().resolve(PARTNER_MODULE) as any).retrievePartner(maker.id, { select: ["id", "payout_retention_bps"] })
      expect(row.payout_retention_bps).toBeNull()
      expect((await api.put(`/admin/partners/${maker.id}`, { payout_retention_bps: 20000 }, adminHeaders).catch(fail)).status).toBe(400)
    })
  })
})
