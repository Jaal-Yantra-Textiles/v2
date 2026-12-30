import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { ADMIN_MCP_TOOLS } from "../../src/api/admin/mcp/lib/registry"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240_000)

const settle = (p: Promise<any>) => p.catch((e: any) => e.response)

/**
 * One style of a live brief: staff reword it, take it off the buyer's page and
 * put it back. Same link, every answer kept.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/quote-brief-style-edit
 */
setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("brief: hide, show and reword a style", () => {
    let seed: QuoteFixture
    let admin: { headers: any }
    let store: { headers: any }
    const service = () => getContainer().resolve(PARTNER_QUOTE_MODULE) as any

    beforeAll(async () => {
      await createAdminUser(getContainer())
      admin = { headers: (await getAuthHeaders(api)).headers }
      seed = await setupQuoteFixture(api, getContainer)
      store = { headers: { "x-publishable-api-key": seed.publishableKey } }
      await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({
        id: seed.partnerId,
        storefront_domain: `brief-${seed.unique}.example.com`,
      })
    })

    const style = (title: string) => ({
      title,
      description: `About ${title}`,
      story: `Story of ${title}`,
      steps: [
        { label: `Weaving ${title}`, choices: [{ partner_id: seed.partnerId, note: `Loom for ${title}` }] },
        { label: "Your colour", optional: true, choices: [] },
      ],
    })

    /** An open brief with these styles, and one question that only the first one asks. */
    const open = async (...titles: string[]) => {
      const made = await api.post(
        "/admin/quote-briefs",
        {
          partner_id: seed.partnerId,
          title: "Stoles",
          destination_country_code: "in",
          options: titles.map(style),
          questions: [
            { key: "quantity", label: "How many?", kind: "number", required: true },
            { key: "note", label: "Anything else?", kind: "text" },
          ],
        },
        admin
      )
      const id = made.data.brief.id as string
      const ids = made.data.brief.options.map((o: any) => o.id) as string[]
      await service().createPartnerQuoteBriefQuestions({
        brief_id: id,
        key: "border",
        label: "Which border?",
        kind: "text",
        required: true,
        option_ids: [ids[0]],
        position: 9,
      })
      const opened = await api.post(`/admin/quote-briefs/${id}/open`, {}, admin)
      const token = String(opened.data.url).split("/briefs/")[1].split("?")[0]
      return {
        id,
        ids,
        url: `/store/b2b/briefs/${token}`,
        edit: (optionId: string, body: any, who: any = admin) =>
          settle(api.post(`/admin/quote-briefs/${id}/options/${optionId}`, body, who)),
        page: async () => (await api.get(`/store/b2b/briefs/${token}`, store)).data.brief,
        save: (body: any) => settle(api.post(`/store/b2b/briefs/${token}`, body, store)),
        staff: async () => (await api.get(`/admin/quote-briefs/${id}`, admin)).data.brief,
        rows: async () => {
          const rows = await service().listPartnerQuoteBriefOptions({ brief_id: id })
          return ids.map((x) => rows.find((r: any) => r.id === x))
        },
      }
    }
    const titles = (brief: any) => brief.options.map((o: any) => o.title)

    it("a new style is shown, and the buyer's answer does not mention hiding", async () => {
      const b = await open("Plain", "Checked")
      expect(titles(await b.page())).toEqual(["Plain", "Checked"])
      expect(JSON.stringify(await b.page())).not.toContain('"hidden":true')
      expect((await b.staff()).options.map((o: any) => o.hidden)).toEqual([false, false])
    })

    it("a hidden style is absent from the buyer's whole answer, staff still see it, and showing it restores it", async () => {
      const b = await open("Plain", "Checked")
      const before = await b.page()
      const res = await b.edit(b.ids[0], { hidden: true })
      expect(res.status).toBe(200)
      expect(res.data.brief.options.map((o: any) => [o.title, o.hidden])).toEqual([["Plain", true], ["Checked", false]])

      const page = await b.page()
      expect(titles(page)).toEqual(["Checked"])
      const text = JSON.stringify(page)
      for (const gone of [b.ids[0], "Plain", ...before.options[0].steps.map((s: any) => s.id)]) {
        expect(text).not.toContain(gone)
      }
      // The question only that style asked goes too, instead of turning into one for every style.
      expect(page.questions.map((q: any) => q.key)).toEqual(["quantity", "note"])
      const staff = await b.staff()
      expect(staff.questions.find((q: any) => q.key === "border").option_ids).toEqual([b.ids[0]])

      expect((await b.edit(b.ids[0], { hidden: false })).status).toBe(200)
      const back = await b.page()
      expect(back.options).toEqual(before.options)
      expect(back.questions).toEqual(before.questions)
    })

    it("a page opened before cannot pick the hidden style, change its steps, or send it", async () => {
      const b = await open("Plain", "Checked")
      const old = await b.page()
      await b.edit(b.ids[0], { hidden: true })

      for (const body of [
        { selected_option_ids: [b.ids[0]] },
        { selected_option_ids: [b.ids[0], b.ids[1]] },
        { selected_option_ids: [b.ids[0]], answers: { quantity: 5, border: "Red" }, submit: true },
      ]) {
        const res = await b.save(body)
        expect(res.status).toBe(400)
        expect(res.data.message).toContain("no longer offered")
      }
      const [weaving, colour] = old.options[0].steps
      expect((await b.save({ step_choices: { [weaving.id]: weaving.choices[0].id } })).status).toBe(400)
      expect((await b.save({ step_included: { [colour.id]: true } })).status).toBe(400)
      expect((await b.rows()).map((o: any) => o.buyer_selected)).toEqual([false, false])
      expect((await b.staff()).status).toBe("open")

      // The style that is left can be sent, and the hidden one's question does not block it.
      const sent = await b.save({ selected_option_ids: [b.ids[1]], answers: { quantity: 5 }, submit: true })
      expect(sent.status).toBe(200)
      expect(sent.data.brief.status).toBe("submitted")
    })

    it("the last style shown cannot be hidden", async () => {
      const one = await open("Plain")
      const alone = await one.edit(one.ids[0], { hidden: true })
      expect(alone.status).toBe(400)
      expect(alone.data.message).toContain("only style")

      const two = await open("Plain", "Checked")
      await two.edit(two.ids[0], { hidden: true })
      expect((await two.edit(two.ids[1], { hidden: true, title: "Renamed" })).status).toBe(400)
      expect(titles(await two.page())).toEqual(["Checked"])

      // Two people, one style each, at the same moment.
      const race = await open("Plain", "Checked")
      const both = await Promise.all(race.ids.map((x) => race.edit(x, { hidden: true })))
      expect(both.map((r) => r.status).sort()).toEqual([200, 400])
      expect((await race.page()).options).toHaveLength(1)
    })

    it("the buyer's pick moves only when one style is left; answers are kept", async () => {
      const b = await open("Plain", "Checked", "Striped")
      await b.save({ selected_option_ids: [b.ids[0]], answers: { quantity: 12, note: "Soft please", border: "Red" }, submit: true })

      const early = await b.edit(b.ids[0], { hidden: true })
      expect(early.status).toBe(400)
      expect(early.data.message).toContain('picked "Plain"')
      expect((await b.edit(b.ids[2], { hidden: true })).status).toBe(200)
      expect((await b.rows()).map((o: any) => o.buyer_selected)).toEqual([true, false, false])

      expect((await b.edit(b.ids[0], { hidden: true })).status).toBe(200)
      expect((await b.rows()).map((o: any) => o.buyer_selected)).toEqual([false, true, false])
      const page = await b.page()
      expect(page.options.map((o: any) => [o.title, o.buyer_selected])).toEqual([["Checked", true]])
      expect(page.status).toBe("submitted")
      expect(Object.fromEntries(page.questions.map((q: any) => [q.key, q.answer]))).toEqual({ quantity: 12, note: "Soft please" })
      const answers = Object.fromEntries((await b.staff()).questions.map((q: any) => [q.key, q.answer]))
      expect(answers).toEqual({ quantity: 12, note: "Soft please", border: "Red" })

      // Back again: shown, with the old answer, and still one pick.
      await b.edit(b.ids[0], { hidden: false })
      expect((await b.rows()).map((o: any) => o.buyer_selected)).toEqual([false, true, false])
      expect((await b.page()).questions.find((q: any) => q.key === "border").answer).toBe("Red")
    })

    it("title and description change on the same link; a wrong body changes nothing", async () => {
      const b = await open("Plain", "Checked")
      const res = await b.edit(b.ids[0], { title: "  Plain, with a small logo ", description: "Logo included." })
      expect(res.status).toBe(200)
      expect((await b.page()).options[0]).toMatchObject({ title: "Plain, with a small logo", description: "Logo included." })
      await b.edit(b.ids[0], { description: null })
      expect((await b.page()).options[0]).toMatchObject({ title: "Plain, with a small logo", description: null })
      expect((await b.page()).options[1].title).toBe("Checked")

      for (const body of [{}, { title: "  " }, { title: null }, { hidden: "yes" }, { buyer_selected: true }]) {
        expect((await b.edit(b.ids[0], body)).status).toBe(400)
      }
      // Hiding an already hidden style is not an error.
      await b.edit(b.ids[1], { hidden: true })
      expect((await b.edit(b.ids[1], { hidden: true })).status).toBe(200)
    })

    it("refused once quoted or closed, for another brief's style, and for anyone but staff", async () => {
      const b = await open("Plain", "Checked")
      const other = await open("Plain", "Checked")
      expect((await b.edit(other.ids[0], { hidden: true })).status).toBe(404)
      expect((await b.edit(b.ids[0], { hidden: true }, { headers: seed.headers })).status).toBe(401)
      expect((await b.edit(b.ids[0], { hidden: true }, store)).status).toBe(401)
      for (const status of ["quoted", "closed"]) {
        await service().updatePartnerQuoteBriefs({ id: b.id, status })
        for (const body of [{ hidden: true }, { title: "Other" }]) {
          const res = await b.edit(b.ids[0], body)
          expect(res.status).toBe(400)
          expect(res.data.message).toContain(status)
        }
      }
      expect((await b.rows()).map((o: any) => [o.title, o.hidden])).toEqual([["Plain", false], ["Checked", false]])
      expect(titles(await other.page())).toEqual(["Plain", "Checked"])
    })

    it("the admin tool sends exactly these fields and asks for a confirmation", () => {
      const tool = ADMIN_MCP_TOOLS.find((t: any) => t.name === "update_quote_brief_option") as any
      expect(tool).toMatchObject({
        method: "POST",
        path: "/admin/quote-briefs/:id/options/:optionId",
        write: true,
        sensitive: true,
        bodyParams: ["title", "description", "hidden"],
      })
    })
  })
})
