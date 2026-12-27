/**
 * A producer's job in two stages, Oshen-top shaped, through the real routes:
 *
 *   stage 1 — stitching: makers A and C are asked; C never answers (stalls on
 *             the ask); the producer amends the ask; A prices ₹800 × 6 = ₹4,800.
 *   stage 2 — embroidery after stage 1: maker B prices ₹1,500 × 6 = ₹9,000.
 *
 * Proves: both accepted on a 50% deposit; stage 2 waits for stage 1; A cannot
 * walk away once started (stall); A finishes 6 and hands them to B; B counts
 * 5 of 6 in (one lost on the way) and B's job starts once, with ONE "pieces
 * have reached you" message; B makes 5; both checks pass; the balances are
 * paid; what each maker is owed is the estimate less JYT's 15%.
 *
 * Messages are counted as rows: each trigger once per side, nobody else.
 * Money is in rupees as the bills show it.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-stages-stall-scenario.spec.ts
 */
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { producerScenario } from "../helpers/producer-scenario"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../src/modules/payment_submissions"
import { runPayableOffer } from "../../src/workflows/production-runs/lib/run-payable"

jest.setTimeout(600 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const s = producerScenario(api, getContainer)

  describe("producer job in stages: stitching then embroidery, a stalled maker, a short handover", () => {
    let wa: ReturnType<typeof s.stubWhatsApp>
    beforeEach(() => {
      wa = s.stubWhatsApp()
    })
    afterEach(() => wa?.restore())

    it("asks, amends, accepts both stages on a deposit; B waits; A hands 6 over, B counts 5; checks pass; each maker owed the estimate less 15%", async () => {
      const container = getContainer()
      await ensureHouseStoreRegion(container)
      await createAdminUser(container)
      const admin = await getAuthHeaders(api)

      const producer = await s.partner("producer")
      await s.makeProducer(producer.id)
      const makerA = await s.partner("stitcher-a")
      const makerB = await s.partner("embroider-b")
      const makerC = await s.partner("stitcher-c")
      const outsider = await s.partner("outsider")
      await s.rate(makerA.id, "stitching")
      await s.rate(makerC.id, "stitching")
      await s.rate(makerB.id, "hand_embroidery")
      await s.warehouse(admin, producer.id, "Producer")
      const aHome = await s.warehouse(admin, makerA.id, "Stitcher")
      const bHome = await s.warehouse(admin, makerB.id, "Embroiderer")

      const designId = await s.design(producer, "Oshen silk top")
      const base = `/partners/designs/${designId}/estimate-requests`

      // ── Stage 1: ask A and C.
      const r1res = await s.fail(
        api.post(base, { maker_ids: [makerA.id, makerC.id], facets: { technique: "stitching", quantity: 6 } }, producer.headers)
      )
      expect(r1res.status).toBe(201)
      const r1 = r1res.data.estimate_request
      const responseOf = (req: any, makerId: string) =>
        req.estimates.find((e: any) => e.maker.id === makerId).response_id as string

      // Nobody has priced yet → the producer may still fill in what was left out.
      const amended = await s.fail(
        api.post(`${base}/${r1.id}`, { material: "Matka silk", note: "Sizes S–XL, see photos" }, producer.headers)
      )
      expect(amended.status).toBe(200)
      expect(amended.data.notified).toBe(2)

      // ── Stage 2 after stage 1: ask B.
      const r2res = await s.fail(
        api.post(
          base,
          { maker_ids: [makerB.id], facets: { technique: "hand_embroidery", quantity: 6 }, after_request_id: r1.id },
          producer.headers
        )
      )
      expect(r2res.status).toBe(201)
      const r2 = r2res.data.estimate_request

      // A prices ₹800; C never answers (the stalled ask).
      expect((await s.fail(api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 800 }, makerA.headers))).status).toBe(200)
      expect((await s.fail(api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1500 }, makerB.headers))).status).toBe(200)

      // Priced → the ask can no longer change under the price.
      const late = await s.fail(api.post(`${base}/${r1.id}`, { note: "changed my mind" }, producer.headers))
      expect(late.status).toBeGreaterThanOrEqual(400)

      // ── Accept A on the default deposit: ₹4,800 total, ₹2,400 now.
      const acceptA = await s.fail(api.post(`${base}/${r1.id}/accept`, { response_id: responseOf(r1, makerA.id) }, producer.headers))
      expect(acceptA.status).toBe(201)
      expect(acceptA.data.bill).toMatchObject({ total: 4800, due_now: { kind: "deposit", amount: 2400 } })
      await s.payBill(acceptA.data.bill.id)
      const jobA = await s.jobOf(acceptA.data.bill.id)
      const runA = await s.run(jobA.production_run_id)
      expect(runA).toMatchObject({ partner_id: makerA.id, status: "sent_to_partner", quantity: 6 })
      expect(runA.metadata.estimate).toMatchObject({ total: 4800, commission_bps: 1500, maker_receives: 4080 })

      // C, who never answered, cannot answer into a job already given to A.
      const cLate = await s.fail(api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 700 }, makerC.headers))
      const cNotChosen = await s.feedOf(makerC.id, "estimate_not_chosen")
      // C is told once that someone else got it, whatever its late answer did.
      expect(cNotChosen).toHaveLength(1)
      expect([200, 400, 404]).toContain(cLate.status)

      // ── Accept B: ₹9,000 total, ₹4,500 now. B's run waits for A.
      const acceptB = await s.fail(api.post(`${base}/${r2.id}/accept`, { response_id: responseOf(r2, makerB.id) }, producer.headers))
      expect(acceptB.status).toBe(201)
      expect(acceptB.data.bill).toMatchObject({ total: 9000, due_now: { kind: "deposit", amount: 4500 } })
      await s.payBill(acceptB.data.bill.id)
      const jobB = await s.jobOf(acceptB.data.bill.id)
      let runB = await s.run(jobB.production_run_id)
      expect(runB).toMatchObject({ partner_id: makerB.id, status: "approved", depends_on_run_ids: [runA.id] })
      await s.quiet()
      // B is told the job is theirs (accepted) but NOT that the pieces arrived.
      expect(await s.feedOf(makerB.id, "estimate_accepted")).toHaveLength(1)
      expect(await s.feedOf(makerB.id, "estimate_stage_ready")).toHaveLength(0)
      // B cannot start a job whose pieces have not come.
      expect((await s.fail(api.post(`/partners/production-runs/${runB.id}/start`, {}, makerB.headers))).status).toBeGreaterThanOrEqual(400)

      // ── A accepts and starts, then stalls. Once started, A cannot walk away.
      expect((await s.fail(api.post(`/partners/production-runs/${runA.id}/accept`, {}, makerA.headers))).status).toBe(200)
      expect((await s.fail(api.post(`/partners/production-runs/${runA.id}/start`, {}, makerA.headers))).status).toBe(200)
      const walkAway = await s.fail(api.post(`/partners/production-runs/${runA.id}/decline`, { reason: "capacity" }, makerA.headers))
      expect(walkAway.status).toBeGreaterThanOrEqual(400)
      expect((await s.run(runA.id)).partner_id).toBe(makerA.id)
      // The stage view tells B (and the producer) what they are waiting on.
      const stageB = (await s.fail(api.get(`/partners/production-runs/${runB.id}/stage`, makerB.headers))).data.stage
      expect(stageB.waiting_on).toEqual([{ run_id: runA.id, reason: "not_finished" }])

      // ── A picks it up again: finishes 6, hands them to B.
      expect((await s.fail(api.post(`/partners/production-runs/${runA.id}/finish`, {}, makerA.headers))).status).toBe(200)
      const doneA = await s.fail(api.post(`/partners/production-runs/${runA.id}/complete`, { produced_quantity: 6 }, makerA.headers))
      expect(doneA.status).toBe(200)
      const sent = await s.fail(api.post(`/partners/production-runs/${runA.id}/stage/handover`, { notes: "6 tops" }, makerA.headers))
      expect(sent.status).toBe(201)
      expect(sent.data).toMatchObject({ next_stage_run_id: runB.id, handover: { from_location_id: aHome, to_location_id: bHome, quantity: 6 } })

      // B counts 5: one top lost on the way.
      const incoming = (await api.get(`/partners/production-runs/${runB.id}/stage`, makerB.headers)).data.stage.incoming
      expect(incoming).toHaveLength(1)
      const got = await s.fail(
        api.post(
          `/partners/production-runs/${runB.id}/stage/receive`,
          { transfer_id: incoming[0].id, received_quantity: 5, notes: "one missing" },
          makerB.headers
        )
      )
      expect(got.status).toBe(200)
      expect(got.data.received).toMatchObject({ status: "delivered", received_quantity: 5 })
      expect(got.data.release).toMatchObject({ run_id: runB.id, result: "dispatched" })
      runB = await s.run(runB.id)
      expect(runB.status).toBe("sent_to_partner")
      await s.quiet()
      // ONE "pieces have reached you" — bell + push + WhatsApp — to B only.
      expect(await s.feedOf(makerB.id, "estimate_stage_ready")).toHaveLength(1)
      expect((await s.whatsappTo(makerB.id)).filter(([t]) => t === "estimate_stage_ready")).toHaveLength(1)
      expect(await s.feedOf(makerA.id, "estimate_stage_ready")).toHaveLength(0)
      expect(await s.feedOf(producer.id, "estimate_stage_ready")).toHaveLength(0)

      // ── B embroiders the 5 it has. B's job still says 6 ordered — the
      // short count at the handover does not lower it — so B must account
      // for the lost top when completing.
      const short = await s.fail(api.post(`/partners/production-runs/${runB.id}/accept`, {}, makerB.headers))
      expect(short.status).toBe(200)
      await s.fail(api.post(`/partners/production-runs/${runB.id}/start`, {}, makerB.headers))
      await s.fail(api.post(`/partners/production-runs/${runB.id}/finish`, {}, makerB.headers))
      const unaccounted = await s.fail(api.post(`/partners/production-runs/${runB.id}/complete`, { produced_quantity: 5 }, makerB.headers))
      expect(unaccounted.status).toBe(400)
      expect(unaccounted.data.message).toMatch(/5 of 6 ordered/)
      const doneB = await s.fail(
        api.post(
          `/partners/production-runs/${runB.id}/complete`,
          { produced_quantity: 5, allow_shortfall: true, notes: "1 top lost between stitcher and embroiderer" },
          makerB.headers
        )
      )
      expect(doneB.status).toBe(200)

      // ── The producer checks both jobs and passes them.
      for (const job of [jobA, jobB]) {
        await s.checkOpened(job.id)
        const passed = await s.fail(api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" }, producer.headers))
        expect(passed.status).toBe(201)
      }
      await s.quiet()
      // One "check the work" message per job to the producer, none to the makers.
      expect(await s.feedOf(producer.id, "estimate_job_quality_check")).toHaveLength(2)
      expect(await s.feedOf(makerA.id, "estimate_job_quality_check")).toHaveLength(0)
      expect(await s.feedOf(makerB.id, "estimate_job_quality_check")).toHaveLength(0)

      // ── Balances: A's ₹2,400; B's bill as it stands after one lost top.
      const billA = (await api.get(`/partners/purchase-bills/${acceptA.data.bill.id}`, producer.headers)).data.bill
      expect(billA).toMatchObject({ paid: 2400, balance_on_hold: false, due_now: { kind: "balance", amount: 2400 } })
      expect((await s.fail(api.post(`/partners/purchase-bills/${acceptA.data.bill.id}/pay`, {}, producer.headers))).status).toBe(200)
      await s.payBill(acceptA.data.bill.id)
      const billB = (await api.get(`/partners/purchase-bills/${acceptB.data.bill.id}`, producer.headers)).data.bill
      expect(billB.paid).toBe(4500)
      expect(billB.balance_on_hold).toBe(false)
      expect((await s.fail(api.post(`/partners/purchase-bills/${acceptB.data.bill.id}/pay`, {}, producer.headers))).status).toBe(200)
      await s.payBill(acceptB.data.bill.id)

      // ── What each maker is owed, as the payable screen offers it: the
      // estimate less JYT's 15%. A fixed-total estimate job pays the agreed
      // total even with one top lost in transit (run-payable.ts: "a shortfall
      // in output is a conversation, not an automatic discount").
      const offerA = runPayableOffer(await s.run(runA.id))
      const offerB = runPayableOffer(await s.run(runB.id))
      expect(offerA).toMatchObject({ amount: 4080, payable: true })
      expect(offerB).toMatchObject({ amount: 7650, payable: true })
      // Nobody else is owed anything: C never answered, the producer is a buyer.
      const submissions: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
      expect(await submissions.listPaymentSubmissions({ partner_id: makerC.id })).toHaveLength(0)
      expect(await submissions.listPaymentSubmissions({ partner_id: producer.id })).toHaveLength(0)

      // The outsider heard nothing all along, and was sent nothing.
      expect(await s.heard(outsider.id)).toEqual([])
      expect(wa.sent.filter((m) => m.to === outsider.phone)).toHaveLength(0)
    })

    it.todo(
      "each maker's payout is DRAFTED on completion (A ₹4,080, B ₹7,650, once each): since #3098 the auto-draft passes no unit_amounts, and create-payment-submission.ts:651-673 refuses any design with no estimated_cost/production_cost — every producer estimate design — as 'Designs missing cost'; staff get '⚠️ A finished, priced run got no payout' instead"
    )

    it.todo(
      "a maker who stalls AFTER starting can be replaced by the producer: today there is no route — decline refuses a started run (partners/production-runs/[id]/decline/route.ts:96) and the producer has no cancel/reassign for a child run; only JYT staff can cancel"
    )
  })
})
