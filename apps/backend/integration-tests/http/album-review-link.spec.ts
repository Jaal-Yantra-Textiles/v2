/**
 * #2909 — ask a partner about a media folder's photos on a one-tap link.
 *
 * Admin mints a link for a folder → the PUBLIC page lists the photos as cards
 * → the partner clubs two photos into one piece and answers spinning + ₹
 * ranges once → the admin read shows that one answered card on both photos →
 * revoking the link hides the photos at once and refuses further saves.
 */
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { MEDIA_MODULE } from "../../src/modules/media"
import { PARTNER_MODULE } from "../../src/modules/partner"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(() => {
  let headers: any
  const { api, getContainer } = getSharedTestEnv()
  const uniq = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`

  beforeEach(async () => {
    const container = getContainer()
    await createAdminUser(container)
    headers = await getAuthHeaders(api)
  })

  it("mint → partner clubs and answers → admin sees it → revoke hides it", async () => {
    const container = getContainer()
    const media: any = container.resolve(MEDIA_MODULE)
    const u = uniq()
    const folder = await media.createFolders({ name: `Kashmir shoot ${u}`, slug: `kashmir-${u}`, path: `/kashmir-${u}` })
    const photos: string[] = []
    for (const n of [1, 2, 3]) {
      const f = await media.createMediaFiles({
        file_name: `DSC0567${n}.jpg`,
        original_name: `DSC0567${n}.jpg`,
        file_path: `https://cdn.example.com/kashmir/DSC0567${n}.jpg`,
        file_size: 1000,
        file_type: "image",
        mime_type: "image/jpeg",
        extension: "jpg",
        folder_id: folder.id,
      })
      photos.push(f.id)
    }
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Unique Pashmina ${u}`, handle: `up-${u}` })

    // Mint, not sent.
    const minted = await api.post(
      `/admin/medias/folders/${folder.id}/review-links`,
      { partner_id: partner.id, expires_in_days: 7 },
      headers
    )
    expect(minted.status).toBe(201)
    expect(minted.data.photo_count).toBe(3)
    expect(minted.data.whatsapp).toBeNull()
    const token = String(minted.data.url).split("/album-review/")[1]
    expect(token?.length).toBeGreaterThan(20)

    // Public page: three cards, nothing answered. No auth headers.
    const page = await api.get(`/partners/album-reviews/${token}`)
    expect(page.data.review.usable).toBe(true)
    expect(page.data.cards.map((c: any) => c.photos.length)).toEqual([1, 1, 1])

    // Club photos 1+2 as one piece and answer once.
    const saved = await api.post(`/partners/album-reviews/${token}/cards`, {
      media_file_ids: [photos[0], photos[1]],
      spinning: "hand_spun",
      wholesale_min: "4000",
      wholesale_max: 5500,
      retail_min: 11000,
      retail_max: 8000,
    })
    expect(saved.data.cards.map((c: any) => c.photos.length)).toEqual([2, 1])
    expect(saved.data.answered_cards).toBe(1)
    expect(saved.data.cards[0].answer).toMatchObject({
      spinning: "hand_spun",
      wholesale_min: 4000,
      wholesale_max: 5500,
      retail_min: 8000, // a backwards range is swapped, not refused
      retail_max: 11000,
    })

    // A photo from another folder is refused.
    const stranger = await api
      .post(`/partners/album-reviews/${token}/cards`, { media_file_ids: ["media_not_here"] })
      .catch((e: any) => e.response)
    expect(stranger.status).toBe(400)

    // Admin read: one answered card, both photos, partner named.
    const admin = await api.get(`/admin/medias/folders/${folder.id}/review-links`, headers)
    const link = admin.data.review_links[0]
    expect(link.partner_name).toBe(partner.name)
    expect(link.answered_cards).toBe(1)
    expect(link).not.toHaveProperty("token_hash")

    // Revoke → the page shows nothing, saves are refused, answers kept.
    await api.delete(`/admin/medias/folders/${folder.id}/review-links/${link.id}`, headers)
    const after = await api.get(`/partners/album-reviews/${token}`)
    expect(after.data.review.usable).toBe(false)
    expect(after.data.cards).toEqual([])
    const refused = await api
      .post(`/partners/album-reviews/${token}/cards`, { media_file_ids: [photos[2]], spinning: "mill_spun" })
      .catch((e: any) => e.response)
    expect(refused.status).toBe(400)
    const kept = await media.listAlbumReviewAnswers({ link_id: link.id })
    expect(kept).toHaveLength(2)
  })
  it("signed-in partner (apps): lists, opens and saves only their own albums", async () => {
    const container = getContainer()
    const media: any = container.resolve(MEDIA_MODULE)
    const u = uniq()
    const email = `album-${u}@medusa-test.com`
    await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
    const l1 = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
    const created = await api.post(
      "/partners",
      { name: `Album Partner ${u}`, handle: `album-${u}`, admin: { email, first_name: "A", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const partnerId = created.data.partner.id
    const l2 = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
    const ph = { headers: { Authorization: `Bearer ${l2.data.token}` } }

    const folder = await media.createFolders({ name: `Shoot ${u}`, slug: `shoot-${u}`, path: `/shoot-${u}` })
    const ids: string[] = []
    for (const n of [1, 2]) {
      const f = await media.createMediaFiles({
        file_name: `P${n}.jpg`, original_name: `P${n}.jpg`, file_path: `https://cdn.example.com/P${n}.jpg`,
        file_size: 1, file_type: "image", mime_type: "image/jpeg", extension: "jpg", folder_id: folder.id,
      })
      ids.push(f.id)
    }
    const mine = await api.post(`/admin/medias/folders/${folder.id}/review-links`, { partner_id: partnerId }, headers)
    const other = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Other ${u}`, handle: `other-${u}` })
    const theirs = await api.post(`/admin/medias/folders/${folder.id}/review-links`, { partner_id: other.id }, headers)

    const list = await api.get(`/partners/album-review-links`, ph)
    expect(list.data.album_reviews).toHaveLength(1)
    const row = list.data.album_reviews[0]
    expect(row).toMatchObject({ id: mine.data.review_link.id, usable: true, photo_count: 2, piece_count: 2, answered_cards: 0 })
    expect(row.cover_url).toBe("https://cdn.example.com/P1.jpg")
    expect(row).not.toHaveProperty("token_hash")

    const open = await api.get(`/partners/album-review-links/${row.id}`, ph)
    expect(open.data.cards).toHaveLength(2)

    const saved = await api.post(
      `/partners/album-review-links/${row.id}/cards`,
      { media_file_ids: ids, spinning: "mill_spun", retail_min: 2500 },
      ph
    )
    expect(saved.data.answered_cards).toBe(1)
    expect(saved.data.cards[0].photos).toHaveLength(2)

    // Another partner's album is invisible: 404, not 403.
    const blocked = await api
      .get(`/partners/album-review-links/${theirs.data.review_link.id}`, ph)
      .catch((e: any) => e.response)
    expect(blocked.status).toBe(404)
    // And no login at all is refused.
    const anon = await api.get(`/partners/album-review-links`).catch((e: any) => e.response)
    expect(anon.status).toBe(401)
  })
})
