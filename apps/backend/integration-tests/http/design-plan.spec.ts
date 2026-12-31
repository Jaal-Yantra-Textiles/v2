/**
 * GET /partners/designs/:id/plan — one design walked through the real flow,
 * the plan read after EVERY move, then the ways it can go wrong.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/design-plan
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { readFabricStock } from "../../src/lib/fabric-stock"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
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
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  let admin: any
  let n = 0

  /** Fails with the server's own words. */
  const ok = async (p: Promise<any>) => {
    const res = await caught(p)
    if (res.status >= 300) throw new Error(`${res.config?.method} ${res.config?.url}: ${res.status} ${JSON.stringify(res.data)}`)
    return res.data
  }
  const post = (who: Who | null, path: string, body: any = {}) => ok(api.post(path, body, who ? who.headers : admin))
  const until = async <T>(read: () => Promise<T>, good: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (good(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }

  const people = async () => {
    await createAdminUser(getContainer())
    await ensureHouseStoreRegion(getContainer())
    admin = await getAuthHeaders(api)
    const producer = await world.login("Plan Studio")
    const maker = await world.login("Plan Tailor")
    const weaver = await world.login("Plan Weaver")
    await world.rate(maker.id, "stitching")
    await world.makeProducer(producer.id)
    await world.warehouse(producer.id, "Studio store")
    const makerWh = await world.warehouse(maker.id, "Workshop")
    const weaverWh = await world.warehouse(weaver.id, "Loom shed")
    const jytWh = (await post(null, "/admin/stock-locations", { name: `JYT shelf ${++n} ${Date.now()}` })).stock_location.id as string
    await post(null, "/admin/location-ownership", { stock_location_id: jytWh, is_core: true })
    return { producer, maker, weaver, makerWh, weaverWh, jytWh }
  }
  const material = async (title: string) => {
    const id = (await post(null, "/admin/inventory-items", { title, sku: `plan-${++n}-${Date.now()}` })).inventory_item.id as string
    await post(null, `/admin/inventory-items/${id}/rawmaterials`, {
      rawMaterialData: { name: title, composition: "test fibre", unit_of_measure: "Meter", unit_cost: 100, cost_currency: "inr" },
    })
    const { data } = await (getContainer().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
      entity: "inventory_item", fields: ["raw_materials.id"], filters: { id },
    })
    return { id, rm: [data[0].raw_materials].flat()[0].id as string }
  }
  const stock = (item: string, location_id: string, stocked_quantity: number) =>
    (getContainer().resolve(Modules.INVENTORY) as any).createInventoryLevels([{ inventory_item_id: item, location_id, stocked_quantity }])
  const earmark = (item: string, holder: Who, producer: Who, quantity: number, over: any = {}) =>
    post(null, "/admin/material-earmarks", {
      inventory_item_id: item, holder_partner_id: holder.id, held_for_partner_id: producer.id, quantity, ...over,
    })
  const weaving = (m: { id: string; rm: string }, body: any) =>
    caught(api.post(`/admin/inventory-items/${m.id}/rawmaterials/${m.rm}/weaving`, body, admin))

  const design = async (producer: Who, fabrics: Array<[string, number | null]>) => {
    const id = (
      await post(producer, "/partners/designs", { name: "Plan shirt", description: "A shirt", design_type: "Original", priority: "High" })
    ).design.id as string
    if (fabrics.length) {
      await post(producer, `/partners/designs/${id}/inventory`, {
        inventoryItems: fabrics.map(([inventoryId, per]) => ({ inventoryId, ...(per ? { plannedQuantity: per } : {}) })),
      })
    }
    return id
  }
  const read = (who: Who, designId: string, q = "") => caught(api.get(`/partners/designs/${designId}/plan${q}`, who.headers))
  const plan = async (who: Who, designId: string, q = "") => (await ok(api.get(`/partners/designs/${designId}/plan${q}`, who.headers))).plan
  const phase = (p: any, key: string) => p.phases.find((x: any) => x.key === key)
  /** "make:your_turn:pay" for each step. */
  const line = (p: any, key: string) => phase(p, key).steps.map((s: any) => [s.key, s.state, s.action].filter(Boolean).join(":"))

  const ask = (producer: Who, maker: Who, designId: string, body: any) =>
    post(producer, `/partners/designs/${designId}/estimate-requests`, {
      maker_ids: [maker.id], ...body, facets: { technique: "stitching", ...body.facets },
    }).then((d) => d.estimate_request)
  const accept = async (producer: Who, designId: string, request: any) =>
    (await post(producer, `/partners/designs/${designId}/estimate-requests/${request.id}/accept`, {
      response_id: request.estimates[0].response_id, payment_mode: "full",
    })).bill
  const jobOf = async (billId: string) => (await bills().listPurchaseBillJobs({ bill_id: billId }))[0]
  const checked = (jobId: string) =>
    until(async () => (await bills().listPurchaseBillJobs({ id: jobId }))[0], (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming")
  const make = async (maker: Who, runId: string, pieces: number, item: string, metres: number) => {
    await post(maker, `/partners/production-runs/${runId}/finish`)
    await post(maker, `/partners/production-runs/${runId}/complete`, {
      produced_quantity: pieces,
      consumptions: [{ inventory_item_id: item, quantity: metres, quantity_basis: "total", unit_of_measure: "Meter" }],
    })
  }

  it("held fabric → sample → weave the rest → full order, read after every move", async () => {
    const { producer, maker, weaver, makerWh } = await people()
    const silk = await material("Plan silk")
    await stock(silk.id, makerWh, 5)
    await earmark(silk.id, maker, producer, 5)
    expect((await weaving(silk, { days: { min: 20, max: 30 } })).data.weaving).toMatchObject({ days: { min: 20, max: 30 }, ready_quantity: null })
    const d = await design(producer, [[silk.id, 1.75]])

    // ── nothing asked yet: 20 pieces at 1.75 m, 5 m at this maker
    let p = await plan(producer, d, `?quantity=20&maker_id=${maker.id}`)
    expect(p.phases.map((x: any) => x.key)).toEqual(["design", "sample", "full"])
    expect(p.needs).toEqual([])
    expect(line(p, "sample")).toEqual(["fabric_choose:done", "sample_make:your_turn:ask_sample", "sample_courier:later", "sample_check:later"])
    expect(line(p, "full")).toEqual([
      "fabric_order:later", "fabric_weave:later", "fabric_courier:later", "fabric_count_in:later", "make:later", "courier:later", "check:later",
    ])
    expect(phase(p, "sample").fabric).toMatchObject({ per_piece: 1.75, needed: 1.75, held_at_maker: 5, to_weave: 0, pieces_now: 2 })
    // The sample's 1.75 m is not there twice: 3.25 m left, one piece.
    expect(phase(p, "full").fabric).toMatchObject({ needed: 35, held_at_maker: 3.25, to_weave: 31.75, pieces_now: 1, pieces_waiting: 19 })
    expect(phase(p, "full").total_days).toBeNull()
    expect(phase(p, "full").missing).toContain("make")
    expect(p.fabric_options).toEqual([
      expect.objectContaining({ material_id: silk.id, chosen: true, held_at_maker: 5, at_jyt: 0, pieces_now: 2, enough_for_sample: true, enough_for_full: false }),
    ])
    expect(p.partners).toEqual([])

    // ── asked, then priced
    const sample = await ask(producer, maker, d, {
      purpose: "sample", full_quantity: 20,
      facets: { quantity: 1, materials: [{ inventory_item_id: silk.id, name: "Plan silk", metres_per_piece: 1.75, source: "jyt" }] },
    })
    p = await plan(producer, d)
    expect(p.quantity).toBe(20)
    expect(line(p, "sample")[1]).toBe("sample_make:waiting")
    await post(maker, `/partners/inquiries/${sample.id}/submit`, {
      verdict: "can_make", unit_price: 1000, lead_time_days: 4, full_order: { unit_price: 400, lead_time_days: 30 },
    })
    p = await plan(producer, d)
    expect(line(p, "sample")[1]).toBe("sample_make:your_turn:accept_price")
    expect(phase(p, "sample")).toMatchObject({ total_days: { min: 4, max: 4 }, missing: ["sample_courier"] })
    // 20–30 to weave + 30 to make.
    expect(phase(p, "full").total_days).toEqual({ min: 50, max: 60 })
    expect(p.partners).toEqual([{ id: maker.id, name: "Plan Tailor", role: "stitching", state: "price_in", days: { min: 4, max: 4 } }])

    // ── the fabric for it: 3 m is the least JYT sells, not paid yet
    expect((await caught(api.post(`/partners/designs/${d}/jyt-materials`, { inventory_item_id: silk.id, quantity: 1.75 }, producer.headers))).status).toBe(400)
    const cloth = (await post(producer, `/partners/designs/${d}/jyt-materials`, { inventory_item_id: silk.id, quantity: 3 })).material
    p = await plan(producer, d)
    expect(line(p, "sample")[0]).toBe("fabric_choose:your_turn:pay")
    expect(phase(p, "sample").fabric.held_at_maker).toBe(5)
    await world.payBill(cloth.bill_id)
    p = await plan(producer, d)
    expect(line(p, "sample")[0]).toBe("fabric_choose:done")
    // What was taken for the sample goes back to JYT after it: 2 m free for the rest.
    expect(phase(p, "full").fabric).toMatchObject({ held_at_maker: 2, to_weave: 33, pieces_now: 1 })

    // ── accepted, paid, made
    const bill = await accept(producer, d, sample)
    expect(line(await plan(producer, d), "sample")[1]).toBe("sample_make:your_turn:pay")
    await world.payBill(bill.id)
    const job = await jobOf(bill.id)
    p = await plan(producer, d)
    expect(line(p, "sample")[1]).toBe("sample_make:waiting")
    expect(p.partners[0].state).toBe("job_given")
    const runId = job.production_run_id as string
    await post(maker, `/partners/production-runs/${runId}/accept`)
    await post(maker, `/partners/production-runs/${runId}/start`)
    p = await plan(producer, d)
    expect(line(p, "sample")[1]).toBe("sample_make:in_progress")
    expect(phase(p, "sample").steps[1].started_at).toBeTruthy()
    expect(p.partners[0].state).toBe("making")
    await make(maker, runId, 1, silk.id, 1.75)
    await checked(job.id)
    p = await until(() => plan(producer, d), (x) => phase(x, "sample").fabric.used === 1.75)
    expect(line(p, "sample")).toEqual(["fabric_choose:done", "sample_make:done", "sample_courier:your_turn:count_in", "sample_check:later"])
    expect(p.partners[0].state).toBe("made")

    // ── sent, counted in, checked, approved
    const sent = (await post(maker, `/partners/production-runs/${runId}/transfers`, { quantity: 1 })).goods_transfer
    p = await plan(producer, d)
    expect(line(p, "sample").slice(2)).toEqual(["sample_courier:your_turn:count_in", "sample_check:later"])
    expect(phase(p, "sample").steps[2].parcel).toMatchObject({ state: "sent" })
    expect(p.partners[0].state).toBe("sent")
    await post(producer, `/partners/production-runs/${runId}/transfers/${sent.transfer_id}/receive`)
    expect(line(await plan(producer, d), "sample").slice(2)).toEqual(["sample_courier:done", "sample_check:your_turn:check_work"])
    await post(producer, `/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" })
    expect(line(await plan(producer, d), "sample")[3]).toBe("sample_check:your_turn:decide_sample")
    await post(producer, `/partners/designs/${d}/estimate-requests/${sample.id}/sample-decision`, { decision: "approve" })
    p = await plan(producer, d)
    expect(line(p, "sample").every((s: string) => s.endsWith(":done"))).toBe(true)
    expect(phase(p, "sample").total_days).toEqual({ min: 0, max: 0 })

    // ── the full order: 2 m held, 33 m to weave
    const full = await ask(producer, maker, d, {
      facets: { quantity: 20, materials: [{ inventory_item_id: silk.id, name: "Plan silk", metres_per_piece: 1.75, source: "jyt" }] },
    })
    await post(maker, `/partners/inquiries/${full.id}/submit`, { verdict: "can_make", unit_price: 400, lead_time_days: 30 })
    p = await plan(producer, d)
    expect(phase(p, "full").fabric).toMatchObject({ needed: 35, held_at_maker: 2, to_weave: 33 })
    expect(line(p, "full")[4]).toBe("make:your_turn:accept_price")
    const fullBill = await accept(producer, d, full)
    await world.payBill(fullBill.id)
    p = await plan(producer, d)
    expect(line(p, "full").slice(0, 5)).toEqual([
      "fabric_order:waiting", "fabric_weave:later", "fabric_courier:later", "fabric_count_in:later", "make:later",
    ])
    expect(phase(p, "full").total_days).toEqual({ min: 50, max: 60 })

    // ── JYT orders it from the weaver
    const order = (
      await post(null, "/admin/inventory-orders", {
        order_lines: [{ inventory_item_id: silk.id, quantity: 33, price: 100 }],
        quantity: 33, total_price: 3300, status: "Pending",
        expected_delivery_date: new Date().toISOString(), order_date: new Date().toISOString(),
        shipping_address: {}, stock_location_id: makerWh,
      })
    ).inventoryOrder
    await post(null, `/admin/inventory-orders/${order.id}/assign-partner`, { partner_id: weaver.id })
    await post(null, `/admin/designs/${d}/inventory-orders`, { inventory_order_id: order.id })
    p = await plan(producer, d)
    expect(line(p, "full").slice(0, 3)).toEqual(["fabric_order:in_progress", "fabric_weave:later", "fabric_courier:later"])
    // Not placed: who will weave it is not told yet.
    expect(p.partners.map((x: any) => x.role)).toEqual(["stitching"])
    const move = (status: string) => ok(api.put(`/admin/inventory-orders/${order.id}`, { status }, admin))
    await move("Processing")
    p = await plan(producer, d)
    expect(line(p, "full").slice(0, 3)).toEqual(["fabric_order:done", "fabric_weave:in_progress", "fabric_courier:later"])
    expect(p.partners[0]).toEqual({ id: weaver.id, name: "Plan Weaver", role: "fabric", state: "weaving", days: { min: 20, max: 30 } })
    await move("Shipped")
    p = await plan(producer, d)
    expect(line(p, "full").slice(1, 4)).toEqual(["fabric_weave:done", "fabric_courier:in_progress", "fabric_count_in:later"])
    expect(p.partners[0].state).toBe("fabric_sent")
    expect(phase(p, "full").fabric.to_weave).toBe(0)
    expect(phase(p, "full").total_days).toEqual({ min: 30, max: 30 })
    await post(null, `/admin/inventory-orders/${order.id}/receive`, {})
    p = await plan(producer, d)
    // Counted in, but not set aside for this producer yet: JYT's move, and nothing to weave again.
    expect(line(p, "full").slice(2, 5)).toEqual(["fabric_courier:done", "fabric_count_in:in_progress", "make:later"])
    expect(phase(p, "full").fabric.to_weave).toBe(0)
    await earmark(silk.id, maker, producer, 33, { source_inventory_order_id: order.id })
    p = await plan(producer, d)
    expect(line(p, "full").slice(0, 5)).toEqual([
      "fabric_order:done", "fabric_weave:done", "fabric_courier:done", "fabric_count_in:done", "make:waiting",
    ])
    expect(phase(p, "full").fabric).toMatchObject({ held_at_maker: 35, to_weave: 0, pieces_now: 20, pieces_waiting: 0 })
    expect(p.partners[0].state).toBe("fabric_at_maker")

    // ── made, sent, received, checked
    const fullJob = await jobOf(fullBill.id)
    const fullRun = fullJob.production_run_id as string
    await post(maker, `/partners/production-runs/${fullRun}/accept`)
    await post(maker, `/partners/production-runs/${fullRun}/start`)
    expect(line(await plan(producer, d), "full")[4]).toBe("make:in_progress")
    await make(maker, fullRun, 20, silk.id, 35)
    await checked(fullJob.id)
    p = await until(() => plan(producer, d), (x) => phase(x, "full").fabric.used === 35)
    expect(line(p, "full").slice(4)).toEqual(["make:done", "courier:waiting", "check:your_turn:check_work"])
    expect(phase(p, "sample").fabric.used).toBe(1.75)
    const box = (await post(maker, `/partners/production-runs/${fullRun}/transfers`, { quantity: 20 })).goods_transfer
    expect(line(await plan(producer, d), "full")[5]).toBe("courier:your_turn:count_in")
    await post(producer, `/partners/production-runs/${fullRun}/transfers/${box.transfer_id}/receive`)
    expect(line(await plan(producer, d), "full")[5]).toBe("courier:done")
    await post(producer, `/partners/estimate-jobs/${fullJob.id}/quality-check`, { result: "passed" })
    p = await plan(producer, d)
    expect(line(p, "full").every((s: string) => s.endsWith(":done"))).toBe(true)
    expect(phase(p, "full").total_days).toEqual({ min: 0, max: 0 })
    expect(p.partners.map((x: any) => x.state)).toEqual(["fabric_at_maker", "done"])
    // 🔴 No money, address or contact of anybody.
    expect(JSON.stringify(p)).not.toMatch(/unit_cost|"price"|amount|Sample Road|9999999999|@jyt\.test|Workshop|Loom shed/)
  })

  it("where the metres are decides the steps: JYT, the weaver, mixed", async () => {
    const { producer, maker, weaver, makerWh, jytWh } = await people()
    const silk = await material("Case silk")
    await stock(silk.id, jytWh, 12)
    const d = await design(producer, [[silk.id, 1]])
    const q = (quantity: number) => `?quantity=${quantity}&maker_id=${maker.id}`
    const cloth = async (quantity: number) =>
      phase(await plan(producer, d, q(quantity)), "full").steps.map((s: any) => s.key).filter((k: string) => k.startsWith("fabric"))
    // The sample takes 1 m: 11 left.
    expect(await cloth(11)).toEqual(["fabric_courier", "fabric_count_in"])
    expect(await cloth(12)).toEqual(["fabric_order", "fabric_weave", "fabric_courier", "fabric_count_in"])
    // Nobody said how long weaving takes: no total, and it is named.
    expect(phase(await plan(producer, d, q(12)), "full")).toMatchObject({ total_days: null, missing: expect.arrayContaining(["fabric_weave"]) })

    // 5 m ready at its maker, as staff say.
    expect((await weaving(silk, { ready_quantity: 5 })).status).toBe(200)
    expect(await cloth(16)).toEqual(["fabric_order", "fabric_courier", "fabric_count_in"])
    expect(await cloth(17)).toContain("fabric_weave")

    // Some at the stitcher too: only the missing metres count.
    await stock(silk.id, makerWh, 4)
    await earmark(silk.id, maker, producer, 4)
    const mixed = phase(await plan(producer, d, q(20)), "full")
    expect(mixed.fabric).toMatchObject({ needed: 20, held_at_maker: 3, at_jyt: 12, at_weaver: 5, to_weave: 0, pieces_now: 3, pieces_waiting: 17 })

    for (const bad of [{ days: { min: 30, max: 20 } }, { days: { min: 0, max: 5 } }, { days: { min: 1.5, max: 5 } }, { ready_quantity: -1 }]) {
      expect((await weaving(silk, bad)).status).toBe(400)
    }
    // Left out = unchanged; null = not known.
    expect((await weaving(silk, { days: { min: 7, max: 9 } })).data.weaving.ready_quantity).toBe(5)
    expect((await weaving(silk, { days: null })).data.weaving).toMatchObject({ days: null, ready_quantity: 5 })
    expect((await weaving({ id: silk.id, rm: "nope" }, { days: null })).status).toBe(404)
    expect((await caught(api.post(`/admin/inventory-items/${silk.id}/rawmaterials/${silk.rm}/weaving`, {}, weaver.headers))).status).toBe(401)
  })

  it("🔴 fabric held for others, and makers who may not be asked, are never told", async () => {
    const { producer, maker, makerWh } = await people()
    const other = await world.login("Other Studio")
    await world.makeProducer(other.id)
    const stranger = await world.login("Plan Stranger")
    const strangerWh = await world.warehouse(stranger.id, "Stranger shed")
    const silk = await material("Secret silk")
    await stock(silk.id, makerWh, 50)
    await stock(silk.id, strangerWh, 8)
    await earmark(silk.id, maker, other, 50)
    await earmark(silk.id, stranger, producer, 8)
    const d = await design(producer, [[silk.id, 2]])

    // 50 m for another producer: not there at all.
    const p = await plan(producer, d, `?quantity=10&maker_id=${maker.id}`)
    expect(p.fabric_options[0]).toMatchObject({ held_at_maker: 0, at_jyt: 8 })
    // The number, not two characters inside a random id or a time.
    expect(JSON.stringify(p)).not.toMatch(/(?<![\dA-Z]|\d:)50(?![\dA-Z])/)
    // Held for them at a maker they may not ask: the same answer as an unknown one.
    const unknown = await plan(producer, d, "?quantity=10&maker_id=nobody")
    expect(await plan(producer, d, `?quantity=10&maker_id=${stranger.id}`)).toEqual(unknown)
    expect(unknown.fabric_options[0]).toMatchObject({ held_at_maker: 0, at_jyt: 8 })

    // Somebody else's design reads like a missing one.
    const theirs = await read(other, d)
    expect(theirs.status).toBe(404)
    expect(theirs.data.message).toBe((await read(other, "nope")).data.message)
    expect((await caught(api.get(`/partners/designs/${d}/plan`))).status).toBe(401)
  })

  it("odd questions: refused or answered without a guess, and nothing is saved", async () => {
    const { producer, maker, makerWh, jytWh } = await people()
    const silk = await material("Odd silk")
    const cotton = await material("Odd cotton")
    await stock(silk.id, jytWh, 100)
    await stock(cotton.id, jytWh, 100)
    await stock(silk.id, makerWh, 5.25)
    await earmark(silk.id, maker, producer, 5.25)
    const d = await design(producer, [[silk.id, null], [cotton.id, 2]])
    for (const q of ["per_piece=0", "per_piece=-1", "per_piece=abc", "per_piece=1e9", "quantity=0", "quantity=1.5", "quantity=-3", "quantity=x"]) {
      expect([q, (await read(producer, d, `?${q}`)).status]).toEqual([q, 400])
    }
    // Two fabrics are a choice, never a sum.
    const open = await plan(producer, d, "?quantity=10")
    expect(open.needs).toEqual(["choose_fabric"])
    expect(line(open, "sample")[0]).toBe("fabric_choose:your_turn:choose_fabric")
    expect(open.phases.every((x: any) => x.fabric === null)).toBe(true)
    expect((await plan(producer, d, "?material_id=not-on-this-design")).needs).toEqual(["choose_fabric"])

    const bare = await plan(producer, d, `?quantity=10&material_id=${silk.id}&maker_id=${maker.id}`)
    expect(phase(bare, "full")).toMatchObject({ total_days: null, fabric: { per_piece: null, needed: null, pieces_now: null } })
    expect(phase(bare, "full").missing).toContain("metres_per_piece")
    expect(bare.fabric_options.find((o: any) => o.material_id === silk.id)).toMatchObject({ pieces_now: null, enough_for_sample: null })

    // Exactly enough, and a hair too little.
    const what = async (per: number) =>
      (await plan(producer, d, `?quantity=2&material_id=${silk.id}&maker_id=${maker.id}&per_piece=${per}`)).fabric_options.find((o: any) => o.chosen)
    expect(await what(1.75)).toMatchObject({ per_piece: 1.75, pieces_now: 3, enough_for_full: true })
    expect(await what(1.7501)).toMatchObject({ pieces_now: 2, enough_for_full: false })
    // Asking saved nothing.
    expect(await plan(producer, d, `?quantity=10&material_id=${silk.id}&maker_id=${maker.id}`)).toEqual(bare)
  })

  it("the fabric is taken by another design midway; the last metres go to one of two", async () => {
    const { producer, maker, makerWh } = await people()
    const silk = await material("Last silk")
    await stock(silk.id, makerWh, 6)
    await earmark(silk.id, maker, producer, 6)
    const a = await design(producer, [[silk.id, 2]])
    const b = await design(producer, [[silk.id, 2]])
    const q = `?quantity=2&maker_id=${maker.id}`
    expect((await plan(producer, a, q)).fabric_options[0]).toMatchObject({ pieces_now: 3, enough_for_full: true })
    // Two at once for more than there is: one of them gets it.
    const race = await Promise.all(
      [a, b].map((d) => caught(api.post(`/partners/designs/${d}/jyt-materials`, { inventory_item_id: silk.id, quantity: 4 }, producer.headers)))
    )
    expect(race.filter((r) => r.status === 201)).toHaveLength(1)
    const [won, lost] = race[0].status === 201 ? [a, b] : [b, a]
    expect((await plan(producer, won, q)).fabric_options[0].held_at_maker).toBe(6)
    const left = await plan(producer, lost, q)
    expect(left.fabric_options[0]).toMatchObject({ held_at_maker: 2, pieces_now: 1, enough_for_sample: true, enough_for_full: false })
    expect(phase(left, "full").fabric.to_weave).toBe(4)

    // The one stock figure, as other code reads it.
    const figure = (
      await readFabricStock(getContainer(), {
        producer_partner_id: producer.id, design_id: won, maker_partner_id: maker.id,
        items: [{ inventory_item_id: silk.id, raw_material_ids: [silk.rm] }],
      })
    ).get(silk.id)
    expect(figure).toMatchObject({ free: { at_maker: 2 }, taken: { at_maker: 4 }, weave_days: null, fabric_maker: null })
  })

  it("from JYT's shelf: on the road, then counted in short", async () => {
    const { producer, maker, jytWh } = await people()
    await ok(api.put(`/admin/partners/${producer.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, admin))
    const silk = await material("Road silk")
    await stock(silk.id, jytWh, 10)
    const d = await design(producer, [[silk.id, 2]])
    const request = await ask(producer, maker, d, { facets: { quantity: 5 } })
    await post(maker, `/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 400, lead_time_days: 10 })
    const cloth = (await post(producer, `/partners/designs/${d}/jyt-materials`, { inventory_item_id: silk.id, quantity: 10, maker_partner_id: maker.id })).material
    let p = await plan(producer, d)
    expect(p.phases.map((x: any) => x.key)).toEqual(["design", "full"])
    expect(line(p, "full").slice(0, 4)).toEqual(["fabric_choose:done", "fabric_courier:waiting", "fabric_count_in:later", "make:your_turn:accept_price"])
    expect(phase(p, "full").fabric).toMatchObject({ held_at_maker: 0, at_jyt: 10, to_weave: 0, pieces_now: 0, pieces_waiting: 5 })

    // No courier has it: neither page may say it was sent.
    const incoming = async () => (await api.get("/partners/incoming-materials", maker.headers)).data.incoming_materials[0]
    expect((await incoming()).parcel).toMatchObject({ state: "not_sent", sent_at: null, can_count_in: true })
    const goods = getContainer().resolve(FULLFILLED_ORDERS_MODULE) as any
    const box = await goods.createInventoryShipments({ carrier: "delhivery", awb: "PLAN-ROAD-1", tracking_number: "PLAN-ROAD-1", status: "in_transit" })
    await goods.updateGoodsTransfers({ id: (await incoming()).transfer_id, shipment_id: box.id })
    expect((await incoming()).parcel).toMatchObject({ state: "on_the_way", carrier_name: "Delhivery", tracking_number: "PLAN-ROAD-1" })
    expect(line(await plan(producer, d), "full")[1]).toBe("fabric_courier:in_progress")

    await post(maker, `/partners/incoming-materials/${cloth.id}/receive`, { counted: 9, photos: ["https://example.com/count.jpg"], notes: "short" })
    p = await plan(producer, d)
    // 9 m make four of the five; the metre that was not in the box still reads as on JYT's shelf.
    expect(phase(p, "full").fabric).toMatchObject({ held_at_maker: 9, at_jyt: 1, to_weave: 0, pieces_now: 4, pieces_waiting: 1 })
    expect(line(p, "full").slice(0, 3)).toEqual(["fabric_choose:done", "fabric_courier:done", "fabric_count_in:done"])
  })

  it("withdrawn, changed or lost: the plan follows what is true now", async () => {
    const { producer, maker, makerWh } = await people()
    const silk = await material("Turn silk")
    const cotton = await material("Turn cotton")
    await stock(silk.id, makerWh, 30)
    await stock(cotton.id, makerWh, 3)
    await earmark(silk.id, maker, producer, 30)
    await earmark(cotton.id, maker, producer, 3)
    const d = await design(producer, [[silk.id, 2], [cotton.id, 1]])
    const request = await ask(producer, maker, d, {
      facets: { quantity: 6, materials: [{ inventory_item_id: silk.id, name: "Turn silk", metres_per_piece: 2, source: "jyt" }] },
    })
    await post(maker, `/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800, lead_time_days: 5 })
    let p = await plan(producer, d)
    expect(p.fabric_options.find((o: any) => o.chosen).material_id).toBe(silk.id)
    expect(phase(p, "full").fabric).toMatchObject({ needed: 12, to_weave: 0 })
    // More pieces, or the other fabric: another answer, the same design.
    expect(phase(await plan(producer, d, "?quantity=20"), "full").fabric).toMatchObject({ needed: 40, to_weave: 10, pieces_now: 15 })
    expect(phase(await plan(producer, d, `?material_id=${cotton.id}`), "full").fabric).toMatchObject({ needed: 6, held_at_maker: 3, to_weave: 3 })

    const bill = await accept(producer, d, request)
    // Agreed for 6: a question about 20 does not change the job.
    expect((await plan(producer, d, "?quantity=20")).quantity).toBe(6)
    expect(line(await plan(producer, d), "full")[1]).toBe("make:your_turn:pay")
    await post(producer, `/partners/designs/${d}/estimate-requests/${request.id}/withdraw`)
    expect(line(await plan(producer, d), "full")[1]).toBe("make:your_turn:accept_price")

    const again = await accept(producer, d, request)
    expect(again.id).toBeTruthy()
    await world.payBill(again.id)
    const job = await jobOf(again.id)
    await world.finishJob(maker, job.production_run_id, 6)
    const sent = (await post(maker, `/partners/production-runs/${job.production_run_id}/transfers`, { quantity: 6 })).goods_transfer
    await post(producer, `/partners/production-runs/${job.production_run_id}/transfers/${sent.transfer_id}/receive`, { received_quantity: 0 })
    expect(line(await plan(producer, d), "full")[2]).toBe("courier:problem")
    const [loss] = await (getContainer().resolve(FULLFILLED_ORDERS_MODULE) as any).listTransitLosses({ production_run_id: job.production_run_id })
    await post(producer, `/partners/transit-losses/${loss.id}/choose`, { choice: "credit" })
    expect(line(await plan(producer, d), "full")[2]).toBe("courier:done")
    expect(bill.id).toBeTruthy()
  })

  it("two makers one after the other", async () => {
    const { producer, maker, makerWh } = await people()
    const finisher = await world.login("Plan Finisher")
    await world.rate(finisher.id, "hand_embroidery")
    await world.warehouse(finisher.id, "Finishing room")
    const silk = await material("Stage silk")
    await stock(silk.id, makerWh, 20)
    await earmark(silk.id, maker, producer, 20)
    const d = await design(producer, [[silk.id, 2]])
    const first = await ask(producer, maker, d, { facets: { quantity: 5 } })
    const second = await ask(producer, finisher, d, { facets: { technique: "hand_embroidery", quantity: 5 }, after_request_id: first.id })
    await post(maker, `/partners/inquiries/${first.id}/submit`, { verdict: "can_make", unit_price: 400, lead_time_days: 10 })
    await post(finisher, `/partners/inquiries/${second.id}/submit`, { verdict: "can_make", unit_price: 200, lead_time_days: 3 })
    const p = await plan(producer, d)
    expect(phase(p, "full").steps.map((s: any) => s.key)).toEqual(["fabric_choose", "stage_make", "stage_courier", "make", "courier", "check"])
    expect(phase(p, "full").total_days).toEqual({ min: 13, max: 13 })
    expect(phase(p, "full").fabric.held_at_maker).toBe(20)
    expect(p.partners.map((x: any) => [x.name, x.role, x.state])).toEqual([
      ["Plan Tailor", "stitching", "price_in"],
      ["Plan Finisher", "other", "price_in"],
    ])
  })
})
