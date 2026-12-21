/**
 * #2990 — JYT materials: work is cancelled after some of the fabric was cut.
 *
 * What must hold (founder, 2026-12-21): the producer pays for the CUT metres
 * only, at the line's own unit cost, JYT fee and GST; the uncut rest is
 * released exactly as for an untouched cancel.
 * - on account: what is owed drops to the cut metres;
 * - paid: the difference is a CREDIT on the bill, never a refund;
 * - unpaid: the bill drops to the cut metres and the open pay link is replaced;
 * - the uncut fabric stays at the maker, held as JYT's own (for nobody);
 * - it settles by itself when consumption that came off stock says what was
 *   cut; when nothing reliable is logged the line stays flagged and an admin
 *   states the cut metres (preview first, and the preview writes nothing);
 * - settling twice changes nothing.
 *
 * Worked figures: 10 m at ₹200 = 2000 + 200 fee + 110 GST = ₹2,310.
 * 4 m cut = 800 + 80 + 44 = ₹924. Credit ₹1,386. All names are made up.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { activateBillMaterials, lapseExpiredMaterialHolds, releaseRunMaterialsOnCancel } from "../../src/lib/jyt-materials"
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

  describe("JYT materials: cut fabric on cancelled work (#2990)", () => {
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
      const email = `jytcut-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `JytCut ${label} ${unique}`, handle: `jytcut-${label}-${unique}`, admin: { email, first_name: "J", last_name: "C" } },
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
      const maker = await makePartner(`maker-${label}`)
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

    const reservations = async (itemId: string, locationId: string): Promise<any[]> => {
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      return inv.listReservationItems({ inventory_item_id: itemId, location_id: locationId })
    }
    const reservedAt = async (itemId: string, locationId: string) =>
      (await reservations(itemId, locationId)).reduce((s, r) => s + Number(r.quantity), 0)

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

    /** The maker (through an admin) writes down fabric use on the run. Not committed: nothing comes off stock. */
    const logUse = (runId: string, itemId: string, quantity: number) =>
      post(
        `/admin/production-runs/${runId}/consumption-logs`,
        { inventoryItemId: itemId, quantity, quantityBasis: "total", unitOfMeasure: "Meter", consumptionType: "production" },
        adminHeaders
      )

    const waitFor = async <T,>(read: () => Promise<T>, until: (v: T) => boolean) => {
      let v = await read()
      for (let i = 0; i < 80 && !until(v); i++) {
        await new Promise((r) => setTimeout(r, 250))
        v = await read()
      }
      return v
    }
    const waitForLine = (lineId: string, until: (line: any) => boolean) => waitFor(() => svc().retrievePurchaseBillMaterial(lineId), until)

    const settle = (lineId: string, body: any) => attempt(api.post(`/admin/purchase-bill-materials/${lineId}/settle-cut`, body, adminHeaders))
    const owed = async (p: { headers: any }) => (await api.get("/partners/purchases/jyt-materials", p.headers)).data.on_account.outstanding
    const flaggedIds = async () =>
      (await api.get("/admin/purchase-bill-materials?needs_look=true", adminHeaders)).data.materials.map((m: any) => m.id)
    const myLine = async (p: { design: string; headers: any }, lineId: string) =>
      (await api.get(`/partners/designs/${p.design}/jyt-materials`, p.headers)).data.materials.find((m: any) => m.id === lineId)

    beforeEach(async () => {
      unique = Date.now()
      await createAdminUser(getContainer())
      await ensureHouseStoreRegion(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    it("on account, the cut is logged and off stock: the cancel settles it by itself, and what is owed drops to the cut metres", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Logged silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("auto")
      const p = await makeProducer("auto")
      await api.put(`/admin/partners/${p.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, adminHeaders)

      const line = (await attach(p, { inventory_item_id: silk, quantity: 10, maker_partner_id: maker.id })).data.material
      expect(line).toMatchObject({ status: "active", terms: "on_account", amount: 2310 })
      await post(`/partners/incoming-materials/${line.id}/receive`, { counted: 10, photos: [PHOTO] }, maker.headers)
      expect(await owed(p)).toBe(2310)

      // The maker cuts 4 m; the log is committed, so it comes off the maker's shelf.
      const runId = await makeRun(p.design, maker.id)
      await logUse(runId, silk, 4)
      await post(`/admin/production-runs/${runId}/consumption-logs/commit`, { commitAll: true }, adminHeaders)
      const cut = await waitForLine(line.id, (l) => Number(l.consumed_quantity ?? 0) > 0)
      expect(Number(cut.consumed_quantity)).toBeCloseTo(4)
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6 })
      expect(await reservedAt(silk, maker.warehouse)).toBeCloseTo(6)

      await cancelRun(runId)
      const after = await waitForLine(line.id, (l) => !!l.metadata?.cut_settlement?.completed_at)

      // The line: closed, 4 m cut and paid for, 6 m back to JYT.
      expect(after.status).toBe("closed")
      expect(Number(after.consumed_quantity)).toBeCloseTo(4)
      expect(Number(after.leftover_quantity)).toBeCloseTo(6)
      expect(after.metadata.cut_settlement).toMatchObject({
        cut_quantity: 4,
        released_quantity: 6,
        old_amount: 2310,
        new_amount: 924,
        credit: 1386,
        payment_case: "on_account",
        source: "logged",
      })
      // Nobody had to look at it.
      expect(after.metadata.cancel_review).toBeUndefined()
      expect(await flaggedIds()).not.toContain(line.id)

      // The money: one credit for the uncut 6 m, no refund; owed is now the 4 m.
      const adjustments: any[] = await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })
      expect(adjustments).toEqual([expect.objectContaining({ kind: "credit", reason: "material_withdrawn", purchase_bill_material_id: line.id, status: "active" })])
      expect(Number(adjustments[0].amount)).toBe(1386)
      expect(await owed(p)).toBe(924)

      // The fabric, read back: 6 m still stands at the maker, all of it held as JYT's own, for nobody.
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6, reserved: 6 })
      expect(after.reservation_id).toBeNull()
      const held = await svc().retrieveMaterialEarmark(after.leftover_earmark_id)
      expect(held).toMatchObject({ status: "active", held_for_partner_id: null, holder_partner_id: maker.id })
      expect(Number(held.quantity)).toBeCloseTo(6)
      const holds = await reservations(silk, maker.warehouse)
      expect(holds).toHaveLength(1)
      expect(holds[0].id).toBe(held.reservation_id)
      // The JYT shelf it came from is untouched by the settle.
      expect(await level(silk, jytWh)).toMatchObject({ stocked: 10, reserved: 0 })

      // The producer reads the same figures on the design page.
      expect(await myLine(p, line.id)).toMatchObject({
        status: "closed",
        cut_settlement: { cut_quantity: 4, released_quantity: 6, old_amount: 2310, new_amount: 924, credit: 1386, payment_case: "on_account" },
      })

      // Hearing the cancel again, or an admin settling it again, changes nothing.
      expect(await releaseRunMaterialsOnCancel(getContainer(), runId)).toEqual([])
      const again = await settle(line.id, { cut_quantity: 7 })
      expect(again.status).toBe(200)
      expect(again.data).toMatchObject({ already_settled: true, cut_quantity: 4, new_amount: 924, credit: 1386 })
      expect(await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(1)
      expect(await owed(p)).toBe(924)
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6, reserved: 6 })
      expect(await svc().listMaterialEarmarks({ inventory_item_id: silk })).toHaveLength(1)
    })

    it("paid, nothing reliable logged: it stays flagged; the admin previews (nothing written), then settles; a credit, never a refund; twice changes nothing", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Paid cut silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("paid")
      const p = await makeProducer("paid")

      const line = (await attach(p, { inventory_item_id: silk, quantity: 10, maker_partner_id: maker.id })).data.material
      expect(line).toMatchObject({ status: "awaiting_payment", amount: 2310 })
      await pay(line)
      await post(`/partners/incoming-materials/${line.id}/receive`, { counted: 10, photos: [PHOTO] }, maker.headers)

      const runId = await makeRun(p.design, maker.id)
      // While the work is on, there is nothing to settle.
      const tooEarly = await settle(line.id, { cut_quantity: 4 })
      expect(tooEarly.status).toBe(400)
      expect(tooEarly.data.message).toMatch(/not been called off/)

      // Fabric use is written down but never committed: nothing came off stock.
      await logUse(runId, silk, 4)
      await cancelRun(runId)

      // Stays flagged: line, hold, stock and bill exactly as they were.
      const flagged = await waitForLine(line.id, (l) => !!l.metadata?.cancel_review)
      expect(flagged.status).toBe("active")
      expect(flagged.metadata.cancel_review.settle_reason).toMatch(/not come off stock/)
      expect(flagged.metadata.cut_settlement).toBeUndefined()
      await new Promise((r) => setTimeout(r, 1000))
      expect((await svc().retrievePurchaseBillMaterial(line.id)).status).toBe("active")
      expect(await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(0)
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 10, reserved: 10 })
      expect(await flaggedIds()).toContain(line.id)

      // With nothing off stock the admin must say how much was cut; nonsense is refused.
      const noFigure = await settle(line.id, { preview: true })
      expect(noFigure.status).toBe(400)
      expect(noFigure.data.message).toMatch(/Enter how much was cut/)
      expect((await settle(line.id, { cut_quantity: 11, preview: true })).status).toBe(400)

      // Preview: every figure the admin confirms, and NOTHING is written.
      const look = await settle(line.id, { cut_quantity: 4, preview: true })
      expect(look.status).toBe(200)
      expect(look.data).toMatchObject({
        preview: true,
        already_settled: false,
        payment_case: "paid",
        source: "admin",
        cut_quantity: 4,
        logged_cut_quantity: 0,
        unlogged_cut_quantity: 4,
        released_quantity: 6,
        returned_quantity: 6,
        old_amount: 2310,
        new_amount: 924,
        credit: 1386,
        stock_before: 10,
        stock_after: 6,
        pending_logs: 1,
      })
      const untouched = await svc().retrievePurchaseBillMaterial(line.id)
      expect(untouched.status).toBe("active")
      expect(untouched.metadata.cut_settlement).toBeUndefined()
      expect(await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(0)
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 10, reserved: 10 })
      expect(await svc().listMaterialEarmarks({ inventory_item_id: silk })).toHaveLength(0)

      // Confirm.
      const done = await settle(line.id, { cut_quantity: 4, notes: "maker confirmed 4 m on the phone" })
      expect(done.status).toBe(200)
      expect(done.data).toMatchObject({ preview: false, already_settled: false, cut_quantity: 4, released_quantity: 6, new_amount: 924, credit: 1386 })

      const after = await svc().retrievePurchaseBillMaterial(line.id)
      expect(after.status).toBe("closed")
      expect(Number(after.consumed_quantity)).toBeCloseTo(4)
      expect(Number(after.leftover_quantity)).toBeCloseTo(6)
      expect(after.metadata.cut_settlement).toMatchObject({ payment_case: "paid", source: "admin", notes: "maker confirmed 4 m on the phone" })
      expect(after.metadata.cut_settlement.completed_at).toBeTruthy()
      expect(await flaggedIds()).not.toContain(line.id)

      // A credit for the uncut 6 m. The money stays recorded as paid: nothing is sent back.
      const adjustments: any[] = await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })
      expect(adjustments).toEqual([expect.objectContaining({ kind: "credit", reason: "material_withdrawn", purchase_bill_material_id: line.id })])
      expect(Number(adjustments[0].amount)).toBe(1386)
      expect(adjustments.filter((a) => a.kind === "refund")).toHaveLength(0)
      const payments: any[] = await svc().listPurchaseBillPayments({ bill_id: line.bill_id })
      expect(payments.map((x) => x.status)).toEqual(["paid"])
      expect(Number(payments[0].amount)).toBe(2310)

      // The 4 m nobody logged came off the maker's count; the 6 m left is held as JYT's own.
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6, reserved: 6 })
      const held = await svc().retrieveMaterialEarmark(after.leftover_earmark_id)
      expect(held).toMatchObject({ status: "active", held_for_partner_id: null, holder_partner_id: maker.id })
      expect(Number(held.quantity)).toBeCloseTo(6)
      expect(await myLine(p, line.id)).toMatchObject({ status: "closed", cut_settlement: { new_amount: 924, credit: 1386, payment_case: "paid" } })

      // Settle twice (even with another figure): nothing changes.
      const again = await settle(line.id, { cut_quantity: 9 })
      expect(again.status).toBe(200)
      expect(again.data).toMatchObject({ already_settled: true, cut_quantity: 4, credit: 1386 })
      expect(await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })).toHaveLength(1)
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6, reserved: 6 })
      expect(await svc().listMaterialEarmarks({ inventory_item_id: silk })).toHaveLength(1)
      expect(Number((await svc().retrievePurchaseBillMaterial(line.id)).consumed_quantity)).toBeCloseTo(4)

      // A settle that died half-way (line fixed, follow-up not marked done) is finished on the next call: nothing is booked twice.
      const meta = (await svc().retrievePurchaseBillMaterial(line.id)).metadata
      await svc().updatePurchaseBillMaterials({ id: line.id, metadata: { ...meta, cut_settlement: { ...meta.cut_settlement, completed_at: null } } })
      const resumed = await settle(line.id, {})
      expect(resumed.status).toBe(200)
      expect(resumed.data).toMatchObject({ already_settled: true, released_earmark_id: after.leftover_earmark_id })
      expect((await svc().retrievePurchaseBillMaterial(line.id)).metadata.cut_settlement.completed_at).toBeTruthy()
      const credits: any[] = await svc().listPurchaseBillAdjustments({ bill_id: line.bill_id })
      expect(credits.map((a) => Number(a.amount))).toEqual([1386])
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6, reserved: 6 })
      expect(await svc().listMaterialEarmarks({ inventory_item_id: silk })).toHaveLength(1)
    })

    it("unpaid: the bill drops to the cut metres and the open pay link is replaced with one for the new amount", async () => {
      const silk = await makeMaterial("Unpaid cut silk", 200)
      const maker = await makeMaker("unpaid")
      const p = await makeProducer("unpaid")
      // JYT's fabric already stands at the maker, held for this producer.
      await stockItemAt(silk, maker.warehouse, 10)
      const earmark = (
        await post("/admin/material-earmarks", { inventory_item_id: silk, holder_partner_id: maker.id, held_for_partner_id: p.id, quantity: 10 }, adminHeaders)
      ).data.earmark

      const line = (await attach(p, { inventory_item_id: silk, quantity: 10, earmark_id: earmark.id })).data.material
      expect(line).toMatchObject({ status: "awaiting_payment", amount: 2310, where: "at_maker" })
      const [oldLink] = await svc().listPurchaseBillPayments({ bill_id: line.bill_id, status: "pending" })
      expect(Number(oldLink.amount)).toBe(2310)

      // The maker cut 4 m anyway, and wrote it down; then the work was called off.
      const runId = await makeRun(p.design, maker.id)
      await logUse(runId, silk, 4)
      await cancelRun(runId)
      const flagged = await waitForLine(line.id, (l) => !!l.metadata?.cancel_review)
      expect(flagged.status).toBe("awaiting_payment")
      expect((await svc().retrievePurchaseBill(line.bill_id)).status).toBe("awaiting_payment")

      // A flagged line is not let go by the unpaid-hold clock either: that would release cut fabric on a guess.
      const later = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      expect(await lapseExpiredMaterialHolds(getContainer(), later)).not.toContain(line.id)
      expect((await svc().retrievePurchaseBillMaterial(line.id)).status).toBe("awaiting_payment")

      const look =await settle(line.id, { cut_quantity: 4, preview: true })
      expect(look.data).toMatchObject({ payment_case: "unpaid", old_amount: 2310, new_amount: 924, credit: 1386, stock_before: 10, stock_after: 6 })
      expect((await svc().listPurchaseBillPayments({ bill_id: line.bill_id, status: "pending" })).map((x: any) => x.id)).toEqual([oldLink.id])

      const done = await settle(line.id, { cut_quantity: 4 })
      expect(done.status).toBe(200)
      expect(done.data).toMatchObject({ payment_case: "unpaid", new_amount: 924, credit: 1386, pay_link_replaced: true })

      // The bill is still to be paid, now for the cut metres only.
      const bill = await svc().retrievePurchaseBill(line.bill_id, { relations: ["payments", "adjustments"] })
      expect(bill.status).toBe("awaiting_payment")
      expect(Number(bill.total)).toBe(2310)
      expect(bill.adjustments.map((a: any) => [a.kind, a.reason, Number(a.amount), a.status])).toEqual([["credit", "material_withdrawn", 1386, "active"]])
      // The link for ₹2,310 is switched off; the open one asks for ₹924.
      expect(bill.payments.find((x: any) => x.id === oldLink.id).status).toBe("cancelled")
      const open = bill.payments.filter((x: any) => x.status === "pending")
      expect(open).toHaveLength(1)
      expect(Number(open[0].amount)).toBe(924)

      // The fabric: 4 m off the count, the producer's hold gone, 6 m held as JYT's own.
      const after = await svc().retrievePurchaseBillMaterial(line.id)
      expect(after.status).toBe("closed")
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 6, reserved: 6 })
      expect(await svc().retrieveMaterialEarmark(earmark.id)).toMatchObject({ status: "released" })
      const held = await svc().retrieveMaterialEarmark(after.leftover_earmark_id)
      expect(held).toMatchObject({ status: "active", held_for_partner_id: null })
      expect(Number(held.quantity)).toBeCloseTo(6)
      // The released fabric is offered to no producer.
      const offers = (await api.get("/partners/purchases/jyt-materials", p.headers)).data.materials
      expect(offers.map((m: any) => m.id)).not.toContain(silk)

      // Twice: no second credit, no second link.
      const again = await settle(line.id, { cut_quantity: 4 })
      expect(again.data).toMatchObject({ already_settled: true, pay_link_replaced: false })
      const billAgain = await svc().retrievePurchaseBill(line.bill_id, { relations: ["payments", "adjustments"] })
      expect(billAgain.adjustments).toHaveLength(1)
      expect(billAgain.payments.filter((x: any) => x.status === "pending").map((x: any) => x.id)).toEqual([open[0].id])
    })

    it("flagged, but the admin finds nothing was cut: the line is released like any cancel before cutting", async () => {
      const jytWh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial("Uncut silk", 200)
      await stockItemAt(silk, jytWh, 20)
      const maker = await makeMaker("zero")
      const p = await makeProducer("zero")
      await api.put(`/admin/partners/${p.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, adminHeaders)

      const line = (await attach(p, { inventory_item_id: silk, quantity: 10, maker_partner_id: maker.id })).data.material
      await post(`/partners/incoming-materials/${line.id}/receive`, { counted: 10, photos: [PHOTO] }, maker.headers)
      const runId = await makeRun(p.design, maker.id)
      await logUse(runId, silk, 4)
      await cancelRun(runId)
      await waitForLine(line.id, (l) => !!l.metadata?.cancel_review)
      expect(await owed(p)).toBe(2310)

      const done = await settle(line.id, { cut_quantity: 0, notes: "the log was a mistake" })
      expect(done.status).toBe(200)
      expect(done.data).toMatchObject({ cut_quantity: 0, released_quantity: 10, new_amount: 0 })
      const after = await svc().retrievePurchaseBillMaterial(line.id)
      expect(after.status).toBe("cancelled")
      expect(await owed(p)).toBe(0)
      // As on an untouched cancel: the fabric at the maker stays held for JYT, and nothing came off the count.
      expect(await level(silk, maker.warehouse)).toMatchObject({ stocked: 10 })
      expect(await reservedAt(silk, maker.warehouse)).toBeCloseTo(10)
      expect((await settle(line.id, { cut_quantity: 3 })).data).toMatchObject({ already_settled: true, cut_quantity: 0 })
      expect(await owed(p)).toBe(0)
    })
  })
})
