/**
 * Partner LOCAL materials — a partner or maker adds material from their own
 * shelf (with price + specs) to their design or to a run assigned to them.
 *
 * Founder decisions (2026-12-05) this spec pins:
 *  - the partner's price is RECORDED as pending and counts toward no cost
 *    until an admin approves it into unit_cost;
 *  - a local material is seen by its partner and admin only;
 *  - own designs + assigned runs; a run with an allotment gets the line
 *    appended, an unconstrained run stays unconstrained.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-local-materials
 */
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

const PARTNER_PASSWORD = "supersecret"

jest.setTimeout(240_000)

async function createPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `plm-${label}-${unique}@jyt.test`
  await api.post("/auth/partner/emailpass/register", { email, password: PARTNER_PASSWORD })
  let login = await api.post("/auth/partner/emailpass", { email, password: PARTNER_PASSWORD })
  let headers: Record<string, string> = { Authorization: `Bearer ${login.data.token}` }
  const partnerRes = await api.post(
    "/partners",
    {
      name: `PLM ${label} ${unique}`,
      handle: `plm-${label}-${unique}`,
      admin: { email, first_name: "Test", last_name: "Partner" },
    },
    { headers }
  )
  expect(partnerRes.status).toBe(200)
  login = await api.post("/auth/partner/emailpass", { email, password: PARTNER_PASSWORD })
  headers = { Authorization: `Bearer ${login.data.token}` }
  return { partnerId: partnerRes.data.partner.id as string, headers: { headers } }
}

