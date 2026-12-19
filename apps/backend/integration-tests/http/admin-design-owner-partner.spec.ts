/**
 * #2932 — admin can make a design PARTNER-OWNED, the state the partner app's
 * own "new design" produces: owner_partner_id set AND the partner linked.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/admin-design-owner-partner
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../../src/modules/designs"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("admin design owner_partner_id", () => {
    let headers: Record<string, any>
    let partnerId: string
    const u = Date.now().toString(36)

    const linkedPartnerIds = async (designId: string) => {
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "design",
        filters: { id: designId },
        fields: ["id", "owner_partner_id", "partners.id"],
      })
      return { owner: data[0]?.owner_partner_id ?? null, partners: (data[0]?.partners ?? []).map((p: any) => p.id) }
    }

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
      headers = await getAuthHeaders(api)
      const p = await container.resolve<any>(PARTNER_MODULE).createPartners({ name: `Owner ${u}`, handle: `owner-${u}-${Math.random().toString(36).slice(2, 6)}` })
      partnerId = p.id
    })

    it("creates a design owned by and linked to the partner", async () => {
      const res = await api.post("/admin/designs", { name: `High Neck ${u}`, owner_partner_id: partnerId }, headers)
      expect(res.status).toBe(201)
      expect(res.data.design.owner_partner_id).toBe(partnerId)

      const state = await linkedPartnerIds(res.data.design.id)
      expect(state.owner).toBe(partnerId)
      expect(state.partners).toEqual([partnerId])
    })

    it("refuses an unknown partner and writes nothing", async () => {
      const name = `Ghost ${u}`
      const res = await api
        .post("/admin/designs", { name, owner_partner_id: "01NOTAPARTNER000000000000" }, headers)
        .catch((e: any) => e.response)
      expect(res.status).toBe(404)

      const designs: any = getContainer().resolve(DESIGN_MODULE)
      expect(await designs.listDesigns({ name })).toHaveLength(0)
    })

    it("hands an existing design to a partner, then back to us", async () => {
      const created = await api.post("/admin/designs", { name: `Ours ${u}` }, headers)
      const id = created.data.design.id
      expect((await linkedPartnerIds(id)).owner).toBeNull()

      const handed = await api.put(`/admin/designs/${id}`, { owner_partner_id: partnerId }, headers)
      expect(handed.status).toBe(200)
      let state = await linkedPartnerIds(id)
      expect(state.owner).toBe(partnerId)
      expect(state.partners).toEqual([partnerId])

      // Setting it again does not double-link.
      await api.put(`/admin/designs/${id}`, { owner_partner_id: partnerId }, headers)
      expect((await linkedPartnerIds(id)).partners).toEqual([partnerId])

      const back = await api.put(`/admin/designs/${id}`, { owner_partner_id: null }, headers)
      expect(back.status).toBe(200)
      state = await linkedPartnerIds(id)
      expect(state.owner).toBeNull()
      // The partner stays linked as a maker.
      expect(state.partners).toEqual([partnerId])
    })

    it("leaves the owner alone when the field is omitted", async () => {
      const created = await api.post("/admin/designs", { name: `Kept ${u}`, owner_partner_id: partnerId }, headers)
      await api.put(`/admin/designs/${created.data.design.id}`, { priority: "High" }, headers)
      expect((await linkedPartnerIds(created.data.design.id)).owner).toBe(partnerId)
    })
  })
})
