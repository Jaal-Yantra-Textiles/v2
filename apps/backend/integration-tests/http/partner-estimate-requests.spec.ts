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

  /** S2d — waits for an async subscriber to have done its work. */
  const until = async <T,>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 20000) => {
    const end = Date.now() + ms
    let v = await read()
    while (!ok(v) && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 300))
      v = await read()
    }
    return v
  }

  it("S2d: producer accepts a firm estimate → the maker's run at that price; decline hands it back", async () => {
    const producer = await login("producer-s2d")
    await makeProducer(producer.id)
    const makerA = await login("maker-s2d-a")
    const makerB = await login("maker-s2d-b")
    await rate(makerA.id)
    await rate(makerB.id, { price_low: 800, setup_fee: 0 })
    const designId = await design(producer, "Accepted shawl")

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [makerA.id, makerB.id], facets: FACETS },
      producer.headers
    )
    const requestId = created.data.estimate_request.id
    const responseOf = (makerId: string) =>
      created.data.estimate_request.estimates.find((e: any) => e.maker.id === makerId).response_id
    const accept = (makerId: string, who = producer) =>
      api
        .post(`/partners/designs/${designId}/estimate-requests/${requestId}/accept`, { response_id: responseOf(makerId) }, who.headers)
        .catch((e) => e.response)

    // Not sent yet → cannot be accepted.
    const early = await accept(makerA.id)
    expect(early.status).toBe(400)
    expect(early.data.message).toMatch(/not sent/)

    await api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 950, setup_fee: 400, lead_time_days: 18 }, makerA.headers)
    await api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 800 }, makerB.headers)

    // Someone who doesn't own the design cannot accept on it.
    const stranger = await accept(makerB.id, makerA)
    expect(stranger.status).toBeGreaterThanOrEqual(400)

    // Accept maker B (₹800 × 12 = ₹9,600).
    const ok = await accept(makerB.id)
    expect(ok.status).toBe(201)
    const makerRun = ok.data.maker_run
    const producerRun = ok.data.production_run
    expect(makerRun).toMatchObject({
      partner_id: makerB.id,
      parent_run_id: producerRun.id,
      status: "sent_to_partner",
      quantity: 12,
      partner_cost_estimate: 9600,
      cost_type: "total",
    })
    expect(makerRun.metadata).toMatchObject({ source: "partner.estimate_accepted", producer_partner_id: producer.id })
    expect(producerRun).toMatchObject({ partner_id: producer.id, status: "approved", execution_mode: "outsourced", sub_partner_id: makerB.id })
    expect(producerRun.metadata.source).toBe("partner.self_serve")

    // One request is one job.
    const again = await accept(makerA.id)
    expect(again.status).toBe(400)
    expect(again.data.message).toMatch(/already been accepted/)

    let list = await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)
    let byMaker = Object.fromEntries(list.data.estimate_requests[0].estimates.map((e: any) => [e.maker.id, e]))
    expect(list.data.estimate_requests[0].status).toBe("closed")
    expect(byMaker[makerB.id]).toMatchObject({
      state: "accepted",
      production_run_id: makerRun.id,
      job: { maker_run_id: makerRun.id, maker_run_status: "sent_to_partner", producer_run_id: producerRun.id },
    })

    // The maker sees their run and can accept it; that starts the producer's too.
    const seen = await api.get(`/partners/production-runs/${makerRun.id}`, makerB.headers)
    expect(seen.status).toBe(200)
    const accepted = await api.post(`/partners/production-runs/${makerRun.id}/accept`, {}, makerB.headers)
    expect(accepted.data.production_run.status).toBe("in_progress")
    const runs: any = getContainer().resolve("production_runs")
    expect((await runs.retrieveProductionRun(producerRun.id)).status).toBe("in_progress")

    // ── A second request: the maker declines the job → it comes back to the producer.
    const second = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [makerA.id, makerB.id], facets: FACETS },
      producer.headers
    )
    const r2 = second.data.estimate_request
    const resp2 = (id: string) => r2.estimates.find((e: any) => e.maker.id === id).response_id
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 950 }, makerA.headers)
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 800 }, makerB.headers)
    const took = await api.post(`/partners/designs/${designId}/estimate-requests/${r2.id}/accept`, { response_id: resp2(makerB.id) }, producer.headers)
    const run2 = took.data.maker_run
    await api.post(`/partners/production-runs/${run2.id}/decline`, { reason: "capacity" }, makerB.headers)

    const readR2 = async () =>
      (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data.estimate_requests.find(
        (r: any) => r.id === r2.id
      )
    const back = await until(readR2, (r: any) => r.status === "open")
    byMaker = Object.fromEntries(back.estimates.map((e: any) => [e.maker.id, e]))
    expect(back.status).toBe("open")
    expect(byMaker[makerB.id]).toMatchObject({ state: "turned_down", production_run_id: null })
    expect((await runs.retrieveProductionRun(took.data.production_run.id)).status).toBe("cancelled")
    expect((await runs.retrieveProductionRun(run2.id)).status).toBe("cancelled")

    // The maker who turned it down cannot be re-accepted; another firm estimate can.
    const reTake = await api
      .post(`/partners/designs/${designId}/estimate-requests/${r2.id}/accept`, { response_id: resp2(makerB.id) }, producer.headers)
      .catch((e) => e.response)
    expect(reTake.status).toBe(400)
    expect(reTake.data.message).toMatch(/turned the job down/)
    const other = await api.post(`/partners/designs/${designId}/estimate-requests/${r2.id}/accept`, { response_id: resp2(makerA.id) }, producer.headers)
    expect(other.status).toBe(201)
    expect(other.data.maker_run.partner_cost_estimate).toBe(11400)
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
