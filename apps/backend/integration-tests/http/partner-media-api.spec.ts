/**
 * Partner media library (#3062 slice 5) — through the real routes.
 *
 * A partner files uploads into its own library, searches and filters them,
 * makes folders, moves files, attaches a file to its own design (the URL lands
 * on the design), and cannot delete a file while it is attached. Another
 * partner — and JYT's own admin files — stay invisible: every route answers
 * 404, and nothing shows up in a list.
 *
 * The bytes are not uploaded here: POST /partners/media files an address the
 * upload routes (/partners/medias/uploads/*) already returned.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/partner-media-api.spec.ts
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { DESIGN_MODULE } from "../../src/modules/designs"
import { MEDIA_MODULE } from "../../src/modules/media"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(180_000)

// Our storage in this suite: the upload routes would return addresses under
// this base (#3131 — POST /partners/media takes only our own storage URLs).
process.env.PARTNER_MEDIA_URL_BASES = "https://cdn.test/partners/"

const PASSWORD = "supersecret"
const ok = { validateStatus: () => true }

async function createPartner(api: any, label: string) {
  const unique = Date.now() + Math.random().toString(36).slice(2, 6)
  const email = `pmedia-${label}-${unique}@jyt.test`
  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  let login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const res = await api.post(
    "/partners",
    {
      name: `PMedia ${label} ${unique}`,
      handle: `pmedia-${label}-${unique}`,
      admin: { email, first_name: "Test", last_name: "Partner" },
    },
    { headers: { Authorization: `Bearer ${login.data.token}` } }
  )
  expect(res.status).toBe(200)
  login = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  return { id: res.data.partner.id as string, headers: { Authorization: `Bearer ${login.data.token}` } }
}

function fileBody(name: string, extra: Record<string, any> = {}) {
  return {
    url: `https://cdn.test/partners/${name}`,
    name,
    mime_type: name.endsWith(".pdf") ? "application/pdf" : "image/jpeg",
    size: 1234,
    ...extra,
  }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("partner media library", () => {
    let A: { id: string; headers: Record<string, string> }
    let B: { id: string; headers: Record<string, string> }

    beforeEach(async () => {
      A = await createPartner(api, "a")
      B = await createPartner(api, "b")
    })

    it("files, searches, filters, folders, moves, attaches to an own design; delete waits for detach", async () => {
      const h = { headers: A.headers }

      // ── File three uploads ────────────────────────────────────────────────
      const front = await api.post("/partners/media", fileBody("kantha-front.jpg", { title: "Kantha front", tags: ["kantha"] }), h)
      expect(front.status).toBe(201)
      expect(front.data.media_file).toMatchObject({
        partner_id: A.id,
        file_type: "image",
        file_path: "https://cdn.test/partners/kantha-front.jpg",
        extension: "jpg",
      })
      const back = await api.post("/partners/media", fileBody("kantha-back.jpg"), h)
      const spec = await api.post("/partners/media", fileBody("size-chart.pdf"), h)
      expect(spec.data.media_file.file_type).toBe("document")

      // ── List, search, filter ──────────────────────────────────────────────
      const all = await api.get("/partners/media", h)
      expect(all.data.count).toBe(3)
      const found = await api.get("/partners/media?q=kantha", h)
      expect(found.data.media_files.map((m: any) => m.id).sort()).toEqual([front.data.media_file.id, back.data.media_file.id].sort())
      const docs = await api.get("/partners/media?file_type=document", h)
      expect(docs.data.media_files.map((m: any) => m.id)).toEqual([spec.data.media_file.id])
      const paged = await api.get("/partners/media?limit=2&offset=0", h)
      expect(paged.data.media_files).toHaveLength(2)
      expect(paged.data.count).toBe(3)

      // ── Folders + move ────────────────────────────────────────────────────
      const folder = await api.post("/partners/media-folders", { name: "Oshen tops" }, h)
      expect(folder.status).toBe(201)
      expect(folder.data.folder).toMatchObject({ partner_id: A.id, name: "Oshen tops", path: "/Oshen tops", level: 0 })
      const sub = await api.post("/partners/media-folders", { name: "Dec", parent_folder_id: folder.data.folder.id }, h)
      expect(sub.data.folder).toMatchObject({ path: "/Oshen tops/Dec", level: 1 })

      const moved = await api.post(`/partners/media/${front.data.media_file.id}/move`, { folder_id: folder.data.folder.id }, h)
      expect(moved.status).toBe(200)
      expect(moved.data.media_file.folder_id).toBe(folder.data.folder.id)
      const inFolder = await api.get(`/partners/media?folder_id=${folder.data.folder.id}`, h)
      expect(inFolder.data.media_files.map((m: any) => m.id)).toEqual([front.data.media_file.id])
      const atRoot = await api.get("/partners/media?folder_id=root", h)
      expect(atRoot.data.count).toBe(2)
      const detail = await api.get(`/partners/media-folders/${folder.data.folder.id}`, h)
      expect(detail.data.media_files.map((m: any) => m.id)).toEqual([front.data.media_file.id])
      expect(detail.data.child_folders.map((f: any) => f.id)).toEqual([sub.data.folder.id])

      // A non-empty folder is not deleted.
      const delFull = await api.delete(`/partners/media-folders/${folder.data.folder.id}`, { ...h, ...ok })
      expect(delFull.status).toBe(400)

      // ── Edit ──────────────────────────────────────────────────────────────
      const edited = await api.post(`/partners/media/${back.data.media_file.id}`, { alt_text: "Back of the kantha top", tags: ["kantha", "back"] }, h)
      expect(edited.data.media_file).toMatchObject({ alt_text: "Back of the kantha top", tags: ["kantha", "back"] })

      // ── Attach to an own design: the URL lands on the design ─────────────
      const design = await api.post("/partners/designs", { name: "Oshen top", design_type: "Original" }, h)
      expect(design.status).toBe(201)
      const designId = design.data.design.id
      const att = await api.post(
        `/partners/media/${front.data.media_file.id}/attach`,
        { target_type: "design", target_id: designId, is_thumbnail: true },
        h
      )
      expect(att.status).toBe(201)
      // Attaching again changes nothing.
      const again = await api.post(`/partners/media/${front.data.media_file.id}/attach`, { target_type: "design", target_id: designId }, h)
      expect(again.status).toBe(200)
      expect(again.data.created).toBe(false)

      const designs: any = getContainer().resolve(DESIGN_MODULE)
      let row = await designs.retrieveDesign(designId)
      const urls = (row.media_files ?? []).map((m: any) => m.url)
      expect(urls.filter((u: string) => u === "https://cdn.test/partners/kantha-front.jpg")).toHaveLength(1)
      expect(row.thumbnail_url).toBe("https://cdn.test/partners/kantha-front.jpg")

      const used = await api.get(`/partners/media?attached_to=design:${designId}`, h)
      expect(used.data.media_files.map((m: any) => m.id)).toEqual([front.data.media_file.id])
      const one = await api.get(`/partners/media/${front.data.media_file.id}`, h)
      expect(one.data.attachments).toHaveLength(1)

      // ── Delete is refused while attached; detach, then delete ────────────
      const refused = await api.delete(`/partners/media/${front.data.media_file.id}`, { ...h, ...ok })
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/Detach it first/)

      const det = await api.post(`/partners/media/${front.data.media_file.id}/detach`, { target_type: "design", target_id: designId }, h)
      expect(det.status).toBe(200)
      row = await designs.retrieveDesign(designId)
      expect((row.media_files ?? []).map((m: any) => m.url)).not.toContain("https://cdn.test/partners/kantha-front.jpg")
      expect(row.thumbnail_url).toBeNull()

      const del = await api.delete(`/partners/media/${front.data.media_file.id}`, h)
      expect(del.data).toMatchObject({ id: front.data.media_file.id, deleted: true })
      const gone = await api.get(`/partners/media/${front.data.media_file.id}`, { ...h, ...ok })
      expect(gone.status).toBe(404)
      expect((await api.get("/partners/media", h)).data.count).toBe(2)

      // Now empty: the sub-folder goes, then the folder.
      expect((await api.delete(`/partners/media-folders/${sub.data.folder.id}`, h)).status).toBe(200)
      expect((await api.delete(`/partners/media-folders/${folder.data.folder.id}`, h)).status).toBe(200)
    })

    it("another partner sees nothing and can change nothing; admin files stay out of every list", async () => {
      const mine = await api.post("/partners/media", fileBody("a-secret.jpg"), { headers: A.headers })
      const fileId = mine.data.media_file.id
      const aFolder = await api.post("/partners/media-folders", { name: "A only" }, { headers: A.headers })
      const aDesign = await api.post("/partners/designs", { name: "A design", design_type: "Original" }, { headers: A.headers })
      const theirs = await api.post("/partners/media", fileBody("b-own.jpg"), { headers: B.headers })
      const bFolder = await api.post("/partners/media-folders", { name: "B only" }, { headers: B.headers })

      const asB = { headers: B.headers, ...ok }
      expect((await api.get(`/partners/media/${fileId}`, asB)).status).toBe(404)
      expect((await api.post(`/partners/media/${fileId}`, { title: "stolen" }, asB)).status).toBe(404)
      expect((await api.delete(`/partners/media/${fileId}`, asB)).status).toBe(404)
      expect((await api.post(`/partners/media/${fileId}/move`, { folder_id: bFolder.data.folder.id }, asB)).status).toBe(404)
      expect((await api.post(`/partners/media/${fileId}/attach`, { target_type: "design", target_id: aDesign.data.design.id }, asB)).status).toBe(404)
      expect((await api.post(`/partners/media/${fileId}/detach`, { target_type: "design", target_id: aDesign.data.design.id }, asB)).status).toBe(404)
      expect((await api.get(`/partners/media-folders/${aFolder.data.folder.id}`, asB)).status).toBe(404)
      expect((await api.post(`/partners/media-folders/${aFolder.data.folder.id}`, { name: "x" }, asB)).status).toBe(404)
      expect((await api.delete(`/partners/media-folders/${aFolder.data.folder.id}`, asB)).status).toBe(404)

      // B's own file cannot go onto A's design, nor into A's folder.
      expect(
        (await api.post(`/partners/media/${theirs.data.media_file.id}/attach`, { target_type: "design", target_id: aDesign.data.design.id }, asB)).status
      ).toBe(404)
      expect((await api.post(`/partners/media/${theirs.data.media_file.id}/move`, { folder_id: aFolder.data.folder.id }, asB)).status).toBe(404)
      // A cannot file into B's folder either.
      expect(
        (await api.post("/partners/media", fileBody("a-into-b.jpg", { folder_id: bFolder.data.folder.id }), { headers: A.headers, ...ok })).status
      ).toBe(404)

      // A file JYT staff uploaded (no partner) is nobody's library.
      const media: any = getContainer().resolve(MEDIA_MODULE)
      const adminFile = await media.createMediaFiles({
        file_name: "jyt-banner.jpg",
        original_name: "jyt-banner.jpg",
        file_path: "https://cdn.test/jyt-banner.jpg",
        file_size: 10,
        file_type: "image",
        mime_type: "image/jpeg",
        extension: "jpg",
      })

      const bList = await api.get("/partners/media?limit=200", { headers: B.headers })
      expect(bList.data.media_files.map((m: any) => m.id)).toEqual([theirs.data.media_file.id])
      const aList = await api.get("/partners/media?limit=200", { headers: A.headers })
      expect(aList.data.media_files.map((m: any) => m.id)).toEqual([fileId])
      expect((await api.get(`/partners/media/${adminFile.id}`, asB)).status).toBe(404)
      const bFolders = await api.get("/partners/media-folders", { headers: B.headers })
      expect(bFolders.data.folders.map((f: any) => f.id)).toEqual([bFolder.data.folder.id])

      // Nothing of A's changed.
      const after = await api.get(`/partners/media/${fileId}`, { headers: A.headers })
      expect(after.data.media_file.title).toBeNull()
      expect(after.data.media_file.folder_id).toBeNull()
    })

    it("#3131: a media address must be a file in our storage — scripts, data, paths and other sites are refused", async () => {
      for (const url of [
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "/etc/passwd",
        "file:///etc/passwd",
        "http://cdn.test/partners/plain-http.jpg",
        "https://evil.test/partners/shot.jpg",
        "https://cdn.test.evil.test/partners/shot.jpg",
        "https://cdn.test/partners/../admin/secret.jpg",
        "https://user:pw@cdn.test/partners/shot.jpg",
      ]) {
        const r = await api.post("/partners/media", fileBody("shot.jpg", { url }), { headers: A.headers, ...ok })
        expect([url, r.status]).toEqual([url, 400])
      }
      expect((await api.get("/partners/media", { headers: A.headers })).data.count).toBe(0)
      // Our own storage address is filed.
      const good = await api.post("/partners/media", fileBody("good.jpg"), { headers: A.headers })
      expect(good.status).toBe(201)
    })

    it("a partner the design is assigned to may attach; a production run must be the partner's own", async () => {
      const owner = A
      const assignee = B
      const design = await api.post("/partners/designs", { name: "Shared design", design_type: "Original" }, { headers: owner.headers })
      const designId = design.data.design.id
      const file = await api.post("/partners/media", fileBody("assignee-shot.jpg"), { headers: assignee.headers })

      // Not yet assigned → 404.
      expect(
        (await api.post(`/partners/media/${file.data.media_file.id}/attach`, { target_type: "design", target_id: designId }, { headers: assignee.headers, ...ok })).status
      ).toBe(404)

      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create({ [DESIGN_MODULE]: { design_id: designId }, [PARTNER_MODULE]: { partner_id: assignee.id } })
      const ok201 = await api.post(`/partners/media/${file.data.media_file.id}/attach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })
      expect(ok201.status).toBe(201)

      // A run id that is not the caller's answers 404; a product needs its store.
      expect(
        (await api.post(`/partners/media/${file.data.media_file.id}/attach`, { target_type: "production_run", target_id: "prod_run_nope" }, { headers: assignee.headers, ...ok })).status
      ).toBe(404)
      expect(
        (await api.post(`/partners/media/${file.data.media_file.id}/attach`, { target_type: "product", target_id: "prod_nope" }, { headers: assignee.headers, ...ok })).status
      ).toBe(400)
    })

    it("#3131: an assigned partner detaching their copy of a URL never strips the owner's image or thumbnail", async () => {
      const owner = A
      const assignee = B
      const designs: any = getContainer().resolve(DESIGN_MODULE)
      const ownerUrl = "https://cdn.test/partners/owner-front.jpg"
      const design = await api.post("/partners/designs", { name: "Owner design", design_type: "Original" }, { headers: owner.headers })
      const designId = design.data.design.id
      const mine = await api.post("/partners/media", fileBody("owner-front.jpg"), { headers: owner.headers })
      expect((await api.post(`/partners/media/${mine.data.media_file.id}/attach`, { target_type: "design", target_id: designId, is_thumbnail: true }, { headers: owner.headers })).status).toBe(201)
      // setup: the design is assigned to the second partner.
      await (getContainer().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [DESIGN_MODULE]: { design_id: designId },
        [PARTNER_MODULE]: { partner_id: assignee.id },
      })

      // 1. The assignee files a record with the owner's URL, attaches, detaches.
      const copy = await api.post("/partners/media", fileBody("owner-front.jpg", { name: "copy.jpg" }), { headers: assignee.headers })
      expect(copy.status).toBe(201)
      expect((await api.post(`/partners/media/${copy.data.media_file.id}/attach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })).status).toBe(201)
      expect((await api.post(`/partners/media/${copy.data.media_file.id}/detach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })).status).toBe(200)
      let row = await designs.retrieveDesign(designId)
      expect((row.media_files ?? []).map((m: any) => m.url)).toContain(ownerUrl)
      expect(row.thumbnail_url).toBe(ownerUrl)

      // 2. The assignee adds their own photo as the thumbnail, then detaches it:
      //    their photo goes, and the owner's thumbnail comes back.
      const theirs = await api.post("/partners/media", fileBody("assignee-shot.jpg"), { headers: assignee.headers })
      expect((await api.post(`/partners/media/${theirs.data.media_file.id}/attach`, { target_type: "design", target_id: designId, is_thumbnail: true }, { headers: assignee.headers })).status).toBe(201)
      expect((await designs.retrieveDesign(designId)).thumbnail_url).toBe("https://cdn.test/partners/assignee-shot.jpg")
      expect((await api.post(`/partners/media/${theirs.data.media_file.id}/detach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })).status).toBe(200)
      row = await designs.retrieveDesign(designId)
      expect((row.media_files ?? []).map((m: any) => m.url)).toEqual([ownerUrl])
      expect(row.thumbnail_url).toBe(ownerUrl)

      // 3. The assignee adds a photo first, the owner attaches the same URL; the
      //    assignee's detach leaves it, since the owner still uses it.
      const shared = await api.post("/partners/media", fileBody("both.jpg"), { headers: assignee.headers })
      expect((await api.post(`/partners/media/${shared.data.media_file.id}/attach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })).status).toBe(201)
      const ownerCopy = await api.post("/partners/media", fileBody("both.jpg"), { headers: owner.headers })
      expect((await api.post(`/partners/media/${ownerCopy.data.media_file.id}/attach`, { target_type: "design", target_id: designId }, { headers: owner.headers })).status).toBe(201)
      expect((await api.post(`/partners/media/${shared.data.media_file.id}/detach`, { target_type: "design", target_id: designId }, { headers: assignee.headers })).status).toBe(200)
      expect(((await designs.retrieveDesign(designId)).media_files ?? []).map((m: any) => m.url)).toContain("https://cdn.test/partners/both.jpg")

      // The owner detaching their own image still takes it off.
      expect((await api.post(`/partners/media/${mine.data.media_file.id}/detach`, { target_type: "design", target_id: designId }, { headers: owner.headers })).status).toBe(200)
      row = await designs.retrieveDesign(designId)
      expect((row.media_files ?? []).map((m: any) => m.url)).not.toContain(ownerUrl)
      expect(row.thumbnail_url).toBeNull()
    })
  })
})
