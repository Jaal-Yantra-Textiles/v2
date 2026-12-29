/**
 * A maker sees what an open design job should pay, from their own past work or
 * rate, through the routes the phone apps and the portal read. Nobody else sees
 * it, and it never becomes a price.
 */
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api, getContainer)
  const settle = (p: Promise<any>) => p.catch((e: any) => e.response)
  const runs = (): any => getContainer().resolve("production_runs")

  const design = async (o: any = {}) =>
    (await (getContainer().resolve("design") as any).createDesigns({
      name: "Sample kurta", description: "Sample", design_type: "Original", status: "In_Development", priority: "Medium",
      product_type: "kurta", estimated_cost: 99999, ...o,
    })).id as string
  const run = async (partner_id: string, design_id: string, o: any = {}) =>
    (await runs().createProductionRuns({
      partner_id, design_id, quantity: 10, role: "stitching", run_type: "production", status: "in_progress",
      snapshot: {}, captured_at: new Date(), ...o,
    })).id as string
  const done = (partner_id: string, design_id: string, price: number, o: any = {}) =>
    run(partner_id, design_id, {
      status: "completed", completed_at: new Date(), partner_cost_estimate: price, cost_type: "per_unit", ...o,
    })
  const read = async (who: any, id: string) =>
    (await api.get(`/partners/production-runs/${id}`, who.headers)).data.production_run

  it("estimates from the maker's own work, then shows the agreed price once there is one", async () => {
    const maker = await world.login("maker")
    const other = await world.login("other")
    const d = await design()
    await done(other.id, d, 7777)
    const job = await run(maker.id, d)

    // Another maker's price for the same design, and the design's cost, are never used.
    expect(await read(maker, job)).toMatchObject({ expected_pay: null, price_unset: true, currency_code: "inr" })

    await world.rate(maker.id, "stitching")
    expect((await read(maker, job)).expected_pay).toMatchObject({ kind: "estimate", basis: "own_rate", amount: 8000, amount_max: 10000 })

    await done(maker.id, d, 450)
    expect((await read(maker, job)).expected_pay).toMatchObject({
      kind: "estimate", basis: "same_design", amount: 4500, currency_code: "inr",
      basis_text: "Your last price for this design: ₹450 a piece × 10 pieces",
    })
    const listed = (await api.get("/partners/production-runs?status=in_progress", maker.headers)).data.production_runs
    expect(listed.map((r: any) => [r.id, r.expected_pay?.amount, r.currency_code])).toEqual([[job, 4500, "inr"]])

    expect(listed[0].price_unset).toBe(false)
    // Their own production, or a share of the sales, is never waiting for a price.
    const own = await run(maker.id, await design(), { quantity: 0, metadata: { source: "partner.self_serve" } })
    const share = await run(maker.id, await design(), { quantity: 0, profit_share_percent: 20 })
    for (const id of [own, share]) expect(await read(maker, id)).toMatchObject({ expected_pay: null, price_unset: false })

    // For reading only: the job still has no price.
    expect((await runs().retrieveProductionRun(job)).partner_cost_estimate).toBeNull()

    await runs().updateProductionRuns({ id: job, partner_cost_estimate: 5200, cost_type: "total" })
    expect((await read(maker, job)).expected_pay).toMatchObject({ kind: "agreed", amount: 5200 })
    await runs().updateProductionRuns({ id: job, status: "completed", completed_at: new Date() })
    expect(await read(maker, job)).toMatchObject({ expected_pay: null, price_unset: false })

    expect((await settle(api.get(`/partners/production-runs/${job}`, other.headers))).status).toBe(404)
  })

  it("keeps currencies apart, and says nothing for cancelled or empty jobs", async () => {
    const maker = await world.login("overseas")
    const d = await design({ cost_currency: "aud" })
    await done(maker.id, d, 450, { cost_currency: "inr" })
    const job = await run(maker.id, d)
    expect(await read(maker, job)).toMatchObject({ expected_pay: null, currency_code: "aud" })
    const paid = await done(maker.id, d, 30, { cost_currency: "aud" })
    expect((await read(maker, job)).expected_pay).toMatchObject({ amount: 300, currency_code: "aud" })
    expect((await read(maker, await run(maker.id, d, { quantity: 0 }))).expected_pay).toBeNull()
    expect((await read(maker, await run(maker.id, d, { status: "cancelled" }))).expected_pay).toBeNull()

    // What can be claimed names its currency too: the run's own.
    const claimable = (await api.get("/partners/payment-submissions/payable-runs", maker.headers)).data.payable_runs
    expect(claimable.find((r: any) => r.run_id === paid).currency_code).toBe("aud")
    expect(claimable.filter((r: any) => r.currency_code === "inr")).toHaveLength(1)
  })

  it("a producer's job: the maker reads their agreed pay, the producer reads none, on the order too", async () => {
    // The unified order needs a region that sells in the house store's currency.
    await ensureHouseStoreRegion(getContainer())
    const producer = await world.login("producer")
    const maker = await world.login("maker")
    await world.makeProducer(producer.id)
    await world.warehouse(producer.id, "Producer store")
    await world.warehouse(maker.id, "Maker store")
    await world.rate(maker.id, "stitching")
    await world.seedSteps()
    const job = await world.startJob(producer, maker, "Sample kurta")

    const mine = await read(maker, job.makerRunId)
    expect(mine.expected_pay).toMatchObject({ kind: "agreed", amount: Number(mine.partner_cost_estimate) })
    // The producer pays for this job; they are not paid for it.
    await done(producer.id, job.designId, 300)
    expect(await read(producer, job.producerRunId)).toMatchObject({ expected_pay: null, price_unset: false })

    // Both ways the orders are read: prod reads work orders from their own table.
    const before = process.env.WORK_ORDER_READS
    try {
      for (const flag of ["false", "true"]) {
        process.env.WORK_ORDER_READS = flag
        const orders = (await api.get("/partners/orders?kind=design", maker.headers)).data.orders
        expect(orders).toHaveLength(1)
        expect(orders[0].expected_pay).toMatchObject({ kind: "agreed", amount: mine.expected_pay.amount, currency_code: "inr" })
        const one = (await api.get(`/partners/orders/${orders[0].id}`, maker.headers)).data.order
        expect(one.expected_pay).toEqual(orders[0].expected_pay)
        const theirs = (await api.get("/partners/orders?kind=design", producer.headers)).data.orders
        expect(theirs.map((o: any) => [o.expected_pay, o.price_unset])).toEqual([[null, false]])
        // No price agreed and nothing to go on: the list and the order both say so.
        await runs().updateProductionRuns({ id: job.makerRunId, partner_cost_estimate: null, quantity: 0 })
        const unpriced = (await api.get("/partners/orders?kind=design", maker.headers)).data.orders[0]
        expect(unpriced).toMatchObject({ expected_pay: null, price_unset: true })
        expect((await api.get(`/partners/orders/${unpriced.id}`, maker.headers)).data.order.price_unset).toBe(true)
        await runs().updateProductionRuns({ id: job.makerRunId, partner_cost_estimate: mine.partner_cost_estimate, quantity: mine.quantity })
      }
    } finally {
      if (before === undefined) delete process.env.WORK_ORDER_READS
      else process.env.WORK_ORDER_READS = before
    }
  })
})
