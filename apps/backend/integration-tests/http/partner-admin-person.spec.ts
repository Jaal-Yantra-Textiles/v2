import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PERSON_MODULE } from "../../src/modules/person"
import partnerPersonLink from "../../src/links/partner-person"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

jest.setTimeout(120 * 1000)

/**
 * #2886 S1: the person behind every partner login, and behind every
 * individual partner. Every check reads the rows back from the database.
 */
setupSharedTestSuite(() => {
  describe("partner admin → person (#2886 S1)", () => {
    let adminHeaders: { headers: Record<string, string> }
    const RUN = "/admin/ops/maintenance-jobs/backfill-partner-admin-person/run"

    beforeAll(async () => {
      await createAdminUser(getSharedTestEnv().getContainer())
      adminHeaders = await getAuthHeaders(getSharedTestEnv().api)
    })

    const services = () => {
      const c = getSharedTestEnv().getContainer()
      return {
        partners: c.resolve(PARTNER_MODULE) as any,
        people: c.resolve(PERSON_MODULE) as any,
      }
    }

    // People read through the link table itself, then the person rows.
    const peopleOf = async (partnerId: string) => {
      const query = getSharedTestEnv().getContainer().resolve(ContainerRegistrationKeys.QUERY) as any
      const { data } = await query.graph({
        entity: partnerPersonLink.entryPoint,
        fields: ["person_id"],
        filters: { partner_id: partnerId },
      })
      const ids = (data ?? []).map((r: any) => r.person_id)
      if (!ids.length) return []
      return (await services().people.listPeople({ id: ids })) as any[]
    }

    const adminOf = async (partnerId: string) => {
      const [a] = await services().partners.listPartnerAdmins({ partner_id: partnerId })
      return a
    }

    it("a new partner with a login gets the admin as a person in its People", async () => {
      const u = Date.now()
      const res = await getSharedTestEnv().api.post(
        "/admin/partners",
        {
          partner: { name: `Kantha Co ${u}`, workspace_type: "manufacturer" },
          admin: { email: `Rehana.${u}@JYT.test`, first_name: "Rehana", last_name: "Begum" },
        },
        adminHeaders
      )
      expect(res.status).toBe(201)
      const partnerId = res.data.partner?.id ?? res.data.partner_admin?.partner_id
      const admin = await adminOf(partnerId)
      expect(admin.person_id).toBeTruthy()

      const [person] = await services().people.listPeople({ id: admin.person_id })
      expect(person.first_name).toBe("Rehana")
      expect(person.last_name).toBe("Begum")
      expect(person.email).toBe(`rehana.${u}@jyt.test`)

      const people = await peopleOf(partnerId)
      expect(people.map((p) => p.id)).toEqual([admin.person_id])
    })

    it("an admin added later reuses the person who already has that email", async () => {
      const u = Date.now()
      const api = getSharedTestEnv().api
      const created = await api.post(
        "/admin/partners",
        { partner: { name: `Loom House ${u}`, workspace_type: "manufacturer" } },
        adminHeaders
      )
      const partnerId = created.data.partner.id
      const existing = await services().people.createPeople({
        first_name: "Salma",
        last_name: "Khatun",
        email: `salma.${u}@jyt.test`,
      })

      const add = await api.post(
        `/admin/partners/${partnerId}/admins`,
        { email: `salma.${u}@jyt.test`, first_name: "Salma", last_name: "Khatun" },
        adminHeaders
      )
      expect([200, 201]).toContain(add.status)

      const admin = await adminOf(partnerId)
      expect(admin.person_id).toBe(existing.id)
      expect((await peopleOf(partnerId)).map((p) => p.id)).toEqual([existing.id])
      // no second person was made for the same email
      expect(await services().people.listPeople({ email: `salma.${u}@jyt.test` })).toHaveLength(1)
    })

    it("an individual partner made without a login gets a person from its name; a shop does not", async () => {
      const u = Date.now()
      const api = getSharedTestEnv().api
      const ind = await api.post(
        "/admin/partners",
        { partner: { name: `Ratan Lal ${u}`, workspace_type: "individual" } },
        adminHeaders
      )
      expect(ind.status).toBe(201)
      const people = await peopleOf(ind.data.partner.id)
      expect(people).toHaveLength(1)
      expect(people[0].first_name).toBe("Ratan")
      expect(people[0].last_name).toBe(`Lal ${u}`)

      const shop = await api.post(
        "/admin/partners",
        { partner: { name: `Button Shop ${u}`, workspace_type: "seller" } },
        adminHeaders
      )
      expect(await peopleOf(shop.data.partner.id)).toHaveLength(0)
    })

    it("the backfill: preview writes nothing, apply sets it, a re-run has nothing to do", async () => {
      const u = Date.now()
      const api = getSharedTestEnv().api
      const { partners } = services()

      // An old-style partner + admin made straight in the module: no person.
      const partner = await partners.createPartners({
        name: `Old Weaver ${u}`,
        handle: `old-weaver-${u}`,
        workspace_type: "individual",
      })
      const admin = await partners.createPartnerAdmins({
        email: `old.${u}@jyt.test`,
        first_name: "Old",
        last_name: "Weaver",
        partner_id: partner.id,
      })
      // An old individual partner with no login and no person (Ratanlal's case).
      const loner = await partners.createPartners({
        name: `Ratanlal ${u}`,
        handle: `ratanlal-${u}`,
        workspace_type: "individual",
      })

      const preview = await api.post(RUN, { dry_run: true, params: { partner_id: partner.id } }, adminHeaders)
      expect(preview.status).toBe(200)
      expect(preview.data.result.applied).toBe(false)
      expect(preview.data.result.changes.map((c: any) => c.id)).toContain(admin.id)
      expect((await adminOf(partner.id)).person_id).toBeNull()
      expect(await peopleOf(partner.id)).toHaveLength(0)

      const apply = await api.post(RUN, { dry_run: false, params: { partner_id: partner.id } }, adminHeaders)
      expect(apply.data.result.applied).toBe(true)
      const after = await adminOf(partner.id)
      expect(after.person_id).toBeTruthy()
      // The admin's person counts as the individual partner's person: no second one.
      expect((await peopleOf(partner.id)).map((p) => p.id)).toEqual([after.person_id])

      const lonerRun = await api.post(RUN, { dry_run: false, params: { partner_id: loner.id } }, adminHeaders)
      expect(lonerRun.data.result.applied).toBe(true)
      const lonerPeople = await peopleOf(loner.id)
      expect(lonerPeople).toHaveLength(1)
      expect(lonerPeople[0].first_name).toBe(`Ratanlal`)

      const again = await api.post(RUN, { dry_run: false, params: { partner_id: partner.id } }, adminHeaders)
      expect(again.data.result.applied).toBe(false)
      expect(again.data.result.changes).toHaveLength(0)
    })
  })
})
