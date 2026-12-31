/**
 * A producer has a sample made before the full order, and takes requests back.
 * Everything through the real routes; services only read rows back.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-sample-first
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { estimateRequestLockKey } from "../../src/lib/sample-stage"
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { decideRunStockTarget } from "../../src/workflows/production-runs/lib/run-output-variants"
import { SAMPLE_NOT_FOR_STOCK } from "../../src/workflows/production-runs/lib/sample-run"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api as any, getContainer)
  type Who = Awaited<ReturnType<typeof world.login>>
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const inquiries = () => getContainer().resolve(DESIGN_INQUIRY_MODULE) as any
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const runs = () => getContainer().resolve("production_runs") as any
  const told = async (to: string, trigger: string) =>
    (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
      { receiver_id: to, channel: "feed", trigger_type: trigger },
      { take: 20 }
    )) as any[]
  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (ok(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }

  const bandRate = (partner_id: string, min_qty: number | null, max_qty: number | null, price: number) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id, technique: "stitching", unit: "piece", price_low: price, price_high: price, min_qty, max_qty,
        setup_fee: 0, lead_days: 10, source: "partner_quoted", status: "confirmed",
      } as any,
    })

  /** A maker who takes outside work. Their rate is for other work, so it fills nothing in here. */
  const tailor = async (name: string) => {
    const who = await world.login(name)
    await world.rate(who.id, "hand_embroidery")
    return who
  }
  const people = async () => {
    await createAdminUser(getContainer())
    await ensureHouseStoreRegion(getContainer())
    const producer = await world.login("Sampling Studio")
    const maker = await tailor("Sampling Tailor")
    await world.makeProducer(producer.id)
    await world.warehouse(producer.id, "Studio store")
    const workshop = await world.warehouse(maker.id, "Workshop")
    return { producer, maker, workshop }
  }
  const design = async (producer: Who) =>
    (
      await api.post(
        "/partners/designs",
        { name: "Sample shirt", description: "A shirt", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string
  const send = (producer: Who, designId: string, makers: Who[], over: any = {}) =>
    caught(
      api.post(
        `/partners/designs/${designId}/estimate-requests`,
        {
          maker_ids: makers.map((m) => m.id),
          facets: { technique: "stitching", quantity: 1, ...(over.facets ?? {}) },
          purpose: "sample",
          full_quantity: 80,
          ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== "facets")),
        },
        producer.headers
      )
    )
  const price = (maker: Who, requestId: string, body: any = {}) =>
    caught(
      api.post(
        `/partners/inquiries/${requestId}/submit`,
        { verdict: "can_make", unit_price: 1200, full_order: { unit_price: 450, setup_fee: 500, lead_time_days: 20 }, ...body },
        maker.headers
      )
    )
  const list = async (producer: Who, designId: string) =>
    (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data.estimate_requests as any[]
  const one = async (producer: Who, designId: string, id: string) => (await list(producer, designId)).find((r) => r.id === id)
  const accept = async (producer: Who, designId: string, requestId: string) => {
    const r = await one(producer, designId, requestId)
    return caught(
      api.post(
        `/partners/designs/${designId}/estimate-requests/${requestId}/accept`,
        { response_id: r.estimates[0].response_id, payment_mode: "full" },
        producer.headers
      )
    )
  }
  const decide = (producer: Who, designId: string, requestId: string, decision: string, notes?: string) =>
    caught(
      api.post(`/partners/designs/${designId}/estimate-requests/${requestId}/sample-decision`, { decision, notes }, producer.headers)
    )
  const cancel = (producer: Who, designId: string, requestId: string, reason?: string) =>
    caught(api.post(`/partners/designs/${designId}/estimate-requests/${requestId}/cancel`, { reason }, producer.headers))

  /** Paid, made and with the producer for checking. */
  const made = async (producer: Who, maker: Who, designId: string, requestId: string) => {
    const took = await accept(producer, designId, requestId)
    expect(took.status).toBe(201)
    await world.payBill(took.data.bill.id)
    const [job] = await bills().listPurchaseBillJobs({ bill_id: took.data.bill.id })
    await world.finishJob(maker, job.production_run_id, 1)
    await until(
      async () => (await bills().listPurchaseBillJobs({ id: job.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
    return { bill: took.data.bill, jobId: job.id as string, runId: job.production_run_id as string }
  }
  /** The producer has the sample in hand (counted in, no courier), then passes it. */
  const check = async (producer: Who, jobId: string) => {
    const [job] = await bills().listPurchaseBillJobs({ id: jobId })
    await caught(api.post(`/partners/production-runs/${job.production_run_id}/count-in`, {}, producer.headers))
    expect((await caught(api.post(`/partners/estimate-jobs/${jobId}/quality-check`, { result: "passed" }, producer.headers))).status).toBe(201)
  }

  it("asks for both prices, and fills in only a rate that covers the quantity", async () => {
    const { producer, maker } = await people()
    const other = await tailor("Second Tailor")
    await bandRate(maker.id, 50, null, 430)
    await bandRate(other.id, null, 5, 1100)
    const designId = await design(producer)

    expect((await send(producer, designId, [maker], { full_quantity: null })).data.message).toMatch(/full order/)
    expect((await send(producer, designId, [maker], { full_quantity: 1 })).data.message).toMatch(/more pieces/)
    expect((await send(producer, designId, [maker], { purpose: "production" })).status).toBe(400)

    const sent = await send(producer, designId, [maker, other], {
      facets: {
        materials: [
          { name: "Slub linen", metres_per_piece: 2.5, source: "jyt" },
          { name: "Buttons", source: "maker" },
        ],
      },
    })
    expect(sent.status).toBe(201)
    const request = sent.data.estimate_request
    expect(request).toMatchObject({ purpose: "sample", full_quantity: 80, sent_by: "partner", sample: { can_decide: false } })

    const seen = (await api.get(`/partners/inquiries/${request.id}`, maker.headers)).data
    expect(seen.inquiry).toMatchObject({ purpose: "sample", full_quantity: 80 })
    // A rate for 50 and more says nothing about one piece: empty, never 0.
    expect(seen.response.prefill).toBeNull()
    expect(seen.response.full_prefill).toMatchObject({ unit_price: 430, total: 34400 })
    const seenByOther = (await api.get(`/partners/inquiries/${request.id}`, other.headers)).data
    expect(seenByOther.response.prefill).toMatchObject({ unit_price: 1100, total: 1100 })
    expect(seenByOther.response.full_prefill).toBeNull()

    // 🔴 The maker reads names and metres, never where the fabric comes from.
    expect(seen.inquiry.facets.materials).toEqual([
      { name: "Slub linen", metres_per_piece: 2.5, metres: 2.5, full_metres: 200, you_supply: false },
      { name: "Buttons", metres_per_piece: null, metres: null, full_metres: null, you_supply: true },
    ])
    const inList = (await api.get("/partners/inquiries", maker.headers)).data.inquiries.find((i: any) => i.id === request.id)
    expect(JSON.stringify([seen, inList])).not.toMatch(/"jyt"|inventory_item_id|"source"/)

    // Both prices, or none.
    expect((await price(maker, request.id, { full_order: null })).data.message).toMatch(/full order of 80/)
    expect((await price(maker, request.id, { full_order: { unit_price: 0 } })).status).toBe(400)
    expect((await price(maker, request.id, { unit_price: 0 })).data.message).toMatch(/sample/)
    expect(await inquiries().listDesignInquiryPrices({ response_id: seen.response.id })).toHaveLength(0)

    expect((await price(maker, request.id)).status).toBe(200)
    const [answer] = (await one(producer, designId, request.id)).estimates.filter((e: any) => e.maker.id === maker.id)
    expect(answer).toMatchObject({
      state: "firm",
      total: 1200,
      full_order: { quantity: 80, unit_price: 450, setup_fee: 500, total: 36500, holds: true, days_if_approved: 14 },
    })
    // Changing the answer replaces the price; it never leaves two.
    expect((await price(maker, request.id, { full_order: { unit_price: 440 } })).status).toBe(200)
    const rows = await inquiries().listDesignInquiryPrices({ response_id: seen.response.id })
    expect(rows.map((r: any) => Number(r.total))).toEqual([35200])
    // Saying no takes the full order's price away too.
    expect((await price(maker, request.id, { verdict: "cannot_make" })).status).toBe(200)
    expect(await inquiries().listDesignInquiryPrices({ response_id: seen.response.id })).toHaveLength(0)
    // The one-price view of a finished design is not fed by a sample's price.
    await price(other, request.id)
    expect((await api.get(`/partners/designs/${designId}/finished-price`, producer.headers)).data.finished_price.quotes).toEqual([])
  })

  it("pays for the sample only, keeps its pieces off sale, and one approval makes one full order", async () => {
    const { producer, maker, workshop } = await people()
    const stranger = await world.login("Other Studio")
    const designId = await design(producer)
    const request = (await send(producer, designId, [maker], { facets: { materials: [{ name: "Linen", metres_per_piece: 2, source: "own" }] } })).data.estimate_request
    await price(maker, request.id)

    // 🔴 No full order before the sample is made and checked.
    expect((await decide(producer, designId, request.id, "approve")).data.message).toMatch(/not been made/)
    const job = await made(producer, maker, designId, request.id)
    // 1200 for the work, 120 more for the maker, 120 for JYT with 6 GST, 1000 for the pattern.
    expect(Number(job.bill.total)).toBe(2446)
    expect((await decide(producer, designId, request.id, "approve")).data.message).toMatch(/Check the sample/)
    expect((await decide(producer, designId, request.id, "stop")).status).toBe(400)

    const run = await runs().retrieveProductionRun(job.runId)
    expect(run).toMatchObject({ run_type: "sample", status: "completed", quantity: 1, stocked_at: null, product_id: null })
    expect((await runs().retrieveProductionRun(run.parent_run_id)).run_type).toBe("sample")
    // 🔴 No draft product, no stock.
    const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "design", fields: ["id", "products.id"], filters: { id: designId } })
    expect((data[0].products ?? []).filter(Boolean)).toEqual([])
    expect(await (getContainer().resolve(Modules.INVENTORY) as any).listInventoryLevels({ location_id: workshop })).toEqual([])

    await check(producer, job.jobId)
    expect((await one(producer, designId, request.id)).sample).toMatchObject({ can_decide: true, blocked: null, decision: null })

    // Nobody else's request.
    expect((await decide(stranger, designId, request.id, "approve")).status).toBeGreaterThanOrEqual(400)
    expect((await decide(maker, designId, request.id, "approve")).status).toBeGreaterThanOrEqual(400)

    // 🔴 Two presses at once: one full order.
    const both = await Promise.all([1, 2].map(() => decide(producer, designId, request.id, "approve", "Lovely")))
    expect(both.map((b) => b.status).sort()).toEqual([201, 400])
    const full = (await list(producer, designId)).filter((r) => r.purpose === "production")
    expect(full).toHaveLength(1)
    expect(full[0]).toMatchObject({
      sample_of_request_id: request.id,
      status: "open",
      facets: { quantity: 80, technique: "stitching", materials: [{ name: "Linen", metres_per_piece: 2 }] },
      estimates: [{ state: "firm", maker: { id: maker.id }, quantity: 80, unit_price: 450, setup_fee: 500, total: 36500 }],
    })
    expect((await one(producer, designId, request.id)).sample).toMatchObject({
      can_decide: false,
      decision: { decision: "approve", notes: "Lovely" },
      full_request_id: full[0].id,
    })
    expect(await told(maker.id, "sample_decided")).toHaveLength(1)
    expect((await decide(producer, designId, request.id, "stop")).status).toBe(400)

    // The agreed price: down or no, never up while it holds.
    expect((await price(maker, full[0].id, { unit_price: 460, setup_fee: 500, full_order: undefined })).data.message).toMatch(/approved the sample/)
    expect((await price(maker, full[0].id, { unit_price: 440, setup_fee: 500, full_order: undefined })).status).toBe(200)

    const took = await accept(producer, designId, full[0].id)
    expect(took.status).toBe(201)
    expect(Number(took.data.bill.total)).toBe(35700)
    await world.payBill(took.data.bill.id)
    const [fullJob] = await bills().listPurchaseBillJobs({ bill_id: took.data.bill.id })
    expect(await runs().retrieveProductionRun(fullJob.production_run_id)).toMatchObject({ run_type: "production", quantity: 80 })
  })

  it("stop ends it: no full order, and it cannot be approved after", async () => {
    const { producer, maker } = await people()
    const designId = await design(producer)
    const request = (await send(producer, designId, [maker])).data.estimate_request
    await price(maker, request.id)
    const job = await made(producer, maker, designId, request.id)
    await check(producer, job.jobId)
    expect((await decide(producer, designId, request.id, "stop", "Not this season")).status).toBe(201)
    expect((await decide(producer, designId, request.id, "approve")).data.message).toMatch(/stopped/)
    expect((await list(producer, designId)).map((r) => r.purpose)).toEqual(["sample"])
    expect((await told(maker.id, "sample_decided"))[0].data.title).toMatch(/stops/)
    // Nothing can be added behind a decided sample.
    const late = await send(producer, designId, [maker], { after_request_id: request.id })
    expect(late.data.message).toMatch(/already decided/)
  })

  it("a sample asked for in front of a full-order price: stop keeps that price closed, approve carries the sizes over", async () => {
    const { producer, maker } = await people()
    for (const decision of ["stop", "approve"]) {
      const designId = await design(producer)
      for (const size_label of ["S", "M"]) expect((await caught(api.post(`/partners/designs/${designId}/sizes`, { size_label }, producer.headers))).data).toMatchObject({ sizes: expect.anything() })
      const order = (await send(producer, designId, [maker], { purpose: "production", full_quantity: null, facets: { quantity: 80 } })).data.estimate_request
      await price(maker, order.id, { unit_price: 460, full_order: undefined })
      const [priced] = (await one(producer, designId, order.id)).estimates
      const sent = await send(producer, designId, [maker], {
        instead_of_response_id: priced.response_id,
        facets: { sizes: [{ label: "M", pieces: 1 }], full_sizes: [{ label: "S", pieces: 30 }, { label: "M", pieces: 50 }], washing: "washed" },
      })
      expect([sent.status, sent.data.message]).toEqual([201, undefined])
      const sample = sent.data.estimate_request
      await price(maker, sample.id)
      const job = await made(producer, maker, designId, sample.id)
      await check(producer, job.jobId)
      expect((await decide(producer, designId, sample.id, decision)).status).toBe(201)

      // 🔴 Whatever is decided, the earlier price stays closed.
      expect((await one(producer, designId, order.id)).estimates[0].state).toBe("replaced")
      expect((await accept(producer, designId, order.id)).data.message).toMatch(/new price/)
      const full = (await list(producer, designId)).find((r) => r.sample_of_request_id === sample.id)
      if (decision === "stop") expect(full).toBeUndefined()
      else {
        expect(full.facets).toMatchObject({ quantity: 80, size: "S 30, M 50", washing: "washed", sizes: [{ label: "S", pieces: 30 }, { label: "M", pieces: 50 }] })
        expect(full.facets.full_sizes ?? null).toBeNull()
        expect(full.estimates[0]).toMatchObject({ state: "firm", unit_price: 450 })
      }
    }
  })

  it("a price that no longer holds is asked for again, filled in with the maker's own word", async () => {
    const { producer, maker } = await people()
    const designId = await design(producer)
    const request = (await send(producer, designId, [maker])).data.estimate_request
    await price(maker, request.id)
    const job = await made(producer, maker, designId, request.id)
    await check(producer, job.jobId)
    const [row] = await inquiries().listDesignInquiryPrices({ response_id: request.estimates[0].response_id })
    await inquiries().updateDesignInquiryPrices({ id: row.id, firm_until: new Date(Date.now() - 1000) })

    const ok = await decide(producer, designId, request.id, "approve")
    const full = ok.data.full_requests[0]
    expect(full.estimates[0]).toMatchObject({ state: "awaiting", total: null, from_rate_card: { unit_price: 450, total: 36500 } })
    expect((await accept(producer, designId, full.id)).status).toBe(400)
    expect((await told(maker.id, "sample_decided"))[0].data.description).toMatch(/send your price/)
    // It was never re-agreed, so it may change now.
    expect((await price(maker, full.id, { unit_price: 470, full_order: undefined })).status).toBe(200)
  })

  it("two stages: decided once after the last, and both follow in the same order", async () => {
    const { producer, maker } = await people()
    const second = await tailor("Finishing House")
    await world.warehouse(second.id, "Finishing room")
    const designId = await design(producer)
    const batch = (stages: any[]) =>
      caught(api.post(`/partners/designs/${designId}/estimate-request-batch`, { stages }, producer.headers))
    const stage = (m: Who, over: any = {}) => ({
      maker_ids: [m.id], facets: { technique: "stitching", quantity: 1 }, purpose: "sample", full_quantity: 40, ...over,
    })
    // A sample cannot feed a full order, nor another size of order.
    expect((await batch([stage(maker), stage(second, { after_stage: 0, purpose: "production", full_quantity: null })])).status).toBe(400)
    expect((await batch([stage(maker), stage(second, { after_stage: 0, full_quantity: 50 })])).status).toBe(400)
    const [a, b] = (await batch([stage(maker), stage(second, { after_stage: 0 })])).data.estimate_requests
    await price(maker, a.id)
    await price(second, b.id, { unit_price: 300, full_order: { unit_price: 90 } })

    const jobA = await made(producer, maker, designId, a.id)
    const tookB = await accept(producer, designId, b.id)
    await world.payBill(tookB.data.bill.id)
    await check(producer, jobA.jobId)
    // The first stage is not where it is decided, and the last is not done yet.
    expect((await decide(producer, designId, a.id, "approve")).data.message).toMatch(/last stage/)
    expect((await decide(producer, designId, b.id, "approve")).data.message).toMatch(/Check the sample/)

    await api.post(`/partners/production-runs/${jobA.runId}/stage/handover`, {}, maker.headers)
    const [bJob] = await bills().listPurchaseBillJobs({ bill_id: tookB.data.bill.id })
    const st = (await api.get(`/partners/production-runs/${bJob.production_run_id}/stage`, second.headers)).data.stage
    await api.post(`/partners/production-runs/${bJob.production_run_id}/stage/receive`, { transfer_id: st.incoming[0].id }, second.headers)
    await world.finishJob(second, bJob.production_run_id, 1)
    await until(
      async () => (await bills().listPurchaseBillJobs({ id: bJob.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
    await check(producer, bJob.id)

    const ok = await decide(producer, designId, b.id, "approve")
    expect(ok.status).toBe(201)
    const [fa, fb] = ok.data.full_requests
    expect(fa).toMatchObject({ sample_of_request_id: a.id, after_request_id: null, estimates: [{ total: 18500, maker: { id: maker.id } }] })
    expect(fb).toMatchObject({ sample_of_request_id: b.id, after_request_id: fa.id, estimates: [{ total: 3600, maker: { id: second.id } }] })
    // The later stage still waits for the earlier one.
    expect((await accept(producer, designId, fb.id)).data.message).toMatch(/earlier stage first/)
  })

  it("cancel: the makers are told, cannot price it, and stop seeing the design", async () => {
    const { producer, maker } = await people()
    const other = await tailor("Another Tailor")
    const stranger = await world.login("Stranger Studio")
    const designId = await design(producer)
    const request = (await send(producer, designId, [maker, other])).data.estimate_request
    const kept = (await send(producer, designId, [other])).data.estimate_request
    await price(maker, request.id)

    expect((await cancel(stranger, designId, request.id)).status).toBeGreaterThanOrEqual(400)
    const done = await cancel(producer, designId, request.id, "We changed the cloth")
    expect(done.status).toBe(200)
    expect(done.data.estimate_request).toMatchObject({ status: "closed", cancel_reason: "We changed the cloth" })
    expect(done.data.estimate_request.cancelled_at).toBeTruthy()
    expect((await cancel(producer, designId, request.id)).data.told).toBe(0)
    expect(await told(maker.id, "estimate_cancelled")).toHaveLength(1)

    expect((await price(other, request.id)).data.message).toMatch(/took this request back/)
    expect((await accept(producer, designId, request.id)).data.message).toMatch(/cancelled/)
    expect((await caught(api.get(`/partners/designs/${designId}`, maker.headers))).status).toBeGreaterThanOrEqual(400)
    // Still asked on another request: keeps the look at it, and that request still works.
    expect((await caught(api.get(`/partners/designs/${designId}`, other.headers))).status).toBe(200)
    expect((await price(other, kept.id)).status).toBe(200)

    // An accepted price is not cancelled but taken back.
    expect((await accept(producer, designId, kept.id)).status).toBe(201)
    expect((await cancel(producer, designId, kept.id)).data.message).toMatch(/already accepted/)

    // Not the earlier of two stages.
    const first = (await send(producer, designId, [maker])).data.estimate_request
    const then = (await send(producer, designId, [other], { after_request_id: first.id })).data.estimate_request
    expect((await cancel(producer, designId, first.id)).data.message).toMatch(/stage comes after/)
    expect((await cancel(producer, designId, then.id)).status).toBe(200)
    expect((await cancel(producer, designId, first.id)).status).toBe(200)
  })

  it("🔴 cancel racing a price and an accept: one of them wins, never both", async () => {
    const { producer, maker } = await people()
    const designId = await design(producer)
    for (let i = 0; i < 3; i++) {
      const r = (await send(producer, designId, [maker])).data.estimate_request
      const [p, c] = await Promise.all([price(maker, r.id), cancel(producer, designId, r.id)])
      expect(c.status).toBe(200)
      const after = await one(producer, designId, r.id)
      expect(after.cancelled_at).toBeTruthy()
      // Refused means nothing was saved.
      expect(!!after.estimates[0].submitted_at).toBe(p.status === 200)
    }
    for (let i = 0; i < 3; i++) {
      const r = (await send(producer, designId, [maker])).data.estimate_request
      await price(maker, r.id)
      const [a, c] = await Promise.all([accept(producer, designId, r.id), cancel(producer, designId, r.id)])
      expect([a.status === 201, c.status === 200].filter(Boolean)).toHaveLength(1)
      const after = await one(producer, designId, r.id)
      expect(!!after.cancelled_at).toBe(c.status === 200)
      expect(!!after.estimates[0].accepted_at).toBe(a.status === 201)
    }
  })

  it("🔴 a cancel that lands while a price or an accept is under way wins, and nothing of it is saved", async () => {
    const { producer, maker } = await people()
    const designId = await design(producer)
    const wait = () => new Promise((r) => setTimeout(r, 1500))
    const cancelNow = (id: string) => ({ id, cancelled_at: new Date(), cancelled_by: "partner", status: "closed" })

    // The maker's price is past its first check and waits its turn.
    const a = (await send(producer, designId, [maker])).data.estimate_request
    let pricing!: Promise<any>
    await (getContainer().resolve(Modules.LOCKING) as any).execute([estimateRequestLockKey(a.id)], async () => {
      pricing = price(maker, a.id)
      await wait()
      await inquiries().updateDesignInquiries(cancelNow(a.id))
    })
    expect((await pricing).data.message).toMatch(/took this request back/)
    const [answer] = await inquiries().listDesignInquiryResponses({ inquiry_id: a.id })
    expect(answer.submitted_at).toBeNull()
    expect(await inquiries().listDesignInquiryPrices({ response_id: answer.id })).toHaveLength(0)

    // The producer's accept has read the request, and waits for its row.
    const b = (await send(producer, designId, [maker])).data.estimate_request
    await price(maker, b.id)
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    let accepting!: Promise<any>
    await pg.transaction(async (trx: any) => {
      await trx.raw("select id from design_inquiry where id = ? for update", [b.id])
      accepting = accept(producer, designId, b.id)
      await wait()
      await trx.raw("update design_inquiry set cancelled_at = now(), status = 'closed' where id = ?", [b.id])
    })
    const res = await accepting
    expect([res.status, res.data.message]).toEqual([400, expect.stringContaining("was cancelled")])
    expect((await one(producer, designId, b.id)).estimates[0].accepted_at).toBeNull()
    expect(await bills().listPurchaseBillJobs({ design_id: designId })).toHaveLength(0)
  })

  /**
   * `meanwhile` happens after `press` has checked everything and just before it
   * gets its turn on this request. When `press` takes no turn, it comes after.
   */
  const inBetween = async (requestId: string, press: () => Promise<any>, meanwhile: () => Promise<any>) => {
    const locking: any = getContainer().resolve(Modules.LOCKING)
    const real = locking.execute.bind(locking)
    const key = estimateRequestLockKey(requestId)
    let arrived = false
    const spy = jest.spyOn(locking, "execute").mockImplementation(async (keys: any, job: any, args: any) => {
      if (![keys].flat().includes(key) || arrived) return real(keys, job, args)
      arrived = true
      await meanwhile()
      return real(keys, job, args)
    })
    const res = await press()
    spy.mockRestore()
    if (!arrived) await meanwhile()
    return res
  }

  it("🔴 a stage never lands behind a request that was just cancelled, alone or in a batch", async () => {
    const { producer, maker } = await people()
    const designId = await design(producer)
    const batch = (stages: any[]) => caught(api.post(`/partners/designs/${designId}/estimate-request-batch`, { stages }, producer.headers))
    const stage = (over: any) => ({ maker_ids: [maker.id], facets: { technique: "stitching", quantity: 1 }, purpose: "sample", full_quantity: 80, ...over })
    const after = async (id: string) => inquiries().listDesignInquiries({ after_inquiry_id: id })

    for (const add of [
      (id: string) => send(producer, designId, [maker], { after_request_id: id }),
      (id: string) => batch([stage({ after_request_id: id })]),
    ]) {
      const r = (await send(producer, designId, [maker])).data.estimate_request
      let took: any
      const late = await inBetween(r.id, () => add(r.id), async () => (took = await cancel(producer, designId, r.id)))
      expect([took.status, late.status, late.data.message]).toEqual([200, 400, "The earlier stage was cancelled"])
      expect(await after(r.id)).toEqual([])
    }

    // A batch whose first stage is cancelled as soon as it is sent: the second one is named as not sent.
    const locking: any = getContainer().resolve(Modules.LOCKING)
    const real = locking.execute.bind(locking)
    let first = ""
    const spy = jest.spyOn(locking, "execute").mockImplementation(async (keys: any, job: any, args: any) => {
      const id = String([keys].flat()[0]).replace("estimate-request:", "")
      if (!first && id !== String([keys].flat()[0])) {
        first = id
        await cancel(producer, designId, id)
      }
      return real(keys, job, args)
    })
    const res = await batch([stage({}), stage({ after_stage: 0 })])
    spy.mockRestore()
    expect([res.status, res.data.not_sent]).toEqual([201, [{ stage: 1, message: "The earlier stage was cancelled" }]])
    expect(first).toBeTruthy()
    expect(await after(first)).toEqual([])

    // The other order: the stage is there first, so the cancel is refused.
    const r = (await send(producer, designId, [maker])).data.estimate_request
    let added: any
    const refused = await inBetween(r.id, () => cancel(producer, designId, r.id), async () => (added = await send(producer, designId, [maker], { after_request_id: r.id })))
    expect([added.status, refused.status]).toEqual([201, 400])
    expect(refused.data.message).toMatch(/Another stage comes after/)
  })

  it("🔴 a stage and the decision on a sample: one of them wins, never both", async () => {
    const { producer, maker } = await people()
    const ready = async () => {
      const designId = await design(producer)
      const request = (await send(producer, designId, [maker])).data.estimate_request
      await price(maker, request.id)
      const job = await made(producer, maker, designId, request.id)
      await check(producer, job.jobId)
      return { designId, id: request.id as string }
    }
    const a = await ready()
    let decided: any
    const late = await inBetween(
      a.id,
      () => send(producer, a.designId, [maker], { after_request_id: a.id }),
      async () => (decided = await decide(producer, a.designId, a.id, "stop"))
    )
    expect([decided.status, late.status]).toEqual([201, 400])
    expect(late.data.message).toMatch(/already decided/)
    expect(await inquiries().listDesignInquiries({ after_inquiry_id: a.id })).toEqual([])

    const b = await ready()
    let added: any
    const refused = await inBetween(
      b.id,
      () => decide(producer, b.designId, b.id, "approve"),
      async () => (added = await send(producer, b.designId, [maker], { after_request_id: b.id }))
    )
    expect([added.status, refused.status]).toEqual([201, 400])
    expect(refused.data.message).toMatch(/last stage/)
    expect(await inquiries().listDesignSampleDecisions({ inquiry_id: b.id })).toEqual([])
    expect((await list(producer, b.designId)).some((r) => r.purpose === "production")).toBe(false)
  })

  it("🔴 a sample is never banked as stock", async () => {
    const { producer } = await people()
    const designId = await design(producer)
    const run = (run_type: string) => ({
      id: "prod_run_x", design_id: designId, run_type, parent_run_id: null, metadata: { design_inquiry_id: "inq_x" }, snapshot: null, produced_output: null,
    })
    const plan = (run_type: string) => decideRunStockTarget(getContainer(), { run: run(run_type) as any, good_quantity: 1, has_location: true })
    expect(await plan("sample")).toEqual({ mode: "skip", reason: SAMPLE_NOT_FOR_STOCK })
    expect(await plan("production")).not.toMatchObject({ reason: SAMPLE_NOT_FOR_STOCK })
  })

  it("staff send one for a producer, by the producer's own rules", async () => {
    const { producer, maker } = await people()
    const admin = await getAuthHeaders(api as any)
    const other = await world.login("Unrelated Studio")
    const designId = await design(producer)
    const path = (p: string) => `/admin/partners/${p}/designs/${designId}/estimate-requests`
    const body = { maker_ids: [maker.id], facets: { technique: "stitching", quantity: 1 }, purpose: "sample", full_quantity: 30 }

    expect((await caught(api.post(path(producer.id), body, producer.headers))).status).toBe(401)
    expect((await caught(api.post(path(other.id), body, admin))).status).toBe(404)
    const sent = await caught(api.post(path(producer.id), body, admin))
    expect(sent.status).toBe(201)
    expect(sent.data.estimate_request).toMatchObject({ purpose: "sample", sent_by: "staff" })
    const [row] = await inquiries().listDesignInquiries({ id: sent.data.estimate_request.id })
    expect(row.sent_by_user_id).toBeTruthy()
    expect(await told(producer.id, "estimate_request_sent_by_staff")).toHaveLength(1)
    expect((await api.get(path(producer.id), admin)).data.count).toBe(1)

    // A partner without the producer plan cannot be sent for either.
    const own = await design(other)
    const no = await caught(api.post(`/admin/partners/${other.id}/designs/${own}/estimate-requests`, body, admin))
    expect(no.data.message).toMatch(/producer plan/)
    // A partner cannot say staff sent it.
    const before = (await list(producer, designId)).length
    const fake = await send(producer, designId, [maker], { sent_by: "staff", sent_by_user_id: "user_x" })
    expect(fake.status).toBe(400)
    expect(fake.data.message).toMatch(/sent_by/)
    expect(await list(producer, designId)).toHaveLength(before)
  })

  it("a material picked from stock must be this design's own", async () => {
    const { producer, maker } = await people()
    const admin = await getAuthHeaders(api as any)
    const designId = await design(producer)
    const item = (await api.post("/admin/inventory-items", { title: "Test linen", sku: `tl-${Date.now()}` }, admin)).data.inventory_item.id
    const withItem = () =>
      send(producer, designId, [maker], { facets: { materials: [{ name: "Test linen", source: "jyt", metres_per_piece: 2, inventory_item_id: item }] } })
    expect((await withItem()).data.message).toMatch(/Add the material/)
    await api.post(`/admin/designs/${designId}/inventory`, { inventoryIds: [item] }, admin)
    const ok = await withItem()
    expect([ok.status, ok.data.message]).toEqual([201, undefined])
    expect(ok.data.estimate_request.facets).toMatchObject({ material: "Test linen", materials: [{ inventory_item_id: item }] })
    expect(JSON.stringify((await api.get(`/partners/inquiries/${ok.data.estimate_request.id}`, maker.headers)).data)).not.toContain(item)
  })
})
