/**
 * A brief with more than one kind of piece (#2608): 20 plain stoles in free
 * colours, and at least 3 in one custom size in a few listed colours. Staff
 * turn a live flat brief into parts, the buyer answers each part, and the
 * server decides every sum and every price.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-parts
 */
import { CRM_MODULE } from "../../src/modules/crm"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_CAPABILITY_MODULE } from "../../src/modules/partner_capability"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("brief parts", () => {
    let seed: QuoteFixture
    let second: string
    let admin: Record<string, any>
    let store: { headers: Record<string, string> }
    const quotes = () => getContainer().resolve(PARTNER_QUOTE_MODULE) as any

    beforeAll(async () => {
      await createAdminUser(getContainer())
      admin = await getAuthHeaders(api)
      seed = await setupQuoteFixture(api, getContainer)
      store = { headers: { "x-publishable-api-key": seed.publishableKey } }
      const partners = getContainer().resolve(PARTNER_MODULE) as any
      await partners.updatePartners({ id: seed.partnerId, storefront_domain: `brief-${seed.unique}.example.com` })
      second = (await partners.createPartners({ name: "Second Workshop", handle: `second-${seed.unique}` })).id
    })

    const rate = async (low: number, partner_id = seed.partnerId) =>
      (
        await (getContainer().resolve(PARTNER_CAPABILITY_MODULE) as any).createPartnerCapabilityRates({
          partner_id,
          technique: "handloom_weaving",
          unit: "piece",
          price_low: low,
          price_high: null,
          currency_code: "inr",
          tax_basis: "unknown",
          source: "partner_quoted",
          status: "confirmed",
          observed_at: new Date(),
        })
      ).id as string

    const call = (url: string, body: any, opts: any) => api.post(url, body, opts).catch((e: any) => e.response)
    const ok = async (url: string, body: any, opts: any = admin) => {
      const res = await call(url, body, opts)
      if (res.status >= 400) throw new Error(`${url} → ${res.status}: ${JSON.stringify(res.data)}`)
      return res.data
    }
    const step = async (label: string, low: number | null, more: any = {}) => ({
      label,
      choices: [{ partner_id: seed.partnerId, ...(low == null ? {} : { rate_id: await rate(low) }) }],
      ...more,
    })

    /** The flat brief as it is sent today: 20 stoles, 3 custom ones charged once, delivery. */
    const flatBrief = async () => {
      const { brief } = await ok("/admin/quote-briefs", {
        partner_id: seed.partnerId,
        title: `Stoles ${Date.now()}`,
        destination_country_code: "in",
        currency_code: "inr",
        options: [
          {
            title: "Plain",
            steps: [
              await step("Weaving", 1000),
              { label: "Logo", choices: [{ partner_id: seed.partnerId, rate_id: await rate(0) }, { partner_id: second, rate_id: await rate(250, second) }] },
              await step("Custom size", 1500, { per_order: true, qty_per_piece: 3 }),
              await step("Packing", 10),
              await step("Setup", 400, { per_order: true }),
            ],
          },
        ],
        questions: [
          { key: "quantity", label: "How many?", kind: "number", required: true },
          { key: "plain_colours", label: "Colours", kind: "colours", required: true },
          { key: "notes", label: "Anything else?", kind: "text" },
        ],
      })
      const { url } = await ok(`/admin/quote-briefs/${brief.id}/open`, {})
      return { brief, token: String(url).split("/briefs/")[1].split("?")[0] }
    }
    const read = async (token: string) => (await api.get(`/store/b2b/briefs/${token}`, store)).data.brief
    const save = (token: string, body: any) => call(`/store/b2b/briefs/${token}`, body, store)
    const stepOf = (option: any, label: string) => option.steps.find((s: any) => s.label === label)
    const q = (brief: any, key: string) => brief.questions.find((x: any) => x.key === key)

    /** The same brief, turned into two parts while the buyer already has the link. */
    const partsBrief = async () => {
      const { brief, token } = await flatBrief()
      const option = brief.options[0]
      const at = `/admin/quote-briefs/${brief.id}`
      const plain = (await ok(`${at}/options/${option.id}/parts`, { title: "Plain stoles", quantity: 20, size: "70 x 200 cm" })).part_id
      const custom = (
        await ok(`${at}/options/${option.id}/parts`, { title: "Custom size", quantity: 3, min_quantity: 3, size: "60 x 190 cm" })
      ).part_id
      await ok(`${at}/steps/${stepOf(option, "Weaving").id}`, { part_id: plain })
      await ok(`${at}/steps/${stepOf(option, "Logo").id}`, { part_id: plain })
      await ok(`${at}/steps/${stepOf(option, "Custom size").id}`, { part_id: custom, per_order: false, qty_per_piece: 1 })
      await ok(`${at}/questions/${q(brief, "plain_colours").id}`, { part_id: plain, must_add_up: true })
      const done = await ok(`${at}/questions`, {
        key: "custom_colours",
        label: "Colours",
        kind: "colours",
        options: ["Sage #7d8f69", "Undyed"],
        required: true,
        part_id: custom,
        only_listed: true,
        must_add_up: true,
      })
      return { brief: done.brief, token, option, at, plain, custom }
    }
    const sage = (quantity: number | null) => ({ hex: "#7d8f69", name: "Sage", quantity })
    const good = { plain_colours: [{ hex: "#aa3344", name: null, quantity: 20 }], custom_colours: [sage(3)] }

    it("leaves a brief without parts exactly as it was", async () => {
      const { token } = await flatBrief()
      const page = await read(token)
      expect(page.options[0]).not.toHaveProperty("parts")
      expect(page.options[0]).not.toHaveProperty("order")
      expect(page).not.toHaveProperty("gst_rate")
      expect(Object.keys(page.options[0].steps[0])).not.toContain("part_id")
      for (const key of ["part_id", "only_listed", "must_add_up", "pieces"]) expect(q(page, "plain_colours")).not.toHaveProperty(key)
      expect(q(page, "quantity")).toBeTruthy()

      const sent = await save(token, {
        answers: { quantity: 20, plain_colours: [{ name: "Teal", quantity: 5 }] },
        selected_option_ids: [page.options[0].id],
        submit: true,
      })
      expect(sent.status).toBe(200)
      // 20 × (1000 + 0–250 + 10) + 3 × 1500 + 400
      expect(sent.data.brief.options[0].estimate).toMatchObject({ quantity: 20, total_low: 25100, total_high: 30100 })
    })

    it("turns a live flat brief into parts: the once-charged pieces are counted once, not three times three", async () => {
      const { brief, token } = await flatBrief()
      const option = brief.options[0]
      const at = `/admin/quote-briefs/${brief.id}`
      await save(token, { answers: { quantity: 20, notes: "by June" } })
      const custom = (await ok(`${at}/options/${option.id}/parts`, { title: "Custom size", quantity: 3 })).part_id
      const id = stepOf(option, "Custom size").id

      // Moved as it was, still charged once: 3 × 1500.
      const moved = await ok(`${at}/steps/${id}`, { part_id: custom })
      expect(moved.brief.options[0].order.parts[0].lines[0]).toMatchObject({ charge: "once", quantity: 1, total_low: 4500 })

      // Per piece with the old 3 left on it would be 13,500. It is refused, and nothing moves.
      const silent = await call(`${at}/steps/${id}`, { per_order: false }, admin)
      expect(silent.status).toBe(400)
      expect(silent.data.message).toContain("qty_per_piece")
      expect(stepOf((await read(token)).options[0], "Custom size").per_order).toBe(true)

      const line = (await ok(`${at}/steps/${id}`, { per_order: false, qty_per_piece: 1 })).brief.options[0].order.parts[0].lines[0]
      expect(line).toMatchObject({ charge: "piece", quantity: 3, unit_low: 1500, total_low: 4500 })

      const page = await read(token)
      expect(page.options[0].order.lines.map((l: any) => l.label)).not.toContain("Custom size")
      expect(q(page, "notes").answer).toBe("by June")
      expect(q(page, "quantity")).toBeUndefined()
    })

    it("prices every part, the rest and GST, and the maker picked changes the total", async () => {
      const { token, option, at, custom } = await partsBrief()
      await ok(at, { gst_rate: 5 })
      const page = await read(token)
      const { order, parts, estimate } = page.options[0]
      expect(parts.map((p: any) => [p.title, p.quantity, p.min_quantity, p.size])).toEqual([
        ["Plain stoles", 20, null, "70 x 200 cm"],
        ["Custom size", 3, 3, "60 x 190 cm"],
      ])
      expect(order.parts.map((p: any) => [p.total_low, p.total_high])).toEqual([[20000, 25000], [4500, 4500]])
      expect(order.lines.map((l: any) => [l.label, l.charge, l.quantity, l.total_low])).toEqual([["Packing", "piece", 23, 230], ["Setup", "once", 1, 400]])
      expect(order).toMatchObject({ subtotal_low: 25130, gst_rate: 5, gst_low: 1256.5, total_low: 26386.5, complete: true })
      expect(estimate).toMatchObject({ quantity: 23, total_low: 25130, total_high: 30130 })

      const logo = stepOf(page.options[0], "Logo")
      const dearer = logo.choices.find((c: any) => c.partner.id === second)
      const line = order.parts[0].lines.find((l: any) => l.step_id === logo.id)
      expect(line.choices.find((c: any) => c.choice_id === dearer.id).extra).toBe(250)
      const picked = await save(token, { step_choices: { [logo.id]: dearer.id } })
      expect(picked.data.brief.options[0].order).toMatchObject({ subtotal_low: 29130, subtotal_high: 30130 })

      // The buyer asks for more than the least: colours and money follow.
      const more = await save(token, { part_quantities: { [custom]: 5 }, answers: good })
      expect(more.status).toBe(200)
      expect(more.data.brief.options[0].order.parts[1]).toMatchObject({ quantity: 5, total_low: 7500 })
      expect(q(more.data.brief, "custom_colours").pieces).toEqual({ given: 3, needed: 5, ok: false })
      const short = await save(token, { selected_option_ids: [option.id], submit: true })
      expect(short.status).toBe(400)
      expect(short.data.message).toContain("Custom size: the colours add up to 3 of 5 pieces")
    })

    it("refuses wrong sums, colours off the list and numbers that are not theirs to change", async () => {
      const { brief, token, option, plain, custom } = await partsBrief()
      const other = await partsBrief()
      const submit = { selected_option_ids: [option.id], submit: true }

      const offList = await save(token, { answers: { custom_colours: [{ hex: "#ff0000", name: "Sage", quantity: 3 }] } })
      expect(offList.status).toBe(400)
      expect(offList.data.message).toContain("listed colours")

      const unanswered = await save(token, submit)
      expect(unanswered.status).toBe(400)
      expect(unanswered.data.message).not.toContain("How many?")

      for (const [answers, why] of [
        [{ ...good, plain_colours: [{ name: "Teal", quantity: 18 }] }, "18 of 20"],
        [{ ...good, plain_colours: [{ name: "Teal", quantity: 21 }] }, "21 of 20"],
        [{ ...good, custom_colours: [sage(2), sage(2)] }, "4 of 3"],
        [{ ...good, custom_colours: [sage(3), { name: "Undyed" }] }, "how many pieces for each colour"],
      ] as const) {
        const res = await save(token, { answers, ...submit })
        expect(res.status).toBe(400)
        expect(res.data.message).toContain(why)
      }
      expect((await read(token)).status).toBe("open")

      for (const part_quantities of [{ [custom]: 2 }, { [plain]: 25 }, { [other.custom]: 5 }, { nope: 5 }, { [custom]: 3.5 }, { [custom]: 0 }]) {
        expect((await save(token, { part_quantities })).status).toBe(400)
      }
      expect((await read(token)).options[0].order.quantity).toBe(23)

      const sent = await save(token, { answers: good, ...submit })
      expect(sent.status).toBe(200)
      const [row] = await quotes().listPartnerQuoteBriefs({ id: brief.id })
      const [note] = await (getContainer().resolve(CRM_MODULE) as any).listCrmNotes({ related_id: row.crm_opportunity_id })
      expect(note.body).toContain("20 × Plain stoles, 70 x 200 cm")
      expect(note.body).toContain("Custom size: Colours Sage (#7d8f69) × 3")
      expect(note.body).toContain("23 pcs")
    })

    it("keeps the answers when staff change a part's number, and says the colours no longer add up", async () => {
      const { token, option, at, plain } = await partsBrief()
      expect((await save(token, { answers: good, selected_option_ids: [option.id], submit: true })).status).toBe(200)
      await ok(`${at}/parts/${plain}`, { quantity: 24 })
      const page = await read(token)
      expect(q(page, "plain_colours")).toMatchObject({ answer: good.plain_colours, pieces: { given: 20, needed: 24, ok: false } })
      expect(page.options[0].order.parts[0].quantity).toBe(24)
      expect((await save(token, { selected_option_ids: [option.id], submit: true })).status).toBe(400)
    })

    it("a hidden part takes its steps, questions and money along, and comes back whole", async () => {
      const { token, option, at, custom } = await partsBrief()
      await save(token, { answers: { custom_colours: [sage(1)] } })
      const hidden = await ok(`${at}/parts/${custom}`, { hidden: true })
      // Staff still see it all.
      expect(hidden.brief.options[0].parts.map((p: any) => p.hidden)).toEqual([false, true])
      expect(stepOf(hidden.brief.options[0], "Custom size")).toBeTruthy()
      expect(hidden.brief.options[0].order).toMatchObject({ quantity: 20, subtotal_low: 20600 })

      const page = await read(token)
      expect(page.options[0].parts).toHaveLength(1)
      expect(stepOf(page.options[0], "Custom size")).toBeUndefined()
      expect(q(page, "custom_colours")).toBeUndefined()
      expect(page.options[0].order).toMatchObject({ quantity: 20, subtotal_low: 20600 })
      expect((await save(token, { part_quantities: { [custom]: 9 } })).status).toBe(400)
      // Neither its required question nor its half-done colours hold up the brief.
      const sent = await save(token, { answers: { plain_colours: good.plain_colours }, selected_option_ids: [option.id], submit: true })
      expect(sent.status).toBe(200)

      await ok(`${at}/parts/${custom}`, { hidden: false })
      expect(q(await read(token), "custom_colours").answer).toEqual([sage(1)])
    })

    it("a part or step with no price is to be confirmed, never free", async () => {
      const { token, option, at, custom } = await partsBrief()
      await ok(`${at}/steps/${stepOf(option, "Custom size").id}`, { hidden: true })
      let order = (await read(token)).options[0].order
      expect(order).toMatchObject({ complete: false, pending: ["Custom size"] })
      expect(order.parts[1]).toMatchObject({ lines: [], complete: false })

      await ok(`${at}/options/${option.id}/steps`, { ...(await step("Weaving to size", null)), part_id: custom })
      order = (await read(token)).options[0].order
      expect(order.parts[1].lines).toEqual([expect.objectContaining({ state: "pending", unit_low: null, total_low: null })])
      expect(order.pending).toEqual(["Custom size: Weaving to size"])
    })

    it("an extra of one part is not switched on for another", async () => {
      const { token, option, at, plain, custom } = await partsBrief()
      const card = await step("Gift card", 20, { optional: true })
      for (const part_id of [plain, custom]) await ok(`${at}/options/${option.id}/steps`, { ...card, part_id })
      const cards = (await read(token)).options[0].steps.filter((s: any) => s.label === "Gift card")
      const on = await save(token, { step_included: { [cards[1].id]: true } })
      expect(on.data.brief.options[0].steps.filter((s: any) => s.label === "Gift card").map((s: any) => s.included)).toEqual([false, true])
      expect(on.data.brief.options[0].order.parts[1].total_low).toBe(4560)
    })

    it("refuses parts of another brief, rules that make no sense, and any change once quoted", async () => {
      const one = await partsBrief()
      const two = await partsBrief()
      const weave = stepOf(one.option, "Weaving").id
      const colours = q(one.brief, "plain_colours").id
      const refused = async (url: string, body: any, status = 400) => expect([url, body, (await call(url, body, admin)).status]).toEqual([url, body, status])
      await refused(`${one.at}/steps/${weave}`, { part_id: two.plain })
      await refused(`${one.at}/options/${one.option.id}/steps`, { label: "x", part_id: two.plain })
      await refused(`${one.at}/questions/${colours}`, { part_id: two.plain })
      await refused(`${one.at}/questions`, { key: "x", label: "x", kind: "text", part_id: two.plain })
      await refused(`${one.at}/questions/${colours}`, { option_ids: [one.option.id] })
      // The count rule needs the part, and only_listed needs a list.
      await refused(`${one.at}/questions/${colours}`, { part_id: null })
      await refused(`${one.at}/questions/${colours}`, { only_listed: true })
      await refused(`${one.at}/parts/${two.plain}`, { quantity: 9 }, 404)
      await refused(`${two.at}/options/${one.option.id}/parts`, { title: "x", quantity: 1 }, 404)
      await refused(`${one.at}/parts/${one.custom}`, { min_quantity: 4 })
      for (const body of [{ quantity: 0 }, { quantity: 1.5 }, { quantity: null }, { title: " " }, {}]) await refused(`${one.at}/parts/${one.plain}`, body)
      for (const gst_rate of [0, -5, 101, "5"]) await refused(one.at, { gst_rate })
      // The last part shown cannot take its steps off the page.
      await ok(`${one.at}/parts/${one.custom}`, { hidden: true })
      await refused(`${one.at}/parts/${one.plain}`, { hidden: true })

      await quotes().updatePartnerQuoteBriefs({ id: two.brief.id, status: "quoted" })
      await refused(`${two.at}/parts/${two.plain}`, { quantity: 21 })
      await refused(`${two.at}/options/${two.option.id}/parts`, { title: "x", quantity: 1 })
      expect((await quotes().listPartnerQuoteBriefParts({ id: two.plain }))[0].quantity).toBe(20)
    })
  })
})
