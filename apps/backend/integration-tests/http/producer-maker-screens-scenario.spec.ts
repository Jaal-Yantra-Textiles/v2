/**
 * What the portal's producer and maker screens read and send, walked from both
 * sides (founder 2026-12-29).
 *
 *  - The producer follows the maker's steps and photos, and nothing else the
 *    maker wrote: no notes, no costs, no other maker's price.
 *  - The maker turns a job down with a reason; the producer can choose again.
 *  - Material counted in short is recorded as counted, once.
 *  - A finished job can be asked again: same steps offered, a fresh price.
 *  - A stock order shows its cost before anything is bought, and buys nothing.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/producer-maker-screens-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)
// Only addresses in our own storage may be attached; the test storage is this prefix.
process.env.PARTNER_MEDIA_URL_BASES = "https://cdn.test/partners/"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `pmui-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: `pmui-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
  }

  const rate = (partnerId: string, technique: string) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique,
        unit: "piece",
        price_low: 1000,
        price_high: 1500,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

  const warehouse = async (partnerId: string, name: string) => {
    const loc = await (getContainer().resolve(Modules.STOCK_LOCATION) as any).createStockLocations({ name: `${name} ${partnerId.slice(-6)}` })
    const l: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    await l.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } }])
    return loc.id as string
  }

  const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
  const payBill = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    expect(rows).toHaveLength(1)
    const out = await processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` },
      { verifyTransaction: payuPaid as any }
    )
    expect(out.completed).toBe(true)
  }

  /** JYT's templates, shaped like PROD's rows: "Stitching" in two categories, no workflow_type on them. */
  const seedJytTemplates = async () => {
    const svc: any = getContainer().resolve(TASKS_MODULE)
    const [pre, prod] = await svc.createTaskCategories([{ name: "Pre Production" }, { name: "Production" }])
    const mk = (name: string, category_id: string) =>
      svc.createTaskTemplates({ name, description: name, category_id, metadata: { type: "default" } })
    return {
      pc: (await mk("Pattern Cutting", prod.id)).id as string,
      st_pre: (await mk("Stitching", pre.id)).id as string,
      st: (await mk("Stitching", prod.id)).id as string,
      qc: (await mk("Quality Check", prod.id)).id as string,
      fin: (await mk("Finishing", prod.id)).id as string,
      emb_pre: (await mk("Embroidery and Painting", pre.id)).id as string,
      emb: (await mk("Embroidery", prod.id)).id as string,
      jyt_qc: (
        await svc.createTaskTemplates({ name: "JYT Quality Check", description: "checked by JYT staff", category_id: prod.id, done_by: "jyt" })
      ).id as string,
    }
  }

  /** Producer + maker + design + estimate request → the maker prices it. */
  const upToEstimate = async (technique = "stitching") => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    const producer = await login("producer")
    await makeProducer(producer.id)
    const maker = await login("maker")
    await rate(maker.id, technique)
    await warehouse(producer.id, "Producer")
    await warehouse(maker.id, "Maker")
    const designId = (
      await api.post("/partners/designs", { name: "Indigo wrap top", description: "silk", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    const req = (
      await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [maker.id], facets: { technique, quantity: 4 } }, producer.headers)
    ).data.estimate_request
    await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 900 }, maker.headers)
    const view = (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data
    const request = (view.estimate_requests ?? []).find((r: any) => r.id === req.id) ?? req
    return { producer, maker, designId, request }
  }

  const accept = (w: any, extra: Record<string, unknown> = {}) =>
    fail(
      api.post(
        `/partners/designs/${w.designId}/estimate-requests/${w.request.id}/accept`,
        { response_id: w.request.estimates[0].response_id, payment_mode: "full", ...extra },
        w.producer.headers
      )
    )

  const makerRunOf = async (billId: string) => {
    const [job] = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs({ bill_id: billId })
    return job
  }

  /** Accepted and paid: the maker has the job. */
  const upToJob = async () => {
    const t = await seedJytTemplates()
    const w = await upToEstimate()
    const a = await accept(w, { task_template_ids: [t.pc, t.st] })
    expect(a.status).toBe(201)
    await payBill(a.data.bill.id)
    const job = await makerRunOf(a.data.bill.id)
    const makerRun = await (getContainer().resolve("production_runs") as any).retrieveProductionRun(job.production_run_id)
    return { ...w, templates: t, job, billId: a.data.bill.id as string, makerRunId: makerRun.id as string, producerRunId: makerRun.parent_run_id as string }
  }
  const jobSeenBy = async (who: any, runId: string) =>
    (await api.get(`/partners/production-runs/${runId}`, who.headers)).data.estimate_job

  it("the producer follows the maker's steps and photos, and reads nothing else the maker wrote", async () => {
    const w = await upToJob()
    const outsider = await login("outsider")
    const before = await jobSeenBy(w.producer, w.producerRunId)
    expect(before.steps.map((s: any) => [s.title, s.done, s.done_by])).toEqual([
      ["Pattern Cutting", false, "maker"],
      ["Stitching", false, "maker"],
      ["JYT Quality Check", false, "jyt"],
    ])
    expect(before.photos).toEqual([])

    for (const step of ["accept", "start"]) await api.post(`/partners/production-runs/${w.makerRunId}/${step}`, {}, w.maker.headers)

    // The maker ticks a step, with a private note and a cost of their own on it.
    const tasks: any = getContainer().resolve(TASKS_MODULE)
    await tasks.updateTasks({
      id: before.steps[0].id,
      status: "completed",
      metadata: { ...(await tasks.retrieveTask(before.steps[0].id)).metadata, my_note: "PRIVATE-NOTE", my_cost: 4321 },
    })

    // Photos: the maker's two, one of them sent twice, then the producer's own.
    const attach = (who: any, urls: string[]) =>
      fail(api.post(`/partners/production-runs/${w.makerRunId}/media/attach`, { media_files: urls.map((url) => ({ url })) }, who.headers))
    const url = (n: string) => `https://cdn.test/partners/${n}.jpg`
    expect((await attach(w.maker, [url("cut-1"), url("cut-2")])).status).toBe(200)
    expect((await attach(w.maker, [url("cut-1")])).status).toBe(200)
    expect((await attach(w.producer, [url("visit")])).status).toBe(200)
    expect((await attach(outsider, [url("stranger")])).status).toBe(404)

    const after = await jobSeenBy(w.producer, w.producerRunId)
    expect(after.steps.map((s: any) => s.done)).toEqual([true, false, false])
    expect(after.photos.map((p: any) => [p.url, p.by])).toEqual([
      [url("visit"), "producer"],
      [url("cut-1"), "maker"],
      [url("cut-2"), "maker"],
    ])
    for (const s of after.steps) expect(Object.keys(s).sort()).toEqual(["done", "done_by", "id", "title"])
    for (const p of after.photos) expect(Object.keys(p).sort()).toEqual(["added_at", "by", "url"])
    const seen = JSON.stringify(after)
    expect(seen).not.toContain("PRIVATE-NOTE")
    expect(seen).not.toContain("4321")

    // The maker gets no producer's view: not on their own run, and not on the
    // producer's, which they may open as the one doing the work (2026-09-13).
    expect(await jobSeenBy(w.maker, w.makerRunId)).toBeFalsy()
    const parentForMaker = (await api.get(`/partners/production-runs/${w.producerRunId}`, w.maker.headers)).data
    expect(parentForMaker.estimate_job).toBeNull()
    expect(JSON.stringify(parentForMaker)).not.toMatch(/pay_url|refund_due|"bill"/)
    expect((await fail(api.get(`/partners/production-runs/${w.producerRunId}`, outsider.headers))).status).toBe(404)
  })

  it("a photo the design already had is not shown as a photo of the work", async () => {
    const w = await upToJob()
    const reference = "https://cdn.test/partners/reference.jpg"
    await api.put(`/partners/designs/${w.designId}`, { media_files: [{ url: reference, isThumbnail: false }] }, w.producer.headers)
    await api.post(`/partners/production-runs/${w.makerRunId}/media/attach`, { media_files: [{ url: reference }] }, w.maker.headers)
    expect((await jobSeenBy(w.producer, w.producerRunId)).photos).toEqual([])
  })

  it("the maker turns the job down with a reason; the producer is told and can ask again; the maker is out", async () => {
    const w = await upToJob()
    const outsider = await login("outsider")
    const decline = (who: any, body: Record<string, unknown>) =>
      fail(api.post(`/partners/production-runs/${w.makerRunId}/decline`, body, who.headers))
    expect((await decline(w.maker, { reason: "just because" })).status).toBe(400)
    expect((await decline(outsider, { reason: "capacity" })).status).toBe(404)
    expect((await decline(w.producer, { reason: "capacity" })).status).toBe(404)

    // Two taps at once.
    const both = await Promise.all([decline(w.maker, { reason: "capacity", notes: "Two looms down" }), decline(w.maker, { reason: "capacity" })])
    expect(both.some((r) => r.status === 200)).toBe(true)
    expect(both.every((r) => r.status < 500)).toBe(true)

    const n: any = getContainer().resolve(Modules.NOTIFICATION)
    let told: any[] = []
    for (let i = 0; i < 20 && !told.length; i++) {
      await new Promise((r) => setTimeout(r, 500))
      told = ((await n.listNotifications({ receiver_id: w.producer.id, channel: "feed" }, { take: 50 })) as any[]).filter((x) =>
        /declined the job/i.test(x.data?.title ?? "")
      )
    }
    expect(told).toHaveLength(1)
    const [request] = (await api.get(`/partners/designs/${w.designId}/estimate-requests`, w.producer.headers)).data.estimate_requests
    expect(request.estimates[0].job).toBeFalsy()

    // Turned down is final: the job cannot be picked up again.
    expect((await fail(api.post(`/partners/production-runs/${w.makerRunId}/accept`, {}, w.maker.headers))).status).toBeGreaterThanOrEqual(400)
  })

  it("a job already taken on cannot be turned down", async () => {
    const w = await upToJob()
    await api.post(`/partners/production-runs/${w.makerRunId}/accept`, {}, w.maker.headers)
    await api.post(`/partners/production-runs/${w.makerRunId}/start`, {}, w.maker.headers)
    const late = await fail(api.post(`/partners/production-runs/${w.makerRunId}/decline`, { reason: "capacity" }, w.maker.headers))
    expect(late.status).toBe(400)
    expect((await (getContainer().resolve("production_runs") as any).retrieveProductionRun(w.makerRunId)).partner_id).toBe(w.maker.id)
  })

  it("material counted in short: only what arrived is added, the note is kept, and it can be counted once", async () => {
    const w = await upToJob()
    const container = getContainer()
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const shelfOf = async (partnerId: string) =>
      (await query.graph({ entity: "partners", fields: ["stock_locations.id"], filters: { id: partnerId } })).data[0].stock_locations[0].id as string
    const [home, workshop] = [await shelfOf(w.producer.id), await shelfOf(w.maker.id)]
    const item = (await api.post("/admin/inventory-items", { title: "Matka silk", sku: `matka-${w.makerRunId.slice(-8)}` }, admin)).data
      .inventory_item.id as string
    await api.post(`/admin/inventory-items/${item}/location-levels`, { location_id: home, stocked_quantity: 10 }, admin)
    await api.post(`/admin/designs/${w.designId}/inventory`, { inventoryIds: [item] }, admin)
    const lent = await api.post(
      `/partners/designs/${w.designId}/material-handoffs`,
      { run_id: w.makerRunId, inventory_item_id: item, quantity: 4 },
      w.producer.headers
    )
    const count = (who: any, body: Record<string, unknown> = {}) =>
      fail(
        api.post(
          `/partners/production-runs/${w.makerRunId}/stage/receive-material`,
          { transfer_id: lent.data.material_handoff.id, received_quantity: 2.5, notes: "1.5 m arrived torn", ...body },
          who.headers
        )
      )
    expect((await count(await login("outsider"))).status).toBe(404)
    expect((await count(w.maker, { received_quantity: -1 })).status).toBe(400)
    const pay = Number((await (container.resolve("production_runs") as any).retrieveProductionRun(w.makerRunId)).partner_cost_estimate)

    expect((await count(w.maker)).status).toBe(200)
    expect((await count(w.maker)).status).toBeGreaterThanOrEqual(400)

    const inventory: any = container.resolve(Modules.INVENTORY)
    const level = async (loc: string) =>
      Number((await inventory.listInventoryLevels({ inventory_item_id: item, location_id: loc }))[0]?.stocked_quantity ?? 0)
    expect(await level(workshop)).toBe(2.5)
    // Both sides read the same count and the same words.
    for (const who of [w.maker, w.producer]) {
      const [t] = (await api.get(`/partners/production-runs/${w.makerRunId}/stage`, who.headers)).data.stage.materials_incoming
      expect(t).toMatchObject({ status: "delivered", quantity: 4, received_quantity: 2.5 })
      expect(t.notes).toContain("1.5 m arrived torn")
    }
    // The pay is not touched by it.
    expect(Number((await (container.resolve("production_runs") as any).retrieveProductionRun(w.makerRunId)).partner_cost_estimate)).toBe(pay)
  })

  it("asking again: the job's steps come back to start from, and the maker prices it afresh", async () => {
    const w = await upToJob()
    const list = async () => (await api.get(`/partners/designs/${w.designId}/estimate-requests`, w.producer.headers)).data.estimate_requests as any[]
    const [first] = await list()
    expect(first.estimates[0].bill.task_template_ids).toEqual([w.templates.pc, w.templates.st])

    const again = await api.post(
      `/partners/designs/${w.designId}/estimate-request-batch`,
      { stages: [{ maker_ids: [w.maker.id], facets: { technique: "stitching", quantity: 4 }, note: null, reference_media_ids: [], after_request_id: null }] },
      w.producer.headers
    )
    expect(again.status).toBe(201)
    const second = (await list()).find((r) => r.id !== first.id)
    // Nothing carried over: no price agreed, no bill, no job.
    expect(second.status).not.toBe("accepted")
    expect(second.estimates[0].bill).toBeFalsy()
    expect(second.estimates[0].state).not.toBe("accepted")
    // The first job is untouched.
    expect((await list()).find((r) => r.id === first.id).estimates[0].bill.job_id).toBe(first.estimates[0].bill.job_id)
  })

  it("a stock order shows what it costs first; asking buys nothing, and only for the seller's own agreement", async () => {
    const container = getContainer()
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const [seller, maker, outsider] = [await login("seller"), await login("maker"), await login("outsider")]
    const workshop = await (container.resolve(Modules.STOCK_LOCATION) as any).createStockLocations({
      name: "Workshop",
      address: { address_1: "5 Loom Lane", city: "Jaipur", province: "RJ", postal_code: "302001", country_code: "in", phone: "9000000009" },
    })
    const agreement = async (extra: Record<string, unknown>) =>
      (
        await api.post(
          `/admin/partners/${seller.id}/link-maker-items`,
          { maker_partner_id: maker.id, title: "Kantha throw", unit_price: 700, weight_grams: 1800, from_location_id: workshop.id, ...extra },
          admin
        )
      ).data.agreement.id as string
    const item = await agreement({})
    const quote = (who: any, q: string) => fail(api.get(`/partners/maker-stock-orders/quote?${q}`, who.headers))

    const q = await quote(seller, `item_id=${item}&quantity=3`)
    expect(q.status).toBe(200)
    expect(q.data.quote).toMatchObject({ currency_code: "inr", quantity: 3, unit_price: 700, maker_pay: 2100, maker_paid_by: "partner", courier_included: false, covered: false })
    expect(q.data.quote.needs).toBe(q.data.quote.courier_estimate)

    // The order itself is priced the same.
    const to = { name: "Studio", phone: "+919000000002", address_1: "9 Mall Road", city: "Shimla", state: "HP", pincode: "171001" }
    const placed = await api.post("/partners/maker-stock-orders", { item_id: item, quantity: 3, to, reference: "again-1" }, seller.headers)
    expect(placed.data.stock_order.maker_pay).toBe(q.data.quote.maker_pay)
    expect(placed.data.stock_order.needs).toBe(q.data.quote.needs)

    // Asking wrote nothing; the list names the maker.
    const seen = (await api.get("/partners/maker-stock-orders", seller.headers)).data
    expect(seen.stock_orders).toHaveLength(1)
    expect(seen.items[0]).toMatchObject({ id: item, maker_name: expect.stringContaining("maker") })
    expect(seen.stock_orders[0].maker_name).toBe(seen.items[0].maker_name)

    // Not someone else's agreement, not a nonsense count, not signed out.
    expect((await quote(outsider, `item_id=${item}&quantity=1`)).status).toBeGreaterThanOrEqual(400)
    expect((await api.get("/partners/maker-stock-orders", outsider.headers)).data).toMatchObject({ items: [], stock_orders: [] })
    for (const bad of ["quantity=0", "quantity=-2", "quantity=1.5", "quantity=abc", ""]) {
      expect((await quote(seller, `item_id=${item}&${bad}`)).status).toBe(400)
    }
    expect((await fail(api.get(`/partners/maker-stock-orders/quote?item_id=${item}&quantity=1`))).status).toBe(401)
  })
})
