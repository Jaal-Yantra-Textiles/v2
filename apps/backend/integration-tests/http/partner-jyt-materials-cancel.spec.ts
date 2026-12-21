/**
 * #2990 — JYT materials: the maker's count with bad fabric, and what happens
 * to the hold and the bill when the work is called off.
 *
 * What must hold (founder, 2026-12-21):
 * - the maker counts fabric in once, with a photo; bad fabric is counted but
 *   not accepted, and comes off the producer's bill; another maker cannot
 *   count someone else's delivery;
 * - a run cancelled BEFORE cutting releases the hold: an unpaid line is
 *   withdrawn (bill cancelled), a paid line becomes a CREDIT (never a refund);
 * - fabric already counted in at the maker stays held there for JYT (it must
 *   never read as the maker's own);
 * - fabric some of which was cut is never released on a guess: flagged;
 * - while another run of the design is open at that maker, nothing is touched;
 * - removing the design releases its lines the same way.
 *
 * All names and figures are made up.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import DesignInventoryLink from "../../src/links/design-inventory-link"
import { activateBillMaterials, releaseRunMaterialsOnCancel } from "../../src/lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"
const PHOTO = "https://example.com/count.jpg"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("JYT materials: maker's count and cancel (#2990)", () => {
    let adminHeaders: any
    let unique: number

    const post = async (url: string, body: any, cfg?: any) => {
      try {
        return await api.post(url, body, cfg)
      } catch (err: any) {
        throw new Error(`POST ${url} failed: ${err?.response?.status} ${JSON.stringify(err?.response?.data)}`)
      }
    }
    const attempt = (p: Promise<any>) => p.catch((e: any) => e.response)
    const svc = (): any => getContainer().resolve(ORDER_INVENTORY_MODULE)

    const makePartner = async (label: string) => {
      const email = `jytcancel-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `JytCancel ${label} ${unique}`, handle: `jytcancel-${label}-${unique}`, admin: { email, first_name: "J", last_name: "C" } },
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

    const makeMaker = async (label: string) => {
      const maker = await makePartner(label)
      const warehouse = await makeLocation(`Maker WH ${label}`, false)
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create([{ [PARTNER_MODULE]: { partner_id: maker.id }, [Modules.STOCK_LOCATION]: { stock_location_id: warehouse } }])
      return { ...maker, warehouse }
    }

    const makeMaterial = async (title: string, unitCost: number) => {
      const id = (await post("/admin/inventory-items", { title, sku: `${title}-${unique}`.replace(/\s+/g, "-") }, adminHeaders)).data
        .inventory_item.id as string
      await post(
        `/admin/inventory-items/${id}/rawmaterials`,
        { rawMaterialData: { name: title, composition: "100% test fibre", unit_of_measure: "Meter", unit_cost: unitCost, cost_currency: "inr" } },
        adminHeaders
      )
      return id
    }

    const stockItemAt = async (itemId: string, locationId: string, qty: number) => {
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      await inv.createInventoryLevels([{ inventory_item_id: itemId, location_id: locationId, stocked_quantity: qty }])
    }

    /** Read the level back: what stands there and how much of it is held. */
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

    const designLinks = async (designId: string, itemId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: DesignInventoryLink.entryPoint,
        fields: ["planned_quantity"],
        filters: { design_id: designId, inventory_item_id: itemId },
      })
      return data ?? []
    }

    const makeProducer = async (label: string) => {
      const producer = await makePartner(label)
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({
        name: `Producer ${unique}`,
        slug: `producer-${unique}-${Math.random().toString(36).slice(2, 7)}`,
        price: 2000,
        currency_code: "inr",
        features: { producer: true },
      })
      await plans.createPartnerSubscriptions({ partner_id: producer.id, plan_id: plan.id, status: "active", current_period_start: new Date() })
      const design = (
        await post("/partners/designs", { name: `Top ${label} ${unique}`, description: "x", design_type: "Original", priority: "High" }, producer.headers)
      ).data.design.id as string
      return { ...producer, design }
    }

    const attach = (producer: { design: string; headers: any }, body: any) =>
      attempt(api.post(`/partners/designs/${producer.design}/jyt-materials`, body, producer.headers))

    /** Recorded as the PayU settle would. */
    const pay = async (line: any) => {
      const [pending] = await svc().listPurchaseBillPayments({ bill_id: line.bill_id, status: "pending" })
      await svc().updatePurchaseBillPayments({ id: pending.id, status: "paid", paid_at: new Date() })
      await activateBillMaterials(getContainer(), line.bill_id)
    }

    const makeRun = async (designId: string, makerId: string) =>
      (await post("/admin/production-runs", { design_id: designId, partner_id: makerId, quantity: 1 }, adminHeaders)).data.production_run.id as string

    const cancelRun = (runId: string) => post(`/admin/production-runs/${runId}/cancel`, { reason: "called off" }, adminHeaders)

    /** The cancel is heard by a subscriber: wait for the line to leave `from`. */
    const waitForLine = async (lineId: string, until: (line: any) => boolean) => {
      let line: any = null
      for (let i = 0; i < 60; i++) {
        line = await svc().retrievePurchaseBillMaterial(lineId)
        if (until(line)) break
        await new Promise((r) => setTimeout(r, 250))
      }
      return line
    }

    beforeEach(async () => {
      unique = Date.now()
      await createAdminUser(getContainer())
      await ensureHouseStoreRegion(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("the maker counts fabric in once: bad fabric is counted but not accepted, and only the maker it was sent to may count", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Count silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("stitch")
      const stranger = await makeMaker("other")
      const p = await makeProducer("counted")

      const line = (await attach(p, { inventory_item_id: silk, quantity: 10, maker_partner_id: maker.id })).data.material
      // 10 m: 2000 + 200 fee + 110 GST.
      expect(line).toMatchObject({ status: "awaiting_payment", amount: 2310 })

      // Not paid yet: nothing is on its way, so there is nothing for the maker to count.
      expect((await api.get("/partners/incoming-materials", maker.headers)).data.incoming_materials).toEqual([])
      await pay(line)

      const incoming = (await api.get("/partners/incoming-materials", maker.headers)).data.incoming_materials
      expect(incoming).toEqual([expect.objectContaining({ id: line.id, quantity: 10, received_at: null })])
      // What the producer pays is not the maker's business.
      expect(JSON.stringify(incoming)).not.toMatch(/amount|unit_cost|fee/)
      // Someone else's delivery: not listed, and reads as missing.
      expect((await api.get("/partners/incoming-materials", stranger.headers)).data.incoming_materials).toEqual([])
      const notYours = await attempt(api.post(`/partners/incoming-materials/${line.id}/receive`, { counted: 10, photos: [PHOTO] }, stranger.headers))
      expect(notYours.status).toBe(404)
      expect((await level(silk, maker.warehouse)).stocked).toBe(0)

      // Damaged cannot be more than what was counted.
      const nonsense = await attempt(
        api.post(`/partners/incoming-materials/${line.id}/receive`, { counted: 2, damaged: 3, photos: [PHOTO] }, maker.headers)
      )
      expect(nonsense.status).toBe(400)

      // All 10 m arrived, 2 m of it bad.
      const counted = await post(
        `/partners/incoming-materials/${line.id}/receive`,
        { counted: 10, damaged: 2, photos: [PHOTO], notes: "two metres stained" },
        maker.headers
      )
      expect(counted.data).toMatchObject({ accepted_quantity: 8, shortfall_quantity: 2 })
      // No money in the maker's answer.
      expect(JSON.stringify(counted.data)).not.toMatch(/credit|amount/)

      // Read back: everything that arrived stands at the maker, only the good 8 m is held for the design.
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 10 })
      expect(await reservedAt(silk, maker.warehouse)).toBeCloseTo(8)
      expect(await level(silk, jytWh)).toMatchObject({ stocked: 10 })
      expect(await reservedAt(silk, jytWh)).toBe(0)

      // 8 m: 1600 + 160 + 88 = 1848, so 462 comes off the producer's bill.
      const credits: any[] = await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id, status: "active" })
      expect(credits).toEqual([expect.objectContaining({ kind: "credit", reason: "material_short", purchase_bill_material_id: line.id })])
      expect(Number(credits[0].amount)).toBe(462)
      const after = await svc().retrievePurchaseBillMaterial(line.id)
      expect(after.shortfall_status).toBe("open")
      expect(after.receipt).toMatchObject({ counted: 10, damaged: 2, photos: [PHOTO], by_type: "partner" })

      // The list shows it as counted; a second count is refused.
      const all = (await api.get("/partners/incoming-materials?all=true", maker.headers)).data.incoming_materials
      expect(all).toEqual([expect.objectContaining({ id: line.id, accepted_quantity: 8 })])
      expect((await api.get("/partners/incoming-materials", maker.headers)).data.incoming_materials).toEqual([])
      const twice = await attempt(api.post(`/partners/incoming-materials/${line.id}/receive`, { counted: 10, photos: [PHOTO] }, maker.headers))
      expect(twice.status).toBe(400)
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 10 })
    })

    it("a run cancelled before cutting: an unpaid line is withdrawn and its bill cancelled; the stock is free again", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Unpaid silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("m1")
      const p = await makeProducer("unpaid")

      const line = (await attach(p, { inventory_item_id: silk, quantity: 5, maker_partner_id: maker.id })).data.material
      expect(line.status).toBe("awaiting_payment")
      expect(await reservedAt(silk, jytWh)).toBeCloseTo(5)
      expect(await designLinks(p.design, silk)).toHaveLength(1)

      const runId = await makeRun(p.design, maker.id)
      await cancelRun(runId)

      const after = await waitForLine(line.id, (l) => l.status !== "awaiting_payment")
      expect(after.status).toBe("cancelled")
      expect((await svc().retrievePurchaseBill(line.bill_id)).status).toBe("cancelled")
      // Nothing was paid, so nothing is credited.
      expect(await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(0)
      expect(await svc().listPurchaseBillPayments({ bill_id: line.bill_id, status: "pending" })).toHaveLength(0)
      // Read back: nothing held, nothing moved, and the design no longer lists it.
      expect(await reservedAt(silk, jytWh)).toBe(0)
      expect(await level(silk, jytWh)).toMatchObject({ stocked: 20, reserved: 0 })
      expect(await designLinks(p.design, silk)).toHaveLength(0)
      // The producer can take it again.
      const offer = (await api.get("/partners/purchases/jyt-materials", p.headers)).data.materials.find((m: any) => m.id === silk)
      expect(offer.jyt.available_quantity).toBe(20)
    })

    it("a run cancelled before cutting: a PAID line on its way becomes a credit, never a refund, and the fabric stays JYT's", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Paid silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("m2")
      const p = await makeProducer("paid")

      const line = (await attach(p, { inventory_item_id: silk, quantity: 5, maker_partner_id: maker.id })).data.material
      // 5 m: 1000 + 100 + 55.
      expect(line.amount).toBe(1155)
      await pay(line)
      const onTheWay = await svc().retrievePurchaseBillMaterial(line.id)
      expect(onTheWay.status).toBe("active")
      expect(onTheWay.transfer_id).toBeTruthy()

      const runId = await makeRun(p.design, maker.id)
      await cancelRun(runId)

      const after = await waitForLine(line.id, (l) => l.status !== "active")
      expect(after.status).toBe("cancelled")
      const adjustments: any[] = await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })
      expect(adjustments).toEqual([expect.objectContaining({ kind: "credit", reason: "material_withdrawn", purchase_bill_material_id: line.id })])
      expect(Number(adjustments[0].amount)).toBe(1155)
      expect(adjustments.filter((a) => a.kind === "refund")).toHaveLength(0)
      // The money stays recorded as paid: a credit, not money sent back.
      const payments: any[] = await svc().listPurchaseBillPayments({ bill_id: line.bill_id })
      expect(payments.map((x) => x.status)).toEqual(["paid"])
      // Read back: the fabric never reached the maker, and nothing is held any more.
      expect(await level(silk, jytWh)).toMatchObject({ stocked: 20, reserved: 0 })
      expect(await reservedAt(silk, jytWh)).toBe(0)
      expect((await level(silk, maker.warehouse)).stocked).toBe(0)
      // The maker has nothing left to count in.
      expect((await api.get("/partners/incoming-materials", maker.headers)).data.incoming_materials).toEqual([])
      // Hearing the cancel twice changes nothing.
      expect(await releaseRunMaterialsOnCancel(getContainer(), runId)).toEqual([])
      expect(await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(1)
    })

    it("fabric already counted in at the maker: the line is credited, and the fabric stays held there for JYT", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Arrived silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("m3")
      const p = await makeProducer("arrived")
      await api.put(`/admin/partners/${p.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, adminHeaders)

      const line = (await attach(p, { inventory_item_id: silk, quantity: 6, maker_partner_id: maker.id })).data.material
      expect(line).toMatchObject({ status: "active", terms: "on_account", amount: 1386 })
      await post(`/partners/incoming-materials/${line.id}/receive`, { counted: 6, photos: [PHOTO] }, maker.headers)
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6 })
      expect(await reservedAt(silk, maker.warehouse)).toBeCloseTo(6)
      const owedBefore = (await api.get("/partners/purchases/jyt-materials", p.headers)).data.on_account.outstanding
      expect(owedBefore).toBe(1386)

      const runId = await makeRun(p.design, maker.id)
      await cancelRun(runId)

      const after = await waitForLine(line.id, (l) => l.status !== "active")
      expect(after.status).toBe("cancelled")
      // On account and nothing else on the bill: it is simply no longer owed.
      expect((await api.get("/partners/purchases/jyt-materials", p.headers)).data.on_account.outstanding).toBe(0)
      // Read back: the 6 m is still at the maker and still HELD (never the maker's own to sell or use).
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6 })
      expect(await reservedAt(silk, maker.warehouse)).toBeCloseTo(6)
      expect(await level(silk, jytWh)).toMatchObject({ stocked: 14 })
    })

    it("cut fabric is never released on a guess: the line stays, the hold stays, and it is flagged for an admin", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Cut silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("m4")
      const p = await makeProducer("cut")
      await api.put(`/admin/partners/${p.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, adminHeaders)

      const line = (await attach(p, { inventory_item_id: silk, quantity: 6, maker_partner_id: maker.id })).data.material
      await post(`/partners/incoming-materials/${line.id}/receive`, { counted: 6, photos: [PHOTO] }, maker.headers)
      // 2 m were cut before the run was called off.
      await svc().updatePurchaseBillMaterials({ id: line.id, consumed_quantity: 2 })

      const runId = await makeRun(p.design, maker.id)
      await cancelRun(runId)

      const after = await waitForLine(line.id, (l) => !!l.metadata?.cancel_review)
      expect(after.status).toBe("active")
      expect(after.metadata.cancel_review.reason).toMatch(/already cut/)
      expect(await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(0)
      expect(await reservedAt(silk, maker.warehouse)).toBeCloseTo(6)
      // Still owed in full until a person decides.
      expect((await api.get("/partners/purchases/jyt-materials", p.headers)).data.on_account.outstanding).toBe(1386)
      // The admin's list shows it as waiting for a look, with names.
      const flagged = (await api.get("/admin/purchase-bill-materials?needs_look=true", adminHeaders)).data.materials
      expect(flagged).toEqual([
        expect.objectContaining({ id: line.id, needs_look: "cancel", producer_name: expect.stringContaining("JytCancel cut"), maker: expect.objectContaining({ id: maker.id }) }),
      ])
    })

    it("while another run of the design is open at that maker, a cancelled run touches nothing", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Two run silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("m5")
      const p = await makeProducer("tworuns")

      const line = (await attach(p, { inventory_item_id: silk, quantity: 5, maker_partner_id: maker.id })).data.material
      const first = await makeRun(p.design, maker.id)
      const second = await makeRun(p.design, maker.id)
      await cancelRun(first)

      // Asked directly (the subscriber does the same): nothing to do while the second run is open.
      const runs: any = getContainer().resolve("production_runs")
      expect((await runs.retrieveProductionRun(first)).status).toBe("cancelled")
      expect(await releaseRunMaterialsOnCancel(getContainer(), first)).toEqual([expect.objectContaining({ line_id: line.id, action: "skip" })])
      await new Promise((r) => setTimeout(r, 1500))
      expect((await svc().retrievePurchaseBillMaterial(line.id)).status).toBe("awaiting_payment")
      expect(await reservedAt(silk, jytWh)).toBeCloseTo(5)
      // A run that is NOT cancelled releases nothing, whoever asks.
      expect(await releaseRunMaterialsOnCancel(getContainer(), second)).toEqual([])
      expect((await svc().retrievePurchaseBillMaterial(line.id)).status).toBe("awaiting_payment")

      // The last run goes too: now the hold is released.
      await cancelRun(second)
      const after = await waitForLine(line.id, (l) => l.status !== "awaiting_payment")
      expect(after.status).toBe("cancelled")
      expect(await reservedAt(silk, jytWh)).toBe(0)
    })

    it("one maker's cancelled run leaves the fabric meant for the design's other maker alone", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Stage silk", 200)
      const lining = await makeMaterial("Stage lining", 100)
      await stockItemAt(silk, jytWh, 20)
      await stockItemAt(lining, jytWh, 20)
      const stitcher = await makeMaker("stitcher")
      const embroiderer = await makeMaker("embroiderer")
      const p = await makeProducer("stages")

      const forStitcher = (await attach(p, { inventory_item_id: silk, quantity: 5, maker_partner_id: stitcher.id })).data.material
      const forEmbroiderer = (await attach(p, { inventory_item_id: lining, quantity: 4, maker_partner_id: embroiderer.id })).data.material
      // The embroiderer's stage has not started: there is no run of theirs yet.
      const stitchRun = await makeRun(p.design, stitcher.id)

      await cancelRun(stitchRun)
      const after = await waitForLine(forStitcher.id, (l) => l.status !== "awaiting_payment")
      expect(after.status).toBe("cancelled")
      expect(await reservedAt(silk, jytWh)).toBe(0)
      // The embroiderer's fabric was not this run's to let go: still held.
      expect((await svc().retrievePurchaseBillMaterial(forEmbroiderer.id)).status).toBe("awaiting_payment")
      expect(await reservedAt(lining, jytWh)).toBeCloseTo(4)
    })

    it("removing the design releases its JYT material: unpaid withdrawn, paid credited", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Gone silk", 200)
      const cotton = await makeMaterial("Gone cotton", 100)
      await stockItemAt(silk, jytWh, 20)
      await stockItemAt(cotton, jytWh, 20)
      const p = await makeProducer("gone")

      const paid = (await attach(p, { inventory_item_id: silk, quantity: 5 })).data.material
      await pay(paid)
      const unpaid = (await attach(p, { inventory_item_id: cotton, quantity: 4 })).data.material
      expect(await reservedAt(silk, jytWh)).toBeCloseTo(5)
      expect(await reservedAt(cotton, jytWh)).toBeCloseTo(4)

      const del = await attempt(api.delete(`/partners/designs/${p.design}`, p.headers))
      expect(del.status).toBe(200)

      expect((await svc().retrievePurchaseBillMaterial(paid.id)).status).toBe("cancelled")
      expect((await svc().retrievePurchaseBillMaterial(unpaid.id)).status).toBe("cancelled")
      const credits: any[] = await svc().listPurchaseBillAdjustments({ bill_id: paid.bill_id })
      expect(credits).toEqual([expect.objectContaining({ kind: "credit", reason: "material_withdrawn" })])
      expect(Number(credits[0].amount)).toBe(1155)
      expect((await svc().retrievePurchaseBill(unpaid.bill_id)).status).toBe("cancelled")
      expect(await level(silk, jytWh)).toMatchObject({ stocked: 20, reserved: 0 })
      expect(await level(cotton, jytWh)).toMatchObject({ stocked: 20, reserved: 0 })
    })
  })
})
