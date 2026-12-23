/**
 * #2947 — a producer sends several stages of one design together, from one
 * form: stitching to maker A, then embroidery to maker B.
 *
 * Proves, over HTTP:
 *  - one call makes one ordinary estimate request per stage, in order, and a
 *    stage made this way has the same shape and the same stored row as one
 *    made alone through `POST …/estimate-requests`;
 *  - `after_stage` wires a stage to an earlier stage OF THE SAME SEND (stage 2
 *    waits for stage 1), and a stage without it waits for nothing;
 *  - each maker is asked once, for their own stage only, with their own rate
 *    card's price filled in;
 *  - a stage that breaks a rule (a maker who is not open, a photo that is not
 *    this design's) stops the WHOLE send before anyone is asked;
 *  - the validator refuses a stage that points at itself, at a later stage, or
 *    at two earlier stages at once;
 *  - another partner cannot send on this design (refused, as on the single route).
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-estimate-request-batch
 */
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `batch-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: `partner-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({
      partner_id: partnerId,
      plan_id: plan.id,
      status: "active",
      current_period_start: new Date(),
    })
  }

  // A confirmed rate is also what makes a partner findable as a maker.
  const rate = (partnerId: string, technique: string, price: number) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique,
        unit: "piece",
        price_low: price,
        price_high: price + 500,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  it("sends two stages together: each an ordinary request, stage 2 waiting for stage 1; a bad stage stops the whole send", async () => {
    const container = getContainer()
    const producer = await login("producer")
    await makeProducer(producer.id)
    const stitcher = await login("stitcher")
    const embroiderer = await login("embroiderer")
    const closed = await login("closed") // no rate card: not taking outside work
    const outsider = await login("outsider")
    await rate(stitcher.id, "stitching", 1000)
    await rate(embroiderer.id, "hand_embroidery", 1500)

    const designId = (
      await api.post(
        "/partners/designs",
        { name: "Silk top", description: "two stages, one send", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string

    const batchUrl = `/partners/designs/${designId}/estimate-request-batch`
    const listUrl = `/partners/designs/${designId}/estimate-requests`
    const sendBatch = (body: any, who = producer) => fail(api.post(batchUrl, body, who.headers))
    const listed = async () => (await api.get(listUrl, producer.headers)).data.estimate_requests as any[]
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const stored = async () =>
      (await inquiries.listDesignInquiries({ design_id: designId }, { relations: ["responses"], take: 50 })) as any[]

    const stitch = {
      maker_ids: [stitcher.id],
      facets: { technique: "stitching", quantity: 6, size: "3 Medium, 3 Large", material: "Matka silk" },
      note: "needed in January",
    }
    const embroider = {
      maker_ids: [embroiderer.id],
      facets: { technique: "hand_embroidery", quantity: 6, material: "Matka silk", style_text: "border on the neck" },
    }

    // ── What is refused, and that a refusal sends NOTHING ──────────────────
    const noStages = await sendBatch({ stages: [] })
    expect(noStages.status).toBe(400)

    const selfRef = await sendBatch({ stages: [{ ...stitch, after_stage: 0 }] })
    expect(selfRef.status).toBe(400)

    const forward = await sendBatch({ stages: [{ ...stitch, after_stage: 1 }, embroider] })
    expect(forward.status).toBe(400)

    const both = await sendBatch({
      stages: [stitch, { ...embroider, after_stage: 0, after_request_id: "dinq_whatever" }],
    })
    expect(both.status).toBe(400)

    // Stage 2 names a maker who is not taking work: stage 1 is fine on its
    // own, and must still NOT go out.
    const closedMaker = await sendBatch({
      stages: [stitch, { ...embroider, maker_ids: [closed.id], after_stage: 0 }],
    })
    expect(closedMaker.status).toBe(400)
    expect(closedMaker.data.message).toMatch(/not taking work/)

    // Stage 2 carries a photo that is not this design's.
    const strayPhoto = await sendBatch({
      stages: [stitch, { ...embroider, after_stage: 0, reference_media_ids: ["file_not_this_designs"] }],
    })
    expect(strayPhoto.status).toBe(400)
    expect(strayPhoto.data.message).toMatch(/this design's own photos/)

    // Stage 1 names an earlier request that is not the producer's.
    const strayEarlier = await sendBatch({ stages: [{ ...stitch, after_request_id: "dinq_not_mine" }, embroider] })
    expect(strayEarlier.status).toBe(400)
    expect(strayEarlier.data.message).toMatch(/earlier stage/)

    const notOwner = await sendBatch({ stages: [stitch] }, outsider)
    // Same answer as the single route: the ownership guard's NOT_ALLOWED.
    expect(notOwner.status).toBe(400)
    expect(notOwner.data.message).toMatch(/designs you created/)

    expect(await listed()).toHaveLength(0)
    expect(await stored()).toHaveLength(0)

    // ── The send ───────────────────────────────────────────────────────────
    const sent = await sendBatch({
      stages: [stitch, { ...embroider, after_stage: 0 }, { ...embroider, facets: { ...embroider.facets, quantity: 2 } }],
    })
    expect(sent.status).toBe(201)
    expect(sent.data.count).toBe(3)
    expect(sent.data.not_sent).toEqual([])
    const [s1, s2, s3] = sent.data.estimate_requests as any[]

    // In the order given, each with its own work and its own maker.
    expect(s1.facets).toMatchObject({ technique: "stitching", quantity: 6, size: "3 Medium, 3 Large" })
    expect(s1.note).toBe("needed in January")
    expect(s1.after_request_id).toBeNull()
    expect(s1.estimates.map((e: any) => e.maker.id)).toEqual([stitcher.id])
    expect(s2.facets).toMatchObject({ technique: "hand_embroidery", quantity: 6, style_text: "border on the neck" })
    expect(s2.estimates.map((e: any) => e.maker.id)).toEqual([embroiderer.id])
    // Stage 2 waits for stage 1 of this same send; stage 3 said nothing, so it waits for nothing.
    expect(s2.after_request_id).toBe(s1.id)
    expect(s3.after_request_id).toBeNull()
    expect(s3.facets.quantity).toBe(2)

    // Each maker's own card filled in their price, as it does for a single request.
    expect(s1.estimates[0]).toMatchObject({ state: "awaiting" })
    expect(Number(s1.estimates[0].from_rate_card.unit_price)).toBe(1000)
    expect(Number(s2.estimates[0].from_rate_card.unit_price)).toBe(1500)

    // The list the page reads shows the same three.
    const all = await listed()
    expect(all.map((r) => r.id).sort()).toEqual([s1.id, s2.id, s3.id].sort())

    // ── "Created exactly as a single one is" ───────────────────────────────
    const single = (await api.post(listUrl, { ...embroider, after_request_id: s1.id }, producer.headers)).data
      .estimate_request
    expect(Object.keys(single).sort()).toEqual(Object.keys(s2).sort())
    expect(Object.keys(single.estimates[0]).sort()).toEqual(Object.keys(s2.estimates[0]).sort())
    expect(single.facets).toEqual(s2.facets)
    expect(single.after_request_id).toBe(s2.after_request_id)
    expect(single.estimates[0].from_rate_card.unit_price).toEqual(s2.estimates[0].from_rate_card.unit_price)

    const rows = await stored()
    const row = (id: string) => rows.find((r) => r.id === id)
    const plain = (r: any) => ({
      kind: r.kind,
      status: r.status,
      title: r.title,
      requested_by_partner_id: r.requested_by_partner_id,
      after_inquiry_id: r.after_inquiry_id,
      facets: r.facets,
      brief_note: r.brief_note ?? null,
      reference_media_ids: r.reference_media_ids ?? null,
      makers: (r.responses ?? []).map((x: any) => x.partner_id),
      invited: (r.responses ?? []).every((x: any) => !!x.invited_at),
    })
    expect(plain(row(s2.id))).toEqual(plain(row(single.id)))
    expect(plain(row(s1.id))).toMatchObject({
      kind: "estimate",
      status: "open",
      requested_by_partner_id: producer.id,
      after_inquiry_id: null,
      brief_note: "needed in January",
      makers: [stitcher.id],
      invited: true,
    })

    // ── Each maker sees their own stage, and only theirs ───────────────────
    const inbox = async (who: typeof stitcher) =>
      ((await api.get("/partners/inquiries", who.headers)).data.inquiries as any[]).map((i) => i.id)
    expect(await inbox(stitcher)).toEqual([s1.id])
    expect((await inbox(embroiderer)).sort()).toEqual([s2.id, s3.id, single.id].sort())
    expect(await inbox(closed)).toEqual([])
  })
})
