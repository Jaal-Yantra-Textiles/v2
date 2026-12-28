/**
 * The partner portal's production screens, through the calls they make: where
 * a maker's pieces go, counting them in or cancelling, transit insurance, the
 * quality checks both sides see, and picking a job's steps.
 *
 * Adversarial side: another partner's run, a maker doing the producer's part,
 * counting in twice, cancelling after receipt, another partner's step.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/portal-production-screens-scenario.spec.ts
 */
import { PAYMENT_SUBMISSIONS_MODULE } from "../../src/modules/payment_submissions"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { createAdminUser } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  const setup = async () => {
    await ensureHouseStoreRegion(getContainer())
    await createAdminUser(getContainer())
    const w = producerMakerWorld(api, getContainer)
    const steps = await w.seedSteps()
    const producer = await w.login("Sample Producer")
    const maker = await w.login("Sample Maker")
    const outsider = await w.login("Sample Outsider")
    await w.makeProducer(producer.id)
    await w.rate(maker.id, "stitching")
    const home = await w.warehouse(producer.id, "Producer studio")
    await w.warehouse(maker.id, "Maker workshop")
    await w.warehouse(outsider.id, "Outsider store")
    return { w, steps, producer, maker, outsider, home }
  }

  it("pieces: the producer sets the place and insurance by name, counts in once, and nobody else can", async () => {
    const { w, producer, maker, outsider, home } = await setup()
    const job = await w.startJob(producer, maker, "Sample kurta")
    const run = `/partners/production-runs/${job.makerRunId}`

    const choices = await api.get(`${run}/send-to`, producer.headers)
    expect(choices.data.your_locations).toEqual([{ id: home, name: "Producer studio", city: "Jaipur" }])
    expect(choices.data.your_location_ids).toEqual([home])

    for (const other of [maker, outsider]) {
      expect((await fail(api.get(`${run}/send-to`, other.headers))).status).toBe(404)
      expect((await fail(api.post(`${run}/transit-insurance`, { insure_in_transit: true }, other.headers))).status).toBe(404)
    }
    expect((await api.get(`${run}/transit-insurance`, producer.headers)).data.insure_in_transit).toBe(false)
    await api.post(`${run}/transit-insurance`, { insure_in_transit: true }, producer.headers)
    expect((await api.get(`${run}/transit-insurance`, producer.headers)).data.insure_in_transit).toBe(true)
    await api.post(`${run}/send-to`, { location_id: home }, producer.headers)

    await w.finishJob(maker, job.makerRunId)
    const send = async (quantity: number) =>
      (await api.post(`${run}/transfers`, { quantity, reason: "stock" }, maker.headers)).data.goods_transfer.transfer_id as string
    const first = await send(2)
    expect((await fail(api.delete(`${run}/transfers/${first}`, outsider.headers))).status).toBe(404)
    expect((await fail(api.delete(`${run}/transfers/${first}`, producer.headers))).status).toBe(200)
    // A cancelled one cannot be counted in.
    expect((await fail(api.post(`${run}/transfers/${first}/receive`, { received_quantity: 2 }, producer.headers))).status).toBe(400)

    const second = await send(6)
    const receive = (who: any, received_quantity: number) =>
      fail(api.post(`${run}/transfers/${second}/receive`, { received_quantity }, who.headers))
    expect((await receive(maker, 6)).status).toBe(404)
    expect((await receive(outsider, 6)).status).toBe(404)
    const [a, b] = await Promise.all([receive(producer, 5), receive(producer, 5)])
    expect([a.data.receipt.already_received, b.data.receipt.already_received].sort()).toEqual([false, true])
    // Counting again, higher, changes nothing.
    expect((await receive(producer, 6)).data.receipt).toMatchObject({ already_received: true, received_quantity: 5 })
    expect((await fail(api.delete(`${run}/transfers/${second}`, producer.headers))).status).toBe(400)

    const shown = (await api.get(`${run}/transfers`, producer.headers)).data.goods_transfers
    expect(shown.map((t: any) => [t.id, t.status]).sort()).toEqual([[first, "cancelled"], [second, "delivered"]].sort())
  })

  it("quality: the producer fails the work, the maker sees the notes and their waiting pay, neither sees too much", async () => {
    const { w, producer, maker, outsider } = await setup()
    const job = await w.startJob(producer, maker, "Sample jacket")
    const read = (who: any) => fail(api.get(`/partners/production-runs/${job.makerRunId}/quality-failures`, who.headers))
    const until = async (who: any, state: string) => {
      for (let i = 0; i < 60; i++) {
        const r = await read(who)
        if (r.data?.job?.state === state) return r.data
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error(`never reached ${state}: ${JSON.stringify((await read(who)).data?.job)}`)
    }
    expect((await read(producer)).data).toMatchObject({ viewer: "producer", count: 0, job: { state: "with_maker" }, pay_hold: null })
    await w.finishJob(maker, job.makerRunId)

    const ready = await until(producer, "awaiting_check")
    expect(ready.job.id).toBe(job.jobId)
    const check = (who: any, body: any) => fail(api.post(`/partners/estimate-jobs/${job.jobId}/quality-check`, body, who.headers))
    expect((await check(maker, { result: "passed" })).status).toBe(404)
    expect((await check(outsider, { result: "failed", notes: "x" })).status).toBe(404)
    expect((await check(producer, { result: "failed", notes: "Two sleeves are short" })).status).toBe(201)

    const makers = await until(maker, "rework")
    expect(makers).toMatchObject({ viewer: "maker", pay_hold: { reason: "awaiting_quality_check", currency_code: "inr" } })
    // 6 × 800, less JYT's share when the job carries one.
    expect(makers.pay_hold.amount).toBeGreaterThan(0)
    expect(makers.pay_hold.amount).toBeLessThanOrEqual(4800)
    expect(makers.job.rework_task_id).toBeTruthy()
    expect(makers.job.checks).toEqual([
      expect.objectContaining({ result: "failed", outcome: "rework", notes: "Two sleeves are short", by: "producer" }),
    ])
    const producers = (await read(producer)).data
    expect(producers.pay_hold).toBeNull()
    expect(producers.job.rework_task_id).toBeNull()
    expect(JSON.stringify(producers)).not.toMatch(/decided_by|stock_moves|maker_owed/)
    expect((await read(outsider)).status).toBe(404)
  })

  it("quality: a JYT run shows its maker the failed pieces and the held part; a producer never sees the maker's money", async () => {
    const { producer, maker, outsider } = await setup()
    // setup: rows no partner route can make in one step (a finished JYT run, its held payout).
    const runs: any = getContainer().resolve(PRODUCTION_RUNS_MODULE)
    const mk = async (metadata: any) => {
      const run = await runs.createProductionRuns({ partner_id: maker.id, quantity: 10, produced_quantity: 10, status: "completed", snapshot: {}, captured_at: new Date(), metadata })
      await runs.createRunQualityFailures({
        production_run_id: run.id, partner_id: maker.id, quantity: 2, fault: "maker", reason: "Loose seams",
        recorded_by_type: "admin", recorded_by: "user_1", status: "rework", rate: 100, amount: 200, currency_code: "inr",
      })
      return run.id as string
    }
    const jyt = await mk({})
    await (getContainer().resolve(PAYMENT_SUBMISSIONS_MODULE) as any).createPaymentSubmissions([
      { partner_id: maker.id, status: "Draft", total_amount: 150, currency: "inr", hold_reason: "retention", held_until: new Date(Date.now() + 864e5), held_for_run_id: jyt },
      { partner_id: maker.id, status: "Paid", total_amount: 999, currency: "inr", hold_reason: "retention", held_until: new Date(), held_for_run_id: jyt },
    ])
    const mine = (await api.get(`/partners/production-runs/${jyt}/quality-failures`, maker.headers)).data
    expect(mine).toMatchObject({ viewer: "maker", count: 1, job: null, pay_hold: { reason: "quality_failure_open", amount: 150 } })
    for (const other of [producer, outsider]) {
      expect((await fail(api.get(`/partners/production-runs/${jyt}/quality-failures`, other.headers))).status).toBe(404)
    }

    const hired = await mk({ producer_partner_id: producer.id })
    const seen = (await api.get(`/partners/production-runs/${hired}/quality-failures`, producer.headers)).data
    expect(seen).toMatchObject({ viewer: "producer", count: 1, pay_hold: null })
    expect(seen.quality_failures[0]).toMatchObject({ quantity: 2, reason: "Loose seams", status: "rework" })
    for (const k of ["rate", "amount", "credit_id", "deducted_from_held", "recorded_by"]) {
      expect(seen.quality_failures[0]).not.toHaveProperty(k)
    }
    // Only the maker may record one.
    expect(
      (await fail(api.post(`/partners/production-runs/${hired}/quality-failures`, { quantity: 1, fault: "maker", reason: "Bad" }, producer.headers))).status
    ).toBe(404)
  })

  it("steps: the usual ones by technique, the producer's own added, JYT's check last, another partner's refused", async () => {
    const { w, steps, producer, maker, outsider } = await setup()
    const list = async (who: any, query = "") => (await api.get(`/partners/task-templates${query}`, who.headers)).data
    const stitching = await list(producer, "?technique=stitching")
    expect(stitching.default_ids).toEqual(
      ["Pattern Cutting", "Stitching", "Finishing", "Quality Check", "JYT Quality Check"].map((n) => steps[n])
    )
    expect((await list(producer, "?technique=hand_embroidery")).default_ids[0]).toBe(steps["Embroidery"])
    expect(await list(producer)).not.toHaveProperty("default_ids")

    const add = async (who: any, name: string) =>
      (await api.post("/partners/task-templates", { name, description: "" }, who.headers)).data.task_template.id as string
    const tassels = await add(producer, "Tassels")
    const theirs = await add(outsider, "Secret step")
    expect((await list(producer)).task_templates.map((t: any) => t.id)).not.toContain(theirs)

    const asked = await w.askEstimate(producer, maker, "Sample dress")
    const accept = `/partners/designs/${asked.designId}/estimate-requests/${asked.requestId}/accept`
    expect(
      (await fail(api.post(accept, { response_id: asked.responseId, payment_mode: "deposit", task_template_ids: [theirs] }, producer.headers))).status
    ).toBe(404)

    const own = await api.post(
      `/partners/designs/${asked.designId}/production-runs`,
      { quantity: 1, execution_mode: "in_house", task_template_ids: [steps["Stitching"], tassels] },
      producer.headers
    )
    expect(own.data.steps_error).toBeNull()
    expect(own.data.steps.template_ids).toEqual([steps["Stitching"], tassels, steps["JYT Quality Check"]])
  })
})
