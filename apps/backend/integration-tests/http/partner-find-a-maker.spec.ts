/**
 * #2753 S2b — a producer finds a maker.
 *
 * Proves, through GET /partners/makers and /partners/makers/:id:
 *  - only producers (plan feature) get results;
 *  - only ACTIVE makers who take work from other partners show up — explicit
 *    off, pending, and the caller themselves never do;
 *  - only CONFIRMED rates are shown (a derived/proposed rate is not a price);
 *  - a closed maker's card 404s;
 *  - an empty search is refused.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-find-a-maker
 */
import { DESIGN_MODULE } from "../../src/modules/designs"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `find-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Producer ${unique}`, handle: `producer-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    return { id: res.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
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

  const maker = async (name: string, fields: Record<string, unknown>) => {
    const svc: any = getContainer().resolve(PARTNER_MODULE)
    const handle = `${name.toLowerCase().replace(/\W+/g, "-")}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    const p = await svc.createPartners({ name, handle, status: "active", ...fields })
    return p.id as string
  }

  const rate = (partnerId: string, extra: Record<string, unknown> = {}) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique: "hand_embroidery",
        price_low: 1000,
        price_high: 1500,
        lead_days: 20,
        source: "partner_quoted",
        status: "confirmed",
        ...extra,
      } as any,
    })

  it("shows producers only open makers, with confirmed rates", async () => {
    const producer = await login("p")
    await makeProducer(producer.id)

    const auto = await maker("Auto Maker", {}) // never decided + has a rate → open
    const on = await maker("On Maker", { accepts_partner_work: true })
    const off = await maker("Off Maker", { accepts_partner_work: false })
    const pending = await maker("Pending Maker", { status: "pending", accepts_partner_work: true })
    for (const id of [auto, on, off, pending, producer.id]) await rate(id)
    // A derived rate is not the maker's price.
    await rate(auto, { price_low: 1, source: "from_past_runs", status: "proposed" })

    const { data } = await api.get("/partners/makers", { ...producer.headers, params: { technique: "hand_embroidery", quantity: 10 } })
    expect(data.producer).toBe(true)
    const ids = data.makers.map((m: any) => m.partner.id)
    expect(ids).toEqual(expect.arrayContaining([auto, on]))
    for (const hidden of [off, pending, producer.id]) expect(ids).not.toContain(hidden)

    const autoMatch = data.makers.find((m: any) => m.partner.id === auto)
    expect(autoMatch.rates.map((r: any) => r.price_low)).toEqual([1000])
    expect(autoMatch.needs_rate).toBe(false)

    // One maker's card.
    const card = await api.get(`/partners/makers/${auto}`, producer.headers)
    expect(card.data.maker.id).toBe(auto)
    expect(card.data.rates.every((r: any) => r.status === "confirmed")).toBe(true)
    for (const closed of [off, pending, producer.id]) {
      const r = await api.get(`/partners/makers/${closed}`, producer.headers).catch((e) => e.response)
      expect(r.status).toBe(404)
    }

    // An empty search is refused.
    const empty = await api.get("/partners/makers", producer.headers).catch((e) => e.response)
    expect(empty.status).toBe(400)
  })

  it("🔴 never shows a producer what a maker charges us, or what we sell at (#2608)", async () => {
    const producer = await login("k")
    await makeProducer(producer.id)
    const open = await maker("Three Prices", {})
    await rate(open)
    await rate(open, { price_low: 61117.5, price_high: null, kind: "maker_cost" })
    await rate(open, { price_low: 72223.5, price_high: null, kind: "sell" })
    // Staff wrote our price down for them. That is not the maker saying "ask me".
    const ours = await maker("Only Our Price", {})
    await rate(ours, { kind: "sell" })

    const bodies = [
      (await api.get("/partners/makers", { ...producer.headers, params: { technique: "hand_embroidery", quantity: 10 } })).data,
      (await api.get("/partners/makers", { ...producer.headers, params: { q: "Three Prices" } }).catch((e) => e.response)).data,
      (await api.get(`/partners/makers/${open}`, producer.headers)).data,
    ]
    expect(bodies[2].rates.map((r: any) => Number(r.price_low))).toEqual([1000])
    expect(bodies[0].makers.find((m: any) => m.partner.id === open).rates.map((r: any) => r.price_low)).toEqual([1000])
    for (const body of bodies) expect(JSON.stringify(body)).not.toMatch(/61117\.5|72223\.5/)
    expect(bodies[0].makers.map((m: any) => m.partner.id)).not.toContain(ours)
    expect((await api.get(`/partners/makers/${ours}`, producer.headers).catch((e) => e.response)).status).toBe(404)
  })

  it("free-text material never hides a maker who has the technique (#2732)", async () => {
    const producer = await login("m")
    await makeProducer(producer.id)
    const stitcher = await maker("Rate Only Stitcher", { accepts_partner_work: true })
    await rate(stitcher)

    // The producer brings the cloth; no sample of this maker names it.
    const { data } = await api.get("/partners/makers", {
      ...producer.headers,
      params: { technique: "hand_embroidery", material: "Kala cotton, Cotton thread", quantity: 10 },
    })
    expect(data.makers.map((m: any) => m.partner.id)).toContain(stitcher)
  })

  it("shows a maker's rate for the product asked about, not every rate they have for the work", async () => {
    const producer = await login("t")
    await makeProducer(producer.id)
    const tailor = await maker("Test Tailor", {})
    const general = await maker("Any Garment Tailor", {})
    const jackets = await maker("Jacket Only Tailor", {})
    const capability: any = getContainer().resolve(PARTNER_CAPABILITY_MODULE)
    const priced = async (id: string, product_type: string, price_low: number) => {
      const sample = await capability.createPartnerCapabilitySamples({ partner_id: id, title: `A ${product_type}`, product_type, source: "admin", captured_at: new Date() })
      await rate(id, { technique: "stitching", price_low, price_high: undefined, sample_id: sample.id })
    }
    await priced(tailor, "Shirt", 560)
    await priced(tailor, "Jacket", 3900)
    await priced(tailor, "Pants", 640)
    await rate(general, { technique: "stitching", price_low: 500 })
    await priced(jackets, "Jacket", 4000)

    const search = async (params: any) => {
      const { data } = await api.get("/partners/makers", { ...producer.headers, params: { technique: "stitching", quantity: 10, ...params } })
      const of = (id: string) => data.makers.find((m: any) => m.partner.id === id)
      return [tailor, general, jackets].map((id) => of(id) && { prices: of(id).rates.map((r: any) => r.price_low).sort((a: number, b: number) => a - b), ask: of(id).needs_rate })
    }
    expect(await search({ product_type: "shirt" })).toEqual([{ prices: [560], ask: false }, { prices: [500], ask: false }, { prices: [], ask: true }])
    expect(await search({ product_type: "jacket" })).toEqual([{ prices: [3900], ask: false }, { prices: [500], ask: false }, { prices: [4000], ask: false }])
    expect((await search({}))[0]).toEqual({ prices: [560, 640, 3900], ask: false })

    // The price their form opens with is the same one.
    const prefill = async (product_type: string | null) => {
      const design = (await api.post("/partners/designs", { name: "Test garment", description: "x", design_type: "Original", priority: "High" }, producer.headers)).data.design.id
      await getContainer().resolve(DESIGN_MODULE).updateDesigns({ id: design, product_type })
      const asked = await api.post(`/partners/designs/${design}/estimate-requests`, { maker_ids: [tailor], facets: { technique: "stitching", quantity: 10 } }, producer.headers)
      return asked.data.estimate_request.estimates[0].from_rate_card?.unit_price ?? null
    }
    expect(await prefill("shirt")).toBe(560)
    expect(await prefill("jacket")).toBe(3900)
    expect(await prefill("dress")).toBeNull()
  })

  it("gives a non-producer no makers and no cards", async () => {
    const plain = await login("n")
    const open = await maker("Open For Anyone", { accepts_partner_work: true })
    await rate(open)

    const { data } = await api.get("/partners/makers", { ...plain.headers, params: { technique: "hand_embroidery" } })
    expect(data).toEqual({ producer: false, makers: [] })
    const card = await api.get(`/partners/makers/${open}`, plain.headers).catch((e) => e.response)
    expect(card.status).toBe(404)
  })
})
