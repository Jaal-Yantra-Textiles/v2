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
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import MediaTextileAnalysisLink from "../../src/links/media-textile-analysis-link"
import { MEDIA_MODULE } from "../../src/modules/media"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { TEXTILE_ANALYSIS_MODULE } from "../../src/modules/textile-analysis"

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
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Example Pashmina ${u}`, handle: `up-${u}` })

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
  it("staff pre-club: fewer unanswered cards → partner answers once → an answered photo is never re-grouped", async () => {
    const container = getContainer()
    const media: any = container.resolve(MEDIA_MODULE)
    const u = uniq()
    const folder = await media.createFolders({ name: `Weaver shoot ${u}`, slug: `weaver-${u}`, path: `/weaver-${u}` })
    const photos: string[] = []
    for (const n of [1, 2, 3, 4, 5]) {
      const f = await media.createMediaFiles({
        file_name: `W${n}.jpg`, original_name: `W${n}.jpg`, file_path: `https://cdn.example.com/weaver/W${n}.jpg`,
        file_size: 1000, file_type: "image", mime_type: "image/jpeg", extension: "jpg", folder_id: folder.id,
      })
      photos.push(f.id)
      // Album order is upload time: keep the five apart.
      await new Promise((r) => setTimeout(r, 15))
    }
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Weaver ${u}`, handle: `weaver-${u}` })
    const minted = await api.post(
      `/admin/medias/folders/${folder.id}/review-links`,
      { partner_id: partner.id, kind: "fabric" },
      headers
    )
    const linkId = minted.data.review_link.id
    const token = String(minted.data.url).split("/album-review/")[1]
    const groupsUrl = `/admin/medias/folders/${folder.id}/review-links/${linkId}/groups`

    // Preview: the counts, and nothing written. Photos 1+3+5 are NOT adjacent.
    const groups = [[photos[4], photos[0], photos[2]]]
    const preview = await api.post(groupsUrl, { groups, preview: true }, headers)
    expect(preview.data).toMatchObject({
      preview: true, groups_written: 1, photos_clubbed: 3, cards_before: 5, cards_after: 3, answered_cards: 0,
    })
    expect(await media.listAlbumReviewAnswers({ link_id: linkId })).toHaveLength(0)

    // Bad requests: unknown key, a group of one, a photo from elsewhere, a photo in two groups.
    for (const bad of [
      { groups, surprise: true },
      { groups: [[photos[0]]] },
      { groups: [[photos[0], "media_not_here"]] },
      { groups: [[photos[0], photos[1]], [photos[1], photos[2]]] },
      {},
    ]) {
      const r = await api.post(groupsUrl, bad, headers).catch((e: any) => e.response)
      expect(r.status).toBe(400)
    }
    expect(await media.listAlbumReviewAnswers({ link_id: linkId })).toHaveLength(0)

    // For real.
    const clubbed = await api.post(groupsUrl, { groups }, headers)
    expect(clubbed.data).toMatchObject({ preview: false, groups_written: 1, photos_clubbed: 3, cards_before: 5, cards_after: 3 })

    // The partner's page: three cards, none answered, the club where its first photo sits.
    const page = await api.get(`/partners/album-reviews/${token}`)
    expect(page.data.cards.map((c: any) => c.photos.map((p: any) => p.id))).toEqual([
      [photos[0], photos[2], photos[4]],
      [photos[1]],
      [photos[3]],
    ])
    expect(page.data.cards.map((c: any) => c.answered)).toEqual([false, false, false])
    expect(page.data.answered_cards).toBe(0)

    // He says photo 5 is not the same fabric: it becomes its own unanswered card.
    const split = await api.post(`/partners/album-reviews/${token}/cards`, {
      media_file_ids: [photos[0], photos[2]],
      fibre: null, width: null, width_unit: "inch", metres_available: null, price_per_metre: null, min_length_m: null, note: null,
    })
    expect(split.data.cards.map((c: any) => c.photos.length)).toEqual([2, 1, 1, 1])
    expect(split.data.answered_cards).toBe(0)

    // Staff put it back (an unanswered photo may be re-grouped), then clear and club again.
    const back = await api.post(groupsUrl, { groups }, headers)
    expect(back.data).toMatchObject({ cards_before: 4, cards_after: 3 })
    const cleared = await api.post(groupsUrl, { clear_unanswered: true }, headers)
    expect(cleared.data).toMatchObject({ groups_written: 0, cards_before: 3, cards_after: 5 })
    expect(await media.listAlbumReviewAnswers({ link_id: linkId })).toHaveLength(0)
    await api.post(groupsUrl, { groups }, headers)

    // He answers the clubbed card ONCE: every photo in it carries the answer.
    const answered = await api.post(`/partners/album-reviews/${token}/cards`, {
      media_file_ids: [photos[0], photos[2], photos[4]],
      fibre: "Wool", price_per_metre: "850", metres_available: 40,
    })
    expect(answered.data.answered_cards).toBe(1)
    const rows = await media.listAlbumReviewAnswers({ link_id: linkId })
    expect(rows).toHaveLength(3)
    expect(rows.map((r: any) => r.media_file_id).sort()).toEqual([photos[0], photos[2], photos[4]].sort())
    expect(rows.every((r: any) => r.fibre === "Wool" && r.price_per_metre === 850 && r.group_key === photos[0])).toBe(true)

    // A second pre-club touching an answered photo is refused whole, names it, writes nothing.
    const refused = await api
      .post(groupsUrl, { groups: [[photos[1], photos[3]], [photos[2], photos[4]]] }, headers)
      .catch((e: any) => e.response)
    expect(refused.status).toBe(400)
    expect(String(refused.data.message)).toContain(photos[2])
    expect(String(refused.data.message)).toContain(photos[4])
    const cleanRefused = await api
      .post(groupsUrl, { groups: [[photos[2], photos[1]]], clear_unanswered: true }, headers)
      .catch((e: any) => e.response)
    expect(cleanRefused.status).toBe(400)
    const still = await media.listAlbumReviewAnswers({ link_id: linkId })
    expect(still).toHaveLength(3)
    expect(still.every((r: any) => r.group_key === photos[0] && r.fibre === "Wool")).toBe(true)

    // The untouched pair can still be clubbed; clear then leaves the answered card alone.
    const rest = await api.post(groupsUrl, { groups: [[photos[1], photos[3]]] }, headers)
    expect(rest.data).toMatchObject({ cards_before: 3, cards_after: 2, answered_cards: 1 })
    const clearAgain = await api.post(groupsUrl, { clear_unanswered: true }, headers)
    expect(clearAgain.data).toMatchObject({ cards_after: 3, answered_cards: 1 })
    expect(await media.listAlbumReviewAnswers({ link_id: linkId })).toHaveLength(3)
  })
  it("staff prefill: partner sees the values, not answered → saves unchanged → answered → staff are refused", async () => {
    const container = getContainer()
    const media: any = container.resolve(MEDIA_MODULE)
    const u = uniq()
    const email = `prefill-${u}@medusa-test.com`
    await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
    const l1 = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
    const created = await api.post(
      "/partners",
      { name: `Prefill Weaver ${u}`, handle: `prefill-${u}`, admin: { email, first_name: "P", last_name: "W" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
    const ph = { headers: { Authorization: `Bearer ${l2.data.token}` } }

    const folder = await media.createFolders({ name: `Prefill shoot ${u}`, slug: `prefill-${u}`, path: `/prefill-${u}` })
    const photos: string[] = []
    for (const n of [1, 2, 3, 4]) {
      const f = await media.createMediaFiles({
        file_name: `F${n}.jpg`, original_name: `F${n}.jpg`, file_path: `https://cdn.example.com/prefill/F${n}.jpg`,
        file_size: 1000, file_type: "image", mime_type: "image/jpeg", extension: "jpg", folder_id: folder.id,
      })
      photos.push(f.id)
      await new Promise((r) => setTimeout(r, 15))
    }
    const minted = await api.post(
      `/admin/medias/folders/${folder.id}/review-links`,
      { partner_id: created.data.partner.id, kind: "fabric" },
      headers
    )
    const linkId = minted.data.review_link.id
    const token = String(minted.data.url).split("/album-review/")[1]
    const groupsUrl = `/admin/medias/folders/${folder.id}/review-links/${linkId}/groups`

    // Refused: the other kind's field, a figure the partner's form would refuse,
    // an unknown answer key, one photo with no answer.
    for (const bad of [
      { groups: [{ media_ids: [photos[0], photos[1]], answer: { spinning: "hand_spun" } }] },
      { groups: [{ media_ids: [photos[0], photos[1]], answer: { price_per_metre: 0 } }] },
      { groups: [{ media_ids: [photos[0], photos[1]], answer: { price: 850 } }] },
      { groups: [{ media_ids: [photos[0]] }] },
    ]) {
      const r = await api.post(groupsUrl, bad, headers).catch((e: any) => e.response)
      expect(r.status).toBe(400)
    }
    expect(await media.listAlbumReviewAnswers({ link_id: linkId })).toHaveLength(0)

    // Staff: club 1+2 with a prefill, prefill photo 3 alone, leave 4.
    const groups = [
      { media_ids: [photos[0], photos[1]], answer: { fibre: "Merino wool", price_per_metre: 850, width: 44, width_unit: "inch" } },
      { media_ids: [photos[2]], answer: { price_per_metre: "1200", note: "Price read from the tag" } },
    ]
    const preview = await api.post(groupsUrl, { groups, preview: true }, headers)
    expect(preview.data).toMatchObject({ preview: true, cards_before: 4, cards_after: 3, cards_prefilled: 2, answered_cards: 0 })
    expect(await media.listAlbumReviewAnswers({ link_id: linkId })).toHaveLength(0)
    const done = await api.post(groupsUrl, { groups }, headers)
    expect(done.data).toMatchObject({
      preview: false, groups_written: 2, photos_clubbed: 2, cards_before: 4, cards_after: 3, cards_prefilled: 2, answered_cards: 0,
    })
    const written = await media.listAlbumReviewAnswers({ link_id: linkId })
    expect(written).toHaveLength(3)
    expect(written.every((r: any) => r.prefilled_at != null)).toBe(true)

    // The partner's page: the values are there, nothing is answered.
    const page = await api.get(`/partners/album-reviews/${token}`)
    expect(page.data.cards.map((c: any) => [c.photos.length, c.answered, c.prefilled])).toEqual([
      [2, false, true],
      [1, false, true],
      [1, false, false],
    ])
    expect(page.data.cards[0].answer).toMatchObject({ fibre: "Merino wool", price_per_metre: 850, width: 44, width_unit: "inch" })
    expect(page.data.cards[1].answer).toMatchObject({ price_per_metre: 1200, note: "Price read from the tag" })
    expect(page.data.answered_cards).toBe(0)
    // Signed in (the apps): same cards, and the list counts nothing as answered.
    const app = await api.get(`/partners/album-review-links/${linkId}`, ph)
    expect(app.data.cards.map((c: any) => [c.answered, c.prefilled])).toEqual([[false, true], [false, true], [false, false]])
    expect(app.data.answered_cards).toBe(0)
    const list = await api.get(`/partners/album-review-links?include_fabric=true`, ph)
    expect(list.data.album_reviews.find((r: any) => r.id === linkId)).toMatchObject({ piece_count: 3, answered_cards: 0 })
    // Admin read: prefilled, not answered. And no product is drafted from a prefill.
    const admin = await api.get(`/admin/medias/folders/${folder.id}/review-links`, headers)
    expect(admin.data.review_links[0]).toMatchObject({ answered_cards: 0, prefilled_cards: 2 })
    const drafts = await api.post(
      `/admin/medias/folders/${folder.id}/review-links/${linkId}/draft-products`,
      { preview: true, price_from: "price_per_metre" },
      headers
    )
    expect(drafts.data.to_create).toBe(0)
    expect(drafts.data.plan.map((p: any) => p.skipped)).toEqual(["not_answered", "not_answered", "not_answered"])

    // Staff may still correct their own prefill.
    const fixed = await api.post(
      groupsUrl,
      { groups: [{ media_ids: [photos[2]], answer: { price_per_metre: 1250 } }] },
      headers
    )
    expect(fixed.data).toMatchObject({ cards_prefilled: 2, answered_cards: 0 })

    // He saves card 1 UNCHANGED on the link page: now it is his answer.
    const saved = await api.post(`/partners/album-reviews/${token}/cards`, {
      media_file_ids: [photos[0], photos[1]],
      fibre: "Merino wool", price_per_metre: "850", width: "44", width_unit: "inch",
      metres_available: null, min_length_m: null, note: null,
    })
    expect(saved.data.cards.map((c: any) => [c.answered, c.prefilled])).toEqual([[true, false], [false, true], [false, false]])
    expect(saved.data.answered_cards).toBe(1)
    // And card 2 from the app route: same rule.
    const savedApp = await api.post(
      `/partners/album-review-links/${linkId}/cards`,
      { media_file_ids: [photos[2]], price_per_metre: 1250 },
      ph
    )
    expect(savedApp.data.cards.map((c: any) => [c.answered, c.prefilled])).toEqual([[true, false], [true, false], [false, false]])
    expect(savedApp.data.answered_cards).toBe(2)
    const rows = await media.listAlbumReviewAnswers({ link_id: linkId })
    expect(rows.every((r: any) => r.prefilled_at == null)).toBe(true)

    // Staff are refused on both now, whole request, nothing written.
    const refused = await api
      .post(
        groupsUrl,
        { groups: [{ media_ids: [photos[0], photos[1]], answer: { price_per_metre: 1 } }, { media_ids: [photos[2], photos[3]] }] },
        headers
      )
      .catch((e: any) => e.response)
    expect(refused.status).toBe(400)
    for (const id of [photos[0], photos[1], photos[2]]) expect(String(refused.data.message)).toContain(id)
    const after = await media.listAlbumReviewAnswers({ link_id: linkId })
    expect(after).toHaveLength(3)
    expect(after.filter((r: any) => r.price_per_metre === 850)).toHaveLength(2)
    expect(after.find((r: any) => r.media_file_id === photos[2]).price_per_metre).toBe(1250)

    // Now the saved cards draft.
    const drafts2 = await api.post(
      `/admin/medias/folders/${folder.id}/review-links/${linkId}/draft-products`,
      { preview: true, price_from: "price_per_metre" },
      headers
    )
    expect(drafts2.data.to_create).toBe(2)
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
  it("answers → draft products: preview writes nothing, create makes drafts, second run skips", async () => {
    const container = getContainer()
    const media: any = container.resolve(MEDIA_MODULE)
    const fulfillment: any = container.resolve(Modules.FULFILLMENT)
    if (!(await fulfillment.listShippingProfiles({ type: "default" })).length) {
      await fulfillment.createShippingProfiles({ name: "Default", type: "default" })
    }
    const u = uniq()
    const folder = await media.createFolders({ name: `Drafts ${u}`, slug: `drafts-${u}`, path: `/drafts-${u}` })
    const ids: string[] = []
    for (const n of [1, 2, 3]) {
      const f = await media.createMediaFiles({
        file_name: `D${n}.jpg`, original_name: `D${n}.jpg`, file_path: `https://cdn.example.com/D${n}-${u}.jpg`,
        file_size: 1, file_type: "image", mime_type: "image/jpeg", extension: "jpg", folder_id: folder.id,
      })
      ids.push(f.id)
    }
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Drafter ${u}`, handle: `drafter-${u}` })
    const minted = await api.post(
      `/admin/medias/folders/${folder.id}/review-links`,
      { partner_id: partner.id, label: "Kashmir shoot" },
      headers
    )
    const token = String(minted.data.url).split("/album-review/")[1]
    const linkId = minted.data.review_link.id
    // Piece 1 = photos 1+2 (answered). Photo 3 unanswered.
    await api.post(`/partners/album-reviews/${token}/cards`, {
      media_file_ids: [ids[0], ids[1]], spinning: "hand_spun", wholesale_min: 4000, wholesale_max: 5500, retail_min: 9000, retail_max: 12000,
    })

    // Photo 1 was run through the textile analysis: it titles the draft.
    const analyses: any = container.resolve(TEXTILE_ANALYSIS_MODULE)
    const txan = await analyses.createTextileAnalyses({
      source: "internal_extraction",
      title: `Rose Pink Pashmina Stole ${u}`,
      description: "Fine twill weave with a kani border.",
      confidence: 0.8,
    })
    await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
      [MEDIA_MODULE]: { media_file_id: ids[0] },
      [TEXTILE_ANALYSIS_MODULE]: { textile_analysis_id: txan.id },
    })

    const url = `/admin/medias/folders/${folder.id}/review-links/${linkId}/draft-products`
    const preview = await api.post(url, { price_from: "retail_max" }, headers)
    expect(preview.data.preview).toBe(true)
    expect(preview.data.to_create).toBe(1)
    expect(preview.data.with_analysis).toBe(1)
    expect(preview.data.created).toEqual([])
    const productModule: any = container.resolve(Modules.PRODUCT)
    const titled = async () => productModule.listProducts({ title: `Rose Pink Pashmina Stole ${u}` }, { relations: ["images", "variants"] })
    expect(await titled()).toHaveLength(0)

    const made = await api.post(url, { preview: false, price_from: "retail_max" }, headers)
    expect(made.data.created).toHaveLength(1)
    const [prod] = await titled()
    expect(prod.status).toBe("draft")
    expect(prod.images.map((i: any) => i.url).sort()).toEqual([`https://cdn.example.com/D1-${u}.jpg`, `https://cdn.example.com/D2-${u}.jpg`])
    expect(prod.description).toContain("Hand-spun")
    expect(prod.description.startsWith("Fine twill weave with a kani border.")).toBe(true)
    expect(prod.handle).toMatch(new RegExp(`-${linkId.slice(-6).toLowerCase()}-1$`))
    expect(prod.metadata.album_review.textile_analysis_id).toBe(txan.id)
    expect(prod.metadata.album_review.link_id).toBe(linkId)
    // No sales channel: no buyer can see it.
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data } = await query.graph({ entity: "product", fields: ["id", "sales_channels.id"], filters: { id: prod.id } })
    expect(data[0].sales_channels ?? []).toEqual([])
    const { data: priced } = await query.graph({
      entity: "product",
      fields: ["variants.prices.amount", "variants.prices.currency_code"],
      filters: { id: prod.id },
    })
    expect(priced[0].variants[0].prices.map((p: any) => [Number(p.amount), p.currency_code])).toEqual([[12000, "inr"]])

    const again = await api.post(url, { preview: false }, headers)
    expect(again.data.to_create).toBe(0)
    expect(again.data.plan[0].skipped).toBe("already_drafted")
    expect(await titled()).toHaveLength(1)
  })

  /** A partner signed up through the API, with a store on its own sales channel. */
  const partnerWithStore = async (u: string) => {
    const email = `fabric-${u}@medusa-test.com`
    await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
    const l1 = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
    const created = await api.post(
      "/partners",
      { name: `Weaver ${u}`, handle: `weaver-${u}`, admin: { email, first_name: "W", last_name: "V" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
    const ph = { headers: { Authorization: `Bearer ${l2.data.token}` } }
    const currencies = (await api.get("/admin/currencies", headers)).data.currencies || []
    const code = String((currencies.find((c: any) => c.code?.toLowerCase() === "inr") || currencies[0]).code).toLowerCase()
    const storeRes = await api.post(
      "/partners/stores",
      {
        store: { name: `Weaver Store ${u}`, supported_currencies: [{ currency_code: code, is_default: true }] },
        sales_channel: { name: `Weaver Channel ${u}`, description: "Default" },
        region: { name: `Weaver Region ${u}`, currency_code: code, countries: ["in"] },
        location: { name: "Loom", address: { address_1: "1 Loom St", city: "Kullu", postal_code: "175101", country_code: "IN" } },
      },
      ph
    )
    const store = storeRes.data.store
    return {
      partnerId: created.data.partner.id as string,
      ph,
      storeId: store.id as string,
      salesChannelId: (store.default_sales_channel_id || storeRes.data.sales_channel?.id) as string,
    }
  }

  const folderWithPhotos = async (u: string, n: number, tag: string) => {
    const media: any = getContainer().resolve(MEDIA_MODULE)
    const folder = await media.createFolders({ name: `${tag} ${u}`, slug: `${tag}-${u}`.toLowerCase(), path: `/${tag}-${u}`.toLowerCase() })
    const ids: string[] = []
    for (let i = 1; i <= n; i++) {
      const f = await media.createMediaFiles({
        file_name: `${tag}${i}.jpg`, original_name: `${tag}${i}.jpg`, file_path: `https://cdn.example.com/${tag}${i}-${u}.jpg`,
        file_size: 1, file_type: "image", mime_type: "image/jpeg", extension: "jpg", folder_id: folder.id,
      })
      ids.push(f.id)
    }
    return { folder, ids }
  }

  const appNotices = async (partnerId: string, channel = "feed") =>
    (
      await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
        { channel, receiver_id: partnerId },
        { take: 100 }
      )
    ).filter((n: any) => n.trigger_type === "album_review_link.created")

  it("fabric link: partner enters price per metre and details, drafts land in his own store only when asked", async () => {
    const container = getContainer()
    const media: any = container.resolve(MEDIA_MODULE)
    const u = uniq()
    const { partnerId, ph, storeId, salesChannelId } = await partnerWithStore(u)
    const { folder, ids } = await folderWithPhotos(u, 3, "Fab")

    // A link with no kind is a piece link, and tells nobody.
    const plain = await api.post(`/admin/medias/folders/${folder.id}/review-links`, { partner_id: partnerId }, headers)
    expect(plain.data.review_link.kind).toBe("piece")
    expect(plain.data.app_notified).toBe(false)
    expect(await appNotices(partnerId)).toHaveLength(0)
    expect(await appNotices(partnerId, "push")).toHaveLength(0)

    // An unknown kind is refused at the door.
    const bad = await api
      .post(`/admin/medias/folders/${folder.id}/review-links`, { partner_id: partnerId, kind: "yarn" }, headers)
      .catch((e: any) => e.response)
    expect(bad.status).toBe(400)

    // Fabric link, with the app notification asked for.
    const minted = await api.post(
      `/admin/medias/folders/${folder.id}/review-links`,
      { partner_id: partnerId, kind: "fabric", label: "Handloom lengths", notify_app: true },
      headers
    )
    expect(minted.status).toBe(201)
    expect(minted.data.review_link.kind).toBe("fabric")
    expect(minted.data.whatsapp).toBeNull()
    expect(minted.data.app_notified).toBe(true)
    const linkId = minted.data.review_link.id
    const token = String(minted.data.url).split("/album-review/")[1]

    // One bell entry + one push row, for this partner, pointing at the link id (never the token).
    const bell = await appNotices(partnerId)
    expect(bell).toHaveLength(1)
    expect(bell[0].resource_id).toBe(linkId)
    expect(bell[0].data).toMatchObject({
      title: "Photos to look at",
      description: "3 photos of your fabric: Handloom lengths. Tell us the price for one metre and the details.",
      url: `/album-review/${linkId}`,
      album_review_link_id: linkId,
    })
    expect(JSON.stringify(bell[0].data)).not.toContain(token)
    expect(await appNotices(partnerId, "push")).toHaveLength(1)

    // The page says it is a fabric album.
    const page = await api.get(`/partners/album-reviews/${token}`)
    expect(page.data.review.kind).toBe("fabric")
    expect(page.data.cards).toHaveLength(3)

    // Photos 1+2 are one fabric. Typed on a phone: text, with an empty box.
    const saved = await api.post(`/partners/album-reviews/${token}/cards`, {
      media_file_ids: [ids[0], ids[1]],
      fibre: " Cotton ",
      width: "44",
      width_unit: "inch",
      metres_available: "12.5",
      price_per_metre: "450",
      min_length_m: "",
      note: "woven border",
    })
    expect(saved.data.review.kind).toBe("fabric")
    expect(saved.data.answered_cards).toBe(1)
    expect(saved.data.cards[0].answer).toMatchObject({
      fibre: "Cotton",
      width: 44,
      width_unit: "inch",
      metres_available: 12.5,
      price_per_metre: 450,
      min_length_m: null, // empty stays null, not 0
      spinning: null,
      wholesale_min: null,
      note: "woven border",
    })
    // Read the rows back: typed columns, null where nothing was typed.
    const rows = await media.listAlbumReviewAnswers({ link_id: linkId })
    expect(rows).toHaveLength(2)
    for (const r of rows) {
      expect(r).toMatchObject({ fibre: "Cotton", width: 44, width_unit: "inch", metres_available: 12.5, price_per_metre: 450 })
      expect(r.min_length_m).toBeNull()
      expect(r.retail_min).toBeNull()
    }

    // Refused, and nothing written: zero, a piece answer on a fabric link, an unknown field.
    const post = (body: any) => api.post(`/partners/album-reviews/${token}/cards`, body).catch((e: any) => e.response)
    expect((await post({ media_file_ids: [ids[2]], price_per_metre: 0 })).status).toBe(400)
    expect((await post({ media_file_ids: [ids[2]], metres_available: "-4" })).status).toBe(400)
    expect((await post({ media_file_ids: [ids[2]], width: 44 })).status).toBe(400)
    expect((await post({ media_file_ids: [ids[2]], spinning: "hand_spun" })).status).toBe(400)
    expect((await post({ media_file_ids: [ids[2]], price_per_meter: 450 })).status).toBe(400)
    expect(await media.listAlbumReviewAnswers({ link_id: linkId })).toHaveLength(2)
    // And a fabric answer on the piece link is refused too.
    const plainToken = String(plain.data.url).split("/album-review/")[1]
    const onPiece = await api
      .post(`/partners/album-reviews/${plainToken}/cards`, { media_file_ids: [ids[2]], price_per_metre: 450 })
      .catch((e: any) => e.response)
    expect(onPiece.status).toBe(400)

    // The apps' list keeps its old rows: a fabric album shows only to a client that asks.
    const oldList = await api.get(`/partners/album-review-links`, ph)
    expect(oldList.data.album_reviews.map((r: any) => r.id)).toEqual([plain.data.review_link.id])
    const newList = await api.get(`/partners/album-review-links?include_fabric=true`, ph)
    expect(newList.data.album_reviews.map((r: any) => [r.id, r.kind]).sort()).toEqual(
      [[linkId, "fabric"], [plain.data.review_link.id, "piece"]].sort()
    )
    // Opened by link id (where the notification points), signed in: same body.
    const byId = await api.get(`/partners/album-review-links/${linkId}`, ph)
    expect(byId.data.review).toMatchObject({ id: linkId, kind: "fabric" })
    expect(byId.data.cards[0].answer.price_per_metre).toBe(450)

    // Admin read carries the kind and the fabric answer.
    const admin = await api.get(`/admin/medias/folders/${folder.id}/review-links`, headers)
    const adminLink = admin.data.review_links.find((l: any) => l.id === linkId)
    expect(adminLink.kind).toBe("fabric")
    expect(adminLink.cards[0].answer).toMatchObject({ fibre: "Cotton", price_per_metre: 450, metres_available: 12.5 })

    // Draft preview: the fabric details, the store it would go to, nothing written.
    const url = `/admin/medias/folders/${folder.id}/review-links/${linkId}/draft-products`
    const mismatch = await api.post(url, { price_from: "retail_max" }, headers).catch((e: any) => e.response)
    expect(mismatch.status).toBe(400)
    const preview = await api.post(url, { price_from: "price_per_metre", to_partner_store: true }, headers)
    expect(preview.data).toMatchObject({ preview: true, kind: "fabric", to_create: 1, created: [] })
    expect(preview.data.store).toMatchObject({ partner_id: partnerId, store_id: storeId, sales_channel_id: salesChannelId })
    const planned = preview.data.plan[0]
    expect(planned).toMatchObject({
      title: "Handloom lengths · Fabric 1",
      kind: "fabric",
      price_unit: "metre",
      price_inr: 450,
      fabric: { fibre: "Cotton", width: 44, width_unit: "inch", metres_available: 12.5, price_per_metre_inr: 450, min_length_m: null },
    })
    expect(planned.description).toContain("Made of: Cotton.")
    expect(planned.description).toContain("Width: 44 inch.")
    expect(planned.description).toContain("Available: 12.5 m.")
    expect(planned.description).toContain("₹450 per metre")
    expect(planned.description).not.toContain("Smallest length")
    const productModule: any = container.resolve(Modules.PRODUCT)
    const titled = async () => productModule.listProducts({ title: "Handloom lengths · Fabric 1", handle: planned.handle })
    expect(await titled()).toHaveLength(0)

    // Create into the partner's own store.
    const made = await api.post(url, { preview: false, price_from: "price_per_metre", to_partner_store: true }, headers)
    expect(made.data.created).toHaveLength(1)
    const [prod] = await titled()
    expect(prod.status).toBe("draft")
    expect(prod.metadata.album_review).toMatchObject({
      link_id: linkId,
      kind: "fabric",
      price_unit: "metre",
      fabric: { fibre: "Cotton", width: 44, width_unit: "inch", metres_available: 12.5, price_per_metre_inr: 450, min_length_m: null },
    })
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "sales_channels.id", "variants.title", "variants.prices.amount", "variants.prices.currency_code"],
      filters: { id: prod.id },
    })
    expect((data[0].sales_channels ?? []).map((c: any) => c.id)).toEqual([salesChannelId])
    expect(data[0].variants[0].title).toBe("Per metre")
    expect(
      data[0].variants[0].prices.filter((p: any) => p.currency_code === "inr").map((p: any) => Number(p.amount))
    ).toEqual([450])
    // Recorded as the partner's, made on their behalf.
    const { data: owned } = await query.graph({
      entity: "partners",
      fields: ["id", "products.id"],
      filters: { id: partnerId },
    })
    expect((owned[0].products ?? []).map((x: any) => x.id)).toContain(prod.id)
    // Drafting told the partner nothing: still only the one notification from the link.
    const feed = await (container.resolve(Modules.NOTIFICATION) as any).listNotifications({ receiver_id: partnerId }, { take: 100 })
    expect(feed.filter((n: any) => n.trigger_type !== "album_review_link.created")).toEqual([])
    expect(feed).toHaveLength(2)

    // A second fabric, drafted the default way: no sales channel, no price.
    await api.post(`/partners/album-reviews/${token}/cards`, { media_file_ids: [ids[2]], metres_available: 6 })
    const second = await api.post(url, { preview: false }, headers)
    expect(second.data.store).toBeNull()
    expect(second.data.created).toHaveLength(1)
    expect(second.data.plan[0].skipped).toBe("already_drafted")
    const { data: loose } = await query.graph({
      entity: "product",
      fields: ["id", "sales_channels.id", "variants.prices.amount", "metadata"],
      filters: { id: second.data.created[0].product_id },
    })
    expect(loose[0].sales_channels ?? []).toEqual([])
    expect(loose[0].variants[0].prices ?? []).toEqual([])
    expect(loose[0].metadata.album_review.fabric).toMatchObject({ metres_available: 6, price_per_metre_inr: null, fibre: null })
  })

  it("to_partner_store is refused for a partner with no store, in the preview too", async () => {
    const container = getContainer()
    const u = uniq()
    const { folder, ids } = await folderWithPhotos(u, 1, "NoStore")
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Storeless ${u}`, handle: `storeless-${u}` })
    const minted = await api.post(
      `/admin/medias/folders/${folder.id}/review-links`,
      { partner_id: partner.id, kind: "fabric" },
      headers
    )
    const token = String(minted.data.url).split("/album-review/")[1]
    await api.post(`/partners/album-reviews/${token}/cards`, { media_file_ids: ids, price_per_metre: 300 })
    const url = `/admin/medias/folders/${folder.id}/review-links/${minted.data.review_link.id}/draft-products`
    const refused = await api.post(url, { to_partner_store: true }, headers).catch((e: any) => e.response)
    expect(refused.status).toBe(400)
    expect(refused.data.message).toContain("no store with a sales channel")
    // Without the flag the same link previews as before.
    const ok = await api.post(url, {}, headers)
    expect(ok.data).toMatchObject({ preview: true, to_create: 1, store: null })
  })

  // The page's "Undo" (after "Another photo of the same fabric") and "Separate
  // this photo" are plain card saves on the public route. These are the exact
  // saves the page sends (partner-ui `lib/album-review-club.ts`).
  it("fabric link: a wrong join is undone, the copied fabric stays its own, a separated photo keeps no metres", async () => {
    const container = getContainer()
    const u = uniq()
    const { folder, ids } = await folderWithPhotos(u, 3, "Undo")
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Weaver ${u}`, handle: `weaver-${u}` })
    const minted = await api.post(
      `/admin/medias/folders/${folder.id}/review-links`,
      { partner_id: partner.id, kind: "fabric" },
      headers
    )
    const token = String(minted.data.url).split("/album-review/")[1]
    const save = (body: any) => api.post(`/partners/album-reviews/${token}/cards`, body)
    const first = { fibre: "Cotton", width: "44", width_unit: "inch", metres_available: "12.5", price_per_metre: "450" }
    const blank = { fibre: null, width: null, width_unit: null, metres_available: null, price_per_metre: null, min_length_m: null, note: null }

    await save({ media_file_ids: [ids[0]], ...first })

    // The wrong tap: a DIFFERENT fabric joined into the first one.
    const joined = await save({ media_file_ids: [ids[0], ids[1]], ...first })
    expect(joined.data.cards.map((c: any) => c.photos.length)).toEqual([2, 1])
    expect(joined.data.answered_cards).toBe(1)

    // Undo: the joined-in photo is saved alone with the empty answer it had.
    const undone = await save({ media_file_ids: [ids[1]], ...blank })
    expect(undone.data.cards.map((c: any) => c.photos.map((p: any) => p.id))).toEqual([[ids[0]], [ids[1]], [ids[2]]])
    expect(undone.data.answered_cards).toBe(1)
    expect(undone.data.cards[0]).toMatchObject({ answered: true, answer: { metres_available: 12.5, price_per_metre: 450 } })
    expect(undone.data.cards[1].answered).toBe(false)
    expect(undone.data.cards[1].answer).toMatchObject({ metres_available: null, price_per_metre: null, fibre: null })

    // "Copy details from previous", then Save: its own fabric with its own metres.
    const copied = await save({ media_file_ids: [ids[1]], ...first, metres_available: "7" })
    expect(copied.data.cards.map((c: any) => c.photos.length)).toEqual([1, 1, 1])
    expect(copied.data.answered_cards).toBe(2)
    expect(copied.data.cards.map((c: any) => c.answer?.metres_available ?? null)).toEqual([12.5, 7, null])

    // Photo 3 joined into fabric 2, then separated: the card is saved without
    // it, and the photo is saved again with the details but the metres empty.
    await save({ media_file_ids: [ids[1], ids[2]], ...first, metres_available: "7" })
    const kept = await save({ media_file_ids: [ids[1]], ...first, metres_available: "7" })
    // What the server leaves on a photo that left a card: the card's answer, metres included.
    expect(kept.data.cards[2].answer.metres_available).toBe(7)
    const separated = await save({ media_file_ids: [ids[2]], ...first, metres_available: null })
    expect(separated.data.cards.map((c: any) => c.photos.length)).toEqual([1, 1, 1])
    expect(separated.data.cards.map((c: any) => c.answer.metres_available)).toEqual([12.5, 7, null])
    expect(separated.data.cards[2]).toMatchObject({ answered: true, answer: { price_per_metre: 450, fibre: "Cotton", width: 44 } })
  })

  it("move photos into another folder: preview writes nothing, a wrong source moves nothing, analyses stay attached", async () => {
    const container = getContainer()
    const media: any = container.resolve(MEDIA_MODULE)
    const u = uniq()
    const src = await folderWithPhotos(u, 3, "Uploads")
    const dst = await folderWithPhotos(u, 1, "Weaver")
    const other = await folderWithPhotos(u, 1, "Other")

    // Photo 1 has a textile analysis.
    const analyses: any = container.resolve(TEXTILE_ANALYSIS_MODULE)
    const txan = await analyses.createTextileAnalyses({ source: "internal_extraction", title: `Check weave ${u}`, confidence: 0.7 })
    await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
      [MEDIA_MODULE]: { media_file_id: src.ids[0] },
      [TEXTILE_ANALYSIS_MODULE]: { textile_analysis_id: txan.id },
    })
    const before = await media.listMediaFiles({ id: src.ids }, { select: ["id", "file_path", "folder_id"] })
    const inFolder = async (id: string) =>
      (await media.listMediaFiles({ folder_id: id }, { select: ["id"], take: 50 })).map((f: any) => f.id).sort()

    const url = `/admin/medias/folders/${dst.folder.id}/move-in`
    const two = [src.ids[0], src.ids[1]]

    // Preview: the answer, and nothing moved.
    const preview = await api.post(url, { media_ids: two, from_folder_id: src.folder.id, preview: true }, headers)
    expect(preview.data).toEqual({
      preview: true,
      moved: 2,
      folder: { id: dst.folder.id, name: dst.folder.name, files: 3 },
      from: [{ folder_id: src.folder.id, name: src.folder.name, count: 2 }],
      review_answers_on_moved: 0,
    })
    expect(await inFolder(src.folder.id)).toEqual([...src.ids].sort())

    // Refused, and nothing moved: wrong source, an unknown id, a file already there, same folder, a stray field.
    const post = (body: any, to = url) => api.post(to, body, headers).catch((e: any) => e.response)
    expect((await post({ media_ids: two, from_folder_id: other.folder.id })).status).toBe(400)
    expect((await post({ media_ids: [...two, other.ids[0]], from_folder_id: src.folder.id })).status).toBe(400)
    expect((await post({ media_ids: [...two, "media_not_here"] })).status).toBe(404)
    expect((await post({ media_ids: [...two, dst.ids[0]] })).status).toBe(400)
    expect((await post({ media_ids: two, from_folder_id: dst.folder.id })).status).toBe(400)
    expect((await post({ media_ids: two, folder: "x" })).status).toBe(400)
    expect((await post({ media_ids: [] })).status).toBe(400)
    expect((await post({ media_ids: two }, `/admin/medias/folders/folder_not_here/move-in`)).status).toBe(404)
    expect(await inFolder(src.folder.id)).toEqual([...src.ids].sort())
    expect(await inFolder(dst.folder.id)).toEqual(dst.ids)

    // Move.
    const moved = await api.post(url, { media_ids: two, from_folder_id: src.folder.id }, headers)
    expect(moved.data).toMatchObject({
      preview: false,
      moved: 2,
      folder: { id: dst.folder.id, files: 3 },
      from: [{ folder_id: src.folder.id, count: 2 }],
    })
    expect(await inFolder(src.folder.id)).toEqual([src.ids[2]])
    expect(await inFolder(dst.folder.id)).toEqual([...dst.ids, ...two].sort())

    // Only the folder changed: same stored file, and the analysis is still on the photo.
    const after = await media.listMediaFiles({ id: two }, { select: ["id", "file_path", "folder_id"] })
    for (const f of after) {
      expect(f.folder_id).toBe(dst.folder.id)
      expect(f.file_path).toBe(before.find((b: any) => b.id === f.id).file_path)
    }
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data: links } = await query.graph({
      entity: MediaTextileAnalysisLink.entryPoint,
      fields: ["media_file_id", "textile_analysis_id"],
      filters: { media_file_id: src.ids[0] },
    })
    expect(links.map((l: any) => l.textile_analysis_id)).toEqual([txan.id])
    // A review link on the target folder shows the moved photos at once.
    const partner = await (container.resolve(PARTNER_MODULE) as any).createPartners({ name: `Mover ${u}`, handle: `mover-${u}` })
    const minted = await api.post(`/admin/medias/folders/${dst.folder.id}/review-links`, { partner_id: partner.id }, headers)
    expect(minted.data.photo_count).toBe(3)

    // The folder finder: by name, with counts.
    const found = await api.get(`/admin/medias/folders?q=${encodeURIComponent(`Weaver ${u}`)}&limit=10&with_counts=true`, headers)
    expect(found.data.folders.map((f: any) => [f.id, f.file_count])).toEqual([[dst.folder.id, 3]])
    // And the old call (no query) still lists every folder, without counts.
    const all = await api.get(`/admin/medias/folders`, headers)
    expect(all.data.folders.length).toBeGreaterThanOrEqual(3)
    expect(all.data.folders[0]).not.toHaveProperty("file_count")
  })
})
