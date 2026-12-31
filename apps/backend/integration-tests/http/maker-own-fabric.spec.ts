import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

import { sampleWorld } from "../helpers/sample-world"

// No payment provider is ever called from here.
jest.mock("../../src/api/admin/lib/create-payu-link", () => ({
  ...jest.requireActual("../../src/api/admin/lib/create-payu-link"),
  createPayuLink: jest.fn(async (i: any) => ({ payment_link: "https://pay.example/x", invoice_number: i?.invoiceNumber ?? "x" })),
}))
jest.mock("../../src/lib/payments/payu-link-admin", () => ({
  ...jest.requireActual("../../src/lib/payments/payu-link-admin"),
  deactivatePayuLink: jest.fn(async () => undefined),
}))

jest.setTimeout(240 * 1000)

/**
 * A maker offers a fabric of their own (founder, 2026-12-31): JYT verifies it,
 * only then the producer sees and takes it, the maker is paid all of its cost,
 * and a sample approved in it carries it into the full order. Invented names
 * and figures: 250 a metre, 1.7 m a piece, 5% GST.
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api, getContainer)
  const PHOTO = "https://files.test/twill.jpg"
  const twill = { name: "Edge twill", price_per_metre: 250, metres_per_piece: 1.7, metres_available: 200, photo_urls: [PHOTO] }

  const setup = async (o: any = {}) => {
    const t = await w.setup(o)
    const offer = (id: string, body: any = {}, who: any = t.maker) => w.caught(api.post(`/partners/inquiries/${id}/fabric-offer`, { ...twill, ...body }, who.headers))
    const withdraw = (id: string) => w.caught(api.delete(`/partners/inquiries/${id}/fabric-offer`, t.maker.headers))
    const decide = (id: string, body: any) => w.caught(api.post(`/admin/maker-fabrics/${id}/decision`, body, t.admin))
    const waiting = async () => (await api.get("/admin/maker-fabrics?status=pending", t.admin)).data
    const mine = async (id: string, who: any = t.maker) => (await api.get(`/partners/inquiries/${id}`, who.headers)).data.response
    /** Asked, priced at 400 a piece, offered and verified. */
    const verified = async (over: any = {}, quantity = 1, body: any = {}) => {
      const request = await t.ask(over, quantity)
      expect((await t.price(request.id)).status).toBe(200)
      const r = await offer(request.id, body)
      expect([r.status, r.data.message]).toEqual([201, undefined])
      expect((await decide(r.data.fabric_offer.id, { decision: "verify" })).status).toBe(200)
      return { request, offerId: r.data.fabric_offer.id as string, shown: (await t.read(request.id)).estimates[0].maker_fabric }
    }
    return { ...t, offer, withdraw, decide, waiting, mine, verified }
  }

  it("is seen by the producer only once JYT verified it, and a change is verified again", async () => {
    const t = await setup({ makers: 2 })
    const request = await t.ask()
    await t.price(request.id)
    const seen = async () => (await t.read(request.id)).estimates.map((e: any) => e.maker_fabric?.price_per_metre ?? null)

    expect((await t.mine(request.id)).can_offer_fabric).toBe(true)
    const first = await t.offer(request.id)
    expect(first.data.fabric_offer).toMatchObject({ status: "pending", price_per_metre: 250, metres_per_piece: 1.7, replaces_option: 0 })
    expect(await seen()).toEqual([null, null])
    const early = await t.accept(request, { maker_fabric_offer_id: first.data.fabric_offer.id })
    expect([early.status, early.data.message]).toEqual([400, expect.stringMatching(/can no longer be chosen/)])

    // Staff read who, for whom and how much.
    const { fabric_offers, count } = await t.waiting()
    expect(count).toBe(1)
    expect(fabric_offers[0]).toMatchObject({ maker: { id: t.maker.id, name: "Edge Tailor 1" }, metres_needed: 1.7, instead_of: "Edge cloth", purpose: "sample", photo_urls: [PHOTO] })
    expect((await w.caught(api.get("/admin/maker-fabrics", t.maker.headers))).status).toBe(401)

    // No needs a reason, which the maker reads. Decided once.
    const id = first.data.fabric_offer.id
    expect((await t.decide(id, { decision: "reject" })).status).toBe(400)
    expect((await t.decide(id, { decision: "reject", reason: "The photo is not clear" })).data.fabric_offer).toMatchObject({ status: "rejected" })
    expect((await t.decide(id, { decision: "verify" })).data.message).toMatch(/already decided/)
    expect((await t.mine(request.id)).fabric_offer).toMatchObject({ status: "rejected", reason: "The photo is not clear", chosen: false })
    expect(JSON.stringify((await api.get("/partners/notifications", t.maker.headers)).data)).toContain("The photo is not clear")
    expect(await seen()).toEqual([null, null])

    const second = (await t.offer(request.id, { price_per_metre: 240 })).data.fabric_offer
    await t.decide(second.id, { decision: "verify" })
    expect(await seen()).toEqual([240, null])
    // Changed after we looked: out of sight until we look again.
    const third = (await t.offer(request.id, { price_per_metre: 260 })).data.fabric_offer
    expect(await seen()).toEqual([null, null])
    expect((await t.accept(request, { maker_fabric_offer_id: second.id })).status).toBe(400)
    // The other maker sees nothing of it, and a stranger to the request cannot offer.
    expect((await t.mine(request.id, t.tailors[1])).fabric_offer).toBeNull()
    expect((await t.offer(request.id, {}, t.producer)).status).toBe(404)

    expect((await t.withdraw(request.id)).status).toBe(200)
    expect((await t.withdraw(request.id)).status).toBe(404)
    expect((await t.decide(third.id, { decision: "verify" })).data.message).toMatch(/took this fabric back/)
    expect((await t.waiting()).count).toBe(0)
  })

  it("refuses an offer that cannot be used", async () => {
    const t = await setup()
    const request = await t.ask({}, 2)
    for (const [body, why] of [
      [{ metres_available: 3 }, /3\.4 m are needed/],
      [{ replaces_option: 1 }, /not on this request/],
      [{ photo_urls: [] }, /photo/],
      [{ photo_urls: ["javascript:alert(1)"] }, /./],
      [{ price_per_metre: 0 }, /./],
    ] as const) {
      const r = await t.offer(request.id, body)
      expect([r.status, r.data.message]).toEqual([400, expect.stringMatching(why)])
    }
    // Two presses: one offer.
    const both = await Promise.all([t.offer(request.id), t.offer(request.id, { price_per_metre: 255 })])
    expect(both.every((r) => r.status < 500)).toBe(true)
    expect((await t.waiting()).count).toBe(1)

    await t.act(request.id, "cancel")
    expect((await t.offer(request.id)).status).toBe(400)
  })

  it("replaces JYT's fabric in a sample's price; the maker gets all of its cost, and no 20% is on it", async () => {
    const t = await setup()
    const { request, offerId, shown } = await t.verified()
    expect(shown).toMatchObject({ instead_of: "Edge cloth", metres: 1.7, cost: 425, fee: 0, gst: 21.25, amount: 446, blocked: null, required: false })
    // Stitching 400 with both 10% halves, the pattern, GST on JYT's part; no JYT fabric.
    expect(shown.sample_price).toMatchObject({ fabric: [], job: { maker_amount: 1440, amount: 1482 } })
    expect([shown.job_amount, shown.total]).toEqual([1928, 1928])

    const line = (await t.attach()).data.material
    expect((await t.accept(request, { maker_fabric_offer_id: offerId, jyt_material_line_ids: [line.id] })).data.message).toMatch(/maker's own fabric/)
    expect((await t.accept(request, { maker_fabric_offer_id: offerId, expected_amount: 1482 })).status).toBe(400)
    const took = await t.accept(request, { maker_fabric_offer_id: offerId, expected_amount: 1928 })
    expect([took.status, took.data.message]).toEqual([201, undefined])
    expect(took.data.fabric_waiting ?? []).toEqual([])
    expect(took.data.bill.total).toBe(1928)
    expect(took.data.bill.jobs[0]).toMatchObject({ amount: 1928, own_fabric: { name: "Edge twill", metres: 1.7, cost: 425, gst: 21.25, amount: 446 }, sample_price: { amount: 1482, maker_amount: 1440 } })

    const job = await w.jobRow(took.data.job_id)
    expect([Number(job.amount), Number(job.maker_amount)]).toEqual([1928, 1865])
    expect((await t.mine(request.id)).fabric_offer).toMatchObject({ status: "verified", chosen: true })
    expect((await t.staffJob(took.data.job_id)).own_fabric).toMatchObject({ name: "Edge twill", cost: 425 })
    expect((await t.offer(request.id, { price_per_metre: 900 })).status).toBe(400)
    expect((await t.withdraw(request.id)).data.message).toMatch(/already accepted/)
    expect((await t.mine(request.id)).fabric_offer).toMatchObject({ price_per_metre: 250, chosen: true })
  })

  it("goes on into the full order after the sample is approved, at the same price, and not with too little of it", async () => {
    const t = await setup()
    const { request, offerId } = await t.verified({}, 1, { metres_available: 60 })
    const took = await t.accept(request, { maker_fabric_offer_id: offerId })
    await w.payBill(took.data.bill.id)
    const runId = (await w.jobRow(took.data.job_id)).production_run_id as string
    expect(runId).toBeTruthy()
    // The activity page: nothing of JYT's to choose, order or send.
    const plan = (await api.get(`/partners/designs/${t.designId}/plan`, t.producer.headers)).data.plan
    expect(plan.needs).toEqual([])
    expect(plan.phases.flatMap((p: any) => p.steps.map((s: any) => s.key)).filter((k: string) => k.startsWith("fabric_"))).toEqual([])
    await w.finishJob(t.maker, runId, 1)
    expect((await t.countIn(runId)).status).toBe(200)
    await w.checkable(took.data.job_id)
    expect((await t.check(took.data.job_id, { result: "passed" })).status).toBe(201)
    const done = await t.act(request.id, "sample-decision", { decision: "approve" })
    expect([done.status, done.data.message]).toEqual([expect.any(Number), undefined])

    const full = (await t.list()).find((r) => r.sample_of_request_id === request.id)
    expect(full.facets.materials).toEqual([expect.objectContaining({ name: "Edge twill", metres_per_piece: 1.7, source: "maker" })])
    const own = full.estimates[0].maker_fabric
    // 102 m at 250, and 60 x 350 of work.
    expect(own).toMatchObject({ required: true, metres: 102, cost: 25500, gst: 1275, amount: 26775, job_amount: 47775 })
    expect(own.blocked).toMatch(/60 m of Edge twill, and 102 m/)
    expect((await t.accept(full)).data.message).toMatch(/102 m are needed/)

    // The price stays; how much they have may change, and we look again.
    expect((await t.offer(full.id, { price_per_metre: 270, metres_available: 150 })).data.message).toMatch(/approved the sample in this fabric/)
    expect((await t.withdraw(full.id)).status).toBe(400)
    const more = (await t.offer(full.id, { metres_available: 150 })).data.fabric_offer
    expect(more).toMatchObject({ status: "pending", fixed: true })
    expect((await t.accept(full)).status).toBe(400)
    await t.decide(more.id, { decision: "verify" })

    // Taken without being named: the sample was approved in it.
    const order = await t.accept(full)
    expect([order.status, order.data.message]).toEqual([201, undefined])
    expect(order.data.bill.total).toBe(47775)
    const job = await w.jobRow(order.data.job_id)
    const bps = Number(job.commission_bps ?? 0)
    // JYT's share is on the work only; the GST is not the maker's.
    expect((await t.staffJob(order.data.job_id)).maker_owed).toBe(21000 - (21000 * bps) / 10000 + 25500)
  })

  it("where the producer picks one of several, no pick is needed, and another can be picked until it is paid", async () => {
    const t = await setup()
    const slub = (await t.cloth("Edge slub", { cost: 800, stock: 40 })).id
    await api.post(`/admin/designs/${t.designId}/inventory`, { inventoryIds: [slub] }, t.admin)
    const { request, offerId, shown } = await t.verified({ pick_one_fabric: true, facets: { materials: [t.material(), t.material(slub, "Edge slub")] } })
    expect(shown).toMatchObject({ instead_of: null, total: 1928 })
    expect((await t.accept(request)).status).toBe(400)
    expect((await t.accept(request, { maker_fabric_offer_id: offerId })).status).toBe(201)

    const again = await t.act(request.id, "fabric", { inventory_item_id: slub })
    expect([again.status, again.data.accept_again]).toEqual([200, true])
    const now = await t.read(request.id)
    expect(now.fabric_pick.picked_id).toBe(slub)
    expect(now.estimates[0].accepted_at).toBeNull()
  })

  it("is part of the order JYT inspects: the fee is worked out with it, not with the fabric it replaces", async () => {
    const t = await setup()
    const request = await t.ask({ purpose: "production", full_quantity: null, jyt_inspection: true }, 40)
    expect((await t.price(request.id, { unit_price: 400, full_order: undefined })).status).toBe(200)
    const { id } = (await t.offer(request.id)).data.fabric_offer
    const quote = async () => (await api.get(`${t.base()}/${request.id}/inspection`, t.producer.headers)).data.inspection.quotes[0]
    // Only what JYT verified.
    expect((await quote()).own_fabric).toBeNull()
    await t.decide(id, { decision: "verify" })
    // 40 x 400 of work and 68 m at 250, before GST.
    const own = { order_value: 33000, fee: 1650, gst: 82.5, amount: 1733 }
    const shown = await quote()
    expect(shown.own_fabric.price).toMatchObject(own)
    expect(shown.price?.order_value).not.toBe(33000)

    const take = { maker_fabric_offer_id: id, expected_amount: 33850 }
    expect((await t.accept(request, { ...take, expected_inspection_amount: shown.price?.amount ?? 0 })).status).toBe(400)
    const took = await t.accept(request, { ...take, expected_inspection_amount: 1733 })
    expect([took.status, took.data.message]).toEqual([201, undefined])
    expect(took.data.bill).toMatchObject({ total: 35583 })
    expect(took.data.bill.jobs[0]).toMatchObject({ amount: 33850, own_fabric: { amount: 17850 }, inspection: { price: own } })
  })
})