const localThread = (name: string, extra: Record<string, any> = {}) => ({
  name,
  composition: "100% cotton",
  material_type: "Yarn",
  color: "Indigo",
  unit_of_measure: "Kilogram",
  grade: "A",
  specifications: { count: "2/40s" },
  price_per_unit: 100,
  currency: "inr",
  quantity_on_hand: 4.5,
  ...extra,
})

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner local materials on designs and runs", () => {
    let adminHeaders: Record<string, any>

    beforeEach(async () => {
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
      try {
        await api.post(
          "/admin/email-templates",
          {
            name: "Admin Partner Created",
            template_key: "partner-created-from-admin",
            subject: "s",
            html_content: "<div>ok</div>",
            from: "t@t.com",
            variables: {},
            template_type: "email",
          },
          adminHeaders
        )
      } catch {
        /* pre-existing */
      }
    })

    /** Admin design with one catalog item on its BOM, and a run assigned to the partner. */
    async function runFor(partnerId: string, opts: { allot: boolean }) {
      const u = Date.now() + Math.random().toString(36).slice(2, 6)
      const design = await api.post(
        "/admin/designs",
        { name: `PLM design ${u}`, design_type: "Original", status: "Approved", priority: "Medium" },
        adminHeaders
      )
      const designId = design.data.design.id
      const warp = await api.post("/admin/inventory-items", { title: `Warp ${u}` }, adminHeaders)
      const warpId = warp.data.inventory_item.id
      await api.post(`/admin/designs/${designId}/inventory`, { inventoryIds: [warpId] }, adminHeaders)
      const created = await api.post(
        `/admin/designs/${designId}/production-runs`,
        {
          quantity: 2,
          assignments: [
            {
              partner_id: partnerId,
              quantity: 2,
              role: "weaving",
              ...(opts.allot ? { materials: [{ inventory_item_id: warpId, planned_quantity: 1 }] } : {}),
            },
          ],
        },
        adminHeaders
      )
      expect(created.status).toBe(201)
      return { designId, warpId, runId: created.data.children[0].id as string }
    }

    it("records the partner's price as pending: catalog shows it to its partner only, cost ignores it until approved", async () => {
      const a = await createPartner(api, "a")
      const b = await createPartner(api, "b")

      const own = await api.post(
        "/partners/designs",
        { name: "Local thread design", design_type: "Original" },
        a.headers
      )
      const designId = own.data.design.id

      const add = await api.post(
        `/partners/designs/${designId}/materials`,
        { material: localThread("Market indigo thread"), planned_quantity: 2 },
        a.headers
      )
      expect(add.status).toBe(201)
      expect(add.data.material_created).toBe(true)
      expect(add.data.added_to_design).toBe(true)
      const itemId = add.data.inventory_item_id

      // Catalog: A sees it with the pending price and NO unit_cost; B does not see it.
      const catA = await api.get(
        `/partners/inventory-items/raw-materials?q=Market indigo thread&limit=50`,
        a.headers
      )
      const rowA = catA.data.inventory_items.find((r: any) => r.inventory_item_id === itemId)
      expect(rowA).toBeTruthy()
      expect(rowA.raw_materials.unit_cost).toBeNull()
      expect(rowA.raw_materials.metadata.partner_price).toMatchObject({
        amount: 100,
        currency: "inr",
        status: "pending",
        partner_id: a.partnerId,
      })
      expect(rowA.raw_materials.specifications).toEqual({ count: "2/40s" })

      const catB = await api.get(
        `/partners/inventory-items/raw-materials?q=Market indigo thread&limit=50`,
        b.headers
      )
      expect(catB.data.inventory_items.map((r: any) => r.inventory_item_id)).not.toContain(itemId)

      // B cannot attach A's local material to B's own design.
      const bDesign = await api.post(
        "/partners/designs",
        { name: "B design", design_type: "Original" },
        b.headers
      )
      const steal = await api
        .post(`/partners/designs/${bDesign.data.design.id}/materials`, { inventory_item_id: itemId }, b.headers)
        .catch((e: any) => e.response)
      expect(steal.status).toBe(404)

      // Pending price does not count toward cost.
      const before = await api.post(`/partners/designs/${designId}/recalculate-cost`, {}, a.headers)
      expect(before.status).toBe(200)
      const lineBefore = before.data.cost_estimate.breakdown.materials.find(
        (m: any) => m.inventory_item_id === itemId
      )
      expect(lineBefore?.cost_source).not.toBe("unit_cost")

      // Admin queue lists it; approve.
      const queue = await api.get(
        `/admin/inventory-items/raw-materials/partner-prices?partner_id=${a.partnerId}`,
        adminHeaders
      )
      expect(queue.status).toBe(200)
      const q = queue.data.materials.find((m: any) => m.inventory_item_id === itemId)
      expect(q).toMatchObject({ partner_id: a.partnerId, unit_cost: null })
      expect(q.partner_price.status).toBe("pending")

      const approve = await api.post(
        `/admin/inventory-items/${itemId}/rawmaterials/${q.raw_material_id}/partner-price`,
        { decision: "approve" },
        adminHeaders
      )
      expect(approve.status).toBe(200)
      expect(approve.data.raw_material.unit_cost).toBe(100)
      expect(approve.data.raw_material.cost_currency).toBe("inr")
      expect(approve.data.partner_price.status).toBe("approved")

      // A decided price cannot be re-decided.
      const again = await api
        .post(
          `/admin/inventory-items/${itemId}/rawmaterials/${q.raw_material_id}/partner-price`,
          { decision: "reject" },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(again.status).toBe(400)

      // Now it counts.
      const after = await api.post(`/partners/designs/${designId}/recalculate-cost`, {}, a.headers)
      const lineAfter = after.data.cost_estimate.breakdown.materials.find(
        (m: any) => m.inventory_item_id === itemId
      )
      expect(lineAfter.cost_source).toBe("unit_cost")

      const pendingNow = await api.get(
        `/admin/inventory-items/raw-materials/partner-prices?partner_id=${a.partnerId}`,
        adminHeaders
      )
      expect(pendingNow.data.materials.map((m: any) => m.inventory_item_id)).not.toContain(itemId)
    })

    it("appends to a run's allotment and holds the design line", async () => {
      const p = await createPartner(api, "allot")
      const { runId, designId, warpId } = await runFor(p.partnerId, { allot: true })

      const add = await api.post(
        `/partners/production-runs/${runId}/materials`,
        { material: localThread("Local lining", { unit_of_measure: "Meter" }), planned_quantity: 2.5, note: "from my shelf" },
        p.headers
      )
      expect(add.status).toBe(201)
      expect(add.data.added_to_design).toBe(true)
      expect(add.data.added_to_run).toBe(true)
      expect(add.data.materials_constrained).toBe(true)
      const ids = add.data.materials.map((m: any) => m.inventory_item_id)
      expect(ids).toEqual(expect.arrayContaining([warpId, add.data.inventory_item_id]))
      const line = add.data.materials.find((m: any) => m.inventory_item_id === add.data.inventory_item_id)
      expect(Number(line.planned_quantity)).toBe(2.5)
      expect(line.note).toBe("from my shelf")

      const bom = await api.get(`/admin/designs/${designId}/inventory`, adminHeaders)
      expect(JSON.stringify(bom.data)).toContain(add.data.inventory_item_id)
    })

    it("leaves an unconstrained run unconstrained", async () => {
      const p = await createPartner(api, "free")
      const { runId } = await runFor(p.partnerId, { allot: false })

      const add = await api.post(
        `/partners/production-runs/${runId}/materials`,
        { material: localThread("Local buttons", { unit_of_measure: "Piece", price_per_unit: undefined }) },
        p.headers
      )
      expect(add.status).toBe(201)
      expect(add.data.added_to_design).toBe(true)
      expect(add.data.added_to_run).toBe(false)
      expect(add.data.materials_constrained).toBe(false)
      expect(add.data.materials).toHaveLength(0)
    })

    it("refuses a run assigned to someone else, and a body with both or neither material", async () => {
      const owner = await createPartner(api, "owner")
      const other = await createPartner(api, "other")
      const { runId, warpId } = await runFor(owner.partnerId, { allot: false })

      const foreign = await api
        .post(`/partners/production-runs/${runId}/materials`, { inventory_item_id: warpId }, other.headers)
        .catch((e: any) => e.response)
      expect(foreign.status).toBe(404)

      const both = await api
        .post(
          `/partners/production-runs/${runId}/materials`,
          { inventory_item_id: warpId, material: localThread("x") },
          owner.headers
        )
        .catch((e: any) => e.response)
      expect(both.status).toBe(400)

      const neither = await api
        .post(`/partners/production-runs/${runId}/materials`, { note: "?" }, owner.headers)
        .catch((e: any) => e.response)
      expect(neither.status).toBe(400)
    })
  })
})
