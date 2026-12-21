/**
 * #2990 — JYT as one more supplier in a producer's "Buy materials".
 *
 * What must hold (founder rules, 2026-12-21):
 * - JYT offers raw materials WITH a unit cost at a JYT location; no cost = not offered;
 * - attaching makes the design's material line, a reservation, and a bill line
 *   with cost, 10% fee and GST apart; never more than stocked minus reserved;
 * - two producers taking the last metres at the same moment: only one wins;
 * - a trusted partner attaches on account, with NO default limit, and is
 *   refused over the limit — also when two attaches race;
 * - an unpaid hold lapses and frees the stock; a paid line withdrawn becomes a credit;
 * - JYT stock earmarked at a maker's warehouse: offered only to its producer;
 *   the maker's count lowers the producer's bill when short; consumption by
 *   the run at that warehouse comes off stock (it used to be skipped).
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import DesignInventoryLink from "../../src/links/design-inventory-link"
import { activateBillMaterials, lapseExpiredMaterialHolds, materialHoldForJob } from "../../src/lib/jyt-materials"
import { buyableItemIds } from "../../src/lib/partner-trade"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("JYT materials for producers (#2990)", () => {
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
      const email = `jytmat-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `JytMat ${label} ${unique}`, handle: `jytmat-${label}-${unique}`, admin: { email, first_name: "J", last_name: "M" } },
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
    const makeMaterial = async (title: string, unitCost?: number) => {
      const id = (await post("/admin/inventory-items", { title, sku: `${title}-${unique}`.replace(/\s+/g, "-") }, adminHeaders)).data
        .inventory_item.id as string
      await post(
        `/admin/inventory-items/${id}/rawmaterials`,
        {
          rawMaterialData: {
            name: title,
            composition: "100% test fibre",
            unit_of_measure: "Meter",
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

    it("offers only costed JYT stock and attaches it: design line, hold and a bill line with cost, fee and GST apart", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Matka silk", 400)
      const plain = await makeMaterial("Uncosted cotton")
      await stockItemAt(silk, jytWh, 20)
      await stockItemAt(plain, jytWh, 50)
      const producer = await makeProducer("p1")

      const offers = (await api.get("/partners/purchases/jyt-materials", producer.headers)).data
      expect(offers.available).toBe(true)
      expect(offers.fee_bps).toBe(1000)
      const ids = offers.materials.map((m: any) => m.id)
      expect(ids).toContain(silk)
      expect(ids).not.toContain(plain)
      const row = offers.materials.find((m: any) => m.id === silk)
      expect(row).toMatchObject({ unit_price: 400, currency_code: "inr", supplier: { id: "jyt" }, jyt: { source: "jyt_location", available_quantity: 20 } })

      // No cost = not offered, and not attachable either.
      const refusedPlain = await attach(producer, { inventory_item_id: plain, quantity: 1 })
      expect(refusedPlain.status).toBe(404)

      const res = await attach(producer, { inventory_item_id: silk, quantity: 12.5 })
      expect(res.status).toBe(201)
      const line = res.data.material
      expect(line).toMatchObject({
        status: "awaiting_payment",
        terms: "prepaid",
        quantity: 12.5,
        unit_cost: 400,
        fee_bps: 1000,
        cost_amount: 5000,
        fee_amount: 500,
        gst_amount: 275,
        amount: 5775,
        where: "at_jyt",
      })
      expect(line.expires_at).toBeTruthy()

      // Read the rows back: hold, bill, design line.
      expect(await reservedAt(silk, jytWh)).toBeCloseTo(12.5)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const bill = await svc.retrievePurchaseBill(line.bill_id, { relations: ["payments"] })
      expect(Number(bill.total)).toBe(5775)
      expect(bill.buyer_partner_id).toBe(producer.id)
      expect(bill.status).toBe("awaiting_payment")
      expect(bill.payments.filter((p: any) => p.status === "pending")).toHaveLength(1)
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data: links } = await query.graph({
        entity: DesignInventoryLink.entryPoint,
        fields: ["planned_quantity", "location_id"],
        filters: { design_id: producer.design, inventory_item_id: silk },
      })
      expect(Number(links[0].planned_quantity)).toBeCloseTo(12.5)
      expect(links[0].location_id).toBe(jytWh)

      // Never more than stocked minus reserved.
      const again = await attach(producer, { inventory_item_id: silk, quantity: 8 })
      expect(again.status).toBe(400)
      expect(again.data.message).toMatch(/Only 7\.5 meter is available/)

      // The bill shows the line.
      const billView = (await api.get(`/partners/purchase-bills/${line.bill_id}`, producer.headers)).data
      const shown = billView.bill.materials
      expect(shown).toHaveLength(1)
      expect(shown[0]).toMatchObject({ cost_amount: 5000, fee_amount: 500, gst_amount: 275 })
    })

    it("two producers taking the last metres at the same moment: only one wins", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Eri silk", 300)
      await stockItemAt(silk, jytWh, 10)
      const a = await makeProducer("ra")
      const b = await makeProducer("rb")

      const results = await Promise.all([attach(a, { inventory_item_id: silk, quantity: 7 }), attach(b, { inventory_item_id: silk, quantity: 7 })])
      const statuses = results.map((r) => r.status).sort()
      expect(statuses).toEqual([201, 400])
      expect(await reservedAt(silk, jytWh)).toBeCloseTo(7)

      // The loser left nothing behind: no line, no bill.
      const loser = results.find((r) => r.status === 400)!
      expect(loser.data.message).toMatch(/available|taken/)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const lines: any[] = await svc.listPurchaseBillMaterials({ inventory_item_id: silk }, { withDeleted: false })
      expect(lines).toHaveLength(1)
    })

    it("on account: no limit = refused, within the limit = at once, over it = refused, also when two race", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Tussar", 400)
      const linen = await makeMaterial("Linen", 400)
      await stockItemAt(silk, jytWh, 100)
      await stockItemAt(linen, jytWh, 100)
      const p = await makeProducer("trusted")

      // Not trusted: asking for on account is refused in plain words.
      const notTrusted = await attach(p, { inventory_item_id: silk, quantity: 1, terms: "on_account" })
      expect(notTrusted.status).toBe(400)
      expect(notTrusted.data.message).toMatch(/pays for materials before/)

      // Trusted, but NO limit set: refused.
      await setOnAccount(p.id, { materials_on_account: true })
      const noLimit = await attach(p, { inventory_item_id: silk, quantity: 1 })
      expect(noLimit.status).toBe(400)
      expect(noLimit.data.message).toMatch(/has not set your limit/)

      // Limit ₹10,000. Two attaches of ₹5,775 each race: only one fits. Two
      // DIFFERENT materials, so the stock lock cannot be what serialises them.
      await setOnAccount(p.id, { materials_on_account_limit: 10000 })
      const raced = await Promise.all([
        attach(p, { inventory_item_id: silk, quantity: 12.5 }),
        attach(p, { inventory_item_id: linen, quantity: 12.5 }),
      ])
      expect(raced.map((r) => r.status).sort()).toEqual([201, 400])
      const won = raced.find((r) => r.status === 201)!.data.material
      expect(won).toMatchObject({ status: "active", terms: "on_account", amount: 5775 })
      expect(won.expires_at).toBeNull()
      expect(raced.find((r) => r.status === 400)!.data.message).toMatch(/over your limit of ₹10,000/)

      // Still billed: never free.
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const bill = await svc.retrievePurchaseBill(won.bill_id)
      expect(Number(bill.total)).toBe(5775)

      // The listing says what is owed.
      const offers = (await api.get("/partners/purchases/jyt-materials", p.headers)).data
      expect(offers.on_account).toEqual({ enabled: true, limit: 10000, outstanding: 5775 })

      // Withdrawn before anything was cut: the unpaid on-account bill is closed.
      const del = await attempt(api.delete(`/partners/designs/${p.design}/jyt-materials/${won.id}`, p.headers))
      expect(del.status).toBe(200)
      expect((await svc.retrievePurchaseBill(won.bill_id)).status).toBe("cancelled")
      expect(await reservedAt(silk, jytWh) + (await reservedAt(linen, jytWh))).toBe(0)
    })

    it("an unpaid hold lapses and frees the stock; a paid line withdrawn becomes a credit", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Muga", 1000)
      await stockItemAt(silk, jytWh, 10)
      const p = await makeProducer("lapse")
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)

      const first = (await attach(p, { inventory_item_id: silk, quantity: 4 })).data.material
      expect(await reservedAt(silk, jytWh)).toBeCloseTo(4)
      // Unpaid: a maker's job on this design does not go out.
      expect(await materialHoldForJob(getContainer(), { design_id: p.design, maker_partner_id: "any_maker" }, { assign: false })).toBe(
        "material_unpaid"
      )
      const lapsed = await lapseExpiredMaterialHolds(getContainer(), new Date(Date.now() + 8 * 86400000))
      expect(lapsed).toContain(first.id)
      expect((await svc.retrievePurchaseBillMaterial(first.id)).status).toBe("lapsed")
      expect((await svc.retrievePurchaseBill(first.bill_id)).status).toBe("cancelled")
      expect(await reservedAt(silk, jytWh)).toBe(0)

      // Paid (recorded as the PayU settle would), then withdrawn: credit, never a refund.
      const second = (await attach(p, { inventory_item_id: silk, quantity: 2 })).data.material
      const [pending] = await svc.listPurchaseBillPayments({ bill_id: second.bill_id, status: "pending" })
      await svc.updatePurchaseBillPayments({ id: pending.id, status: "paid", paid_at: new Date() })
      await activateBillMaterials(getContainer(), second.bill_id)
      expect((await svc.retrievePurchaseBillMaterial(second.id)).status).toBe("active")

      const del = await attempt(api.delete(`/partners/designs/${p.design}/jyt-materials/${second.id}`, p.headers))
      expect(del.status).toBe(200)
      expect(del.data.withdrawn).toMatchObject({ status: "cancelled", credited: second.amount })
      const adjustments: any[] = await svc.listPurchaseBillAdjustments({ bill_id: second.bill_id })
      expect(adjustments).toEqual([expect.objectContaining({ kind: "credit", reason: "material_withdrawn", purchase_bill_material_id: second.id })])
      expect(adjustments.filter((a) => a.kind === "refund")).toHaveLength(0)
      expect(await reservedAt(silk, jytWh)).toBe(0)
    })

    it("JYT stock earmarked at a maker: only its producer sees it, it is usable at once, and cutting deducts it", async () => {
      const makerWh = await makeLocation("Maker WH", false)
      const silk = await makeMaterial("Chanderi", 500)
      const maker = await makePartner("maker")
      await linkWarehouse(maker.id, makerWh)
      // JYT bought 10 m straight into the maker's warehouse (an ordinary inventory order).
      await stockItemAt(silk, makerWh, 10)

      const p = await makeProducer("owner")
      const other = await makeProducer("other")
      await setOnAccount(p.id, { materials_on_account: true, materials_on_account_limit: 50000 })

      const earmark = (
        await post(
          "/admin/material-earmarks",
          { inventory_item_id: silk, holder_partner_id: maker.id, held_for_partner_id: p.id, quantity: 10 },
          adminHeaders
        )
      ).data.earmark
      expect(await reservedAt(silk, makerWh)).toBeCloseTo(10)

      // Offered to its producer only.
      const mine = (await api.get("/partners/purchases/jyt-materials", p.headers)).data.materials
      expect(mine.find((m: any) => m.id === silk)).toMatchObject({ jyt: { source: "earmark", earmark_id: earmark.id, at_maker: true } })
      const theirs = (await api.get("/partners/purchases/jyt-materials", other.headers)).data.materials
      expect(theirs.map((m: any) => m.id)).not.toContain(silk)
      const stolen = await attach(other, { inventory_item_id: silk, quantity: 1, earmark_id: earmark.id })
      expect(stolen.status).toBe(404)

      // Another maker than the one holding it: refused, never moved by itself.
      const elsewhere = await attach(p, { inventory_item_id: silk, quantity: 6, earmark_id: earmark.id, maker_partner_id: other.id })
      expect(elsewhere.status).toBe(400)
      expect(elsewhere.data.message).toMatch(/another maker's warehouse/)

      // Attached on account: usable at once at the maker.
      const res = await attach(p, { inventory_item_id: silk, quantity: 6, earmark_id: earmark.id })
      expect(res.status).toBe(201)
      expect(res.data.material).toMatchObject({ status: "active", where: "at_maker", maker: { id: maker.id } })

      // A run at the maker cuts 4 m: it comes off the maker's shelf now.
      const run = await post("/admin/production-runs", { design_id: p.design, partner_id: maker.id, quantity: 2 }, adminHeaders)
      const runId = run.data.production_run.id as string
      const runService: any = getContainer().resolve("production_runs")
      await runService.updateProductionRuns({ id: runId, status: "in_progress" })
      const done = await post(
        `/admin/production-runs/${runId}/complete`,
        {
          produced_quantity: 2,
          partner_cost_estimate: 500,
          cost_type: "per_unit",
          consumptions: [{ inventory_item_id: silk, quantity: 4, quantity_basis: "total", unit_cost: 500, unit_of_measure: "Meter" }],
        },
        adminHeaders
      )
      expect(done.status).toBe(200)

      let stocked = NaN
      for (let i = 0; i < 40; i++) {
        stocked = (await level(silk, makerWh)).stocked
        if (Math.abs(stocked - 6) < 1e-9) break
        await new Promise((r) => setTimeout(r, 250))
      }
      expect(stocked).toBeCloseTo(6, 6)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      expect(Number((await svc.retrievePurchaseBillMaterial(res.data.material.id)).consumed_quantity)).toBeCloseTo(4)
      // The hold shrank with the cloth: nothing reads as reserved that is not there.
      expect(await reservedAt(silk, makerWh)).toBeCloseTo(6)
    })

    it("fabric sent from a JYT shelf: the maker counts it in with a photo; short lowers the producer's bill", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const makerWh = await makeLocation("Maker WH", false)
      const silk = await makeMaterial("Kota doria", 400)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makePartner("stitch")
      await linkWarehouse(maker.id, makerWh)
      const p = await makeProducer("sender")
      await setOnAccount(p.id, { materials_on_account: true, materials_on_account_limit: 50000 })

      const res = await attach(p, { inventory_item_id: silk, quantity: 10, maker_partner_id: maker.id })
      expect(res.status).toBe(201)
      const line = res.data.material
      expect(line).toMatchObject({ status: "active", where: "on_the_way", amount: 4620 })

      // Paid (on account) but not counted in yet: the maker's job still waits.
      const job = { design_id: p.design, maker_partner_id: maker.id }
      expect(await materialHoldForJob(getContainer(), job)).toBe("material_not_at_maker")

      const incoming = (await api.get("/partners/incoming-materials", maker.headers)).data.incoming_materials
      expect(incoming.map((m: any) => m.id)).toEqual([line.id])
      // The maker sees quantities, not the producer's prices.
      expect(incoming[0].amount).toBeUndefined()

      // A count with no photo is refused.
      const noPhoto = await attempt(api.post(`/partners/incoming-materials/${line.id}/receive`, { counted: 10, photos: [] }, maker.headers))
      expect(noPhoto.status).toBe(400)

      const counted = await post(
        `/partners/incoming-materials/${line.id}/receive`,
        { counted: 9, photos: ["https://example.com/count.jpg"], notes: "one metre short" },
        maker.headers
      )
      expect(counted.data).toMatchObject({ accepted_quantity: 9, shortfall_quantity: 1 })

      expect((await level(silk, makerWh)).stocked).toBeCloseTo(9)
      expect(await reservedAt(silk, makerWh)).toBeCloseTo(9)
      expect(await reservedAt(silk, jytWh)).toBe(0)
      // Counted in at the maker: the job may go.
      expect(await materialHoldForJob(getContainer(), job)).toBeNull()

      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const after = await svc.retrievePurchaseBillMaterial(line.id)
      expect(after.shortfall_status).toBe("open")
      const credits: any[] = await svc.listPurchaseBillAdjustments({ bill_id: line.bill_id, status: "active" })
      // 9 m: 3600 + 360 + 198 = 4158 → 462 off.
      expect(credits).toEqual([expect.objectContaining({ kind: "credit", reason: "material_short", purchase_bill_material_id: line.id })])
      expect(Number(credits[0].amount)).toBe(462)

      // Counted once: a second count by the maker is refused.
      const twice = await attempt(
        api.post(`/partners/incoming-materials/${line.id}/receive`, { counted: 10, photos: ["https://example.com/x.jpg"] }, maker.headers)
      )
      expect(twice.status).toBe(400)

      // The fabric is held for the producer at the maker: not on the maker's sale list.
      expect((await buyableItemIds(getContainer(), maker.id, [silk])).has(silk)).toBe(false)
    })
  })
})
