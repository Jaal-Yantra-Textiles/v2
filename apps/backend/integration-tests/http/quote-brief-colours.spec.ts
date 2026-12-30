/**
 * Colours and "type your own" on a quote brief (#2608), end to end: the
 * admin changes and adds questions on a brief the buyer already has, she
 * answers, and every place that shows the answer reads it as words.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-colours
 */
import { CRM_MODULE } from "../../src/modules/crm"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("brief colours and own words", () => {
    let seed: QuoteFixture
    let headers: Record<string, any>
    let store: { headers: Record<string, string> }

    beforeAll(async () => {
      await createAdminUser(getContainer())
      headers = await getAuthHeaders(api)
      seed = await setupQuoteFixture(api, getContainer)
      store = { headers: { "x-publishable-api-key": seed.publishableKey } }
      await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id: seed.partnerId, storefront_domain: `brief-${seed.unique}.cicilabel.com` })
    })

    const call = (url: string, body: any, opts: any) => api.post(url, body, opts).catch((e: any) => e.response)
    const ok = async (url: string, body: any, opts: any) => {
      const res = await call(url, body, opts)
      if (res.status >= 400) throw new Error(`${url} → ${res.status}: ${JSON.stringify(res.data)}`)
      return res.data
    }

    const openBrief = async () => {
      const { brief } = await ok(
        "/admin/quote-briefs",
        {
          partner_id: seed.partnerId,
          title: `Plain shawls ${Date.now()}`,
          destination_country_code: "in",
          currency_code: "inr",
          buyer_email: `buyer-${Date.now()}@example.com`,
          options: [{ title: "Plain", steps: [{ label: "Woven", choices: [{ partner_id: seed.partnerId }] }] }],
          questions: [
            { key: "quantity", label: "How many?", kind: "number", required: true },
            { key: "colours", label: "Colours", kind: "text" },
            { key: "finish", label: "Finish", kind: "multi_choice", options: ["Fringe", "Plain hem"] },
          ],
        },
        headers
      )
      const { url } = await ok(`/admin/quote-briefs/${brief.id}/open`, {}, headers)
      return { brief, token: String(url).split("/briefs/")[1] }
    }
    const q = (brief: any, key: string) => brief.questions.find((x: any) => x.key === key)
    const answer = (token: string, answers: any, more: any = {}) => call(`/store/b2b/briefs/${token}`, { answers, ...more }, store)

    it("turns a live text question into colours; she answers; admin and CRM read it as words", async () => {
      const { brief, token } = await openBrief()
      const changed = await ok(
        `/admin/quote-briefs/${brief.id}/questions/${q(brief, "colours").id}`,
        { kind: "colours", options: ["Deep maroon #6b1f2a", "Undyed"] },
        headers
      )
      expect(q(changed.brief, "colours")).toMatchObject({ kind: "colours", options: ["Deep maroon #6b1f2a", "Undyed"] })
      await ok(`/admin/quote-briefs/${brief.id}/questions/${q(brief, "finish").id}`, { allow_custom: true }, headers)

      const page = (await api.get(`/store/b2b/briefs/${token}`, store)).data.brief
      expect(q(page, "finish").allow_custom).toBe(true)

      const colours = [
        { hex: "#6B1F2A", name: "Deep maroon", quantity: 12 },
        { hex: null, name: "Pantone 19-1557", quantity: null },
      ]
      const sent = await answer(
        token,
        { quantity: 20, colours, finish: ["Fringe", { value: "Plain hem", note: "2 cm" }, { other: "Rolled edge" }] },
        { selected_option_ids: [brief.options[0].id], submit: true }
      )
      expect(sent.status).toBe(200)
      expect(q(sent.data.brief, "colours").answer).toEqual([
        { hex: "#6b1f2a", name: "Deep maroon", quantity: 12 },
        { hex: null, name: "Pantone 19-1557", quantity: null },
      ])

      const [row] = await (getContainer().resolve(PARTNER_QUOTE_MODULE) as any).listPartnerQuoteBriefs({ id: brief.id })
      expect(row.crm_opportunity_id).toBeTruthy()
      const [note] = await (getContainer().resolve(CRM_MODULE) as any).listCrmNotes({ related_id: row.crm_opportunity_id })
      expect(note.body).toContain("Deep maroon (#6b1f2a) × 12, Pantone 19-1557")
      expect(note.body).toContain("Fringe, Plain hem (2 cm), Other: Rolled edge")
      expect(note.body).not.toContain("[object")
    })

    it("refuses a change her answer does not fit, says what she answered, and changes nothing", async () => {
      const { brief, token } = await openBrief()
      expect((await answer(token, { colours: "Ink blue", finish: ["Fringe"] })).status).toBe(200)

      const kind = await call(
        `/admin/quote-briefs/${brief.id}/questions/${q(brief, "colours").id}`,
        { kind: "number", label: "New label" },
        headers
      )
      expect(kind.status).toBe(400)
      expect(kind.data.message).toContain("Ink blue")
      const gone = await call(`/admin/quote-briefs/${brief.id}/questions/${q(brief, "finish").id}`, { options: ["Plain hem"] }, headers)
      expect(gone.status).toBe(400)
      expect(gone.data.message).toContain("Fringe")

      const page = (await api.get(`/store/b2b/briefs/${token}`, store)).data.brief
      expect(q(page, "colours")).toMatchObject({ kind: "text", label: "Colours", answer: "Ink blue" })
      expect(q(page, "finish")).toMatchObject({ options: ["Fringe", "Plain hem"], answer: ["Fringe"] })

      // Her notes would be lost by switching the boxes off again.
      await ok(`/admin/quote-briefs/${brief.id}/questions/${q(brief, "finish").id}`, { allow_custom: true }, headers)
      expect((await answer(token, { finish: [{ other: "Rolled edge" }] })).status).toBe(200)
      const off = await call(`/admin/quote-briefs/${brief.id}/questions/${q(brief, "finish").id}`, { allow_custom: false }, headers)
      expect(off.status).toBe(400)
      expect(off.data.message).toContain("Rolled edge")
    })

    it("takes plain text for the default colours question, as the shop page before the picker sends it", async () => {
      const { brief } = await ok(
        "/admin/quote-briefs",
        {
          partner_id: seed.partnerId,
          title: `Default questions ${Date.now()}`,
          destination_country_code: "in",
          currency_code: "inr",
          buyer_email: `old-page-${Date.now()}@example.com`,
          options: [{ title: "Plain", steps: [{ label: "Woven", choices: [{ partner_id: seed.partnerId }] }] }],
        },
        headers
      )
      expect(q(brief, "colours").kind).toBe("colours")
      const { url } = await ok(`/admin/quote-briefs/${brief.id}/open`, {}, headers)
      const token = String(url).split("/briefs/")[1]
      const sent = await answer(token, { quantity: 4, colours: " Ink blue and undyed " }, { selected_option_ids: [brief.options[0].id], submit: true })
      expect([sent.status, q(sent.data.brief, "colours").answer]).toEqual([200, "Ink blue and undyed"])
      const [row] = await (getContainer().resolve(PARTNER_QUOTE_MODULE) as any).listPartnerQuoteBriefs({ id: brief.id })
      const [note] = await (getContainer().resolve(CRM_MODULE) as any).listCrmNotes({ related_id: row.crm_opportunity_id })
      expect(note.body).toContain("Ink blue and undyed")
    })

    it("adds a question in the asked slot, on the same link, and keeps her answers", async () => {
      const { brief, token } = await openBrief()
      await answer(token, { quantity: 20 })
      const added = await ok(
        `/admin/quote-briefs/${brief.id}/questions`,
        { key: "sizes", label: "Other sizes", kind: "choice", options: ["Small", "Large"], allow_custom: true, position: 1 },
        headers
      )
      expect(added.question_id).toBeTruthy()
      expect(added.brief.questions.map((x: any) => x.key)).toEqual(["quantity", "sizes", "colours", "finish"])
      const saved = await answer(token, { sizes: { value: "Large", note: "3 pieces, 100 × 200 cm" } })
      expect(q(saved.data.brief, "sizes").answer).toEqual({ value: "Large", note: "3 pieces, 100 × 200 cm" })
      expect(q(saved.data.brief, "quantity").answer).toBe(20)
    })

    it("refuses bad additions: a used key, a key code depends on, another brief's style, a closed brief", async () => {
      const { brief } = await openBrief()
      const other = await openBrief()
      const add = (body: any, id = brief.id) => call(`/admin/quote-briefs/${id}/questions`, { label: "X", kind: "text", ...body }, headers)

      expect((await add({ key: "colours" })).status).toBe(400)
      expect((await add({ key: "deadline", kind: "colours" })).status).toBe(400)
      expect((await add({ key: "Bad Key" })).status).toBe(400)
      expect((await add({ key: "pick", kind: "choice" })).status).toBe(400)
      expect((await add({ key: "x1", option_ids: [other.brief.options[0].id] })).status).toBe(400)
      expect((await add({ key: "x2", answer: "sneaked in" })).status).toBe(400)
      expect((await add({ key: "x3" }, "qbrief_missing")).status).toBe(404)
      const quantity = await call(`/admin/quote-briefs/${brief.id}/questions/${q(brief, "quantity").id}`, { kind: "text" }, headers)
      expect(quantity.status).toBe(400)

      await ok(`/admin/quote-briefs/${brief.id}`, { status: "closed" }, headers)
      expect((await add({ key: "x4" })).status).toBe(400)
      const { brief: after } = (await api.get(`/admin/quote-briefs/${brief.id}`, headers)).data
      expect(after.questions.map((x: any) => x.key)).toEqual(["quantity", "colours", "finish"])

      // Admin only: the buyer's key does not open it.
      const buyer = await call(`/admin/quote-briefs/${other.brief.id}/questions`, { key: "x5", label: "X", kind: "text" }, store)
      expect(buyer.status).toBe(401)
    })

    it("refuses bad answers whole: one bad colour saves none of the others", async () => {
      const { brief, token } = await openBrief()
      await ok(`/admin/quote-briefs/${brief.id}/questions/${q(brief, "colours").id}`, { kind: "colours" }, headers)
      const bad: any[] = [
        7,
        [{ name: "Ink" }, { hex: "red" }],
        [{ name: "<script>alert(1)</script>" }],
        [{ hex: "#6b1f2a", quantity: -2 }],
        Array(21).fill({ name: "Ink" }),
      ]
      for (const colours of bad) {
        const res = await answer(token, { quantity: 9, colours })
        expect(res.status).toBe(400)
        expect(res.data.message).toContain("Colours")
      }
      // The switch is off, so an object is refused here too.
      expect((await answer(token, { finish: [{ value: "Fringe", note: "x" }] })).status).toBe(400)
      const page = (await api.get(`/store/b2b/briefs/${token}`, store)).data.brief
      expect(q(page, "colours").answer).toBeNull()
      expect(q(page, "quantity").answer).toBeNull()
    })
  })
})
