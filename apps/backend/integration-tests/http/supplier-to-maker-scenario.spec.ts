/**
 * #3062 slice 3 — a supplier purchase delivered STRAIGHT to a maker.
 *
 * sila (a producer) buys 4.8 m of silk at ₹1,000/m from Woven (a supplier
 * partner), and has it delivered to maker B, who is working sila's paid
 * stitching job on the design. Real routes only, except the PayU webhook
 * (stubbed: PayU's record carries the udf1 the bill was paid against).
 *
 * Proves:
 *  - the destination is maker B's warehouse, looked up by the server;
 *  - refused: a maker with no job of the producer's, a design that is not the
 *    producer's, a finished job;
 *  - a double tap on create makes ONE order;
 *  - unpaid, the maker does not see it; paid, the order goes to Woven and
 *    maker B is told once;
 *  - Woven sees maker B's name and city, not sila's;
 *  - Woven sends 4.8 → Woven's stock −4.8; sila is told once;
 *  - only maker B can count it in; a double tap counts once; 4.5 counted →
 *    maker B +4.5, all of it set aside for the job; sila's warehouse untouched;
 *    sila told once;
 *  - the existing quality rule decides what Woven may bill;
 *  - maker B's job uses 4 m of it: 0.5 m left at maker B, no longer held;
 *  - a second delivery counted in AFTER the job ended is not held, and sila
 *    is told the fabric is at the maker with no job to use it.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/supplier-to-maker-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `s2m-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `${tag} ${unique}`, handle: `s2m-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    return { id, name: res.data.partner.name as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    for (const s of await plans.listPartnerSubscriptions({ partner_id: partnerId, status: "active" })) {
      await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
    }
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
  }

  const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
  const payBill = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    expect(rows).toHaveLength(1)
    const body = { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` }
    const out = await processPayuLinkWebhook(getContainer(), body, { verifyTransaction: payuPaid as any })
    expect(out.completed).toBe(true)
    return body
  }

  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, tries = 40): Promise<T> => {
    let v = await read()
    for (let i = 0; i < tries && !ok(v); i++) {
      await new Promise((r) => setTimeout(r, 250))
      v = await read()
    }
    return v
  }

  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  it("silk bought from Woven goes straight to maker B, is counted in, held for the job, used, and billed by the quality rule", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
    for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
      await fail(
        api.post(
          "/admin/task-templates",
          {
            name,
            description: `${name} template`,
            priority: "medium",
            estimated_duration: 30,
            eventable: true,
            notifiable: true,
            metadata: { workflow_type: "partner_assignment" },
          },
          admin
        )
      )
    }

    const sila = await login("Sila")
    await makeProducer(sila.id)
    const woven = await login("Woven")
    const makerB = await login("MakerB")
    const outsider = await login("Outsider")
    await createCapabilityRateWorkflow(container).run({
      input: {
        partner_id: makerB.id,
        technique: "stitching",
        unit: "piece",
        price_low: 800,
        price_high: 1000,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const warehouse = async (partnerId: string, name: string, city: string) => {
      const id = (
        await adminPost("/admin/stock-locations", {
          name: `${name} ${partnerId.slice(-6)}`,
          address: { address_1: `1 ${name} Road`, city, country_code: "in" },
        })
      ).stock_location.id as string
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
      return id
    }
    const silaHome = await warehouse(sila.id, "Sila", "Dharamshala")
    const wovenHome = await warehouse(woven.id, "Woven", "Varanasi")
    const bHome = await warehouse(makerB.id, "MakerB", "Jaipur")
    await warehouse(outsider.id, "Outsider", "Delhi")
    // Who owns which warehouse, as the consumption apply reads it: one JYT
    // warehouse of our own; the partners' are theirs.
    const jytHome = (await adminPost("/admin/stock-locations", { name: `JYT ${Date.now().toString(36)}` })).stock_location.id as string
    await adminPost("/admin/location-ownership", { stock_location_id: jytHome, is_core: true })
    for (const loc of [silaHome, wovenHome, bHome]) {
      await adminPost("/admin/location-ownership", { stock_location_id: loc, is_core: false })
    }

    const silk = (await adminPost("/admin/inventory-items", { title: "Matka silk", sku: `matka-${Date.now().toString(36)}` }))
      .inventory_item.id as string
    const inventory: any = container.resolve(Modules.INVENTORY)
    await inventory.createInventoryLevels([{ inventory_item_id: silk, location_id: wovenHome, stocked_quantity: 100 }])
    const level = async (loc: string) => {
      const [l] = await inventory.listInventoryLevels({ inventory_item_id: silk, location_id: loc })
      return { stocked: Number(l?.stocked_quantity ?? 0), reserved: Number(l?.reserved_quantity ?? 0) }
    }

    // ── sila's design and maker B's paid stitching job ───────────────────
    const design = async (who: any, name: string) =>
      (await api.post("/partners/designs", { name, description: "silk top", design_type: "Original", priority: "High" }, who.headers)).data
        .design.id as string
    const designId = await design(sila, "Matka silk top")
    const otherDesign = await design(outsider, "Not sila's")

    const req = (
      await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [makerB.id], facets: { technique: "stitching", quantity: 4 } }, sila.headers)
    ).data.estimate_request
    await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 900 }, makerB.headers)
    const accepted = await api.post(
      `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
      { response_id: req.estimates[0].response_id, payment_mode: "full" },
      sila.headers
    )
    await payBill(accepted.data.bill.id)
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const [job] = await bills.listPurchaseBillJobs({ bill_id: accepted.data.bill.id })
    const runId = job.production_run_id as string
    expect(await runs.retrieveProductionRun(runId)).toMatchObject({ partner_id: makerB.id, status: "sent_to_partner" })

    // ── refusals ─────────────────────────────────────────────────────────
    const line = (qty: number) => [{ inventory_item_id: silk, quantity: qty, price: 1000 }]
    const buy = (deliver_to: any, qty = 4.8, who = sila) =>
      fail(api.post("/partners/purchases", { supplier_partner_id: woven.id, order_lines: line(qty), deliver_to }, who.headers))

    const notOnJob = await buy({ maker_partner_id: outsider.id, design_id: designId })
    expect(notOnJob.status).toBe(404)
    expect(notOnJob.data.message).toMatch(/no open job of yours on this design/)
    const notMine = await buy({ maker_partner_id: makerB.id, design_id: otherDesign })
    // The shared design-owner check answers NOT_ALLOWED (400) in plain words.
    expect(notMine.status).toBe(400)
    expect(notMine.data.message).toMatch(/only modify designs you created/)
    const notARun = await buy({ maker_partner_id: makerB.id, design_id: designId, run_id: "prod_run_not_real" })
    expect(notARun.status).toBe(404)

    // ── a double tap makes one order ─────────────────────────────────────
    const [first, second] = await Promise.all([
      buy({ maker_partner_id: makerB.id, design_id: designId }),
      buy({ maker_partner_id: makerB.id, design_id: designId }),
    ])
    expect([first.status, second.status].sort()).toEqual([200, 201])
    expect(first.data.purchase.id).toBe(second.data.purchase.id)
    const orderId = first.data.purchase.id as string
    expect(first.data.purchase).toMatchObject({
      status: "Pending",
      total_price: 4800,
      deliver_to: { maker_partner_id: makerB.id, maker_name: makerB.name, production_run_id: runId },
    })
    const forRun = await bills.listInventoryOrders({ for_production_run_id: runId })
    expect(forRun).toHaveLength(1)
    expect(forRun[0]).toMatchObject({ buyer_partner_id: sila.id, supplier_partner_id: woven.id, deliver_to_partner_id: makerB.id })

    const incoming = async (who: any) => (await api.get("/partners/incoming-deliveries", who.headers)).data
    const listedFor = async (who: any) => JSON.stringify(await incoming(who)).includes(orderId)
    // Unpaid: not on maker B's screen yet, and never on sila's.
    expect(await listedFor(makerB)).toBe(false)
    expect(await listedFor(sila)).toBe(false)

    // ── sila pays; the order goes to Woven; maker B is told once ─────────
    const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, sila.headers)).data.bill
    const paidBody = await payBill(bill.id)
    // A repeat PayU webhook sends nothing twice.
    await processPayuLinkWebhook(container, paidBody, { verifyTransaction: payuPaid as any })

    const notes: any = container.resolve(Modules.NOTIFICATION)
    const feedFor = async (partnerId: string, trigger: string) =>
      (await notes.listNotifications({ channel: "feed", receiver_id: partnerId }, { take: 200 })).filter(
        (n: any) => n.trigger_type === trigger && n.resource_id === orderId
      )
    const coming = await feedFor(makerB.id, "supplier_to_maker_coming")
    expect(coming).toHaveLength(1)
    expect(coming[0].data.description).toMatch(new RegExp(`Fabric is coming to you from ${woven.name} for "Matka silk top"`))
    expect(coming[0].data.url).toBe(`/orders/incoming/${orderId}/receive`)

    // Woven sees maker B's name and city — not sila's warehouse.
    const wovenView = (await api.get(`/partners/inventory-orders/${orderId}`, woven.headers)).data.inventoryOrder
    expect(wovenView.ship_to).toEqual({ name: makerB.name, city: "Jaipur", is_maker: true })
    expect(JSON.stringify(wovenView)).not.toContain(silaHome)
    expect(JSON.stringify(wovenView)).not.toContain("Dharamshala")

    // ── Woven sends 4.8 m ────────────────────────────────────────────────
    expect((await api.post(`/partners/inventory-orders/${orderId}/start`, {}, woven.headers)).status).toBe(200)
    const lineId = wovenView.order_lines[0].id as string
    const sent = await api.post(`/partners/inventory-orders/${orderId}/complete`, { lines: [{ order_line_id: lineId, quantity: 4.8 }] }, woven.headers)
    expect(sent.status).toBe(200)
    expect(await level(wovenHome)).toEqual({ stocked: 95.2, reserved: 0 })
    expect(await feedFor(sila.id, "supplier_to_maker_sent")).toHaveLength(1)

    // ── only maker B counts it in, once ──────────────────────────────────
    expect(await listedFor(makerB)).toBe(true)
    const receive = (who: any, qty: number) =>
      fail(api.post(`/partners/incoming-deliveries/${orderId}/receive`, { lines: [{ order_line_id: lineId, quantity: qty }] }, who.headers))
    expect((await receive(outsider, 4.5)).status).toBe(404)
    expect((await receive(sila, 4.5)).status).toBe(404)
    expect((await receive(woven, 4.5)).status).toBe(404)

    const [r1, r2] = await Promise.all([receive(makerB, 4.5), receive(makerB, 4.5)])
    expect([r1.status, r2.status].filter((s) => s === 200)).toHaveLength(1)
    expect([r1.status, r2.status].every((s) => s < 500)).toBe(true)

    // Maker B +4.5, all set aside for the job; sila's warehouse untouched.
    expect(await until(() => level(bHome), (v) => v.reserved === 4.5)).toEqual({ stocked: 4.5, reserved: 4.5 })
    expect(await level(silaHome)).toEqual({ stocked: 0, reserved: 0 })
    expect(await level(wovenHome)).toEqual({ stocked: 95.2, reserved: 0 })
    const counted = await feedFor(sila.id, "supplier_to_maker_received")
    expect(counted).toHaveLength(1)
    expect(counted[0].data.description).toMatch(/counted in 4\.5 of 4\.8 .* set aside for their job/)

    const purchase = (await api.get(`/partners/purchases/${orderId}`, sila.headers)).data.purchase
    expect(purchase.lines[0]).toMatchObject({ quantity: 4.8, received: 4.5 })

    // ── money: the existing purchase quality rule ────────────────────────
    // Of the 4.5 m counted, 0.3 m is damaged: JYT's check gives ₹300 off.
    const offered = async () => {
      const rows = (await api.get("/partners/payment-submissions/payable-inventory-orders", woven.headers)).data.payable_inventory_orders
      const row = rows.find((r: any) => r.inventory_order_id === orderId)
      return row ? Number(row.amount) : 0
    }
    expect(await offered()).toBe(0) // unchecked: nothing to bill yet
    const qc = await api.post(
      `/admin/inventory-orders/${orderId}/quality-checks`,
      { result: "failed", outcome: "partial_credit", credit_amount: 300, notes: "0.3 m water-stained" },
      admin
    )
    expect(qc.status).toBe(201)
    // Received 4.5 × 1,000 = 4,500; ordered 4,800 − credit 300 = 4,500. The
    // lower of the two is what Woven may bill: 4,500.
    expect(await offered()).toBe(4500)
    const submit = (amount: number) =>
      fail(api.post(`/partners/inventory-orders/${orderId}/submit-payment`, { amount, payment_type: "Bank" }, woven.headers))
    expect((await submit(4501)).status).toBe(400)

    // ── a second, smaller delivery is paid and sent while the job runs ───
    const late = await buy({ maker_partner_id: makerB.id, design_id: designId }, 1)
    expect(late.status).toBe(201)
    const lateId = late.data.purchase.id as string
    const lateBill = (await api.post("/partners/purchase-bills", { purchase_ids: [lateId], payment_mode: "full" }, sila.headers)).data.bill
    await payBill(lateBill.id)
    await api.post(`/partners/inventory-orders/${lateId}/start`, {}, woven.headers)
    const lateLine = (await api.get(`/partners/inventory-orders/${lateId}`, woven.headers)).data.inventoryOrder.order_lines[0].id
    await api.post(`/partners/inventory-orders/${lateId}/complete`, { lines: [{ order_line_id: lateLine, quantity: 1 }] }, woven.headers)

    // ── maker B's job uses 4 m ───────────────────────────────────────────
    await api.post(`/partners/production-runs/${runId}/accept`, {}, makerB.headers)
    await api.post(`/partners/production-runs/${runId}/start`, {}, makerB.headers)
    await api.post(`/partners/production-runs/${runId}/finish`, {}, makerB.headers)
    const done = await fail(
      api.post(
        `/partners/production-runs/${runId}/complete`,
        {
          produced_quantity: 4,
          consumptions: [
            { inventory_item_id: silk, quantity: 4, quantity_basis: "total", unit_cost: 1000, unit_of_measure: "Meter", location_id: bHome },
          ],
        },
        makerB.headers
      )
    )
    expect(done.status).toBe(200)
    expect(await until(() => level(bHome), (v) => v.stocked === 0.5 && v.reserved === 0)).toEqual({ stocked: 0.5, reserved: 0 })

    // The job is done: no more deliveries to it.
    const afterJob = await buy({ maker_partner_id: makerB.id, design_id: designId }, 2)
    expect(afterJob.status).toBe(404)
    expect(afterJob.data.message).toMatch(/finished or cancelled/)

    // ── the late delivery reaches a maker whose job has ended ────────────
    const lateCount = await fail(
      api.post(`/partners/incoming-deliveries/${lateId}/receive`, { lines: [{ order_line_id: lateLine, quantity: 1 }] }, makerB.headers)
    )
    expect(lateCount.status).toBe(200)
    expect(await level(bHome)).toEqual({ stocked: 1.5, reserved: 0 }) // at the maker, nothing holds it
    const ended = (await notes.listNotifications({ channel: "feed", receiver_id: sila.id }, { take: 200 })).filter(
      (n: any) => n.trigger_type === "supplier_to_maker_received" && n.resource_id === lateId
    )
    expect(ended).toHaveLength(1)
    expect(ended[0].data.title).toBe("Fabric reached a maker whose job has ended")
    expect(ended[0].data.description).toMatch(/point it at another job or ask JYT to bring it back/)

    // Each message exactly once, at the end of it all.
    expect(await feedFor(makerB.id, "supplier_to_maker_coming")).toHaveLength(1)
    expect(await feedFor(sila.id, "supplier_to_maker_sent")).toHaveLength(1)
    expect(await feedFor(sila.id, "supplier_to_maker_received")).toHaveLength(1)

    // Let the completion subscribers settle before the next suite.
    await until(
      async () => (await bills.listPurchaseBillJobs({ id: job.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
  })

  // #3103 — an ORDINARY purchase (to the producer's own warehouse) never took
  // the cloth off the supplier's warehouse when they sent it; only the
  // deliver-to-maker path above did. The supplier's stock read high after
  // every ordinary sale.
  it("an ordinary purchase: the supplier's send takes it off their warehouse once, and the count-in does not take it again", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
    for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
      await fail(
        api.post(
          "/admin/task-templates",
          { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
          admin
        )
      )
    }
    const sila = await login("SilaOwn")
    await makeProducer(sila.id)
    const woven = await login("WovenOwn")
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const warehouse = async (partnerId: string, name: string) => {
      const id = (
        await adminPost("/admin/stock-locations", { name: `${name} ${partnerId.slice(-6)}`, address: { address_1: `1 ${name} Road`, city: "Varanasi", country_code: "in" } })
      ).stock_location.id as string
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
      return id
    }
    const silaHome = await warehouse(sila.id, "SilaOwn")
    const wovenHome = await warehouse(woven.id, "WovenOwn")
    const cotton = (await adminPost("/admin/inventory-items", { title: "Khadi", sku: `khadi-${Date.now().toString(36)}` })).inventory_item.id as string
    const inventory: any = container.resolve(Modules.INVENTORY)
    await inventory.createInventoryLevels([{ inventory_item_id: cotton, location_id: wovenHome, stocked_quantity: 100 }])
    const stocked = async (loc: string) => {
      const [l] = await inventory.listInventoryLevels({ inventory_item_id: cotton, location_id: loc })
      return Number(l?.stocked_quantity ?? 0)
    }

    const bought = await api.post("/partners/purchases", { supplier_partner_id: woven.id, order_lines: [{ inventory_item_id: cotton, quantity: 3, price: 300 }] }, sila.headers)
    expect(bought.status).toBe(201)
    const orderId = bought.data.purchase.id as string
    const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, sila.headers)).data.bill
    await payBill(bill.id)

    const wovenView = (await api.get(`/partners/inventory-orders/${orderId}`, woven.headers)).data.inventoryOrder
    const lineId = wovenView.order_lines[0].id as string
    expect((await api.post(`/partners/inventory-orders/${orderId}/start`, {}, woven.headers)).status).toBe(200)
    const sent = await api.post(`/partners/inventory-orders/${orderId}/complete`, { lines: [{ order_line_id: lineId, quantity: 3 }] }, woven.headers)
    expect(sent.status).toBe(200)
    // The 3 m left Woven's warehouse when Woven sent it.
    expect(await stocked(wovenHome)).toBe(97)

    // Sila counts it in at her own warehouse: it lands there, and Woven's stock is not taken twice.
    const received = await api.post(`/partners/incoming-deliveries/${orderId}/receive`, { lines: [{ order_line_id: lineId, quantity: 3 }] }, sila.headers)
    expect(received.status).toBe(200)
    expect(await stocked(silaHome)).toBe(3)
    expect(await stocked(wovenHome)).toBe(97)
  })
})
