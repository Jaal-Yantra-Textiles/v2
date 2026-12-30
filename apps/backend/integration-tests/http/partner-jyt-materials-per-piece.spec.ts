/**
 * A design's material line says how much ONE piece needs. Attaching JYT fabric
 * used to add the TOTAL taken to it (30 m for 20 pieces made 1.5 read 31.5).
 * Now the total stays on the fabric line. Lines from before the fix are known
 * by their empty `planned_total_added`, never by the numbers.
 *
 * All names and figures are made up.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import DesignInventoryLink from "../../src/links/design-inventory-link"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { updateDesignInventoryLinkWorkflow } from "../../src/workflows/designs/inventory/link-inventory"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("JYT fabric and the metres for one piece", () => {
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
      const email = `jytpiece-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `JytPiece ${label} ${unique}`, handle: `jytpiece-${label}-${unique}`, admin: { email, first_name: "J", last_name: "C" } },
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

    /** The design's figure for one piece: undefined = the fabric is not on the design. */
    const onDesign = async (designId: string, itemId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: DesignInventoryLink.entryPoint,
        fields: ["planned_quantity"],
        filters: { design_id: designId, inventory_item_id: itemId },
      })
      if (!data?.length) return undefined
      return data[0].planned_quantity == null ? null : Number(data[0].planned_quantity)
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

    beforeEach(async () => {
      unique = Date.now()
      await createAdminUser(getContainer())
      await ensureHouseStoreRegion(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    const takeBack = async (p: { design: string; headers: any }, lineId: string) =>
      expect((await attempt(api.delete(`/partners/designs/${p.design}/jyt-materials/${lineId}`, p.headers))).status).toBe(200)

    const listOnDesign = (p: { design: string; headers: any }, itemId: string, perPiece?: number) =>
      post(
        `/partners/designs/${p.design}/inventory`,
        { inventoryItems: [{ inventoryId: itemId, ...(perPiece === undefined ? {} : { plannedQuantity: perPiece }) }] },
        p.headers
      )

    /** What the old code left: no marker on the line, and its total added to the design's figure. */
    const asAttachedBefore = async (designId: string, itemId: string, line: { id: string; quantity: number }) => {
      const before = await onDesign(designId, itemId)
      await updateDesignInventoryLinkWorkflow(getContainer()).run({
        input: { design_id: designId, inventory_id: itemId, planned_quantity: Number(before ?? 0) + line.quantity },
      })
      await svc().updatePurchaseBillMaterials({ id: line.id, planned_total_added: null })
    }

    const estimate = async (p: { design: string; headers: any }) =>
      (await post(`/partners/designs/${p.design}/recalculate-cost`, {}, p.headers)).data

    const world = async (label: string) => {
      const wh = await makeLocation("JYT WH", true)
      const silk = await makeMaterial(`Silk ${label}`, 200)
      await stockItemAt(silk, wh, 200)
      return { silk, p: await makeProducer(label) }
    }

    it("a new line: the total is not put on the design, and taking it back leaves nothing", async () => {
      const { silk, p } = await world("new")
      const first = (await attach(p, { inventory_item_id: silk, quantity: 30 })).data.material
      const second = (await attach(p, { inventory_item_id: silk, quantity: 10 })).data.material
      expect(await onDesign(p.design, silk)).toBeNull()
      expect((await svc().retrievePurchaseBillMaterial(first.id)).planned_total_added).toBe(false)
      await takeBack(p, first.id)
      expect(await onDesign(p.design, silk)).toBeNull()
      await takeBack(p, second.id)
      expect(await onDesign(p.design, silk)).toBeUndefined()
    })

    it("1.5 m a piece stays 1.5 through attach and take-back", async () => {
      const { silk, p } = await world("listed")
      await listOnDesign(p, silk, 1.5)
      const line = (await attach(p, { inventory_item_id: silk, quantity: 30 })).data.material
      expect(await onDesign(p.design, silk)).toBe(1.5)
      await takeBack(p, line.id)
      expect(await onDesign(p.design, silk)).toBe(1.5)
    })

    it("metres for one piece given on attach are saved, and stay after the fabric goes back", async () => {
      const { silk, p } = await world("given")
      expect((await attach(p, { inventory_item_id: silk, quantity: 30, per_piece_quantity: 0 })).status).toBe(400)
      const line = (await attach(p, { inventory_item_id: silk, quantity: 30, per_piece_quantity: 1.5 })).data.material
      expect(await onDesign(p.design, silk)).toBe(1.5)
      await takeBack(p, line.id)
      expect(await onDesign(p.design, silk)).toBe(1.5)
    })

    it("a line from before the fix: its total comes back out, next to a new line that adds nothing", async () => {
      const { silk, p } = await world("old")
      await listOnDesign(p, silk, 1.5)
      const old = (await attach(p, { inventory_item_id: silk, quantity: 30 })).data.material
      await asAttachedBefore(p.design, silk, old)
      expect(await onDesign(p.design, silk)).toBe(31.5)
      const fresh = (await attach(p, { inventory_item_id: silk, quantity: 10 })).data.material
      await takeBack(p, fresh.id)
      expect(await onDesign(p.design, silk)).toBe(31.5)

      // The report names it, and changes nothing.
      const audit = (
        await post("/admin/ops/maintenance-jobs/audit-jyt-fabric-in-piece-metres/run", { dry_run: false, params: { design_id: p.design } }, adminHeaders)
      ).data.result
      expect(audit.applied).toBe(false)
      expect(audit.changes).toEqual([expect.objectContaining({ id: p.design, before: 31.5, after: 1.5 })])
      expect(await onDesign(p.design, silk)).toBe(31.5)

      await takeBack(p, old.id)
      expect(await onDesign(p.design, silk)).toBe(1.5)
    })

    it("an old line on a design that never had a figure: taken back, the fabric leaves the design", async () => {
      const { silk, p } = await world("oldnew")
      const old = (await attach(p, { inventory_item_id: silk, quantity: 30 })).data.material
      await asAttachedBefore(p.design, silk, old)
      await takeBack(p, old.id)
      expect(await onDesign(p.design, silk)).toBeUndefined()
    })

    it("a person corrects the figure on an old design: taking the fabric back does not touch it again", async () => {
      const { silk, p } = await world("fixed")
      const line = (await attach(p, { inventory_item_id: silk, quantity: 30 })).data.material
      await asAttachedBefore(p.design, silk, line)
      // 45 m is MORE than the line, so only the record can tell that the total is not in it.
      const save = (body: any) => api.patch(`/admin/designs/${p.design}/inventory/${silk}`, body, adminHeaders)
      // Saving something else sends the old figure back unchanged: that is not a correction.
      await save({ plannedQuantity: 30, metadata: { note: "roll 2" } })
      expect((await svc().retrievePurchaseBillMaterial(line.id)).planned_total_added).toBeNull()
      await save({ plannedQuantity: 45 })
      expect((await svc().retrievePurchaseBillMaterial(line.id)).planned_total_added).toBe(false)
      await takeBack(p, line.id)
      expect(await onDesign(p.design, silk)).toBe(45)
    })

    it("the estimate: not given is said and never called exact; given, it counts metres for one piece", async () => {
      const { silk, p } = await world("cost")
      await attach(p, { inventory_item_id: silk, quantity: 30 })
      const unknown = await estimate(p)
      const row = unknown.cost_estimate.breakdown.materials[0]
      expect(row).toMatchObject({ inventory_item_id: silk, quantity: 1, quantity_given: false })
      expect(unknown.cost_estimate.confidence).not.toBe("exact")
      expect(unknown.message).toMatch(/How much one piece needs is not given for Silk cost/)

      await attach(p, { inventory_item_id: silk, quantity: 10, per_piece_quantity: 1.5 })
      const known = await estimate(p)
      expect(known.cost_estimate.breakdown.materials[0]).toMatchObject({ quantity: 1.5, quantity_given: true })
      // 1.5 m at ₹200, not 40 m.
      expect(known.cost_estimate.material_cost).toBe(300)
      expect(known.message).not.toMatch(/not given/)
    })
  })
})
