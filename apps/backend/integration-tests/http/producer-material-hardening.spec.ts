/**
 * Producer flow hardening — JYT fabric bought by a producer for a maker.
 * Each case was a confirmed bug; each assertion went red on main first.
 *
 * - a producer could withdraw paid fabric for full credit while it was counted
 *   in at the maker and their run was still open;
 * - … or the original line after JYT replaced part of it for free;
 * - the lapse sweep could lapse a line that was paid for in between;
 * - a double tap on the maker's count moved the stock and booked the
 *   short-count credit twice;
 * - the courier's Delivered scan moved the stock only, never through the bill
 *   line (the hold stayed at JYT, the line read "not counted in");
 * - the maker route took any partner id;
 * - a paid maker job held only by an unpaid JYT line stayed held forever once
 *   that line lapsed (nothing looked at the job again).
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { activateBillMaterials, lapseExpiredMaterialHolds, withdrawMaterialLine } from "../../src/lib/jyt-materials"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { syncInventoryShipmentTracking } from "../../src/workflows/inventory_orders/sync-inventory-shipment-tracking"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("JYT material: money and stock guards (producer flow hardening)", () => {
    let adminHeaders: any
    let unique: number

    const post = async (url: string, body: any, cfg?: any) => {
      try {
        return await api.post(url, body, cfg)
      } catch (err: any) {
        throw new Error(`POST ${url} failed: ${err?.response?.status} ${JSON.stringify(err?.response?.data)}`)
      }
    }
    /** Returns the response whatever its status. */
    const attempt = (p: Promise<any>) => p.catch((e: any) => e.response)

    const makePartner = async (label: string) => {
      const email = `jythard-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `JytHard ${label} ${unique}`, handle: `jythard-${label}-${unique}`, admin: { email, first_name: "J", last_name: "M" } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const l2 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const partners: any = getContainer().resolve(PARTNER_MODULE)
      await partners.updatePartners({ id: p.data.partner.id, status: "active" })
      return { id: p.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    const makeLocation = async (name: string, core: boolean) => {
      const id = (await post("/admin/stock-locations", { name: `${name} ${unique}` }, adminHeaders)).data.stock_location.id as string
      await post("/admin/location-ownership", { stock_location_id: id, is_core: core }, adminHeaders)
      return id
    }

    const linkWarehouse = async (partnerId: string, locationId: string) => {
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: locationId } }])
    }

    /** An inventory item with its raw material; `unit_cost` omitted = no cost recorded. */
    const makeMaterial = async (title: string, unitCost?: number, unit = "Meter") => {
      const id = (await post("/admin/inventory-items", { title, sku: `${title}-${unique}`.replace(/\s+/g, "-") }, adminHeaders)).data
        .inventory_item.id as string
      await post(
        `/admin/inventory-items/${id}/rawmaterials`,
        {
          rawMaterialData: {
            name: title,
            composition: "100% test fibre",
            unit_of_measure: unit,
            ...(unitCost ? { unit_cost: unitCost, cost_currency: "inr" } : {}),
          },
        },
        adminHeaders
      )
      return id
    }

    const stockItemAt = async (itemId: string, locationId: string, qty: number) => {
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      await inv.createInventoryLevels([{ inventory_item_id: itemId, location_id: locationId, stocked_quantity: qty }])
    }

    const level = async (itemId: string, locationId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "inventory_level",
        fields: ["stocked_quantity", "reserved_quantity"],
        filters: { inventory_item_id: itemId, location_id: locationId },
      })
      return { stocked: Number(data?.[0]?.stocked_quantity ?? 0), reserved: Number(data?.[0]?.reserved_quantity ?? 0) }
    }

    const reservedAt = async (itemId: string, locationId: string) => {
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      const rows: any[] = await inv.listReservationItems({ inventory_item_id: itemId, location_id: locationId })
      return rows.reduce((s, r) => s + Number(r.quantity), 0)
    }

    const subscribeProducer = async (partnerId: string) => {
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({
        name: `Producer ${unique}`,
        slug: `producer-${unique}-${Math.random().toString(36).slice(2, 7)}`,
        price: 2000,
        currency_code: "inr",
        features: { producer: true },
      })
      await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
    }

    const makeProducer = async (label: string) => {
      const producer = await makePartner(label)
      await subscribeProducer(producer.id)
      const design = (
        await post("/partners/designs", { name: `Top ${label} ${unique}`, description: "x", design_type: "Original", priority: "High" }, producer.headers)
      ).data.design.id as string
      return { ...producer, design }
    }

    const attach = (producer: { design: string; headers: any }, body: any) =>
      attempt(api.post(`/partners/designs/${producer.design}/jyt-materials`, body, producer.headers))

    const setOnAccount = (partnerId: string, data: any) => api.put(`/admin/partners/${partnerId}`, data, adminHeaders)

    beforeEach(async () => {
      unique = Date.now()
      await createAdminUser(getContainer())
      await ensureHouseStoreRegion(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    /** Producer on account with 10 m sent to a maker; returns the line. */
    const sentToMaker = async (label: string) => {
      const jytWh = await makeLocation("JYT WH", true)
      const makerWh = await makeLocation("Maker WH", false)
      const silk = await makeMaterial(`Silk ${label}`, 400)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makePartner(`mk-${label}`)
      await linkWarehouse(maker.id, makerWh)
      const p = await makeProducer(label)
      await setOnAccount(p.id, { materials_on_account: true, materials_on_account_limit: 50000 })
      const res = await attach(p, { inventory_item_id: silk, quantity: 10, maker_partner_id: maker.id })
      expect(res.status).toBe(201)
      return { p, maker, silk, jytWh, makerWh, line: res.data.material }
    }
    const count = (maker: any, lineId: string, counted: number) =>
      attempt(api.post(`/partners/incoming-materials/${lineId}/receive`, { counted, photos: ["https://example.com/c.jpg"] }, maker.headers))
    const withdraw = (p: any, lineId: string) => attempt(api.delete(`/partners/designs/${p.design}/jyt-materials/${lineId}`, p.headers))

    it("fabric counted in at the maker cannot be withdrawn while their run is open", async () => {
      const { p, maker, line } = await sentToMaker("inuse")
      expect((await count(maker, line.id, 10)).status).toBe(200)
      const run = await post("/admin/production-runs", { design_id: p.design, partner_id: maker.id, quantity: 4 }, adminHeaders)
      const runId = run.data.production_run.id as string

      const refused = await withdraw(p, line.id)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/run is still open/)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      expect((await svc.retrievePurchaseBillMaterial(line.id)).status).toBe("active")
      expect(await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id, reason: "material_withdrawn" })).toHaveLength(0)

      // The run is cancelled: nothing holds the fabric any more.
      const runService: any = getContainer().resolve("production_runs")
      await runService.updateProductionRuns({ id: runId, status: "cancelled" })
      expect((await withdraw(p, line.id)).status).toBe(200)
    })

    it("after a free replacement, the original line cannot be withdrawn for full credit", async () => {
      const { p, maker, line } = await sentToMaker("repl")
      expect((await count(maker, line.id, 10)).status).toBe(200)
      await post(
        `/admin/purchase-bill-materials/${line.id}/quality-failure`,
        { failed_quantity: 2, remedy: "replace", notes: "holes" },
        adminHeaders
      )
      const refused = await withdraw(p, line.id)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/replaced part of this fabric/)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      expect(await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id, reason: "material_withdrawn" })).toHaveLength(0)
    })

    it("the lapse sweep never lapses a line that was paid for in between", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Tussar lapse", 1000)
      await stockItemAt(silk, jytWh, 10)
      const p = await makeProducer("paidbetween")
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const line = (await attach(p, { inventory_item_id: silk, quantity: 4 })).data.material
      // The sweep read the line as unpaid; the webhook then recorded the money.
      const [pending] = await svc.listPurchaseBillPayments({ bill_id: line.bill_id, status: "pending" })
      await svc.updatePurchaseBillPayments({ id: pending.id, status: "paid", paid_at: new Date() })
      await activateBillMaterials(getContainer(), line.bill_id)

      await expect(withdrawMaterialLine(getContainer(), { line_id: line.id, by: "system", lapsed: true })).rejects.toThrow(/paid for meanwhile/)
      expect((await svc.retrievePurchaseBillMaterial(line.id)).status).toBe("active")
      expect((await svc.retrievePurchaseBill(line.bill_id)).status).not.toBe("cancelled")
      expect(await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(0)
      expect(await reservedAt(silk, jytWh)).toBeCloseTo(4)
    })

    it("a double tap on the maker's count moves the stock and books the short credit once", async () => {
      const { maker, silk, makerWh, line } = await sentToMaker("double")
      const [a, b] = await Promise.all([count(maker, line.id, 9), count(maker, line.id, 9)])
      expect([a.status, b.status].sort()).toEqual([200, 400])
      expect((await level(silk, makerWh)).stocked).toBeCloseTo(9)
      expect(await reservedAt(silk, makerWh)).toBeCloseTo(9)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const credits: any[] = await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id, reason: "material_short", status: "active" })
      expect(credits).toHaveLength(1)

      // JYT corrects the count, and the tap lands twice: still ONE live credit.
      const recount = () =>
        attempt(api.post(`/admin/purchase-bill-materials/${line.id}/receipt`, { counted: 8, photos: ["https://example.com/r.jpg"], notes: "JYT recount" }, adminHeaders))
      const [r1, r2] = await Promise.all([recount(), recount(), recount()])
      expect(r1.status).toBe(200)
      expect(r2.status).toBe(200)
      const live: any[] = await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id, reason: "material_short", status: "active" })
      expect(live).toHaveLength(1)
      expect((await level(silk, makerWh)).stocked).toBeCloseTo(9)
    })

    it("the courier's Delivered scan counts JYT fabric in through its bill line", async () => {
      const { silk, jytWh, makerWh, line } = await sentToMaker("courier")
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const transferId = (await svc.retrievePurchaseBillMaterial(line.id)).transfer_id
      expect(transferId).toBeTruthy()
      const awb = `HARD${unique}`
      const fulfilled: any = getContainer().resolve(FULLFILLED_ORDERS_MODULE)
      await fulfilled.createInventoryShipments([
        {
          carrier: "delhivery",
          awb,
          tracking_number: awb,
          status: "in_transit",
          metadata: { context: "goods_transfer", goods_transfer_id: transferId, auto_receive_on_delivery: true },
        },
      ])
      const out = await syncInventoryShipmentTracking(getContainer() as any, {
        tracking: { carrier: "delhivery", awb, current_status: "Delivered", current_status_code: null as any, estimated_delivery: null as any },
      })
      expect(out.auto_received_transfer_id).toBe(transferId)
      const after = await svc.retrievePurchaseBillMaterial(line.id)
      expect(after.received_at).toBeTruthy()
      expect(Number(after.accepted_quantity)).toBeCloseTo(10)
      expect(after.location_id).toBe(makerWh)
      // The hold followed the fabric.
      expect(await reservedAt(silk, makerWh)).toBeCloseTo(10)
      expect(await reservedAt(silk, jytWh)).toBe(0)
    })

    it("the maker route refuses a partner who is neither on the design's job nor an open maker", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Linen who", 400)
      await stockItemAt(silk, jytWh, 20)
      const stranger = await makePartner("stranger")
      await linkWarehouse(stranger.id, await makeLocation("Stranger WH", false))
      const p = await makeProducer("who")
      await setOnAccount(p.id, { materials_on_account: true, materials_on_account_limit: 50000 })
      const line = (await attach(p, { inventory_item_id: silk, quantity: 5 })).data.material
      const res = await attempt(
        api.post(`/partners/designs/${p.design}/jyt-materials/${line.id}/maker`, { maker_partner_id: stranger.id }, p.headers)
      )
      expect(res.status).toBe(400)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      expect((await svc.retrievePurchaseBillMaterial(line.id)).maker_partner_id).toBeNull()
    })
    it("a paid maker job held by an unpaid JYT line goes out once that line lapses", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Chanderi held", 500)
      await stockItemAt(silk, jytWh, 10)
      const maker = await makePartner("heldmaker")
      await linkWarehouse(maker.id, await makeLocation("Held maker WH", false))
      await createCapabilityRateWorkflow(getContainer()).run({
        input: {
          partner_id: maker.id,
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
      const p = await makeProducer("held")
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)

      // Fabric attached but never paid for: it holds the maker's job.
      const unpaid = (await attach(p, { inventory_item_id: silk, quantity: 4 })).data.material
      const req = (await post(`/partners/designs/${p.design}/estimate-requests`, { maker_ids: [maker.id], facets: { technique: "stitching", quantity: 6 } }, p.headers))
        .data.estimate_request
      await post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
      const accepted = await post(
        `/partners/designs/${p.design}/estimate-requests/${req.id}/accept`,
        { response_id: req.estimates[0].response_id, payment_mode: "full" },
        p.headers
      )
      const billId = accepted.data.bill.id as string
      const [pending] = await svc.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
      const paid = await processPayuLinkWebhook(
        getContainer(),
        { status: "success", udf1: `pbill:${pending.id}`, txnid: `T-${pending.id}` },
        { verifyTransaction: (async (_t?: string, _m?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })) as any }
      )
      expect(paid.completed).toBe(true)
      const [held] = await svc.listPurchaseBillJobs({ bill_id: billId })
      expect(held.status).toBe("awaiting_payment")

      // The unpaid fabric lapses: nothing holds the job any more, so it goes.
      expect(await lapseExpiredMaterialHolds(getContainer(), new Date(Date.now() + 8 * 86400000))).toContain(unpaid.id)
      const [job] = await svc.listPurchaseBillJobs({ bill_id: billId })
      expect(job.status).toBe("sent")
      expect(job.production_run_id).toBeTruthy()
    })
  })
})
