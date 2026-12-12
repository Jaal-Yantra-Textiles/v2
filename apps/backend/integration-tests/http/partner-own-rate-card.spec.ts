/**
 * #2753 S2a — a maker keeps their own rate card.
 *
 * Proves, through the real partner routes:
 *  - a rate the partner writes is `partner_quoted` + `confirmed` (live, labelled),
 *    and the body can NOT choose source/status;
 *  - another partner's rate and sample 404 — read, edit and delete;
 *  - "Take work from other partners": unset = on once a rate exists, false wins.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-own-rate-card
 */
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(90 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const makePartner = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `rate-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const login1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Maker ${unique}`, handle: `maker-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${login1.data.token}` } }
    )
    const login2 = await api.post("/auth/partner/emailpass", { email, password })
    return { id: res.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${login2.data.token}` } } }
  }

  describe("partner rate card (#2753 S2a)", () => {
    it("writes the maker's own live rate, and the body cannot pick source or status", async () => {
      const maker = await makePartner("a")

      const created = await api.post(
        "/partners/capabilities/rates",
        { technique: "hand_embroidery", price_low: 1200, price_high: 1800, setup_fee: 500, lead_days: 21, min_qty: 1, max_qty: 20 },
        maker.headers
      )
      expect(created.status).toBe(201)
      const rate = created.data.rate
      expect(rate.partner_id).toBe(maker.id)
      expect(rate.source).toBe("partner_quoted")
      expect(rate.status).toBe("confirmed")

      // A body that tries to pass its own number off as ours is refused.
      const sneaky = await api
        .post("/partners/capabilities/rates", { technique: "hand_embroidery", price_low: 1, source: "admin_estimate" }, maker.headers)
        .catch((e) => e.response)
      expect(sneaky.status).toBe(400)
      const sneakyStatus = await api
        .post(`/partners/capabilities/rates/${rate.id}`, { status: "proposed" }, maker.headers)
        .catch((e) => e.response)
      expect(sneakyStatus.status).toBe(400)

      // An edit re-stamps it as theirs, as of now.
      const svc: any = getContainer().resolve(PARTNER_CAPABILITY_MODULE)
      await svc.updatePartnerCapabilityRates({ id: rate.id, source: "admin_estimate", observed_at: new Date("2025-01-01") })
      const edited = await api.post(`/partners/capabilities/rates/${rate.id}`, { price_low: 1300 }, maker.headers)
      expect(Number(edited.data.rate.price_low)).toBe(1300)
      expect(edited.data.rate.source).toBe("partner_quoted")
      expect(new Date(edited.data.rate.observed_at).getFullYear()).toBeGreaterThan(2025)

      const list = await api.get("/partners/capabilities/rates", maker.headers)
      expect(list.data.rates.map((r: any) => r.id)).toEqual([rate.id])

      // A band upside down is refused.
      const upside = await api
        .post("/partners/capabilities/rates", { technique: "hand_embroidery", price_low: 10, min_qty: 50, max_qty: 5 }, maker.headers)
        .catch((e) => e.response)
      expect(upside.status).toBe(400)
    })

    it("never lets one partner see, edit or delete another's rate or sample", async () => {
      const owner = await makePartner("o")
      const other = await makePartner("x")

      const { data } = await api.post("/partners/capabilities/rates", { technique: "hand_embroidery", price_low: 900 }, owner.headers)
      const sample = (await api.post("/partners/capabilities", { title: "Kantha throw" }, owner.headers)).data.sample

      expect((await api.get("/partners/capabilities/rates", other.headers)).data.rates).toEqual([])

      const edit = await api.post(`/partners/capabilities/rates/${data.rate.id}`, { price_low: 1 }, other.headers).catch((e) => e.response)
      expect(edit.status).toBe(404)
      const del = await api.delete(`/partners/capabilities/rates/${data.rate.id}`, other.headers).catch((e) => e.response)
      expect(del.status).toBe(404)
      const editSample = await api.post(`/partners/capabilities/samples/${sample.id}`, { title: "Mine now" }, other.headers).catch((e) => e.response)
      expect(editSample.status).toBe(404)
      const delSample = await api.delete(`/partners/capabilities/samples/${sample.id}`, other.headers).catch((e) => e.response)
      expect(delSample.status).toBe(404)

      // The owner's rows are untouched, and the owner CAN edit and delete them.
      const svc: any = getContainer().resolve(PARTNER_CAPABILITY_MODULE)
      const [still] = await svc.listPartnerCapabilityRates({ id: data.rate.id })
      expect(Number(still.price_low)).toBe(900)

      const renamed = await api.post(`/partners/capabilities/samples/${sample.id}`, { title: "Kantha throw, queen", technique: "hand_embroidery" }, owner.headers)
      expect(renamed.data.sample.title).toBe("Kantha throw, queen")
      expect((await api.delete(`/partners/capabilities/samples/${sample.id}`, owner.headers)).status).toBe(200)
      expect((await api.delete(`/partners/capabilities/rates/${data.rate.id}`, owner.headers)).status).toBe(200)
      expect(await svc.listPartnerCapabilityRates({ id: data.rate.id })).toEqual([])
    })

    it("opt-in: unset is on once a rate exists, and an explicit off wins", async () => {
      const maker = await makePartner("s")

      const before = (await api.get("/partners/capabilities/settings", maker.headers)).data.settings
      // dropship_listed (#2801) is a separate switch: listed by default (founder 2026-12-07).
      expect(before).toEqual({ accepts_partner_work: null, effective: false, rate_count: 0, dropship_listed: true })

      await api.post("/partners/capabilities/rates", { technique: "hand_embroidery", price_low: 1000 }, maker.headers)
      const withRate = (await api.get("/partners/capabilities/settings", maker.headers)).data.settings
      expect(withRate).toEqual({ accepts_partner_work: null, effective: true, rate_count: 1, dropship_listed: true })

      const off = (await api.post("/partners/capabilities/settings", { accepts_partner_work: false }, maker.headers)).data.settings
      expect(off.effective).toBe(false)

      const auto = (await api.post("/partners/capabilities/settings", { accepts_partner_work: null }, maker.headers)).data.settings
      expect(auto).toEqual({ accepts_partner_work: null, effective: true, rate_count: 1, dropship_listed: true })
    })
  })
})
