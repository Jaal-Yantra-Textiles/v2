/**
 * Partner design CRUD — self-serve, isolated (roadmap #6, Phase 1).
 *
 * Verifies that a partner can create / edit / delete their OWN designs,
 * that those designs are isolated (a second partner can't touch them),
 * and that partner-owned designs are excluded from the global admin
 * list by default but surfaced with ?include_partner_owned=true.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-design-crud
 */

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import designPartnersLink from "../../src/links/design-partners-link"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { PARTNER_MODULE } from "../../src/modules/partner"

const PARTNER_PASSWORD = "supersecret"

jest.setTimeout(180_000)

async function createPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `pdcrud-${label}-${unique}@jyt.test`
  await api.post("/auth/partner/emailpass/register", {
    email,
    password: PARTNER_PASSWORD,
  })
  let login = await api.post("/auth/partner/emailpass", {
    email,
    password: PARTNER_PASSWORD,
  })
  let headers: Record<string, string> = {
    Authorization: `Bearer ${login.data.token}`,
  }
  const partnerRes = await api.post(
    "/partners",
    {
      name: `PDCrud ${label} ${unique}`,
      handle: `pdcrud-${label}-${unique}`,
      admin: { email, first_name: "Test", last_name: "Partner" },
    },
    { headers }
  )
  expect(partnerRes.status).toBe(200)
  login = await api.post("/auth/partner/emailpass", {
    email,
    password: PARTNER_PASSWORD,
  })
  headers = { Authorization: `Bearer ${login.data.token}` }
  return { partnerId: partnerRes.data.partner.id as string, partnerHeaders: headers }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Partner design CRUD (roadmap 6, Phase 1)", () => {
    let adminHeaders: Record<string, any>

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(container)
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

    it("partner creates a design — owned, visible to creator, isolated from others", async () => {
      const { partnerId, partnerHeaders } = await createPartner(api, "owner")
      const { partnerHeaders: otherHeaders } = await createPartner(api, "other")

      const createRes = await api.post(
        "/partners/designs",
        {
          name: "My Self-Serve Jacket",
          description: "partner-created",
          design_type: "Original",
          priority: "High",
        },
        { headers: partnerHeaders }
      )
      expect(createRes.status).toBe(201)
      const designId = createRes.data.design.id
      expect(designId).toBeDefined()

      // owner_partner_id stamped from auth, not body.
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: rows } = await query.graph({
        entity: "design",
        filters: { id: designId },
        fields: ["id", "owner_partner_id", "origin_source"],
      })
      expect((rows?.[0] as any)?.owner_partner_id).toBe(partnerId)
      expect((rows?.[0] as any)?.origin_source).toBe("manual")

      // Creator sees it in their listing.
      const ownerList = await api.get("/partners/designs?limit=100", {
        headers: partnerHeaders,
      })
      expect(
        (ownerList.data.designs || []).map((d: any) => d.id)
      ).toContain(designId)

      // Second partner does NOT see it.
      const otherList = await api.get("/partners/designs?limit=100", {
        headers: otherHeaders,
      })
      expect(
        (otherList.data.designs || []).map((d: any) => d.id)
      ).not.toContain(designId)

      // Second partner cannot read the detail (not linked).
      const otherDetail = await api.get(`/partners/designs/${designId}`, {
        headers: otherHeaders,
        validateStatus: () => true,
      })
      expect(otherDetail.status).toBe(404)
    })

    // #920 — `is_owner` must reflect whether the *current* partner owns the
    // design, not merely that it has some owner. An assigned (linked but not
    // owning) partner sees the design but must get is_owner=false so the UI
    // hides owner-only surfaces (cost estimate, BOM add/remove) instead of
    // rendering panels whose backend calls would 403.
    it("emits is_owner per viewer: true for the owner, false for an assigned non-owner", async () => {
      const { partnerId: ownerId, partnerHeaders: ownerHeaders } =
        await createPartner(api, "iso-owner")
      const { partnerId: assigneeId, partnerHeaders: assigneeHeaders } =
        await createPartner(api, "iso-assignee")

      const createRes = await api.post(
        "/partners/designs",
        { name: "Ownership Signal Jacket", design_type: "Original" },
        { headers: ownerHeaders }
      )
      expect(createRes.status).toBe(201)
      const designId = createRes.data.design.id

      // Assign (link) the owner's design to a second partner — mirrors the
      // admin assign / production-run auto-link path. The assignee can now read
      // the detail but does NOT own it.
      const remoteLink = getContainer().resolve(
        ContainerRegistrationKeys.LINK
      ) as any
      await remoteLink.create({
        [DESIGN_MODULE]: { design_id: designId },
        [PARTNER_MODULE]: { partner_id: assigneeId },
      })

      // Owner detail → is_owner true, owner_partner_id is theirs.
      const ownerDetail = await api.get(`/partners/designs/${designId}`, {
        headers: ownerHeaders,
      })
      expect(ownerDetail.status).toBe(200)
      expect(ownerDetail.data.design.is_owner).toBe(true)
      expect(ownerDetail.data.design.owner_partner_id).toBe(ownerId)

      // Assignee detail → 200 (linked, can view), but is_owner false even
      // though owner_partner_id is set (it belongs to the owner).
      const assigneeDetail = await api.get(`/partners/designs/${designId}`, {
        headers: assigneeHeaders,
      })
      expect(assigneeDetail.status).toBe(200)
      expect(assigneeDetail.data.design.is_owner).toBe(false)
      expect(assigneeDetail.data.design.owner_partner_id).toBe(ownerId)

      // List route mirrors the same signal + the "yours" bucket keys on it.
      const ownerList = await api.get("/partners/designs?limit=100", {
        headers: ownerHeaders,
      })
      expect(
        (ownerList.data.designs || []).find((d: any) => d.id === designId)
          ?.is_owner
      ).toBe(true)

      const assigneeList = await api.get("/partners/designs?limit=100", {
        headers: assigneeHeaders,
      })
      const assigneeRow = (assigneeList.data.designs || []).find(
        (d: any) => d.id === designId
      )
      expect(assigneeRow?.is_owner).toBe(false)

      // The assigned non-owner's design is NOT in their "yours" bucket.
      const assigneeYours = await api.get(
        "/partners/designs?limit=100&bucket=yours",
        { headers: assigneeHeaders }
      )
      expect(
        (assigneeYours.data.designs || []).map((d: any) => d.id)
      ).not.toContain(designId)
    })

    it("excludes partner-owned designs from the admin global list by default", async () => {
      const { partnerHeaders } = await createPartner(api, "adminhide")
      const created = await api.post(
        "/partners/designs",
        { name: "Hidden From Admin", design_type: "Original" },
        { headers: partnerHeaders }
      )
      const designId = created.data.design.id

      // Default admin list excludes it.
      const defaultList = await api.get("/admin/designs?limit=200", adminHeaders)
      expect(
        (defaultList.data.designs || []).map((d: any) => d.id)
      ).not.toContain(designId)

      // Explicit include surfaces it.
      const inclList = await api.get(
        "/admin/designs?limit=200&include_partner_owned=true",
        adminHeaders
      )
      expect(
        (inclList.data.designs || []).map((d: any) => d.id)
      ).toContain(designId)
    })

    it("partner edits own design; cannot edit another partner's", async () => {
      const { partnerHeaders } = await createPartner(api, "editor")
      const { partnerHeaders: intruderHeaders } = await createPartner(api, "intruder")

      const created = await api.post(
        "/partners/designs",
        { name: "Editable", design_type: "Original" },
        { headers: partnerHeaders }
      )
      const designId = created.data.design.id

      // Owner edits.
      const upd = await api.put(
        `/partners/designs/${designId}`,
        { name: "Edited Name", priority: "Urgent" },
        { headers: partnerHeaders }
      )
      expect(upd.status).toBe(200)
      expect(upd.data.design.name).toBe("Edited Name")

      // Intruder blocked. MedusaError.NOT_ALLOWED maps to HTTP 400
      // (Medusa's error handler), 401 if auth is rejected upstream.
      const intruderUpd = await api.put(
        `/partners/designs/${designId}`,
        { name: "Hacked" },
        { headers: intruderHeaders, validateStatus: () => true }
      )
      expect([400, 401, 403]).toContain(intruderUpd.status)
      // And the design is untouched.
      const stillOwner = await api.get(`/partners/designs/${designId}`, {
        headers: partnerHeaders,
      })
      expect(stillOwner.data.design.name).toBe("Edited Name")
    })

    it("sizes: the whole list is replaced, the last one can go, and a size that stays keeps its notes", async () => {
      const { partnerHeaders } = await createPartner(api, "sizes")
      const designs: any = getContainer().resolve(DESIGN_MODULE)
      const { data } = await api.post(
        "/partners/designs",
        { name: "Sized", size_sets: [{ size_label: "M", measurements: { chest: 96 } }, { size_label: "L", measurements: {} }] },
        { headers: partnerHeaders }
      )
      const id = data.design.id as string
      const put = (size_sets: any) =>
        api.put(`/partners/designs/${id}`, { size_sets }, { headers: partnerHeaders, validateStatus: () => true })
      const read = async () => {
        const d = (await api.get(`/partners/designs/${id}`, { headers: partnerHeaders })).data.design
        return {
          sets: Object.fromEntries((d.size_sets ?? []).map((s: any) => [s.size_label, s.measurements])),
          older: d.custom_sizes ?? null,
        }
      }

      const [m] = await designs.listDesignSizeSets({ design_id: id, size_label: "M" })
      await designs.updateDesignSizeSets({ id: m.id, metadata: { measurement_unit: "cm" } })
      expect((await put([{ size_label: "M", measurements: { chest: 97.5 } }, { size_label: "XL", measurements: { hip: 110 } }])).status).toBe(200)
      expect(await read()).toEqual({ sets: { M: { chest: 97.5 }, XL: { hip: 110 } }, older: null })
      const rows = await designs.listDesignSizeSets({ design_id: id })
      expect(Object.fromEntries(rows.map((r: any) => [r.size_label, r.metadata]))).toEqual({ M: { measurement_unit: "cm" }, XL: null })

      // Text is refused, and nothing is lost by the refusal.
      expect((await put([{ size_label: "M", measurements: { chest: "38 in" } }])).status).toBe(400)
      expect(Object.keys((await read()).sets).sort()).toEqual(["M", "XL"])

      // Another field alone leaves the sizes be; an empty list takes them all away.
      await api.put(`/partners/designs/${id}`, { priority: "High" }, { headers: partnerHeaders })
      expect(Object.keys((await read()).sets)).toHaveLength(2)
      expect((await put([])).status).toBe(200)
      expect(await read()).toEqual({ sets: {}, older: null })

      // Also the older map, which every screen falls back to.
      await designs.updateDesigns({ id, custom_sizes: { S: { chest: "90" } } })
      expect((await put([])).status).toBe(200)
      expect(await read()).toEqual({ sets: {}, older: null })
    })

    it("partner deletes own design", async () => {
      const { partnerHeaders } = await createPartner(api, "deleter")
      const created = await api.post(
        "/partners/designs",
        { name: "Deletable", design_type: "Original" },
        { headers: partnerHeaders }
      )
      const designId = created.data.design.id

      const del = await api.delete(`/partners/designs/${designId}`, {
        headers: partnerHeaders,
      })
      expect(del.status).toBe(200)
      expect(del.data.deleted).toBe(true)

      // No longer in the partner's list.
      const list = await api.get("/partners/designs?limit=100", {
        headers: partnerHeaders,
      })
      expect((list.data.designs || []).map((d: any) => d.id)).not.toContain(
        designId
      )

      // The design ↔ partner link row was dismissed, not orphaned.
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: leftoverLinks } = await query.graph({
        entity: designPartnersLink.entryPoint,
        filters: { design_id: designId },
        fields: ["design_id", "partner_id"],
      })
      expect((leftoverLinks || []).length).toBe(0)
    })
  })
})
