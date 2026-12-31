/**
 * Failed pieces, reported by either side (founder, 2026-12-29).
 *
 *  - The maker says at the finish how many are good and how many failed. Pay
 *    and what may be sent on follow the good count.
 *  - The producer may report pieces that failed AFTER passing the work, for 7
 *    days from the pass. The maker reworks first; a payout already approved is
 *    never changed, what is owed is recorded for staff.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/failed-pieces-both-sides-scenario.spec.ts
 */
import { Modules } from "@medusajs/framework/utils"

import { reportFailedPieces } from "../../src/lib/producer-failure-report"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

const DAY = 24 * 60 * 60 * 1000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api as any, getContainer)
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const runs = () => getContainer().resolve("production_runs") as any
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any

  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (ok(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }

  /** What the completion told the rest of the platform, from the run's activity log. */
  const completedEvent = (j: { makerRunId: string }) =>
    until(
      async () => (await runs().listProductionRunActivities({ production_run_id: j.makerRunId })) as any[],
      (rows) => rows.some((r) => r.kind === "completed")
    ).then((rows) => rows.find((r) => r.kind === "completed")!.payload)

  /** A paid job of 6 at 800 each, with the maker. */
  const job = async () => {
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    await ensureHouseStoreRegion(getContainer())
    const producer = await world.login("Neel Studio")
    const maker = await world.login("Asha Tailoring")
    await world.makeProducer(producer.id)
    await world.rate(maker.id, "stitching")
    const store = await world.warehouse(producer.id, "Studio store")
    await world.warehouse(maker.id, "Workshop")
    const t = await world.startJob(producer, maker, "Indigo wrap top", { payment_mode: "full" })
    return { admin, producer, maker, store, ...t }
  }
  type Job = Awaited<ReturnType<typeof job>>

  const finish = async (j: Job, count: Record<string, unknown>) => {
    for (const step of ["accept", "start", "finish"]) {
      await api.post(`/partners/production-runs/${j.makerRunId}/${step}`, {}, j.maker.headers)
    }
    return caught(api.post(`/partners/production-runs/${j.makerRunId}/complete`, count, j.maker.headers))
  }
  const pass = async (j: Job) => {
    await until(
      async () => (await bills().listPurchaseBillJobs({ id: j.jobId }))[0],
      (x: any) => !!x.quality_check_task_id && x.quality_check_task_id !== "claiming"
    )
    const res = await caught(api.post(`/partners/estimate-jobs/${j.jobId}/quality-check`, { result: "passed" }, j.producer.headers))
    expect(res.status).toBe(201)
  }
  const passed = async (count: Record<string, unknown> = { produced_quantity: 6 }) => {
    const j = await job()
    expect((await finish(j, count)).status).toBe(200)
    await pass(j)
    return j
  }
  const report = (j: Job, body: Record<string, unknown>, who = j.producer) =>
    caught(api.post(`/partners/production-runs/${j.makerRunId}/quality-failures`, { reason: "Seams open", ...body }, who.headers))
  const quality = async (j: Job, who = j.producer) =>
    (await api.get(`/partners/production-runs/${j.makerRunId}/quality-failures`, who.headers)).data
  const payout = (j: Job) =>
    until(
      async () =>
        (await (getContainer().resolve("payment_submissions") as any).listPaymentSubmissionItems({ design_id: [j.designId] }, { relations: ["submission"] })).filter(
          (i: any) => (i.production_run_ids ?? []).includes(j.makerRunId)
        ),
      (v: any[]) => v.length === 1
    ).then((v: any[]) => v[0].submission)

  describe("the maker's own count", () => {
    it("good and failed: pay and what may be sent on follow the good pieces, and the producer sees both", async () => {
      const j = await job()
      const res = await finish(j, { produced_quantity: 4, rejected_quantity: 2, rejection_reason: "stitching_defect", rejection_notes: "Thread broke" })
      expect(res.status).toBe(200)
      const run = await runs().retrieveProductionRun(j.makerRunId)
      expect(run).toMatchObject({ produced_quantity: 4, rejected_quantity: 2, rejection_reason: "stitching_defect" })
      const full = Number(run.partner_cost_estimate)
      expect(Number((await payout(j)).total_amount)).toBeCloseTo((full * 4) / 6, 2)

      const seen = (await api.get(`/partners/production-runs/${j.producerRunId}`, j.producer.headers)).data.estimate_job
      expect(seen.pieces).toEqual({ ordered: 6, good: 4, failed: 2, failed_reason: "stitching_defect", failed_notes: "Thread broke" })

      const send = (quantity: number) =>
        caught(api.post(`/partners/production-runs/${j.makerRunId}/transfers`, { quantity, reason: "stock", to_location_id: j.store }, j.maker.headers))
      const tooManySent = await send(5)
      expect([tooManySent.status, tooManySent.data.message]).toEqual([400, "Only 4 more pieces of this job can be sent (4 made, 0 already sent)."])

      // The producer cannot report more than the 4 that were good.
      await pass(j)
      expect((await quality(j)).report).toMatchObject({ open: true, pieces_left: 4 })
      const tooMany = await report(j, { quantity: 5 })
      expect(tooMany.status).toBe(400)
      expect(tooMany.data.message).toBe("You passed 4 piece(s) and 0 are already reported as failed: 5 more is too many.")
    })

    it("every piece failed: no pay is drafted", async () => {
      const j = await job()
      expect((await finish(j, { produced_quantity: 0, rejected_quantity: 6, rejection_reason: "fabric_flaw" })).status).toBe(200)
      await new Promise((r) => setTimeout(r, 1500))
      const items = await (getContainer().resolve("payment_submissions") as any).listPaymentSubmissionItems({ design_id: [j.designId] })
      expect(items).toHaveLength(0)
    })

    it("counts that do not add up are refused; an older app that sends one number still works", async () => {
      const j = await job()
      const short = await finish(j, { produced_quantity: 3, rejected_quantity: 2 })
      expect(short.status).toBe(400)
      expect(short.data.message).toContain("accounts for 5 of 6")
      const complete = (body: any) => caught(api.post(`/partners/production-runs/${j.makerRunId}/complete`, body, j.maker.headers))
      expect((await complete({ produced_quantity: -1, rejected_quantity: 7 })).status).toBe(400)
      expect((await complete({ produced_quantity: 6 })).status).toBe(200)
      expect(await runs().retrieveProductionRun(j.makerRunId)).toMatchObject({ produced_quantity: 6, rejected_quantity: null })
    })

    it("failed pieces told when the work was finished still count when the reply is only the good number", async () => {
      const j = await job()
      for (const step of ["accept", "start", "finish"]) {
        await api.post(`/partners/production-runs/${j.makerRunId}/${step}`, {}, j.maker.headers)
      }
      await runs().updateProductionRuns({ id: j.makerRunId, rejected_quantity: 2 })
      const res = await caught(api.post(`/partners/production-runs/${j.makerRunId}/complete`, { produced_quantity: 4 }, j.maker.headers))
      expect(res.status).toBe(200)
      expect(await runs().retrieveProductionRun(j.makerRunId)).toMatchObject({ produced_quantity: 4, rejected_quantity: 2 })
      expect(await completedEvent(j)).toMatchObject({ produced_quantity: 4, rejected_quantity: 2 })
    })

    it("finished again after rework: the earlier failed count no longer covers for missing pieces", async () => {
      const j = await job()
      const step = (name: string, body: any = {}) =>
        caught(api.post(`/partners/production-runs/${j.makerRunId}/${name}`, body, j.maker.headers))
      for (const name of ["accept", "start", "finish"]) expect((await step(name)).status).toBe(200)
      await runs().updateProductionRuns({ id: j.makerRunId, rejected_quantity: 2 })
      expect((await step("finish")).status).toBe(200)
      expect((await runs().retrieveProductionRun(j.makerRunId)).rejected_quantity).toBeNull()

      const short = await step("complete", { produced_quantity: 4 })
      expect(short.status).toBe(400)
      expect(short.data.message).toContain("accounts for 4 of 6")
      expect((await step("complete", { produced_quantity: 5, rejected_quantity: 1 })).status).toBe(200)
      expect(await runs().retrieveProductionRun(j.makerRunId)).toMatchObject({ produced_quantity: 5, rejected_quantity: 1 })
      expect(await completedEvent(j)).toMatchObject({ produced_quantity: 5, rejected_quantity: 1 })
    })

    it("all 6 good after rework: the run and the event both say none failed", async () => {
      const j = await job()
      for (const step of ["accept", "start", "finish"]) {
        await api.post(`/partners/production-runs/${j.makerRunId}/${step}`, {}, j.maker.headers)
      }
      await runs().updateProductionRuns({ id: j.makerRunId, rejected_quantity: 2 })
      expect((await caught(api.post(`/partners/production-runs/${j.makerRunId}/complete`, { produced_quantity: 6 }, j.maker.headers))).status).toBe(200)
      expect(await runs().retrieveProductionRun(j.makerRunId)).toMatchObject({ produced_quantity: 6, rejected_quantity: 0 })
      expect(await completedEvent(j)).toMatchObject({ produced_quantity: 6, rejected_quantity: 0 })
    })
  })

  describe("the producer, after passing the work", () => {
    it("reports 2 of 6: the maker is asked to rework, staff are told, and neither side reads the other's money", async () => {
      const j = await passed()
      const res = await report(j, { quantity: 2, notes: "Left side" })
      expect(res.status).toBe(201)
      expect(res.data.quality_failure).toMatchObject({ quantity: 2, fault: "maker", reported_by: "producer", status: "rework" })
      for (const k of ["rate", "amount", "partner_id", "recorded_by"]) expect(res.data.quality_failure).not.toHaveProperty(k)

      const mine = await quality(j)
      expect(mine.report).toMatchObject({ open: true, pieces_left: 4 })
      const theirs = await quality(j, j.maker)
      expect(theirs.report).toBeNull()
      expect(theirs.quality_failures[0]).toMatchObject({ reported_by: "producer", status: "rework" })
      expect(JSON.stringify(theirs)).not.toContain(j.producer.id)

      const alerts = await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ template: "admin-ui" }, { take: 200 })
      const mineAlert = alerts.filter((n: any) => n.data?.metadata?.kind === "run_quality_failure_from_producer" && n.data.metadata.production_run_id === j.makerRunId)
      expect(mineAlert).toHaveLength(1)
      expect(mineAlert[0].data.metadata.payout_status).toBeNull()
    })

    it("the same report sent twice, even at the same moment, is one; more than were passed is refused", async () => {
      const j = await passed()
      const [a, b] = await Promise.all([report(j, { quantity: 4 }), report(j, { quantity: 4 })])
      expect([a.status, b.status]).toEqual([201, 201])
      expect(a.data.quality_failure.id).toBe(b.data.quality_failure.id)
      expect((await runs().listRunQualityFailures({ production_run_id: j.makerRunId }))).toHaveLength(1)

      const more = await report(j, { quantity: 3, reason: "Colour ran" })
      expect(more.status).toBe(400)
      expect(more.data.message).toBe("You passed 6 piece(s) and 4 are already reported as failed: 3 more is too many.")
      expect((await report(j, { quantity: 2, reason: "Colour ran" })).status).toBe(201)
      expect((await quality(j)).report).toMatchObject({ open: false, pieces_left: 0 })
    })

    it("only for 7 days from the pass, to the second", async () => {
      const j = await passed()
      const at = new Date("2026-06-01T10:00:00.000Z")
      await bills().updatePurchaseBillJobs({ id: j.jobId, quality_checked_at: at })
      const say = (now: Date, reason: string) =>
        reportFailedPieces(getContainer(), { run_id: j.makerRunId, producer_id: j.producer.id, quantity: 1, reason }, now)
      await expect(say(new Date(at.getTime() + 7 * DAY + 1), "Late")).rejects.toThrow("for 7 days after you pass the work. The maker's pay is final now.")
      expect((await say(new Date(at.getTime() + 7 * DAY), "In time")).quantity).toBe(1)
      // Through the route: months later.
      const late = await report(j, { quantity: 1, reason: "Much later" })
      expect(late.status).toBe(400)
      expect(late.data.message).toContain("final now")
      expect((await quality(j)).report).toMatchObject({ open: false, until: "2026-06-08T10:00:00.000Z" })
    })

    it("not before the pass, not by anyone else, not without saying what is wrong", async () => {
      const j = await job()
      expect((await finish(j, { produced_quantity: 6 })).status).toBe(200)
      expect((await quality(j)).report).toBeNull()
      const early = await report(j, { quantity: 1 })
      expect(early.status).toBe(400)
      expect(early.data.message).toContain("Check the work first")
      await pass(j)
      const outsider = await world.login("Someone else")
      expect((await report(j, { quantity: 1 }, outsider)).status).toBe(404)
      expect((await report(j, { quantity: 1, reason: "" })).status).toBe(400)
      expect((await report(j, { quantity: 0 })).status).toBe(400)
      expect((await report(j, { quantity: 1.5 })).status).toBe(400)
      expect((await report(j, { quantity: 1, fault: "not_maker" })).status).toBe(400)
      // The maker still has to say whose fault it was.
      expect((await report(j, { quantity: 1 }, j.maker)).status).toBe(400)
      expect(await runs().listRunQualityFailures({ production_run_id: j.makerRunId })).toHaveLength(0)
    })

    it("a maker's own 'not my fault' report does not use up what the producer may report", async () => {
      const j = await passed()
      expect((await report(j, { quantity: 6, fault: "not_maker", reason: "Fabric was weak" }, j.maker)).status).toBe(201)
      expect((await report(j, { quantity: 6 })).status).toBe(201)
    })

    it("a piece that never arrived cannot be reported as failed work", async () => {
      const j = await passed()
      await runs().updateProductionRuns({ id: j.makerRunId, arrived_quantity: 5, handed_over_quantity: 6 })
      expect((await report(j, { quantity: 6 })).status).toBe(400)
      expect((await report(j, { quantity: 5 })).status).toBe(201)
    })

    it("after the payout is approved: it is not changed; a failed rework is recorded as owed", async () => {
      const j = await passed()
      const p = await payout(j)
      if (p.status === "Draft") {
        expect((await caught(api.post(`/partners/payment-submissions/${p.id}/submit`, {}, j.maker.headers))).status).toBe(200)
      }
      await api.post(
        `/admin/payments/partners/${j.maker.id}/methods`,
        { type: "bank_account", account_name: "Asha Tailoring", account_number: "123456", bank_name: "Sample Bank", ifsc_code: "SMPL0000001" },
        j.admin
      )
      const ok = await caught(api.post(`/admin/payment-submissions/${p.id}/review`, { action: "approve" }, j.admin))
      expect([ok.status, ok.data.message]).toEqual([200, undefined])
      const before = await payout(j)

      const res = await report(j, { quantity: 2 })
      expect(res.status).toBe(201)
      const settled = await caught(
        api.post(`/admin/production-runs/${j.makerRunId}/quality-failures/${res.data.quality_failure.id}/resolve`, { action: "rework_failed" }, j.admin)
      )
      expect(settled.status).toBe(200)
      const after = await payout(j)
      expect([after.status, Number(after.total_amount)]).toEqual([before.status, Number(before.total_amount)])
      const credits = (await api.get(`/admin/partners/${j.maker.id}/credits`, j.admin)).data.credits.filter((c: any) => c.source_type === "adjustment")
      expect(credits).toHaveLength(1)
      const run = await runs().retrieveProductionRun(j.makerRunId)
      expect(Number(credits[0].amount)).toBeCloseTo((Number(run.partner_cost_estimate) / 6) * 2, 1)

      const alerts = await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ template: "admin-ui" }, { take: 200 })
      const alert = alerts.find((n: any) => n.data?.metadata?.kind === "run_quality_failure_from_producer" && n.data.metadata.production_run_id === j.makerRunId)
      expect(alert.data.metadata.payout_status).toBe(before.status)
    })
  })
})
