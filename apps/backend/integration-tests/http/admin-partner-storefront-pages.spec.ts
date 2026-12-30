import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { makeShellPartner } from "../helpers/shell-partner"

/**
 * Staff correct a page of a partner's website, and put a picture into its store
 * media as base64 (#3033).
 */
jest.setTimeout(120 * 1000)

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })
const video = { type: "youtube", attrs: { src: "https://www.youtube.com/watch?v=abc" } }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("Admin partner storefront pages", () => {
    let admin: any
    let mine: Awaited<ReturnType<typeof makeShellPartner>>
    let other: Awaited<ReturnType<typeof makeShellPartner>>
    let page: any
    let block: any
    const url = (partnerId: string, blockId = block.id) =>
      `/admin/partners/${partnerId}/storefront/pages/${page.id}/blocks/${blockId}`
    const failed = (promise: Promise<any>) => promise.then(() => { throw new Error("expected a refusal") }, (e: any) => e.response)

    beforeEach(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      mine = await makeShellPartner(api, getContainer())
      other = await makeShellPartner(api, getContainer())
      const websites: any = getContainer().resolve("websites")
      page = await websites.createPages({
        website_id: mine.websiteId, title: "About us", slug: "about-us", content: "About", status: "Published", page_type: "About", last_modified: new Date(),
      })
      block = await websites.createBlocks({
        page_id: page.id, name: "Main", type: "MainContent", order: 1,
        content: { title: "Story", body: { type: "doc", content: [p("We weave."), video, p("All of it is certified.")] } },
      })
      await websites.createBlocks({ page_id: page.id, name: "Top", type: "Hero", order: 0, content: { title: "About us" } })
    })

    it("lists the page and its blocks in order", async () => {
      const pages = await api.get(`/admin/partners/${mine.partnerId}/storefront/pages`, admin)
      expect(pages.data.pages.map((x: any) => x.id)).toContain(page.id)
      const blocks = await api.get(`/admin/partners/${mine.partnerId}/storefront/pages/${page.id}/blocks`, admin)
      expect(blocks.data.page).toEqual({ id: page.id, title: "About us", slug: "about-us", status: "Published" })
      expect(blocks.data.blocks.map((b: any) => b.type)).toEqual(["Hero", "MainContent"])
    })

    it("🔴 corrects one sentence and keeps the video", async () => {
      const res = await api.put(url(mine.partnerId), { replace_text: [{ find: "All of it is certified.", replace: "Some of it is certified." }] }, admin)
      expect(res.status).toBe(200)
      const saved = (await api.get(url(mine.partnerId), admin)).data.block.content
      expect(saved).toEqual({ title: "Story", body: { type: "doc", content: [p("We weave."), video, p("Some of it is certified.")] } })
    })

    it("changes nothing when the words are not found", async () => {
      const res = await failed(api.put(url(mine.partnerId), { replace_text: [{ find: "not here", replace: "x" }] }, admin))
      expect(res.status).toBe(400)
      expect((await api.get(url(mine.partnerId), admin)).data.block.content.body.content).toHaveLength(3)
    })

    it("🔴 never reaches another partner's page", async () => {
      expect((await failed(api.get(url(other.partnerId), admin))).status).toBe(404)
      expect((await failed(api.put(url(other.partnerId), { status: "Inactive" }, admin))).status).toBe(404)
      expect((await failed(api.put(url(mine.partnerId, "nope"), { status: "Inactive" }, admin))).status).toBe(404)
      expect((await failed(api.put(url(mine.partnerId), { status: "Inactive" }, { headers: mine.partnerHeaders }))).status).toBe(401)
    })

    it("stores a base64 picture the store may then use, and refuses what is not one", async () => {
      const media = `/admin/partners/${mine.partnerId}/storefront/shell/media`
      const res = await api.post(`${media}/bytes`, { name: "logo", content_base64: PNG }, admin)
      expect(res.status).toBe(201)
      const listed = await api.get(`${media}?source=library`, admin)
      expect(listed.data.media.map((m: any) => m.url)).toContain(res.data.media[0].url)
      const svg = Buffer.from("<svg onload=alert(1)></svg>").toString("base64")
      expect((await failed(api.post(`${media}/bytes`, { name: "logo", content_base64: svg }, admin))).status).toBe(400)
    })
  })
})
