/**
 * How makers answer a producer, and the edges around accepting, through the
 * real routes:
 *
 *   1. Verdicts: `cannot_make` is never acceptable; `with_changes` carries its
 *      price; accepting twice is refused; a withdraw before paying reopens the
 *      request for another maker; PayU's duplicate webhook makes one job.
 *   2. Someone else's design, request, job or stage: 404, never a leak.
 *   3. Mid-chain: the stage-2 maker turns down a paid, waiting job — the
 *      producer hears it once with the refund; stage 1 carries on.
 *   4. Mid-chain: the stage-1 maker turns down a paid job while stage 2 is paid
 *      and waiting — stage 2 shows it is waiting on a cancelled stage; the
 *      producer hears it once and may accept another maker for stage 1.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-maker-responses-edge-scenario.spec.ts
 */
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerScenario } from "../helpers/producer-scenario"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"

jest.setTimeout(600 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const s = producerScenario(api, getContainer)

  describe("maker responses and accept edges", () => {
    let wa: ReturnType<typeof s.stubWhatsApp>
    beforeEach(() => {
      wa = s.stubWhatsApp()
    })
    afterEach(() => wa?.restore())

    const FACETS = { technique: "stitching", quantity: 6 }
    const responseOf = (req: any, makerId: string) =>
      req.estimates.find((e: any) => e.maker.id === makerId).response_id as string

    it("cannot_make is never acceptable; with_changes is; a second accept is refused; withdraw reopens; a duplicate webhook makes one job", async () => {
      await ensureHouseStoreRegion(getContainer())
      const producer = await s.partner("producer")
      await s.makeProducer(producer.id)
      const [no, changes, yes] = [await s.partner("no"), await s.partner("changes"), await s.partner("yes")]
      for (const m of [no, changes, yes]) await s.rate(m.id, "stitching")
      const designId = await s.design(producer, "Verdict top")
      const base = `/partners/designs/${designId}/estimate-requests`

      const req = (await api.post(base, { maker_ids: [no.id, changes.id, yes.id], facets: FACETS }, producer.headers)).data
        .estimate_request
      const submit = (who: any, body: any) => s.fail(api.post(`/partners/inquiries/${req.id}/submit`, body, who.headers))
      expect((await submit(no, { verdict: "cannot_make", notes: "no silk machine" })).status).toBe(200)
      expect((await submit(changes, { verdict: "with_changes", unit_price: 900, notes: "French seams add a day" })).status).toBe(200)
      expect((await submit(yes, { verdict: "can_make", unit_price: 800 })).status).toBe(200)

      const accept = (makerId: string, extra: any = {}) =>
        s.fail(api.post(`${base}/${req.id}/accept`, { response_id: responseOf(req, makerId), ...extra }, producer.headers))

      // "I can't make this" has no price to accept.
      const refusedNo = await accept(no.id)
      expect(refusedNo.status).toBe(400)

      // "With changes" is a firm price: ₹900 × 6 = ₹5,400.
      const tookChanges = await accept(changes.id)
      expect(tookChanges.status).toBe(201)
      expect(tookChanges.data.bill).toMatchObject({ total: 5400 })

      // One accepted estimate per request: a second accept is refused.
      const second = await accept(yes.id)
      expect(second.status).toBe(400)

      // Withdrawn before paying → the bill is cancelled and the request reopens.
      const withdrawn = await s.fail(api.post(`${base}/${req.id}/withdraw`, {}, producer.headers))
      expect(withdrawn.status).toBe(200)
      const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      expect((await bills.retrievePurchaseBill(tookChanges.data.bill.id)).status).toBe("cancelled")
      // Withdrawing twice changes nothing more.
      expect((await s.fail(api.post(`${base}/${req.id}/withdraw`, {}, producer.headers))).status).toBeGreaterThanOrEqual(400)

      // Now the ₹800 maker, paid in full.
      const tookYes = await accept(yes.id, { payment_mode: "full" })
      expect(tookYes.status).toBe(201)
      expect(tookYes.data.bill).toMatchObject({ total: 4800, due_now: { amount: 4800 } })
      const paymentId = await s.payBill(tookYes.data.bill.id)
      // PayU sends the same success again: one job, one run, one "accepted" message.
      await s.settle(paymentId, "T-dup")
      await s.quiet()
      const jobs = await bills.listPurchaseBillJobs({ bill_id: tookYes.data.bill.id })
      expect(jobs).toHaveLength(1)
      const runs: any = getContainer().resolve("production_runs")
      const makerRuns = await runs.listProductionRuns({ partner_id: yes.id })
      expect(makerRuns).toHaveLength(1)
      expect((await s.whatsappTo(yes.id)).filter(([t]) => t === "estimate_accepted")).toHaveLength(1)
      // The withdrawn maker never got a job, nor an "accepted" message.
      expect(await runs.listProductionRuns({ partner_id: changes.id })).toHaveLength(0)
      expect(await s.feedOf(changes.id, "estimate_accepted")).toHaveLength(0)

      // Paid → no more withdrawing.
      expect((await s.fail(api.post(`${base}/${req.id}/withdraw`, {}, producer.headers))).status).toBe(400)

      // A maker answering after the job went elsewhere does not get it.
      const lateAnswer = await submit(no, { verdict: "can_make", unit_price: 500 })
      const reqAfter = (await api.get(base, producer.headers)).data.estimate_requests.find((r: any) => r.id === req.id)
      const accepted = reqAfter.estimates.filter((e: any) => e.accepted_at)
      expect(accepted.map((e: any) => e.maker.id)).toEqual([yes.id])
      expect([200, 400]).toContain(lateAnswer.status)
    })

    it("someone else's design, request, job and stage are refused (404, or 400 on the design-owner check)", async () => {
      await ensureHouseStoreRegion(getContainer())
      const producer = await s.partner("producer")
      await s.makeProducer(producer.id)
      const rival = await s.partner("rival-producer")
      await s.makeProducer(rival.id)
      const maker = await s.partner("maker")
      const stranger = await s.partner("stranger-maker")
      await s.rate(maker.id, "stitching")
      await s.rate(stranger.id, "stitching")
      const designId = await s.design(producer, "Private top")
      const base = `/partners/designs/${designId}/estimate-requests`

      // Another producer cannot ask makers about this design.
      // (400, not 404: the design-owner check says so in words — it names no data.)
      const rivalAsk = await s.fail(api.post(base, { maker_ids: [maker.id], facets: FACETS }, rival.headers))
      expect(rivalAsk.status).toBe(400)
      expect(rivalAsk.data.message).toMatch(/only modify designs you created/)
      const req = (await api.post(base, { maker_ids: [maker.id], facets: FACETS }, producer.headers)).data.estimate_request
      // A maker who was not asked cannot answer.
      const strangerAnswer = await s.fail(
        api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 1 }, stranger.headers)
      )
      expect(strangerAnswer.status).toBe(404)
      await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)

      const body = { response_id: responseOf(req, maker.id), payment_mode: "full" }
      /** Refused, whichever way the route says it: 404 (not yours) or 400 (design-owner check). */
      const refused = (res: any) => expect([400, 404]).toContain(res.status)
      // Not the rival, not the maker itself.
      refused(await s.fail(api.post(`${base}/${req.id}/accept`, body, rival.headers)))
      refused(await s.fail(api.post(`${base}/${req.id}/accept`, body, maker.headers)))
      refused(await s.fail(api.post(`${base}/${req.id}`, { note: "x" }, rival.headers)))
      refused(await s.fail(api.get(base, rival.headers)))

      // Nothing the rival or the maker tried stuck: the producer's accept is the first.
      const took = await s.fail(api.post(`${base}/${req.id}/accept`, body, producer.headers))
      expect(took.status).toBe(201)
      const billId = took.data.bill.id as string
      refused(await s.fail(api.post(`${base}/${req.id}/withdraw`, {}, rival.headers)))
      refused(await s.fail(api.get(`/partners/purchase-bills/${billId}`, rival.headers)))
      refused(await s.fail(api.get(`/partners/purchase-bills/${billId}`, maker.headers)))
      await s.payBill(billId)
      const job = await s.jobOf(billId)

      // The run: the stranger cannot touch it; the rival cannot read its stage.
      for (const step of ["accept", "start", "decline"]) {
        expect((await s.fail(api.post(`/partners/production-runs/${job.production_run_id}/${step}`, {}, stranger.headers))).status).toBe(404)
      }
      expect((await s.fail(api.get(`/partners/production-runs/${job.production_run_id}/stage`, rival.headers))).status).toBe(404)

      // The quality check is the producer's alone.
      await s.makeIt(maker, job.production_run_id, 6)
      await s.checkOpened(job.id)
      const qc = (who: any) => s.fail(api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" }, who.headers))
      expect((await qc(maker)).status).toBe(404)
      expect((await qc(rival)).status).toBe(404)
      expect((await qc(producer)).status).toBe(201)
    })

    /** Producer + stage 1 (A, ₹800×6) + stage 2 (B, ₹1,500×6), both on a deposit and paid. */
    const twoPaidStages = async (tag: string) => {
      await ensureHouseStoreRegion(getContainer())
      const producer = await s.partner(`producer-${tag}`)
      await s.makeProducer(producer.id)
      const a = await s.partner(`stitch-${tag}`)
      const b = await s.partner(`embroider-${tag}`)
      const c = await s.partner(`stitch2-${tag}`)
      await s.rate(a.id, "stitching")
      await s.rate(c.id, "stitching")
      await s.rate(b.id, "hand_embroidery")
      const designId = await s.design(producer, `Chain ${tag}`)
      const base = `/partners/designs/${designId}/estimate-requests`
      const r1 = (await api.post(base, { maker_ids: [a.id, c.id], facets: FACETS }, producer.headers)).data.estimate_request
      const r2 = (
        await api.post(
          base,
          { maker_ids: [b.id], facets: { technique: "hand_embroidery", quantity: 6 }, after_request_id: r1.id },
          producer.headers
        )
      ).data.estimate_request
      await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 800 }, a.headers)
      await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 850 }, c.headers)
      await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1500 }, b.headers)
      const accept = async (req: any, makerId: string) => {
        const r = await s.fail(api.post(`${base}/${req.id}/accept`, { response_id: responseOf(req, makerId) }, producer.headers))
        expect(r.status).toBe(201)
        await s.payBill(r.data.bill.id)
        return { billId: r.data.bill.id as string, job: await s.jobOf(r.data.bill.id) }
      }
      const one = await accept(r1, a.id)
      const two = await accept(r2, b.id)
      return { producer, a, b, c, designId, base, r1, r2, one, two, accept }
    }

    it("stage-2 maker turns down its paid, waiting job: the producer hears it once with the ₹4,500 back; stage 1 carries on", async () => {
      const t = await twoPaidStages("b-declines")
      const runB = await s.run(t.two.job.production_run_id)
      expect(runB.status).toBe("approved")
      await s.quiet()

      const declined = await s.fail(api.post(`/partners/production-runs/${runB.id}/decline`, { reason: "capacity" }, t.b.headers))
      expect(declined.status).toBe(200)
      const told = await s.until(() => s.feedOf(t.producer.id, "estimate_run_declined"), (r) => r.length > 0)
      await s.quiet()
      expect(await s.feedOf(t.producer.id, "estimate_run_declined")).toHaveLength(1)
      expect(told[0].data.description).toContain("₹4,500")

      const bill = (await api.get(`/partners/purchase-bills/${t.two.billId}`, t.producer.headers)).data.bill
      expect(bill).toMatchObject({ paid: 4500, refund_due: 4500, due_now: null })
      // Stage 2's request is open again; stage 1's job is untouched.
      const reqs = (await api.get(t.base, t.producer.headers)).data.estimate_requests
      expect(reqs.find((r: any) => r.id === t.r2.id).status).toBe("open")
      expect((await s.run(t.one.job.production_run_id)).status).toBe("sent_to_partner")
      // B's own decline is not messaged back to B; A hears nothing of it.
      expect(await s.feedOf(t.b.id, "estimate_run_declined")).toHaveLength(0)
      expect(await s.feedOf(t.a.id, "estimate_run_declined")).toHaveLength(0)
      // B's turned-down estimate cannot be accepted again.
      const again = await s.fail(
        api.post(`${t.base}/${t.r2.id}/accept`, { response_id: responseOf(t.r2, t.b.id) }, t.producer.headers)
      )
      expect(again.status).toBe(400)
    })

    it("stage-1 maker turns down its paid job while stage 2 waits: stage 2 shows a cancelled stage; the producer hears it once and can accept another stitcher", async () => {
      const t = await twoPaidStages("a-declines")
      const runA = t.one.job.production_run_id as string
      const runB = t.two.job.production_run_id as string

      expect((await s.fail(api.post(`/partners/production-runs/${runA}/decline`, { reason: "capacity" }, t.a.headers))).status).toBe(200)
      await s.until(() => s.feedOf(t.producer.id, "estimate_run_declined"), (r) => r.length > 0)
      await s.quiet()
      expect(await s.feedOf(t.producer.id, "estimate_run_declined")).toHaveLength(1)
      expect((await api.get(`/partners/purchase-bills/${t.one.billId}`, t.producer.headers)).data.bill).toMatchObject({
        paid: 2400,
        refund_due: 2400,
      })

      // Stage 2 is still paid and waiting; its view says the earlier stage was cancelled.
      expect((await s.run(runB)).status).toBe("approved")
      const stage = (await api.get(`/partners/production-runs/${runB}/stage`, t.b.headers)).data.stage
      expect(stage.waiting_on).toEqual([{ run_id: runA, reason: "cancelled" }])

      // Stage 1's request is open; the producer takes the other stitcher (₹850 × 6 = ₹5,100).
      const next = await t.accept(t.r1, t.c.id)
      const runC = await s.run(next.job.production_run_id)
      expect(runC).toMatchObject({ partner_id: t.c.id, status: "sent_to_partner", quantity: 6 })
    })

    it.todo(
      "a replacement stage-1 maker takes over the waiting stage 2: when stage 1's maker declines and another is accepted, stage 2's depends_on_run_ids still names the cancelled run (start-estimate-job.ts:189 sets it only on the NEW run; release-declined-estimate-run.ts never re-points the later stage), so stage 2 waits forever and the new maker's handover finds no next stage"
    )
  })
})
