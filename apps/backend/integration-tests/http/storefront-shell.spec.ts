import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser } from "../helpers/create-admin-user"

/**
 * Partner store shell (#3033): the routes and the partner MCP tools over them.
 *
 * What these tests hold the feature to:
 *  - a partner only ever reaches their own store;
 *  - a change is saved whole as a DRAFT, or refused whole with exact errors;
 *  - a change made against an older version is refused (no silent overwrite);
 *  - a draft never reaches the public website route; only publish does;
 *  - undo makes a new version, history is kept;
 *  - an edit made with the old theme editor is taken in without losing pages.
 */

const PASSWORD = "supersecret"

const MCP_HEADERS = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
}

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  /** A refused call as its response, not a throw. */
  const safe = (p: Promise<any>) => p.catch((e: any) => e.response)

  let seq = 0
  const makePartner = async (theme?: Record<string, unknown>) => {
    const container = getContainer()
    const unique = `${Date.now()}-${++seq}`
    const email = `shell-${unique}@medusa-test.com`
    const domain = `shell-${unique}.test.com`
    await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
    const first = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const created = await api.post(
      "/partners",
      {
        name: `Shell Test ${unique}`,
        handle: `shell-test-${unique}`,
        admin: { email, first_name: "Shell", last_name: "Tester" },
      },
      { headers: { Authorization: `Bearer ${first.data.token}` } }
    )
    const partnerId = created.data.partner.id
    const login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
    const headers = { Authorization: `Bearer ${login.data.token}` }

    const websiteService = container.resolve("websites") as any
    const website = await websiteService.createWebsites({
      domain,
      name: `Shell Site ${unique}`,
      ...(theme ? { theme } : {}),
    })
    await (container.resolve("partner") as any).updatePartners({
      selector: { id: partnerId },
      data: { storefront_domain: domain, website_id: website.id },
    })
    return { headers, partnerId, websiteId: website.id as string, domain }
  }

  const versionRows = async (websiteId: string) =>
    (getContainer().resolve("websites") as any).listWebsiteShellVersions(
      { website_id: websiteId },
      { order: { version: "ASC" } }
    )

  const publicTheme = async (domain: string) => (await api.get(`/web/website/${domain}`)).data.theme

  const HERO_OP = { op: "update_settings", id: "hero", set: { title: "Woven in the hills" } }

  describe("Partner store shell", () => {
    let a: Awaited<ReturnType<typeof makePartner>>

    beforeEach(async () => {
      await createAdminUser(getContainer())
      a = await makePartner({ colors: { primary: "#123456" }, hero: { title: "Old title" } })
    })

    it("reads a store that never used the shell without writing anything", async () => {
      const res = await api.get("/partners/storefront/shell", { headers: a.headers })
      expect(res.status).toBe(200)
      expect(res.data).toMatchObject({ stored: false, latest_version: 1, published_version: 1, draft: null })
      const hero = res.data.published.doc.regions.home.find((e: any) => e.id === "hero")
      expect(hero.settings.title).toBe("Old title")
      expect(await versionRows(a.websiteId)).toHaveLength(0)

      const catalogue = await api.get("/partners/storefront/shell/catalogue", { headers: a.headers })
      expect(Object.keys(catalogue.data.catalogue).length).toBeGreaterThan(3)
    })

    it("saves a change as a draft that never reaches the public website", async () => {
      const res = await api.post(
        "/partners/storefront/shell/ops",
        { based_on: 1, ops: [HERO_OP], note: "new hero title" },
        { headers: a.headers }
      )
      expect(res.status).toBe(200)
      expect(res.data).toMatchObject({ saved: true, latest_version: 2, published_version: 1 })
      expect(res.data.changed_ids).toEqual(["hero"])

      const rows = await versionRows(a.websiteId)
      expect(rows.map((r: any) => [r.version, r.status, r.source, r.author])).toEqual([
        [1, "published", "converted", "admin"],
        [2, "draft", "ops", "partner"],
      ])

      const shell = await api.get("/partners/storefront/shell", { headers: a.headers })
      expect(shell.data.stored).toBe(true)
      expect(shell.data.draft.version).toBe(2)
      expect(shell.data.published.doc.regions.home.find((e: any) => e.id === "hero").settings.title).toBe("Old title")

      // The shop still shows what it showed.
      const theme = await publicTheme(a.domain)
      expect(theme.hero.title).toBe("Old title")
      expect(theme.shell).toBeUndefined()
    })

    it("preview checks a change and writes nothing", async () => {
      const res = await api.post(
        "/partners/storefront/shell/ops",
        { based_on: 1, ops: [HERO_OP], preview: true },
        { headers: a.headers }
      )
      expect(res.status).toBe(200)
      expect(res.data).toMatchObject({ saved: false, preview: true, latest_version: 1 })
      expect(res.data.draft.doc.regions.home.find((e: any) => e.id === "hero").settings.title).toBe(
        "Woven in the hills"
      )
      expect(await versionRows(a.websiteId)).toHaveLength(0)
    })

    it("refuses a list with one bad operation whole: 422, exact error, nothing written", async () => {
      const res = await safe(
        api.post(
          "/partners/storefront/shell/ops",
          {
            based_on: 1,
            ops: [HERO_OP, { op: "update_settings", id: "hero", set: { no_such_setting: "x" } }],
          },
          { headers: a.headers }
        )
      )
      expect(res.status).toBe(422)
      expect(res.data.type).toBe("invalid_ops")
      expect(res.data.errors[0]).toMatchObject({ op_index: 1 })
      expect(res.data.message).toContain("op 1")
      expect(res.data.message).toContain("Nothing was saved")
      expect(await versionRows(a.websiteId)).toHaveLength(0)
      expect((await publicTheme(a.domain)).hero.title).toBe("Old title")
    })

    it("styles: described, saved as a draft, refused below 4.5:1, published only into the shell part", async () => {
      expect((await safe(api.get("/partners/storefront/shell/styles"))).status).toBe(401)
      const described = await api.get("/partners/storefront/shell/styles", { headers: a.headers })
      expect(Object.keys(described.data.styles.operations).sort()).toEqual(["set_drawing", "set_style"])
      expect(described.data.styles.components.cart.own.heading).toMatch(/text/)

      // Unreadable text: refused whole, with the ratio and a colour that passes, nothing saved.
      const low = await safe(
        api.post(
          "/partners/storefront/shell/ops",
          { based_on: 1, ops: [{ op: "set_style", set: { "palette.background": "#ffffff", "palette.text": "#d0d0d0" } }] },
          { headers: a.headers }
        )
      )
      expect(low.status).toBe(422)
      expect(low.data.errors[0]).toMatchObject({ code: "low_contrast", path: "styles.palette.text" })
      expect(low.data.message).toMatch(/nearest colour that passes is #[0-9a-f]{6}/)
      expect(await versionRows(a.websiteId)).toHaveLength(0)

      // A value that tries to be CSS is refused.
      const css = await safe(
        api.post(
          "/partners/storefront/shell/ops",
          { based_on: 1, ops: [{ op: "set_style", set: { "header.background": "red;background:url(https://evil.test/x)" } }] },
          { headers: a.headers }
        )
      )
      expect(css.status).toBe(422)

      const saved = await api.post(
        "/partners/storefront/shell/ops",
        {
          based_on: 1,
          ops: [
            { op: "set_style", set: { "palette.background": "#f7f4ef", "palette.text": "#1f1a1c", "header.sticky": true, "cart.heading": "Your bag" } },
            { op: "set_drawing", drawing: "shell" },
          ],
        },
        { headers: a.headers }
      )
      expect(saved.status).toBe(200)
      expect(saved.data).toMatchObject({ saved: true, latest_version: 2 })
      // A draft never reaches the shop.
      expect((await publicTheme(a.domain)).shell).toBeUndefined()

      const published = await api.post("/partners/storefront/shell/publish", { version: 2 }, { headers: a.headers })
      expect(published.status).toBe(200)
      const theme = await publicTheme(a.domain)
      expect(theme.shell.styles).toMatchObject({
        drawing: "shell",
        values: { header: { sticky: true }, cart: { heading: "Your bag" } },
        palette: { background: "#f7f4ef", text: "#1f1a1c", primary: "#123456" },
      })
      // Classic keys of the theme are untouched by styles.
      expect(theme.colors).toEqual({ primary: "#123456" })

      // An old-editor save keeps the styles.
      await api.put("/partners/storefront/website/theme", { hero: { title: "Old editor" } }, { headers: a.headers })
      expect((await publicTheme(a.domain)).shell.styles.drawing).toBe("shell")
    })

    it("refuses an image, product or collection the store does not have", async () => {
      const res = await safe(
        api.post(
          "/partners/storefront/shell/ops",
          {
            based_on: 1,
            ops: [
              { op: "update_settings", id: "hero", set: { background_image_url: "https://example.com/someone-else.jpg" } },
              { op: "add_element", region: "home", type: "featured_products", settings: { product_handles: ["not-mine"] } },
            ],
          },
          { headers: a.headers }
        )
      )
      expect(res.status).toBe(422)
      expect(res.data.errors.map((e: any) => e.code).sort()).toEqual(["unknown_media", "unknown_product"])
      expect(await versionRows(a.websiteId)).toHaveLength(0)

      for (const list of ["media", "products", "collections"]) {
        const read = await api.get(`/partners/storefront/shell/${list}`, { headers: a.headers })
        expect(read.data[list]).toEqual([])
      }
    })

    it("refuses a change made against an older version: 409, nothing written", async () => {
      await api.post("/partners/storefront/shell/ops", { based_on: 1, ops: [HERO_OP] }, { headers: a.headers })
      const res = await safe(
        api.post(
          "/partners/storefront/shell/ops",
          { based_on: 1, ops: [{ op: "update_settings", id: "hero", set: { title: "Second writer" } }] },
          { headers: a.headers }
        )
      )
      expect(res.status).toBe(409)
      expect(res.data).toMatchObject({ type: "stale_base", latest_version: 2 })
      expect(await versionRows(a.websiteId)).toHaveLength(2)

      const stalePublish = await safe(
        api.post("/partners/storefront/shell/publish", { version: 1 }, { headers: a.headers })
      )
      expect(stalePublish.status).toBe(409)
    })

    it("publish writes the live theme and asks the storefront to redraw", async () => {
      await api.post(
        "/partners/storefront/shell/ops",
        { based_on: 1, ops: [HERO_OP, { op: "add_page", id: "story", slug: "our-story", title: "Our story" }] },
        { headers: a.headers }
      )

      const calls: string[] = []
      const realFetch = global.fetch
      process.env.STOREFRONT_REVALIDATE_SECRET = "test-secret"
      global.fetch = (async (url: any, init: any) => {
        if (String(url).includes("/api/revalidate")) {
          calls.push(`${String(url)} ${init?.body}`)
          return new Response("{}", { status: 200 })
        }
        return realFetch(url, init)
      }) as any
      let res: any
      try {
        res = await api.post("/partners/storefront/shell/publish", { version: 2 }, { headers: a.headers })
      } finally {
        global.fetch = realFetch
        delete process.env.STOREFRONT_REVALIDATE_SECRET
      }
      expect(res.status).toBe(200)
      expect(res.data).toMatchObject({ published_version: 2, changed: true })
      expect(res.data.revalidation).toMatchObject({ attempted: true, ok: true })
      expect(calls).toHaveLength(1)
      expect(calls[0]).toContain(`https://${a.domain}/api/revalidate`)
      expect(res.data.not_drawn_yet.map((g: any) => g.id)).toContain("story")

      const theme = await publicTheme(a.domain)
      expect(theme.hero.title).toBe("Woven in the hills")
      expect(theme.colors.primary).toBe("#123456")
      expect(theme.shell.pages.map((p: any) => p.slug)).toEqual(["our-story"])

      const shell = await api.get("/partners/storefront/shell", { headers: a.headers })
      expect(shell.data).toMatchObject({ published_version: 2, latest_version: 2, draft: null, theme_changed_outside: false })

      // The old editor never sees the shell part.
      const oldEditor = await api.get("/partners/storefront/website/theme", { headers: a.headers })
      expect(oldEditor.data.theme.shell).toBeUndefined()
      expect(oldEditor.data.theme.hero.title).toBe("Woven in the hills")
    })

    it("restore makes a new version; history is kept", async () => {
      await api.post("/partners/storefront/shell/ops", { based_on: 1, ops: [HERO_OP] }, { headers: a.headers })
      await api.post("/partners/storefront/shell/publish", { version: 2 }, { headers: a.headers })

      const res = await api.post(
        "/partners/storefront/shell/versions/1/restore",
        { based_on: 2 },
        { headers: a.headers }
      )
      expect(res.status).toBe(200)
      expect(res.data.latest_version).toBe(3)
      expect(res.data.draft).toMatchObject({ version: 3, restored_from: 1, status: "draft" })

      // Not live until published.
      expect((await publicTheme(a.domain)).hero.title).toBe("Woven in the hills")
      await api.post("/partners/storefront/shell/publish", { version: 3 }, { headers: a.headers })
      expect((await publicTheme(a.domain)).hero.title).toBe("Old title")

      const list = await api.get("/partners/storefront/shell/versions", { headers: a.headers })
      expect(list.data.count).toBe(3)
      expect(list.data.versions.map((v: any) => [v.version, v.source, v.live])).toEqual([
        [3, "restore", true],
        [2, "ops", false],
        [1, "converted", false],
      ])
      expect(list.data.versions[0].doc).toBeUndefined()

      const missing = await safe(
        api.post("/partners/storefront/shell/versions/99/restore", { based_on: 3 }, { headers: a.headers })
      )
      expect(missing.status).toBe(404)
    })

    it("refuses a page address a CMS page of the same website already uses", async () => {
      await (getContainer().resolve("websites") as any).createPages({
        website_id: a.websiteId,
        title: "About the studio",
        slug: "about",
        content: "",
        page_type: "About",
        status: "Draft",
        last_modified: new Date(),
      })
      const res = await safe(
        api.post(
          "/partners/storefront/shell/ops",
          { based_on: 1, ops: [HERO_OP, { op: "add_page", slug: "about", title: "About" }] },
          { headers: a.headers }
        )
      )
      expect(res.status).toBe(422)
      expect(res.data.type).toBe("slug_taken")
      expect(res.data.errors[0]).toMatchObject({ code: "slug_taken", got: "about", op_index: 1 })
      expect(res.data.message).toContain("About the studio")
      expect(await versionRows(a.websiteId)).toHaveLength(0)
    })

    it("another partner never reaches this store", async () => {
      await api.post(
        "/partners/storefront/shell/ops",
        { based_on: 1, ops: [HERO_OP, { op: "add_page", id: "story", slug: "our-story", title: "Our story" }] },
        { headers: a.headers }
      )
      const b = await makePartner({ hero: { title: "B's own title" } })

      // B reads B's store, at B's own version numbers.
      const shell = await api.get("/partners/storefront/shell", { headers: b.headers })
      expect(shell.data.website.id).toBe(b.websiteId)
      expect(shell.data).toMatchObject({ stored: false, latest_version: 1 })
      expect(shell.data.published.doc.regions.home.find((e: any) => e.id === "hero").settings.title).toBe(
        "B's own title"
      )
      expect(shell.data.published.doc.pages ?? []).toEqual([])

      // A's version 2 does not exist for B, to read, restore or publish.
      expect((await safe(api.get("/partners/storefront/shell/versions/2", { headers: b.headers }))).status).toBe(404)
      expect(
        (await safe(api.post("/partners/storefront/shell/versions/2/restore", { based_on: 1 }, { headers: b.headers })))
          .status
      ).toBe(404)
      expect(
        (await safe(api.post("/partners/storefront/shell/publish", { version: 2 }, { headers: b.headers }))).status
      ).toBe(409)
      expect((await api.get("/partners/storefront/shell/versions", { headers: b.headers })).data.count).toBe(0)

      // B's change lands on B's website only.
      await api.post(
        "/partners/storefront/shell/ops",
        { based_on: 1, ops: [{ op: "update_settings", id: "hero", set: { title: "B changed" } }] },
        { headers: b.headers }
      )
      expect(await versionRows(b.websiteId)).toHaveLength(2)
      const mine = await versionRows(a.websiteId)
      expect(mine).toHaveLength(2)
      expect(mine[1].doc.regions.home.find((e: any) => e.id === "hero").settings.title).toBe("Woven in the hills")

      // No website, no shell; no login, no shell.
      const container = getContainer()
      await (container.resolve("partner") as any).updatePartners({
        selector: { id: b.partnerId },
        data: { storefront_domain: null, website_id: null },
      })
      expect((await safe(api.get("/partners/storefront/shell", { headers: b.headers }))).status).toBe(404)
      expect((await safe(api.get("/partners/storefront/shell"))).status).toBe(401)
    })

    it("an old theme editor save becomes a published version and keeps the pages", async () => {
      await api.post(
        "/partners/storefront/shell/ops",
        { based_on: 1, ops: [HERO_OP, { op: "add_page", id: "story", slug: "our-story", title: "Our story" }] },
        { headers: a.headers }
      )
      await api.post("/partners/storefront/shell/publish", { version: 2 }, { headers: a.headers })

      const put = await api.put(
        "/partners/storefront/website/theme",
        { hero: { title: "Typed in the old editor" } },
        { headers: a.headers }
      )
      expect(put.status).toBe(200)
      expect(put.data.theme.shell).toBeUndefined()

      const rows = await versionRows(a.websiteId)
      expect(rows.map((r: any) => [r.version, r.status, r.source])).toEqual([
        [1, "published", "converted"],
        [2, "published", "ops"],
        [3, "published", "legacy_theme"],
      ])
      const shell = await api.get("/partners/storefront/shell", { headers: a.headers })
      expect(shell.data).toMatchObject({ published_version: 3, latest_version: 3, theme_changed_outside: false })
      const doc = shell.data.published.doc
      expect(doc.regions.home.find((e: any) => e.id === "hero").settings.title).toBe("Typed in the old editor")
      expect(doc.pages.map((p: any) => p.slug)).toEqual(["our-story"])

      const theme = await publicTheme(a.domain)
      expect(theme.hero.title).toBe("Typed in the old editor")
      expect(theme.shell.pages.map((p: any) => p.slug)).toEqual(["our-story"])
    })

    it("a store that never used the shell is untouched by an old theme editor save", async () => {
      const put = await api.put(
        "/partners/storefront/website/theme",
        { hero: { title: "Still the old way" } },
        { headers: a.headers }
      )
      expect(put.status).toBe(200)
      expect(await versionRows(a.websiteId)).toHaveLength(0)
      const theme = await publicTheme(a.domain)
      expect(theme).toEqual({ colors: { primary: "#123456" }, hero: { title: "Still the old way" } })
    })

    describe("through the partner MCP tools", () => {
      const call = async (name: string, args: Record<string, unknown> = {}) => {
        const res = await api.post(
          "/partners/mcp",
          { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
          { headers: { ...MCP_HEADERS, ...a.headers } }
        )
        expect(res.status).toBe(200)
        const text = res.data?.result?.content?.[0]?.text
        if (typeof text !== "string") {
          throw new Error(`[${name}] no tool payload: ${JSON.stringify(res.data).slice(0, 600)}`)
        }
        return JSON.parse(text)
      }

      it("read, change, be refused with a usable error, correct, publish only with confirm", async () => {
        const read = await call("get_storefront_shell")
        expect(read.ok).toBe(true)
        expect(read.data.latest_version).toBe(1)

        const refused = await call("apply_storefront_shell_ops", {
          based_on: 1,
          ops: [{ op: "update_settings", id: "hero", set: { no_such_setting: "x" } }],
        })
        expect(refused.ok).toBe(false)
        expect(refused.error).toContain("Nothing was saved")
        expect(refused.error).toContain("no_such_setting")
        expect(await versionRows(a.websiteId)).toHaveLength(0)

        const preview = await call("apply_storefront_shell_ops", { based_on: 1, ops: [HERO_OP], preview: true })
        expect(preview.ok).toBe(true)
        expect(preview.data).toMatchObject({ saved: false, preview: true })
        expect(await versionRows(a.websiteId)).toHaveLength(0)

        const saved = await call("apply_storefront_shell_ops", {
          based_on: 1,
          ops: [HERO_OP],
          note: "new hero title",
        })
        expect(saved.ok).toBe(true)
        expect(saved.data.latest_version).toBe(2)
        const rows = await versionRows(a.websiteId)
        expect(rows[1]).toMatchObject({ version: 2, author: "assistant", note: "new hero title" })

        // Publishing without the partner's confirmation does nothing.
        const unconfirmed = await call("publish_storefront_shell", { version: 2 })
        expect(unconfirmed.requires_confirmation).toBe(true)
        expect((await publicTheme(a.domain)).hero.title).toBe("Old title")

        const published = await call("publish_storefront_shell", { version: 2, confirm: true })
        expect(published.ok).toBe(true)
        expect(published.data.published_version).toBe(2)
        expect((await publicTheme(a.domain)).hero.title).toBe("Woven in the hills")

        const history = await call("list_storefront_shell_versions")
        expect(history.data.versions.map((v: any) => v.version)).toEqual([2, 1])
        const restored = await call("restore_storefront_shell_version", { version: 1, based_on: 2 })
        expect(restored.data.draft).toMatchObject({ version: 3, restored_from: 1, author: "assistant" })
      })
    })
  })
})
