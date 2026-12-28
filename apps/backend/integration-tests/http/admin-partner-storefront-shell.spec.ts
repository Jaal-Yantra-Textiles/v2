import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { makeShellPartner, shellVersionRows } from "../helpers/shell-partner"

/**
 * Staff restyle a partner's store through the shell (#3033): read it, save a
 * draft (author admin), switch it to the shell drawing, publish with a reason,
 * read the history and undo. Same core as the partner's own routes.
 */
jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Admin partner store shell", () => {
    let admin: { headers: Record<string, string> }
    let p: Awaited<ReturnType<typeof makeShellPartner>>
    const base = () => `/admin/partners/${p.partnerId}/storefront/shell`
    const publicTheme = async () => (await api.get(`/web/website/${p.domain}`)).data.theme

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      p = await makeShellPartner(api, getContainer(), { colors: { primary: "#5b3462" }, hero: { title: "Old title" } })
    })

    it("reads the store, the catalogue and the styles without writing", async () => {
      const shell = await api.get(base(), admin)
      expect(shell.status).toBe(200)
      expect(shell.data).toMatchObject({
        partner: { id: p.partnerId },
        website: { id: p.websiteId, domain: p.domain },
        latest_version: 1,
        published_version: 1,
        drawing: "classic",
        draft: null,
        stored: false,
      })
      const catalogue = await api.get(`${base()}/catalogue?elements=hero`, admin)
      expect(catalogue.data.catalogue).toBeTruthy()
      const styles = await api.get(`${base()}/styles`, admin)
      expect(Object.keys(styles.data.styles.operations).sort()).toEqual(["set_drawing", "set_style"])
      expect(await shellVersionRows(getContainer(), p.websiteId)).toHaveLength(0)
    })

    it("saves a draft as admin, publishes it with a reason, then undoes it", async () => {
      const saved = await api.post(
        `${base()}/ops`,
        {
          based_on: 1,
          note: "warm palette, shell drawing",
          ops: [
            { op: "update_settings", id: "hero", set: { title: "Future is woven by hand" } },
            { op: "set_style", set: { "palette.background": "#f7f4ef", "palette.text": "#1f1a1c", "header.sticky": true } },
            { op: "set_drawing", drawing: "shell" },
          ],
        },
        admin
      )
      expect(saved.status).toBe(200)
      expect(saved.data).toMatchObject({ saved: true, latest_version: 2, published_version: 1 })

      const rows = await shellVersionRows(getContainer(), p.websiteId)
      expect(rows.map((r: any) => [r.version, r.status, r.author])).toEqual([
        [1, "published", "admin"],
        [2, "draft", "admin"],
      ])
      // A draft never reaches the shop.
      expect((await publicTheme()).hero.title).toBe("Old title")

      const published = await api.post(`${base()}/publish`, { version: 2, reason: "founder asked to restyle" }, admin)
      expect(published.status).toBe(200)
      expect(published.data.published_version).toBe(2)
      const theme = await publicTheme()
      expect(theme.hero.title).toBe("Future is woven by hand")
      expect(theme.shell.styles).toMatchObject({ drawing: "shell", values: { header: { sticky: true } } })
      expect((await api.get(base(), admin)).data.drawing).toBe("shell")

      const versions = await api.get(`${base()}/versions`, admin)
      expect(versions.data.count).toBe(2)
      expect(versions.data.published_version).toBe(2)
      const one = await api.get(`${base()}/versions/1`, admin)
      expect(one.data.version.version).toBe(1)

      const restored = await api.post(`${base()}/versions/1/restore`, { based_on: 2 }, admin)
      expect(restored.status).toBe(200)
      expect(restored.data).toMatchObject({ saved: true, latest_version: 3, published_version: 2 })
      const last = (await shellVersionRows(getContainer(), p.websiteId)).pop()
      expect([last.version, last.author, last.status]).toEqual([3, "admin", "draft"])
      // Undo is a draft: the shop keeps version 2 until published.
      expect((await publicTheme()).hero.title).toBe("Future is woven by hand")
    })
  })
})
