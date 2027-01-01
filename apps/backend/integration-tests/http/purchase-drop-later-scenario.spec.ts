/**
 * Buy now, choose the drop place later: the whole journey over the real
 * routes, and the ways it can be attacked.
 *
 *   buy undecided → pay → the supplier sees a hold and cannot ship → the buyer
 *   picks a maker → the supplier ships → the maker counts it in → it is set
 *   aside for the maker's job.
 *
 * No real courier and no real payment: PayU's answer is injected.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/purchase-drop-later-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { runProducerNudges } from "../../src/lib/producer-nudges"
import { DROP_WORDS } from "../../src/lib/purchase-drop"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { resolveInventoryOrderDestination } from "../../src/workflows/inventory_orders/lib/order-destination"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

const DAY = 24 * 60 * 60 * 1000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag.toLowerCase()}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `drop-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `${tag} ${unique}`, handle: `drop-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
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

  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  /** A producer with a design, a supplier with cloth, maker B on a paid job, maker C on an accepted job not yet paid. */
  const world = async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
    for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped", "partner-line-partial"]) {
      await fail(
        api.post(
          "/admin/task-templates",
          { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
          admin
        )
      )
    }

    const buyer = await login("Buyer")
    await makeProducer(buyer.id)
    const supplier = await login("Weaver")
    const makerB = await login("StitcherB")
    const makerC = await login("EmbroidererC")
    const outsider = await login("Outsider")
    await makeProducer(outsider.id)
    for (const [m, technique] of [[makerB, "stitching"], [makerC, "hand_embroidery"]] as const) {
      await createCapabilityRateWorkflow(container).run({
        input: { partner_id: m.id, technique, unit: "piece", price_low: 800, price_high: 1000, setup_fee: 0, lead_days: 10, source: "partner_quoted", status: "confirmed" } as any,
      })
    }

    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const warehouse = async (partnerId: string, name: string, city: string) => {
      const id = (
        await adminPost("/admin/stock-locations", {
          name: `${name} ${partnerId.slice(-6)}`,
          address: { address_1: `1 ${name} Road`, city, country_code: "in" },
        })
      ).stock_location.id as string
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
      await adminPost("/admin/location-ownership", { stock_location_id: id, is_core: false })
      return id
    }
    const supplierHome = await warehouse(supplier.id, "Weaver", "Varanasi")
    const bHome = await warehouse(makerB.id, "StitcherB", "Jaipur")
    const cHome = await warehouse(makerC.id, "EmbroidererC", "Sanganer")
    const outsiderHome = await warehouse(outsider.id, "Outsider", "Delhi")
    const jytHome = (await adminPost("/admin/stock-locations", { name: `JYT ${Date.now().toString(36)}` })).stock_location.id as string
    await adminPost("/admin/location-ownership", { stock_location_id: jytHome, is_core: true })

    const cloth = (await adminPost("/admin/inventory-items", { title: "Plain cotton", sku: `cotton-${Date.now().toString(36)}` })).inventory_item.id as string
    const inventory: any = container.resolve(Modules.INVENTORY)
    await inventory.createInventoryLevels([{ inventory_item_id: cloth, location_id: supplierHome, stocked_quantity: 100 }])
    const level = async (loc: string) => {
      const [l] = await inventory.listInventoryLevels({ inventory_item_id: cloth, location_id: loc })
      return { stocked: Number(l?.stocked_quantity ?? 0), reserved: Number(l?.reserved_quantity ?? 0) }
    }

    const design = async (who: any, name: string) =>
      (await api.post("/partners/designs", { name, description: "cotton shirt", design_type: "Original", priority: "High" }, who.headers)).data.design.id as string
    const designId = await design(buyer, "Cotton shirt")
    const otherDesign = await design(outsider, "Not the buyer's")

    const accept = async (maker: any, technique: string) => {
      const req = (
        await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [maker.id], facets: { technique, quantity: 4 } }, buyer.headers)
      ).data.estimate_request
      await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 900 }, maker.headers)
      return (
        await api.post(
          `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
          { response_id: req.estimates[0].response_id, payment_mode: "full" },
          buyer.headers
        )
      ).data.bill.id as string
    }
    // Maker B: paid, so their run is open. Maker C: accepted, not paid: a later stage that has not started.
    const bBill = await accept(makerB, "stitching")
    await payBill(bBill)
    const cBill = await accept(makerC, "hand_embroidery")
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const [bJob] = await bills.listPurchaseBillJobs({ bill_id: bBill })
    const runId = bJob.production_run_id as string
    expect(runId).toBeTruthy()

    const notes: any = container.resolve(Modules.NOTIFICATION)
    const feed = async (partnerId: string, trigger: string, orderId: string) =>
      (await notes.listNotifications({ channel: "feed", receiver_id: partnerId }, { take: 300 })).filter(
        (n: any) => n.trigger_type === trigger && n.resource_id === orderId
      )

    const buy = (extra: any, who = buyer, qty = 4.8) =>
      fail(
        api.post(
          "/partners/purchases",
          { supplier_partner_id: supplier.id, order_lines: [{ inventory_item_id: cloth, quantity: qty, price: 1000 }], ...extra },
          who.headers
        )
      )
    const setDrop = (orderId: string, body: any, who = buyer) => fail(api.post(`/partners/purchases/${orderId}/drop`, body, who.headers))
    const getDrop = (orderId: string, who = buyer) => fail(api.get(`/partners/purchases/${orderId}/drop`, who.headers))
    const supplierView = async (orderId: string) => (await api.get(`/partners/inventory-orders/${orderId}`, supplier.headers)).data.inventoryOrder
    const onIncoming = async (who: any, orderId: string) =>
      JSON.stringify((await api.get("/partners/incoming-deliveries", who.headers)).data).includes(orderId)
    const start = (orderId: string) => fail(api.post(`/partners/inventory-orders/${orderId}/start`, {}, supplier.headers))
    const ship = (orderId: string, lineId: string, qty = 4.8) =>
      fail(api.post(`/partners/inventory-orders/${orderId}/complete`, { lines: [{ order_line_id: lineId, quantity: qty }] }, supplier.headers))

    /** Bought with "decide later" for the design, and paid: the supplier has it. */
    const paidUndecided = async () => {
      const bought = await buy({ drop: { to: "later" }, design_id: designId })
      expect(bought.status).toBe(201)
      const orderId = bought.data.purchase.id as string
      const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, buyer.headers)).data.bill
      const paidBody = await payBill(bill.id)
      const lineId = (await supplierView(orderId)).order_lines[0].id as string
      return { orderId, lineId, paidBody, billId: bill.id as string }
    }

    return {
      container, admin, adminPost, buyer, supplier, makerB, makerC, outsider, designId, otherDesign, runId, cBill,
      supplierHome, bHome, cHome, outsiderHome, warehouse, level, feed, buy, setDrop, getDrop, supplierView, onIncoming, start, ship, paidUndecided, bills,
    }
  }

  describe("buy now, choose the drop place later", () => {
    it("the whole journey: undecided → paid → held → a maker is picked → shipped → counted in → set aside for the job", async () => {
      const w = await world()

      // "Later" needs the design, so there are makers to choose from.
      const noDesign = await w.buy({ drop: { to: "later" } })
      expect(noDesign.status).toBe(400)
      expect(noDesign.data.message).toBe(DROP_WORDS.needs_design)

      // The buyer has no warehouse at all, and can still buy: nothing is going to them.
      const bought = await w.buy({ drop: { to: "later" }, design_id: w.designId })
      expect(bought.status).toBe(201)
      const orderId = bought.data.purchase.id as string
      expect(bought.data.purchase).toMatchObject({ status: "Pending", deliver_to: null, drop: { choice: "later", undecided: true, design_id: w.designId } })
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBeNull()
      for (const who of [w.buyer, w.makerB, w.makerC]) expect(await w.onIncoming(who, orderId)).toBe(false)

      // Paid: the order reaches the supplier, with a hold. PayU's second webhook tells nobody twice.
      const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, w.buyer.headers)).data.bill
      const paidBody = await payBill(bill.id)
      await processPayuLinkWebhook(w.container, paidBody, { verifyTransaction: payuPaid as any })
      let view = await w.supplierView(orderId)
      expect(view.hold_shipping).toBe(true)
      expect(view.ship_to).toBeNull()
      const held = await w.feed(w.supplier.id, "purchase_drop_hold", orderId)
      expect(held).toHaveLength(1)
      expect(held[0].data.description).toMatch(/^Keep order [A-Z0-9]{6} ready, but do not ship yet\. The buyer is choosing where it goes\.$/)
      const lineId = view.order_lines[0].id as string

      // The supplier may start preparing, and may not ship by any door.
      expect((await w.start(orderId)).status).toBe(200)
      const early = await w.ship(orderId, lineId)
      expect(early.status).toBe(400)
      expect(early.data.message).toBe(DROP_WORDS.hold_supplier)
      const courier = await fail(api.post(`/partners/inventory-orders/${orderId}/shipment`, { weight_grams: 500 }, w.supplier.headers))
      expect(courier.status).toBeGreaterThanOrEqual(400)
      expect(courier.status).toBeLessThan(500)
      expect(await w.level(w.supplierHome)).toEqual({ stocked: 100, reserved: 0 })

      // What can be picked: both makers on the design's plan, the later stage too.
      const options = (await w.getDrop(orderId)).data
      expect(options.drop).toMatchObject({ choice: "later", decided: false, can_change: true })
      expect(options.makers).toEqual(
        expect.arrayContaining([
          { maker_partner_id: w.makerB.id, maker_name: w.makerB.name, run_id: w.runId, state: "working" },
          { maker_partner_id: w.makerC.id, maker_name: w.makerC.name, run_id: null, state: "not_started" },
        ])
      )
      expect(options.makers).toHaveLength(2)

      // The buyer picks maker B. The supplier gets the name and city, the maker hears it is coming.
      const picked = await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id })
      expect(picked.status).toBe(200)
      expect(picked.data.purchase).toMatchObject({
        deliver_to: { maker_partner_id: w.makerB.id, production_run_id: w.runId },
        drop: { choice: "maker", undecided: false },
      })
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBe(w.bHome)
      view = await w.supplierView(orderId)
      expect(view.hold_shipping).toBe(false)
      expect(view.ship_to).toEqual({ name: w.makerB.name, city: "Jaipur", is_maker: true })
      const go = await w.feed(w.supplier.id, "purchase_drop_chosen", orderId)
      expect(go).toHaveLength(1)
      expect(go[0].data.description).toBe(`Order ${orderId.slice(-6).toUpperCase()} can go now. Ship to ${w.makerB.name}, Jaipur.`)
      expect(await w.feed(w.makerB.id, "supplier_to_maker_coming", orderId)).toHaveLength(1)
      expect(await w.onIncoming(w.makerB, orderId)).toBe(true)
      // The same choice again tells nobody twice.
      expect((await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id })).status).toBe(200)
      expect(await w.feed(w.supplier.id, "purchase_drop_chosen", orderId)).toHaveLength(1)

      // Still before shipping: the buyer may change their mind, to their own warehouse and back.
      const mine = await w.warehouse(w.buyer.id, "Buyer", "Pune")
      const home = await w.setDrop(orderId, { to: "own_warehouse" })
      expect(home.status).toBe(200)
      expect(home.data.purchase).toMatchObject({ deliver_to: null, drop: { choice: "own_warehouse" } })
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBe(mine)
      expect(await w.onIncoming(w.makerB, orderId)).toBe(false)
      expect(await w.onIncoming(w.buyer, orderId)).toBe(true)
      expect((await w.supplierView(orderId)).ship_to).toBeNull()
      expect((await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id })).status).toBe(200)

      // The supplier ships. From here the place cannot change.
      const sent = await w.ship(orderId, lineId)
      expect(sent.status).toBe(200)
      const late = await w.setDrop(orderId, { to: "own_warehouse" })
      expect(late.status).toBe(400)
      expect(late.data.message).toBe(DROP_WORDS.already_sent)
      expect((await w.getDrop(orderId)).data.drop).toMatchObject({ can_change: false, locked_reason: DROP_WORDS.already_sent })
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBe(w.bHome)

      // Maker B counts it in: it is theirs to use, set aside for the job.
      const counted = await fail(
        api.post(`/partners/incoming-deliveries/${orderId}/receive`, { lines: [{ order_line_id: lineId, quantity: 4.8 }] }, w.makerB.headers)
      )
      expect(counted.status).toBe(200)
      let told: any[] = []
      for (let i = 0; i < 40 && !told.length; i++) {
        await new Promise((r) => setTimeout(r, 250))
        told = await w.feed(w.buyer.id, "supplier_to_maker_received", orderId)
      }
      expect(told).toHaveLength(1)
      expect(told[0].data.title).toBe("Your fabric reached the maker")
      expect(told[0].data.description).toMatch(/It is set aside for their job\.$/)
      let lvl = await w.level(w.bHome)
      for (let i = 0; i < 40 && lvl.reserved === 0; i++) {
        await new Promise((r) => setTimeout(r, 250))
        lvl = await w.level(w.bHome)
      }
      expect(lvl).toEqual({ stocked: 4.8, reserved: 4.8 })
    })

    it("a maker whose job has not started can be picked, and the fabric is tied to the job when it starts", async () => {
      const w = await world()
      const { orderId } = await w.paidUndecided()
      const picked = await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerC.id })
      expect(picked.status).toBe(200)
      expect(picked.data.purchase.deliver_to).toMatchObject({ maker_partner_id: w.makerC.id, production_run_id: null })
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBe(w.cHome)
      // As with any delivery to a maker: on their screen once the supplier has taken the order up.
      expect(await w.onIncoming(w.makerC, orderId)).toBe(false)
      expect((await w.start(orderId)).status).toBe(200)
      expect(await w.onIncoming(w.makerC, orderId)).toBe(true)

      // The buyer pays maker C's job: it starts, and the fabric is for that run now.
      await payBill(w.cBill)
      const [job] = await w.bills.listPurchaseBillJobs({ bill_id: w.cBill })
      expect(job.production_run_id).toBeTruthy()
      const [order] = await w.bills.listInventoryOrders({ id: orderId })
      expect(order.for_production_run_id).toBe(job.production_run_id)
    })

    it("the chosen maker's job is cancelled before shipping: the supplier is stopped and the buyer is asked again", async () => {
      const w = await world()
      const { orderId, lineId } = await w.paidUndecided()
      expect((await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id })).status).toBe(200)
      expect((await w.start(orderId)).status).toBe(200)
      const cancel = await fail(api.post(`/admin/production-runs/${w.runId}/cancel`, { reason: "buyer withdrew" }, w.admin))
      expect(cancel.status).toBeLessThan(300)

      const stopped = await w.ship(orderId, lineId)
      expect(stopped.status).toBe(400)
      expect(stopped.data.message).toBe(DROP_WORDS.hold_supplier)
      expect(await w.level(w.supplierHome)).toEqual({ stocked: 100, reserved: 0 })
      const purchase = (await api.get(`/partners/purchases/${orderId}`, w.buyer.headers)).data.purchase
      expect(purchase).toMatchObject({ deliver_to: null, drop: { choice: "later", undecided: true } })
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBeNull()
      expect(await w.onIncoming(w.makerB, orderId)).toBe(false)
      const again = await w.feed(w.buyer.id, "purchase_drop_choose_again", orderId)
      expect(again).toHaveLength(1)
      expect(again[0].data.title).toBe("Choose again where your fabric goes")
      expect(again[0].data.description).toBe(`${w.makerB.name}'s job on "Cotton shirt" has ended, so ${w.supplier.name} is holding your fabric.`)
      expect((await w.feed(w.supplier.id, "purchase_drop_hold_again", orderId))[0].data.description).toMatch(/^Hold order [A-Z0-9]{6}\. The buyer is choosing a new place for it\.$/)
      // That maker can no longer be picked; the buyer's own warehouse can, and then it ships.
      const gone = await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id })
      expect(gone.status).toBe(404)
      expect(gone.data.message).toBe(DROP_WORDS.not_your_maker)
      const mine = await w.warehouse(w.buyer.id, "Buyer", "Pune")
      expect((await w.setDrop(orderId, { to: "own_warehouse" })).status).toBe(200)
      expect((await w.ship(orderId, lineId)).status).toBe(200)
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBe(mine)
    })

    it("a part shipment freezes the place for the whole order", async () => {
      const w = await world()
      const { orderId, lineId } = await w.paidUndecided()
      expect((await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id })).status).toBe(200)
      expect((await w.start(orderId)).status).toBe(200)
      expect((await w.ship(orderId, lineId, 2)).status).toBe(200)
      const late = await w.setDrop(orderId, { to: "later" })
      expect(late.status).toBe(400)
      expect(late.data.message).toBe(DROP_WORDS.already_sent)
      // The rest still goes to the same maker.
      expect((await w.ship(orderId, lineId, 2.8)).status).toBe(200)
    })

    it("several warehouses: the buyer says which; a cancelled purchase takes no place", async () => {
      const w = await world()
      const one = await w.warehouse(w.buyer.id, "BuyerOne", "Pune")
      const two = await w.warehouse(w.buyer.id, "BuyerTwo", "Nashik")
      const unsaid = await w.buy({ drop: { to: "own_warehouse" } })
      expect(unsaid.status).toBe(400)
      expect(unsaid.data.message).toMatch(/more than one warehouse/)
      const bought = await w.buy({ drop: { to: "own_warehouse", warehouse_id: two }, design_id: w.designId })
      expect(bought.status).toBe(201)
      const orderId = bought.data.purchase.id as string
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBe(two)
      const moved = await w.setDrop(orderId, { to: "own_warehouse", warehouse_id: one })
      expect(moved.status).toBe(200)
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBe(one)
      expect((await w.getDrop(orderId)).data.warehouses.map((x: any) => x.id).sort()).toEqual([one, two].sort())

      expect((await fail(api.post(`/admin/inventory-orders/${orderId}/cancel`, { reason: "No yarn" }, w.admin))).status).toBeLessThan(300)
      const dead = await w.setDrop(orderId, { to: "later" })
      expect(dead.status).toBe(400)
      expect(dead.data.message).toBe(DROP_WORDS.cancelled)
    })

    it("a buyer who never decides is reminded on day 2 and day 5, and not after choosing", async () => {
      const w = await world()
      const { orderId } = await w.paidUndecided()
      const unpaid = (await w.buy({ drop: { to: "later" }, design_id: w.designId })).data.purchase.id as string
      const start = new Date(Date.now() - DAY).toISOString()
      const round = (days: number) => runProducerNudges(w.container, new Date(Date.now() + days * DAY), start)
      const mine = (keys: string[]) => keys.filter((k) => k.includes(orderId) || k.includes(unpaid))

      expect(mine(await round(1))).toEqual([])
      expect(mine(await round(2.1))).toEqual([`producer-nudge:drop:${orderId}:1`])
      expect(mine(await round(3))).toEqual([])
      expect(mine(await round(5.1))).toEqual([`producer-nudge:drop:${orderId}:2`])
      expect(mine(await round(9))).toEqual([])
      const bell = await w.feed(w.buyer.id, "producer_nudge_choose_drop", orderId)
      expect(bell).toHaveLength(2)
      expect(bell[0].data.title).toBe("Choose where your fabric goes.")
      expect(bell[0].data.description).toBe(`${w.supplier.name} is holding your fabric for "Cotton shirt". Tell them where to send it.`)
      expect(bell[0].data.url).toBe(`/orders/purchases/${orderId}`)

      // A second undecided purchase, decided before day 2: never reminded.
      const second = await w.paidUndecided()
      expect((await w.setDrop(second.orderId, { to: "maker", maker_partner_id: w.makerB.id })).status).toBe(200)
      expect((await round(2.1)).filter((k) => k.includes(second.orderId))).toEqual([])
    })
  })

  describe("adversarial: someone else's purchase, someone else's places", () => {
    it("another partner cannot read or set my purchase's place; only my makers and my warehouses can be named", async () => {
      const w = await world()
      const { orderId } = await w.paidUndecided()
      const before = async () => JSON.stringify((await w.bills.listInventoryOrders({ id: orderId }))[0])
      const untouched = await before()

      // Another producer: the purchase does not exist for them.
      expect((await w.getDrop(orderId, w.outsider)).status).toBe(404)
      for (const body of [{ to: "own_warehouse" }, { to: "later" }, { to: "maker", maker_partner_id: w.makerB.id }]) {
        const r = await w.setDrop(orderId, body, w.outsider)
        expect(r.status).toBe(404)
        expect(r.data.message).toBe("Purchase not found.")
      }
      // The supplier and the maker are not the buyer either.
      expect((await w.setDrop(orderId, { to: "own_warehouse" }, w.supplier)).status).toBe(404)
      expect((await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id }, w.makerB)).status).toBe(404)

      // A maker not on my design; my own id; the supplier as a "maker".
      for (const maker of [w.outsider.id, w.buyer.id, w.supplier.id, "partner_01FAKENOBODY"]) {
        const r = await w.setDrop(orderId, { to: "maker", maker_partner_id: maker })
        expect(r.status).toBe(404)
        expect(r.data.message).toBe(DROP_WORDS.not_your_maker)
      }
      // A run that is not that maker's job of mine.
      expect((await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id, run_id: "prod_run_01FAKE" })).status).toBe(404)
      // Other partners' warehouses: the supplier's, the maker's, a stranger's.
      for (const wh of [w.outsiderHome, w.bHome, w.supplierHome, "sloc_01FAKE"]) {
        const r = await w.setDrop(orderId, { to: "own_warehouse", warehouse_id: wh })
        expect(r.status).toBe(404)
        expect(r.data.message).toBe(DROP_WORDS.not_your_warehouse)
      }
      // Another partner's design cannot be attached to reach their makers.
      expect((await w.setDrop(orderId, { to: "later", design_id: w.otherDesign })).status).toBeGreaterThanOrEqual(400)
      expect(await before()).toBe(untouched)
      expect(await resolveInventoryOrderDestination(w.container, orderId)).toBeNull()

      // At purchase too: a stranger's warehouse, a maker not on the design, both doors at once.
      expect((await w.buy({ drop: { to: "own_warehouse", warehouse_id: w.outsiderHome } })).status).toBe(404)
      expect((await w.buy({ drop: { to: "maker", maker_partner_id: w.outsider.id }, design_id: w.designId })).status).toBe(404)
      expect((await w.buy({ drop: { to: "maker", maker_partner_id: w.makerB.id }, design_id: w.otherDesign })).status).toBe(400)
      expect(
        (await w.buy({ drop: { to: "later" }, deliver_to: { maker_partner_id: w.makerB.id, design_id: w.designId }, design_id: w.designId })).status
      ).toBe(400)
    })

    it("junk in the body is a 4xx, never a 500, and changes nothing", async () => {
      const w = await world()
      const { orderId } = await w.paidUndecided()
      const junk: any[] = [
        {},
        { to: "moon" },
        { to: null },
        { to: ["maker"] },
        { to: "maker" },
        { to: "maker", maker_partner_id: 42 },
        { to: "maker", maker_partner_id: { $ne: null } },
        { to: "maker", maker_partner_id: "" },
        { to: "own_warehouse", warehouse_id: ["a"] },
        { to: "own_warehouse", warehouse_id: "x".repeat(500) },
        { to: "own_warehouse", address: { city: "Anywhere" } },
        { to: "own_warehouse", location_id: w.outsiderHome },
        { to: "later", shipping_address: { address_1: "1 Example House" } },
        { to: "maker", maker_partner_id: w.makerB.id, run_id: { id: w.runId } },
        [{ to: "later" }],
      ]
      for (const body of junk) {
        const r = await w.setDrop(orderId, body)
        expect(r.status).toBeGreaterThanOrEqual(400)
        expect(r.status).toBeLessThan(500)
      }
      for (const drop of [{ to: "moon" }, { to: "later", address: "1 Example House" }, "later", 7, { to: "own_warehouse", warehouse_id: {} }]) {
        const r = await w.buy({ drop, design_id: w.designId })
        expect(r.status).toBeGreaterThanOrEqual(400)
        expect(r.status).toBeLessThan(500)
      }
      const [order] = await w.bills.listInventoryOrders({ id: orderId })
      expect(order).toMatchObject({ drop_choice: "later", deliver_to_partner_id: null })
      expect((await fail(api.get("/partners/purchases/inv_order_01FAKE/drop", w.buyer.headers))).status).toBe(404)
    })

    it("the supplier ships while the buyer takes the place away: never shipped with no place", async () => {
      const w = await world()
      for (let round = 0; round < 3; round++) {
        const { orderId, lineId } = await w.paidUndecided()
        expect((await w.setDrop(orderId, { to: "maker", maker_partner_id: w.makerB.id })).status).toBe(200)
        expect((await w.start(orderId)).status).toBe(200)
        const [shipped, changed] = await Promise.all([w.ship(orderId, lineId), w.setDrop(orderId, { to: "later" })])
        const [order] = await w.bills.listInventoryOrders({ id: orderId })
        const dest = await resolveInventoryOrderDestination(w.container, orderId)
        // eslint-disable-next-line no-console
        console.log(`[drop race ${round}] ship ${shipped.status}, change ${changed.status} → ${order.drop_choice}, dest ${dest}`)
        expect(shipped.status < 500 && changed.status < 500).toBe(true)
        // Exactly one wins.
        expect([shipped.status, changed.status].filter((s) => s === 200)).toHaveLength(1)
        if (shipped.status === 200) {
          expect(order.drop_choice).toBe("maker")
          expect(dest).toBe(w.bHome)
          expect([DROP_WORDS.sending_now, DROP_WORDS.already_sent]).toContain(changed.data.message)
        } else {
          expect(order.drop_choice).toBe("later")
          expect(dest).toBeNull()
          expect(shipped.data.message).toBe(DROP_WORDS.hold_supplier)
          expect(await w.level(w.bHome)).toEqual({ stocked: 0, reserved: 0 })
        }
      }
    })
  })
})
