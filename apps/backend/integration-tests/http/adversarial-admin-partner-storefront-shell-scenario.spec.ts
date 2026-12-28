import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { makeShellPartner, shellVersionRows } from "../helpers/shell-partner"

/**
 * Attacks on the staff shell routes (#3033). Each holds the rule that keeps a
 * partner's live shop from changing by accident or by the wrong person.
 */
jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const safe = (p: Promise<any>) => p.catch((e: any) => e.response)
  const OP = { op: "update_settings", id: "hero", set: { title: "Changed" } }

  describe("Admin partner store shell: refusals", () => {
    let admin: { headers: Record<string, string> }
    let p: Awaited<ReturnType<typeof makeShellPartner>>
    const base = () => `/admin/partners/${p.partnerId}/storefront/shell`
    const publicTheme = async () => (await api.get(`/web/website/${p.domain}`)).data.theme

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      p = await makeShellPartner(api, getContainer(), { hero: { title: "Old title" } })
    })

    it("refuses a change based on an older version: 409, nothing saved", async () => {
      const first = await api.post(`${base()}/ops`, { based_on: 1, ops: [OP] }, admin)
      expect(first.data.latest_version).toBe(2)
      const stale = await safe(api.post(`${base()}/ops`, { based_on: 1, ops: [{ ...OP, set: { title: "Stale" } }] }, admin))
      expect(stale.status).toBe(409)
      expect(stale.data).toMatchObject({ type: "stale_base", latest_version: 2 })
      expect(await shellVersionRows(getContainer(), p.websiteId)).toHaveLength(2)
    })

    it("refuses anyone who is not staff: no token and a partner's token both get 401", async () => {
      expect((await safe(api.get(base()))).status).toBe(401)
      expect((await safe(api.post(`${base()}/ops`, { based_on: 1, ops: [OP] }))).status).toBe(401)
      // The partner's OWN token cannot reach the staff door either.
      expect((await safe(api.post(`${base()}/publish`, { version: 1, reason: "self" }, { headers: p.partnerHeaders }))).status).toBe(401)
      expect(await shellVersionRows(getContainer(), p.websiteId)).toHaveLength(0)
    })

    it("an unknown partner, or one with no store, is 404 and writes nothing", async () => {
      const unknown = await safe(api.post(`/admin/partners/partner_nope/storefront/shell/ops`, { based_on: 1, ops: [OP] }, admin))
      expect(unknown.status).toBe(404)
      const [noStore] = await (getContainer().resolve("partner") as any).createPartners([
        { name: "No Store", handle: `no-store-${Date.now()}` },
      ])
      const res = await safe(api.get(`/admin/partners/${noStore.id}/storefront/shell`, admin))
      expect(res.status).toBe(404)
    })

    it("preview writes nothing and leaves the shop alone", async () => {
      const res = await api.post(`${base()}/ops`, { based_on: 1, ops: [OP, { op: "set_drawing", drawing: "shell" }], preview: true }, admin)
      expect(res.data).toMatchObject({ saved: false, preview: true, latest_version: 1 })
      expect(await shellVersionRows(getContainer(), p.websiteId)).toHaveLength(0)
      expect((await publicTheme()).hero.title).toBe("Old title")
    })

    it("publish without a reason, or of a version that is not the newest, is refused and the shop unchanged", async () => {
      await api.post(`${base()}/ops`, { based_on: 1, ops: [OP] }, admin)
      const noReason = await safe(api.post(`${base()}/publish`, { version: 2 }, admin))
      expect(noReason.status).toBe(400)
      const blank = await safe(api.post(`${base()}/publish`, { version: 2, reason: "  " }, admin))
      expect(blank.status).toBe(400)
      const old = await safe(api.post(`${base()}/publish`, { version: 1, reason: "roll back" }, admin))
      expect(old.status).toBe(409)
      expect((await publicTheme()).hero.title).toBe("Old title")
    })

    it("every version staff save is recorded as admin's, never the partner's", async () => {
      await api.post(`${base()}/ops`, { based_on: 1, ops: [OP] }, admin)
      await api.post(`${base()}/versions/1/restore`, { based_on: 2 }, admin)
      const rows = await shellVersionRows(getContainer(), p.websiteId)
      expect(rows.filter((r: any) => r.version > 1).map((r: any) => r.author)).toEqual(["admin", "admin"])
    })
  })
})
