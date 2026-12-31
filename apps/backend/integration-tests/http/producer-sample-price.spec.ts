/**
 * What a sample costs its producer and pays its maker (founder, 2026-12-31),
 * through the real routes. Invented figures: cloth at 600 a metre, 2 metres,
 * stitching 400.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-sample-price
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../../src/modules/production_runs"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

// No payment provider is ever called from here.
jest.mock("../../src/api/admin/lib/create-payu-link", () => ({
  ...jest.requireActual("../../src/api/admin/lib/create-payu-link"),
  createPayuLink: jest.fn(async (i: any) => ({ payment_link: "https://pay.example/x", invoice_number: i?.invoiceNumber ?? "x" })),
}))
jest.mock("../../src/lib/payments/payu-link-admin", () => ({
  ...jest.requireActual("../../src/lib/payments/payu-link-admin"),
  deactivatePayuLink: jest.fn(async () => undefined),
}))

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api as any, getContainer)
  type Who = Awaited<ReturnType<typeof world.login>>
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const runs = () => getContainer().resolve(PRODUCTION_RUNS_MODULE) as any
  const jobRow = (id: string) => bills().retrievePurchaseBillJob(id, { relations: ["checks", "bill", "bill.adjustments", "bill.payments"] })
  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (ok(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }

  let admin: any
  afterEach(() => {
    delete process.env.SAMPLE_PRICE_RULE
  })

  const tailor = async (name: string) => {
    const who = await world.login(name)
    await world.rate(who.id, "hand_embroidery")
    return { ...who, workshop: await world.warehouse(who.id, `${name} workshop`) }
  }

  /** Cloth at 600 a metre; 40 m at JYT, `held` m at the maker for this producer. */
  const setup = async ({ held = 0, makers = 1 } = {}) => {
    await createAdminUser(getContainer())
    await ensureHouseStoreRegion(getContainer())
    admin = await getAuthHeaders(api as any)
    const producer = await world.login("Price Studio")
    await world.makeProducer(producer.id)
    await world.warehouse(producer.id, "Studio store")
    const tailors = [] as Awaited<ReturnType<typeof tailor>>[]
    for (let i = 0; i < makers; i++) tailors.push(await tailor(`Price Tailor ${i + 1}`))

    const u = `${Date.now()}${Math.floor(Math.random() * 1000)}`
    const cloth = (await api.post("/admin/inventory-items", { title: "Plain cloth", sku: `cloth-${u}` }, admin)).data.inventory_item.id as string
    await api.post(
      `/admin/inventory-items/${cloth}/rawmaterials`,
      { rawMaterialData: { name: "Plain cloth", composition: "100% test fibre", unit_of_measure: "Meter", unit_cost: 600, cost_currency: "inr" } },
      admin
    )
    const store = (await api.post("/admin/stock-locations", { name: `JYT store ${u}` }, admin)).data.stock_location.id
    await api.post("/admin/location-ownership", { stock_location_id: store, is_core: true }, admin)
    const inventory: any = getContainer().resolve(Modules.INVENTORY)
    await inventory.createInventoryLevels([{ inventory_item_id: cloth, location_id: store, stocked_quantity: 40 }])
    let earmark: string | null = null
    if (held) {
      await inventory.createInventoryLevels([{ inventory_item_id: cloth, location_id: tailors[0].workshop, stocked_quantity: held }])
      earmark = (
        await bills().createMaterialEarmarks({
          inventory_item_id: cloth,
          location_id: tailors[0].workshop,
          holder_partner_id: tailors[0].id,
          held_for_partner_id: producer.id,
          quantity: held,
          status: "active",
        })
      ).id
    }
    const designId = (
      await api.post("/partners/designs", { name: "Price shirt", description: "A shirt", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    await api.post(`/admin/designs/${designId}/inventory`, { inventoryIds: [cloth] }, admin)

    /** One more fabric on the design: `stock` metres at JYT, `at` metres held for the producer at the first maker. */
    const fabric = async (name: string, { cost = 600, stock = 40, at = 0 } = {}) => {
      const id = (await api.post("/admin/inventory-items", { title: name, sku: `${name}-${u}` }, admin)).data.inventory_item.id as string
      await api.post(
        `/admin/inventory-items/${id}/rawmaterials`,
        { rawMaterialData: { name, composition: "100% test fibre", unit_of_measure: "Meter", unit_cost: cost, cost_currency: "inr", media: { files: [`https://img.example/${name}.jpg`] } } },
        admin
      )
      await inventory.createInventoryLevels([{ inventory_item_id: id, location_id: store, stocked_quantity: stock }])
      if (at) {
        await inventory.createInventoryLevels([{ inventory_item_id: id, location_id: tailors[0].workshop, stocked_quantity: at }])
        await bills().createMaterialEarmarks({
          inventory_item_id: id,
          location_id: tailors[0].workshop,
          holder_partner_id: tailors[0].id,
          held_for_partner_id: producer.id,
          quantity: at,
          status: "active",
        })
      }
      await api.post(`/admin/designs/${designId}/inventory`, { inventoryIds: [id] }, admin)
      return id
    }
    const pick = (requestId: string, inventory_item_id: string, headers = producer.headers) =>
      caught(api.post(`/partners/designs/${designId}/estimate-requests/${requestId}/fabric`, { inventory_item_id }, headers))
    const attach = (body: any) => caught(api.post(`/partners/designs/${designId}/jyt-materials`, { quantity: 3, ...body }, producer.headers))
    const lines = (filter: any = {}) => bills().listPurchaseBillMaterials({ design_id: designId, ...filter }, { order: { created_at: "ASC" } })

    const ask = async (who: Who[], over: any = {}, quantity = 1) =>
      (
        await api.post(
          `/partners/designs/${designId}/estimate-requests`,
          {
            maker_ids: who.map((m) => m.id),
            facets: {
              technique: "stitching",
              quantity,
              materials: [{ inventory_item_id: cloth, name: "Plain cloth", metres_per_piece: 2, source: "jyt" }],
            },
            purpose: "sample",
            full_quantity: 80,
            ...over,
          },
          producer.headers
        )
      ).data.estimate_request
    const price = (who: Who, requestId: string, body: any = {}) =>
      caught(api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 400, full_order: { unit_price: 350 }, ...body }, who.headers))
    const read = async (requestId: string) =>
      (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data.estimate_requests.find((r: any) => r.id === requestId)
    const accept = (requestId: string, responseId: string, body: any = {}) =>
      caught(
        api.post(`/partners/designs/${designId}/estimate-requests/${requestId}/accept`, { response_id: responseId, payment_mode: "full", ...body }, producer.headers)
      )
    const seenBy = async (who: Who, requestId: string) => (await api.get(`/partners/inquiries/${requestId}`, who.headers)).data
    /** Asked, priced and accepted, not paid. */
    const accepted = async (who: Who, body: any = {}, quantity = 1) => {
      const request = await ask([who], {}, quantity)
      const answer = await price(who, request.id, body)
      expect(answer.status).toBe(200)
      const took = await accept(request.id, request.estimates[0].response_id)
      expect(took.status).toBe(201)
      return { requestId: request.id as string, responseId: request.estimates[0].response_id as string, billId: took.data.bill.id as string, jobId: took.data.job_id as string }
    }
    const paid = async (who: Who, body: any = {}, quantity = 1) => {
      const t = await accepted(who, body, quantity)
      await world.payBill(t.billId)
      const job = await jobRow(t.jobId)
      return { ...t, runId: job.production_run_id as string }
    }
    return { fabric, pick, attach, lines, inventory, producer, maker: tailors[0], tailors, cloth, store, earmark, designId, ask, price, read, accept, accepted, paid, seenBy }
  }

  it("shows every line before accepting, bills them, and pays the maker theirs", async () => {
    const t = await setup()
    const request = await t.ask([t.maker])
    // Before any price: the maker knows what comes on top, never JYT's half or the cloth's price.
    const before = (await t.seenBy(t.maker, request.id)).response
    expect(before).toMatchObject({
      commission_bps: null,
      sample_price: { extra_percent: 10, extra_on_fabric: 180, pattern_usual: 1000, pattern_made_before: false, your_price: null },
    })
    await t.price(t.maker, request.id)
    const seen = (await t.seenBy(t.maker, request.id)).response.sample_price
    expect(seen).toMatchObject({ your_price: 400, your_extra: 220, pattern: 1000, you_receive: 1620 })
    expect(JSON.stringify(seen)).not.toMatch(/jyt|gst|total|(?<![\dA-Z])600(?![\dA-Z])/)

    const [e] = (await t.read(request.id)).estimates
    // Cloth from JYT's store: 3 m is the least, and both halves of the 20% are on those 3 m.
    expect(e.sample_price).toMatchObject({
      fabric: [{ metres_used: 2, metres_billed: 3, price_per_metre: 600, cost: 1800, fee: 180, gst: 99, amount: 2079, taken: false, at_maker: false }],
      job: { making_amount: 400, maker_extra_amount: 220, pattern_amount: 1000, maker_amount: 1620, jyt_fee_amount: 40, jyt_fee_gst_amount: 2, amount: 1662 },
      total: 3741,
    })
    // What was shown is what is asked for, or nothing is.
    const stale = await t.accept(request.id, e.response_id, { expected_amount: 1500 })
    expect(stale.data.message).toMatch(/price changed/)
    expect((await t.read(request.id)).estimates[0].accepted_at).toBeNull()
    const took = await t.accept(request.id, e.response_id, { expected_amount: 1662 })
    expect(took.status).toBe(201)
    expect(took.data.bill.total).toBe(1662)
    expect(took.data.bill.jobs[0].sample_price).toMatchObject({ pattern_amount: 1000, maker_amount: 1620 })
    // The cloth getting dearer moves nothing that was agreed.
    const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "inventory_item", fields: ["raw_materials.id"], filters: { id: t.cloth } })
    await (getContainer().resolve("raw_materials") as any).updateRawMaterials({ id: [data[0].raw_materials].flat()[0].id, unit_cost: 900 })
    expect((await t.seenBy(t.maker, request.id)).response.sample_price.you_receive).toBe(1620)

    await world.payBill(took.data.bill.id)
    const job = await jobRow(took.data.job_id)
    expect(await runs().retrieveProductionRun(job.production_run_id)).toMatchObject({ partner_cost_estimate: 1620, fixed_pay: 1000 })
    const staff = (await api.get(`/admin/estimate-jobs/${job.id}`, admin)).data
    expect(staff.estimate_job ?? staff.job).toMatchObject({ maker_owed: 1620, jyt_commission: 0, sample_price: { amount: 1662 } })
  })

  it("takes only the metres of the sample when the cloth is already at that maker, and the rest stays held", async () => {
    const t = await setup({ held: 11.8, makers: 2 })
    const request = await t.ask(t.tailors)
    for (const m of t.tailors) await t.price(m, request.id)
    const [there, elsewhere] = t.tailors.map((m) => m.id)
    const of = async (id: string) => (await t.read(request.id)).estimates.find((e: any) => e.maker.id === id)
    expect((await of(there)).sample_price.fabric[0]).toMatchObject({ metres_billed: 2, at_maker: true, amount: 1386 })
    expect((await of(there)).sample_price.total).toBe(2988)
    expect((await of(elsewhere)).sample_price.fabric[0]).toMatchObject({ metres_billed: 3, at_maker: false })

    const attach = (body: any) => caught(api.post(`/partners/designs/${t.designId}/jyt-materials`, { inventory_item_id: t.cloth, quantity: 2, ...body }, t.producer.headers))
    expect((await attach({ earmark_id: t.earmark })).data.message).toMatch(/smallest amount/)
    // The other maker's sample does not open the cloth at this one, nor JYT's shelf.
    const other = (await of(elsewhere)).response_id
    expect((await attach({ earmark_id: t.earmark, sample_response_id: other })).data.message).toMatch(/smallest amount/)
    const mine = (await of(there)).response_id
    expect((await attach({ location_id: t.store, sample_response_id: mine })).data.message).toMatch(/smallest amount/)
    const ok = await attach({ earmark_id: t.earmark, sample_response_id: mine })
    expect(ok.status).toBe(201)
    expect(ok.data.material).toMatchObject({ quantity: 2, amount: 1386 })
    expect((await of(there)).sample_price.fabric[0]).toMatchObject({ taken: true, metres_billed: 2 })
    const offers = (await api.get("/partners/purchases/jyt-materials", t.producer.headers)).data.materials
    expect(offers.find((m: any) => m.jyt.earmark_id === t.earmark).jyt.available_quantity).toBeCloseTo(9.8)
    // A stranger's design cannot use this sample.
    const stranger = await world.login("Other Studio")
    await world.makeProducer(stranger.id)
    const theirs = (await api.post("/partners/designs", { name: "X", description: "x", design_type: "Original", priority: "High" }, stranger.headers)).data.design.id
    const steal = await caught(api.post(`/partners/designs/${theirs}/jyt-materials`, { inventory_item_id: t.cloth, quantity: 2, sample_response_id: mine }, stranger.headers))
    expect(steal.status).toBe(404)
  })

  it("asks for one pattern per design and maker, also when two samples are accepted at once", async () => {
    const t = await setup({ makers: 2 })
    const first = await t.ask([t.maker])
    const second = await t.ask([t.maker])
    for (const r of [first, second]) await t.price(t.maker, r.id)
    const took = await Promise.all([first, second].map((r) => t.accept(r.id, r.estimates[0].response_id)))
    expect(took.map((r) => r.status)).toEqual([201, 201])
    const rows = await Promise.all(took.map((r) => jobRow(r.data.job_id)))
    // Not paid, so nobody knows yet which one is made. The one that is paid takes the other back.
    expect(rows.map((j) => Number(j.pattern_amount))).toEqual([1000, 1000])
    await world.payBill(took[0].data.bill.id)
    expect([(await jobRow(rows[0].id)).status, (await jobRow(rows[1].id)).status]).toEqual(["sent", "cancelled"])
    expect((await t.read(second.id)).estimates[0]).toMatchObject({ accepted_at: null, sample_price: { pattern_made_before: true, job: { pattern_amount: 0 } } })
    const again = await t.accept(second.id, second.estimates[0].response_id)
    expect(Number((await jobRow(again.data.job_id)).pattern_amount)).toBe(0)

    // Asked again later: nothing for the pattern unless the maker says a new one is needed.
    const third = await t.ask([t.maker])
    await t.price(t.maker, third.id)
    expect((await t.seenBy(t.maker, third.id)).response.sample_price).toMatchObject({ pattern_made_before: true, pattern: 0, you_receive: 620 })
    await t.price(t.maker, third.id, { pattern_fee: 700 })
    expect((await t.read(third.id)).estimates[0].sample_price.job.pattern_amount).toBe(700)
    // Another maker makes their own.
    const other = await t.accepted(t.tailors[1])
    expect(Number((await jobRow(other.jobId)).pattern_amount)).toBe(1000)
  })

  it("lets the maker ask less for the pattern, only staff more, and nobody once it is accepted", async () => {
    const t = await setup()
    const request = await t.ask([t.maker])
    const over = await t.price(t.maker, request.id, { pattern_fee: 1001 })
    expect(over.status).toBe(400)
    expect(over.data.message).toMatch(/at most 1000/)
    await t.price(t.maker, request.id, { pattern_fee: 0 })
    const pattern = async () => (await t.read(request.id)).estimates[0].sample_price.job.pattern_amount
    expect(await pattern()).toBe(0)
    const responseId = request.estimates[0].response_id
    const staff = (body: any, headers = admin, producerId = t.producer.id) =>
      caught(api.post(`/admin/partners/${producerId}/designs/${t.designId}/estimate-requests/${request.id}/pattern-fee`, { response_id: responseId, ...body }, headers))
    expect((await staff({ pattern_fee: 1500 }, t.maker.headers)).status).toBe(401)
    expect((await staff({ pattern_fee: 1500 }, admin, t.maker.id)).status).toBe(404)
    expect((await staff({ pattern_fee: -1 })).status).toBe(400)
    expect((await staff({ pattern_fee: 1500 })).status).toBe(200)
    expect(await pattern()).toBe(1500)
    // Sending the price again without a figure keeps what staff set.
    await t.price(t.maker, request.id, { unit_price: 450 })
    expect(await pattern()).toBe(1500)
    expect((await t.accept(request.id, responseId)).status).toBe(201)
    expect((await staff({ pattern_fee: 100 })).data.message).toMatch(/already accepted/)
  })

  it("gives the pattern back before work starts, and keeps it for the maker after", async () => {
    const t = await setup()
    const early = await t.paid(t.maker)
    await caught(api.post(`/partners/production-runs/${early.runId}/decline`, { reason: "capacity" }, t.maker.headers))
    const back = await until(() => jobRow(early.jobId), (j: any) => j.status === "cancelled")
    await until(() => jobRow(early.jobId), (j: any) => j.bill.adjustments.length === 1)
    expect(Number((await jobRow(early.jobId)).bill.adjustments[0].amount)).toBe(1662)
    expect(back.pattern_kept_at).toBeNull()

    // Nothing was made, so the next sample has its pattern; this one is stopped by JYT once started.
    const late = await t.paid(t.maker)
    expect(Number((await jobRow(late.jobId)).pattern_amount)).toBe(1000)
    for (const step of ["accept", "start"]) await api.post(`/partners/production-runs/${late.runId}/${step}`, {}, t.maker.headers)
    const stop = await caught(api.post(`/admin/production-runs/${late.runId}/cancel`, { reason: "Stopped" }, admin))
    expect(stop.status).toBe(200)
    const kept = await until(() => jobRow(late.jobId), (j: any) => j.bill.adjustments.length === 1)
    expect(Number(kept.bill.adjustments[0].amount)).toBe(662)
    expect(kept.pattern_kept_at).toBeTruthy()
    const staff = (await api.get(`/admin/estimate-jobs/${late.jobId}`, admin)).data
    expect((staff.estimate_job ?? staff.job).maker_owed).toBe(1000)
    // It was made, so the next sample does not pay for it again.
    const next = await t.accepted(t.maker)
    expect(Number((await jobRow(next.jobId)).pattern_amount)).toBe(0)
  })

  it("keeps the pattern out of a withdrawal's way: withdrawn unpaid, nothing is owed and nothing was made", async () => {
    const t = await setup()
    const a = await t.accepted(t.maker)
    const out = await caught(api.post(`/partners/designs/${t.designId}/estimate-requests/${a.requestId}/withdraw`, {}, t.producer.headers))
    expect(out.status).toBe(200)
    expect((await t.read(a.requestId)).estimates[0].sample_price.job.pattern_amount).toBe(1000)
  })

  it("caps a credit at the work, and leaves the pattern whole", async () => {
    const t = await setup()
    const p = await t.paid(t.maker)
    await world.finishJob(t.maker, p.runId, 1)
    await api.post(`/partners/production-runs/${p.runId}/count-in`, {}, t.producer.headers)
    await until(() => jobRow(p.jobId), (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming")
    const credit = (credit_amount: number) =>
      caught(api.post(`/admin/estimate-jobs/${p.jobId}/quality-check`, { result: "failed", outcome: "partial_credit", credit_amount, notes: "Loose seam" }, admin))
    expect((await credit(663)).data.message).toMatch(/at most 662/)
    expect((await credit(662)).status).toBeLessThan(300)
    expect(Number((await runs().retrieveProductionRun(p.runId)).partner_cost_estimate)).toBe(1000)
  })

  it("goes on to a full order with no pattern and the usual share", async () => {
    const t = await setup()
    const p = await t.paid(t.maker)
    await world.finishJob(t.maker, p.runId, 1)
    await api.post(`/partners/production-runs/${p.runId}/count-in`, {}, t.producer.headers)
    await until(() => jobRow(p.jobId), (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming")
    await api.post(`/partners/estimate-jobs/${p.jobId}/quality-check`, { result: "passed" }, t.producer.headers)
    await api.post(`/partners/designs/${t.designId}/estimate-requests/${p.requestId}/sample-decision`, { decision: "approve" }, t.producer.headers)
    const all = (await api.get(`/partners/designs/${t.designId}/estimate-requests`, t.producer.headers)).data.estimate_requests
    const full = all.find((r: any) => r.sample_of_request_id === p.requestId)
    expect(full.estimates[0].sample_price).toBeNull()
    const took = await t.accept(full.id, full.estimates[0].response_id)
    expect(took.data.bill.total).toBe(28000)
    expect(await jobRow(took.data.job_id)).toMatchObject({ maker_amount: null, pattern_amount: null, commission_bps: 1500 })
  })

  it("changes nothing when it is switched off, or for a request sent before it", async () => {
    process.env.SAMPLE_PRICE_RULE = "off"
    const t = await setup()
    const request = await t.ask([t.maker])
    // Switched on again after it was sent: still the old price.
    delete process.env.SAMPLE_PRICE_RULE
    await t.price(t.maker, request.id, { pattern_fee: 900 })
    const [row] = await (getContainer().resolve(DESIGN_INQUIRY_MODULE) as any).listDesignInquiryResponses({ inquiry_id: request.id })
    expect(row.pattern_fee).toBeNull()
    expect((await t.seenBy(t.maker, request.id)).response).toMatchObject({ sample_price: null, commission_bps: 1500 })
    expect((await t.read(request.id)).estimates[0]).toMatchObject({ sample_price: null, total: 400 })
    const took = await t.accept(request.id, request.estimates[0].response_id)
    expect(took.data.bill.total).toBe(400)
    await world.payBill(took.data.bill.id)
    const job = await jobRow(took.data.job_id)
    expect(job).toMatchObject({ maker_amount: null, commission_bps: 1500 })
    expect(await runs().retrieveProductionRun(job.production_run_id)).toMatchObject({ partner_cost_estimate: 340, fixed_pay: null })
  })

  describe("the fabric is picked later", () => {
    /** Plain at 600, Slub at 800, Dyed at 1,000 a metre; 2 m each; stitching 400, Dyed 500. */
    const choice = async (over: any = {}, setupOver: any = {}) => {
      const t = await setup(setupOver)
      const slub = await t.fabric("Slub", { cost: 800, at: 11.8 })
      const dyed = await t.fabric("Dyed", { cost: 1000 })
      const facets = {
        technique: "stitching",
        quantity: 1,
        materials: [
          { inventory_item_id: t.cloth, name: "Plain cloth", metres_per_piece: 2, source: "jyt" },
          { inventory_item_id: slub, name: "Slub", metres_per_piece: 2, source: "jyt" },
          { inventory_item_id: dyed, name: "Dyed", metres_per_piece: 2, source: "jyt" },
        ],
      }
      const request = await t.ask([t.maker], { facets, pick_one_fabric: true, ...over })
      const responseId = request.estimates[0].response_id as string
      return { ...t, slub, dyed, facets, request, responseId, estimate: async () => (await t.read(request.id)).estimates[0] }
    }

    it("shows the maker the choice, and the producer a total for each fabric, never one for all", async () => {
      const t = await choice()
      const seen = await t.seenBy(t.maker, t.request.id)
      expect(seen.inquiry.facets).toMatchObject({
        pick_one_fabric: true,
        picked_fabric: null,
        material: "The producer picks one of these: Plain cloth, Slub, Dyed",
        materials: [
          { option: 0, name: "Plain cloth", held_here: 0, fabric: "in_stock" },
          { option: 1, name: "Slub", held_here: 11.8, fabric: "in_stock", photo: "https://img.example/Slub.jpg" },
          { option: 2, name: "Dyed", held_here: 0 },
        ],
      })
      for (const secret of [t.cloth, t.slub, "jyt_location", "800"]) expect(JSON.stringify(seen.inquiry)).not.toContain(secret)

      expect((await t.price(t.maker, t.request.id, { fabric_prices: [{ option: 2, unit_price: 500 }] })).status).toBe(200)
      const mine = (await t.seenBy(t.maker, t.request.id)).response.sample_price
      expect(mine).toMatchObject({ your_price: null, you_receive: null })
      expect(mine.options.map((o: any) => [o.name, o.your_price, o.your_extra, o.you_receive])).toEqual([
        ["Plain cloth", 400, 220, 1620],
        ["Slub", 400, 200, 1600],
        ["Dyed", 500, 350, 1850],
      ])

      const e = await t.estimate()
      expect(e.sample_price).toMatchObject({ job: null, total: null, fabric: [] })
      const rows = e.sample_price.options
      expect(rows.map((o: any) => [o.name, o.picked, o.fabric.length, o.fabric[0].metres_billed, o.job.amount, o.total])).toEqual([
        ["Plain cloth", false, 1, 3, 1662, 1662 + 2079],
        ["Slub", false, 1, 2, 1642, 1642 + 1848],
        ["Dyed", false, 1, 3, 1903, 1903 + 3465],
      ])
      expect((await t.read(t.request.id)).fabric_pick).toMatchObject({ picked_id: null, can_change: true, options: [{ name: "Plain cloth" }, { name: "Slub" }, { name: "Dyed" }] })
      expect(await t.lines()).toHaveLength(0)
    })

    it("refuses to accept, or to take fabric for the sample, before one is picked", async () => {
      const t = await choice()
      await t.price(t.maker, t.request.id)
      const early = await t.accept(t.request.id, t.responseId)
      expect(early.status).toBe(400)
      expect(early.data.message).toMatch(/Pick one of the fabrics first/)
      expect((await t.attach({ inventory_item_id: t.cloth, sample_response_id: t.responseId })).data.message).toMatch(/Pick one of the fabrics first/)
      expect((await t.estimate()).accepted_at).toBeNull()
      expect(await bills().listPurchaseBills({ buyer_partner_id: t.producer.id })).toHaveLength(0)
    })

    it("takes only a fabric from the list, and only from the producer", async () => {
      const t = await choice()
      const other = await t.fabric("Elsewhere")
      expect((await t.pick(t.request.id, other)).data.message).toMatch(/not one of the choices/)
      expect((await t.pick(t.request.id, t.cloth, t.maker.headers)).status).toBeGreaterThanOrEqual(400)
      expect((await t.read(t.request.id)).fabric_pick.picked_id).toBeNull()
      // A request that uses all its fabric has nothing to pick, and takes no price per fabric.
      const plain = await t.ask([t.maker], { facets: t.facets })
      expect(plain.fabric_pick).toBeNull()
      expect((await t.pick(plain.id, t.cloth)).data.message).toMatch(/no fabric to pick/)
      expect((await t.price(t.maker, plain.id, { fabric_prices: [{ option: 0, unit_price: 1 }] })).data.message).toMatch(/one price for all/)
      expect((await t.price(t.maker, t.request.id, { fabric_prices: [{ option: 7, unit_price: 1 }] })).data.message).toMatch(/not on this request/)
      // And there it stays the sum of all three, as before.
      await t.price(t.maker, plain.id)
      expect((await t.read(plain.id)).estimates[0].sample_price).toMatchObject({ options: null, fabric: [{ name: "Plain cloth" }, { name: "Slub" }, { name: "Dyed" }] })
    })

    it("bills the picked fabric's price; a new pick takes the unpaid acceptance back and lets the first fabric go; paying ends it", async () => {
      const t = await choice()
      await t.price(t.maker, t.request.id, { fabric_prices: [{ option: 2, unit_price: 500 }] })
      expect((await t.pick(t.request.id, t.cloth)).data).toMatchObject({ accept_again: false, estimate_request: { fabric_pick: { picked_id: t.cloth } } })
      expect((await t.attach({ inventory_item_id: t.dyed, sample_response_id: t.responseId })).data.message).toMatch(/You picked Plain cloth/)
      const taken = await t.attach({ inventory_item_id: t.cloth, sample_response_id: t.responseId })
      expect(taken.status).toBe(201)
      const [line] = await t.lines({ status: "awaiting_payment" })
      const first = await t.accept(t.request.id, t.responseId, { jyt_material_line_ids: [line.id], expected_amount: 1662 })
      expect(first.data.bill.total).toBe(1662 + 2079)
      // Unpaid, so the others can still be compared; what was agreed stays on the picked one only.
      expect((await t.estimate()).sample_price.options.map((o: any) => [o.name, o.picked, o.job.amount, o.fabric[0].line_id])).toEqual([
        ["Plain cloth", true, 1662, line.id],
        ["Slub", false, 1642, null],
        ["Dyed", false, 1903, null],
      ])
      const planned = async () =>
        (await api.get(`/partners/designs/${t.designId}/cost-plan?pieces=80`, t.producer.headers)).data.cost_plan.fabrics
          .filter((f: any) => f.counted)
          .map((f: any) => f.inventory_item_id)
      // The plan for the full order counts the picked fabric and no other.
      expect(await planned()).toEqual([t.cloth])

      const again = await t.pick(t.request.id, t.dyed)
      expect(again.data).toMatchObject({ accept_again: true, estimate_request: { fabric_pick: { picked_id: t.dyed, can_change: true } } })
      expect(await planned()).toEqual([t.dyed])
      expect((await t.estimate()).accepted_at).toBeNull()
      expect((await bills().retrievePurchaseBill(first.data.bill.id)).status).toBe("cancelled")
      expect(await t.lines({ status: ["awaiting_payment", "active"] })).toHaveLength(0)
      // The old total is not the price of the new fabric.
      expect((await t.accept(t.request.id, t.responseId, { expected_amount: 1662 })).data.message).toMatch(/price changed/)
      const second = await t.accept(t.request.id, t.responseId, { expected_amount: 1903 })
      expect(second.data.bill.total).toBe(1903)
      await world.payBill(second.data.bill.id)

      const late = await t.pick(t.request.id, t.cloth)
      expect(late.status).toBe(400)
      expect(late.data.message).toMatch(/paid for this sample in Dyed/)
      expect((await t.read(t.request.id)).fabric_pick).toMatchObject({ picked_id: t.dyed, can_change: false })

      const job = await jobRow(second.data.job_id)
      expect(await runs().retrieveProductionRun(job.production_run_id)).toMatchObject({ partner_cost_estimate: 1850 })
      const notes = (await api.get("/partners/notifications", t.maker.headers)).data.notifications
      expect(JSON.stringify(notes)).toContain("1 piece in Dyed for")
      expect((await t.seenBy(t.maker, t.request.id)).inquiry.facets.picked_fabric).toBe("Dyed")

      // The full order is made from what the sample was made from.
      await world.finishJob(t.maker, job.production_run_id, 1)
      await api.post(`/partners/production-runs/${job.production_run_id}/count-in`, {}, t.producer.headers)
      await until(() => jobRow(job.id), (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming")
      await api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" }, t.producer.headers)
      await api.post(`/partners/designs/${t.designId}/estimate-requests/${t.request.id}/sample-decision`, { decision: "approve" }, t.producer.headers)
      const all = (await api.get(`/partners/designs/${t.designId}/estimate-requests`, t.producer.headers)).data.estimate_requests
      const full = all.find((r: any) => r.sample_of_request_id === t.request.id)
      expect(full).toMatchObject({ fabric_pick: null, facets: { material: "Dyed", materials: [{ name: "Dyed" }] } })
      expect(full.facets.materials).toHaveLength(1)
    })

    it("does not change once the picked fabric is paid for on its own", async () => {
      const t = await choice()
      await t.price(t.maker, t.request.id)
      await t.pick(t.request.id, t.cloth)
      await t.attach({ inventory_item_id: t.cloth, sample_response_id: t.responseId })
      const [line] = await t.lines()
      await world.payBill(line.bill_id)
      expect((await t.pick(t.request.id, t.dyed)).data.message).toMatch(/paid for this sample in Plain cloth/)
    })

    it("says when the picked fabric ran out, lets it be accepted all the same, and another be picked", async () => {
      const t = await choice()
      await t.price(t.maker, t.request.id)
      await t.pick(t.request.id, t.dyed)
      const [level] = await t.inventory.listInventoryLevels({ inventory_item_id: t.dyed })
      await t.inventory.updateInventoryLevels([{ inventory_item_id: t.dyed, location_id: level.location_id, stocked_quantity: 1 }])
      const waits = (metres_ready: number) => [{ name: "Dyed", metres_needed: 2, metres_ready, price_per_metre: 1000, wait_days: null }]
      const dyed = async () => (await t.estimate()).sample_price.options.find((o: any) => o.name === "Dyed")
      expect(await dyed()).toMatchObject({ total: null, fabric: [], fabric_waiting: waits(1) })
      expect((await t.attach({ inventory_item_id: t.dyed, quantity: 2, sample_response_id: t.responseId })).data.message).toMatch(/Only 1 .*pick another fabric/)
      // None at all: the same, and what the maker gets does not change.
      await t.inventory.updateInventoryLevels([{ inventory_item_id: t.dyed, location_id: level.location_id, stocked_quantity: 0 }])
      expect((await t.pick(t.request.id, t.dyed)).status).toBe(200)
      expect((await dyed()).job.maker_amount).toBe(1740)
      const took = await t.accept(t.request.id, t.responseId)
      expect([took.status, took.data.fabric_waiting]).toEqual([201, [expect.objectContaining(waits(0)[0])]])
      await t.pick(t.request.id, t.cloth)
      expect((await t.accept(t.request.id, t.responseId)).status).toBe(201)
    })

    it("settles a pick and an accept in the same moment on one fabric", async () => {
      const t = await choice()
      await t.price(t.maker, t.request.id, { fabric_prices: [{ option: 2, unit_price: 500 }] })
      await t.pick(t.request.id, t.cloth)
      const [took] = await Promise.all([t.accept(t.request.id, t.responseId), t.pick(t.request.id, t.dyed)])
      const now = await t.read(t.request.id)
      if (now.estimates[0].accepted_at) {
        const [job] = await bills().listPurchaseBillJobs({ design_inquiry_response_id: t.responseId, status: "awaiting_payment" })
        expect(Number(job.amount)).toBe(now.fabric_pick.picked_id === t.dyed ? 1903 : 1662)
      } else {
        expect(now.fabric_pick.picked_id).toBe(t.dyed)
        expect([201, 400]).toContain(took.status)
      }
    })

    it("counts a single listed fabric as picked, and refuses a choice that makes no sense", async () => {
      const t = await choice()
      const send = (body: any, facets: any = {}) => caught(t.ask([t.maker], { facets: { ...t.facets, ...facets }, pick_one_fabric: true, ...body }))
      const one = await send({}, { materials: [t.facets.materials[1]] })
      expect(one.fabric_pick.picked_id).toBe(t.slub)
      await t.price(t.maker, one.id)
      expect((await t.accept(one.id, one.estimates[0].response_id)).status).toBe(201)
      expect((await send({ purpose: "production", full_quantity: null })).data.message).toMatch(/Only a sample/)
      expect((await send({}, { materials: [] })).data.message).toMatch(/List the fabrics/)
      expect((await send({}, { materials: [t.facets.materials[0], { name: "Mystery", source: "own" }] })).data.message).toMatch(/Add every fabric/)
      expect((await send({}, { materials: [t.facets.materials[0], t.facets.materials[0]] })).data.message).toMatch(/listed twice/)
      expect((await send({ after_request_id: t.request.id })).data.message).toMatch(/first stage/)
    })

    it("can be sent by JYT for the producer, with sizes and both quantities", async () => {
      const t = await choice()
      await api.post(`/partners/designs/${t.designId}/sizes`, { size_label: "M" }, t.producer.headers)
      const sent = await caught(
        api.post(
          `/admin/partners/${t.producer.id}/designs/${t.designId}/estimate-requests`,
          {
            maker_ids: [t.maker.id],
            facets: { ...t.facets, sizes: [{ label: "M", pieces: 1 }], full_sizes: [{ label: "M", pieces: 80 }] },
            purpose: "sample",
            full_quantity: 80,
            pick_one_fabric: true,
          },
          admin
        )
      )
      expect(sent.status).toBe(201)
      expect(sent.data.estimate_request).toMatchObject({
        sent_by: "staff",
        purpose: "sample",
        full_quantity: 80,
        facets: { sizes: [{ label: "M", pieces: 1 }], full_sizes: [{ label: "M", pieces: 80 }] },
        fabric_pick: { picked_id: null, options: [{}, {}, {}] },
      })
      // The producer picks; the price is theirs to take.
      const id = sent.data.estimate_request.id
      await t.price(t.maker, id)
      expect((await t.accept(id, sent.data.estimate_request.estimates[0].response_id)).data.message).toMatch(/Pick one/)
      await t.pick(id, t.slub)
      expect((await t.accept(id, sent.data.estimate_request.estimates[0].response_id)).status).toBe(201)
    })
  })
})
