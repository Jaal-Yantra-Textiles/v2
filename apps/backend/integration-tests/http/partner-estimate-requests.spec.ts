/**
 * #2753 S2c — a producer asks makers to price their design.
 *
 * Proves, over HTTP:
 *  - a producer sends their own design to two open makers with structured facets;
 *  - each maker sees the request in their inbox, pre-filled from THEIR rate card
 *    (rate × qty + setup fee, lead days);
 *  - a maker's submitted estimate is computed from its parts and firm 14 days;
 *    a decline needs no price; a price-less "can make" is refused;
 *  - the producer sees both side by side (firm / declined, and what the card said);
 *  - refusals: not a producer, a closed maker, yourself, a design you don't own,
 *    and a partner who wasn't asked cannot read it.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-estimate-requests
 */
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  /** A partner with a login (needed to call partner routes). */
  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `est-${unique}@jyt.test`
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
    // Partners self-register as pending; makers must be active to be findable.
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

  const rate = (partnerId: string, extra: Record<string, unknown> = {}) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique: "hand_embroidery",
        unit: "piece",
        price_low: 1000,
        price_high: 1500,
        setup_fee: 500,
        lead_days: 20,
        source: "partner_quoted",
        status: "confirmed",
        ...extra,
      } as any,
    })

  const design = async (owner: { headers: any }, name = "Kantha shawl") => {
    const r = await api.post(
      "/partners/designs",
      { name, description: "for estimate", design_type: "Original", priority: "High" },
      owner.headers
    )
    return r.data.design.id as string
  }

  const FACETS = {
    technique: "hand_embroidery",
    style_text: "Dense kantha running stitch along both borders",
    material: "Merino wool",
    size: "200 × 70 cm",
    quantity: 12,
    complexity: "moderate",
    finishes: ["hand-rolled hem", "tassels"],
  }

  it("producer asks two makers, they answer from their rate cards, producer compares", async () => {
    const producer = await login("producer")
    await makeProducer(producer.id)
    const makerA = await login("maker-a")
    const makerB = await login("maker-b")
    await rate(makerA.id)
    await rate(makerB.id, { price_low: 800, setup_fee: 0, lead_days: 30 })
    // A derived rate on A must not become their price.
    await rate(makerA.id, { price_low: 1, source: "from_past_runs", status: "proposed" })
    const designId = await design(producer)

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [makerA.id, makerB.id], facets: FACETS, note: "Need these before Diwali" },
      producer.headers
    )
    expect(created.status).toBe(201)
    const request = created.data.estimate_request
    expect(request.facets).toMatchObject({ technique: "hand_embroidery", quantity: 12, finishes: ["hand-rolled hem", "tassels"] })
    expect(request.estimates).toHaveLength(2)
    for (const e of request.estimates) expect(e.state).toBe("awaiting")
    const cardA = request.estimates.find((e: any) => e.maker.id === makerA.id).from_rate_card
    expect(cardA).toMatchObject({ unit_price: 1000, setup_fee: 500, lead_days: 20, total: 12500 })

    // Maker A: in the inbox, as an estimate, pre-filled from their own card.
    const inbox = await api.get("/partners/inquiries", makerA.headers)
    const row = inbox.data.inquiries.find((i: any) => i.id === request.id)
    expect(row).toMatchObject({ kind: "estimate", facets: expect.objectContaining({ quantity: 12 }) })
    const detail = await api.get(`/partners/inquiries/${request.id}`, makerA.headers)
    expect(detail.data.inquiry.kind).toBe("estimate")
    expect(detail.data.response.prefill).toMatchObject({ unit_price: 1000, total: 12500 })
    expect(detail.data.questions).toHaveLength(0)

    // "Can make" without a price is refused.
    const priceless = await api
      .post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make" }, makerA.headers)
      .catch((e) => e.response)
    expect(priceless.status).toBe(400)

    // Maker A edits the price and submits; the total is computed server-side.
    const before = Date.now()
    const submitted = await api.post(
      `/partners/inquiries/${request.id}/submit`,
      { verdict: "can_make", unit_price: 950, setup_fee: 400, lead_time_days: 18, indicative_price: 1 },
      makerA.headers
    )
    expect(Number(submitted.data.response.indicative_price)).toBe(11800)
    const firm = new Date(submitted.data.response.firm_until).getTime()
    expect(firm - before).toBeGreaterThan(13.9 * 86400000)
    expect(firm - before).toBeLessThan(14.1 * 86400000)

    // Maker B declines — no price needed.
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "cannot_make", notes: "Booked till March" }, makerB.headers)

    // Producer compares.
    const list = await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)
    expect(list.data.count).toBe(1)
    const byMaker = Object.fromEntries(list.data.estimate_requests[0].estimates.map((e: any) => [e.maker.id, e]))
    expect(byMaker[makerA.id]).toMatchObject({
      state: "firm", unit_price: 950, setup_fee: 400, total: 11800, quantity: 12, lead_time_days: 18,
      from_rate_card: expect.objectContaining({ unit_price: 1000, total: 12500 }),
    })
    expect(byMaker[makerA.id].maker.name).toEqual(expect.any(String))
    expect(byMaker[makerB.id]).toMatchObject({ state: "declined", total: null, notes: "Booked till March" })

    // A partner who was not asked cannot read it.
    const outsider = await login("outsider")
    const peek = await api.get(`/partners/inquiries/${request.id}`, outsider.headers).catch((e) => e.response)
    expect(peek.status).toBe(404)

    // Makers cannot list the producer's comparison (not their design).
    const theirView = await api.get(`/partners/designs/${designId}/estimate-requests`, makerA.headers).catch((e) => e.response)
    expect(theirView.status).toBeGreaterThanOrEqual(400)
  })

  it("refuses: not a producer, a closed maker, yourself, someone else's design", async () => {
    const producer = await login("producer2")
    const maker = await login("maker-open")
    await rate(maker.id)
    const closed = await login("maker-closed")
    await rate(closed.id)
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id: closed.id, accepts_partner_work: false })
    const designId = await design(producer)
    const ask = (body: Record<string, unknown>, who = producer, id = designId) =>
      api.post(`/partners/designs/${id}/estimate-requests`, { facets: FACETS, ...body }, who.headers).catch((e) => e.response)

    // Not on the producer plan yet.
    const noPlan = await ask({ maker_ids: [maker.id] })
    expect(noPlan.status).toBe(400)
    expect(noPlan.data.message).toMatch(/producer plan/)

    await makeProducer(producer.id)

    const toClosed = await ask({ maker_ids: [closed.id] })
    expect(toClosed.status).toBe(400)
    expect(toClosed.data.message).toMatch(/not taking work from other partners/)

    const toSelf = await ask({ maker_ids: [producer.id] })
    expect(toSelf.status).toBe(400)

    // Someone else's design.
    const other = await login("other-owner")
    const othersDesign = await design(other, "Not yours")
    const notOwner = await ask({ maker_ids: [maker.id] }, producer, othersDesign)
    expect(notOwner.status).toBe(400)

    // A reference image that is not this design's.
    const foreign = await ask({ maker_ids: [maker.id], reference_media_ids: ["file_not_this_design"] })
    expect(foreign.status).toBe(400)
    expect(foreign.data.message).toMatch(/this design's own photos/)

    // Nothing was created by any refusal.
    const list = await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)
    expect(list.data.count).toBe(0)

    // The valid request goes through.
    const ok = await ask({ maker_ids: [maker.id] })
    expect(ok.status).toBe(201)
  })
})
