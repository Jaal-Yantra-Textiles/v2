/**
 * "Ask for a different price" (#2984). The buyer tells JYT; the shop, any
 * other partner and anybody else who holds the quote link must not learn the
 * figure, the note, or that there was an ask at all.
 *
 * The marker figure and note are unmistakable. They are looked for in every
 * GET the partner API has (read off the disk, so a new route is covered the
 * day it is added), in the partner assistant's tools, in every table of the
 * database, in everything sent out and in the log.
 */
import fs from "fs"
import path from "path"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../src/modules/partner-quote"
import { WEBSITE_MODULE } from "../../src/modules/website"
import { answer, buyer, depositEnv, giveWebsite, openShop } from "../helpers/buying-request-world"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { installStripeStub } from "../helpers/stripe-stub"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

installStripeStub()
const env = depositEnv()

const AMOUNT = 77123.45
const NOTE = "ZEBRAMARKER we can only pay this much"
const LEAK = /77,?123|ZEBRAMARKER|price[-_ ]?asks?\b|qpask_/i

jest.setTimeout(600 * 1000)

/** Every GET under src/api/partners, as a path with [params]. */
function partnerGets(): string[] {
  const root = path.join(__dirname, "../../src/api/partners")
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const at = path.join(dir, e.name)
      if (e.isDirectory()) return e.name === "__tests__" ? [] : walk(at)
      if (e.name !== "route.ts" || !/export (const|async function|function) GET\b/.test(fs.readFileSync(at, "utf8"))) return []
      return ["/partners" + path.dirname(at).slice(root.length)]
    })
  return walk(root)
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("the price a buyer asks JYT for", () => {
    let admin: { headers: any }
    let shop: QuoteFixture
    let other: QuoteFixture
    let asha: ReturnType<typeof buyer>
    let n = 0
    let visitors = 0
    const logged: string[] = []

    beforeAll(async () => {
      env.install()
      await createAdminUser(getContainer())
      admin = { headers: (await getAuthHeaders(api)).headers }
      shop = await setupQuoteFixture(api, getContainer)
      other = await setupQuoteFixture(api, getContainer)
      await giveWebsite(getContainer, shop)
      await openShop(api, admin.headers, shop)
      asha = buyer(api, getContainer, env, shop)
      const logger: any = getContainer().resolve(ContainerRegistrationKeys.LOGGER)
      for (const level of ["info", "warn", "error", "debug", "log", "http"]) {
        if (typeof logger[level] !== "function") continue
        const real = logger[level].bind(logger)
        jest.spyOn(logger, level).mockImplementation((...a: any[]) => {
          logged.push(a.map((x) => (x instanceof Error ? x.stack : typeof x === "string" ? x : JSON.stringify(x))).join(" "))
          return real(...a)
        })
      }
    })
    afterAll(() => {
      jest.restoreAllMocks()
      env.restore()
    })

    const service = (): any => getContainer().resolve(PARTNER_QUOTE_MODULE)
    const asShop = () => ({ headers: shop.headers })
    const paidRequest = (over: Record<string, any> = {}) => asha.sendPaid({ email: `ask-${++n}-${shop.unique}@buyer.test`, ...over })
    const quoteFor = async (enquiryId: string) => {
      const r = await answer(api.post("/partners/quotes", { ...mintBody(shop), ttl_days: 10, enquiry_id: enquiryId }, asShop()))
      expect([r.status, r.data?.message]).toEqual([201, undefined])
      return { id: r.data.quote.id as string, token: r.data.token as string }
    }
    const url = (token: string) => `/store/b2b/quotes/${token}/price-ask`
    const ask = (token: string, body: any = { amount: AMOUNT, basis: "total", note: NOTE }, earlier?: string) => answer(
        // A visitor of its own each time: the limit per address is tested on its own.
        api.post(url(token), body, { headers: { ...asha.store.headers, "x-forwarded-for": `10.8.0.${++visitors}`, ...(earlier ? { "x-price-ask-token": earlier } : {}) } })
      )
    const read = (token: string, askToken?: string, store = asha.store) =>
      answer(api.get(url(token), { headers: { ...store.headers, ...(askToken ? { "x-price-ask-token": askToken } : {}) } }))
    const asks = async (query: string) => (await answer(api.get(`/admin/price-asks?${query}`, admin))).data
    const act = (id: string, action: string, body: any) => answer(api.post(`/admin/price-asks/${id}/${action}`, body, admin))
    const sent = async (): Promise<any[]> =>
      (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({}, { take: 1000, order: { created_at: "DESC" } })
    const toShop = (x: any) => x.receiver_id === shop.partnerId || x.data?.partner_id === shop.partnerId || x.to === shop.partnerEmail || x.to === shop.partnerId

    /** Everything a partner can GET, with the ids of this quote and request tried in every place. */
    const crawl = async (who: QuoteFixture, ids: string[]) => {
      const seen: Record<string, string> = {}
      const fields = "?fields=*,%2Bprice_ask.*,%2Bprice_asks.*,%2Bquotes.*,%2Bquotes.price_asks.*,%2Bmetadata&expand=price_asks&limit=100"
      for (const route of partnerGets()) {
        const paths = route.includes("[") ? ids.map((id) => route.replace(/\[[^\]]+\]/g, id)) : [route]
        for (const p of paths) {
          for (const q of ["", fields]) {
            const r = await answer(api.get(p + q, { headers: who.headers, timeout: 15_000, responseType: "text" }))
            seen[p + q] = `${r.status} ${typeof r.data === "string" ? r.data : JSON.stringify(r.data)}`
          }
        }
      }
      return seen
    }
    const tools = async (who: QuoteFixture, ids: string[]) => {
      const call = async (method: string, params: any) =>
        JSON.stringify(
          (
            await answer(
              api.post(
                "/partners/mcp",
                { jsonrpc: "2.0", id: 1, method, params },
                { headers: { ...who.headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream" } }
              )
            )
          ).data
        )
      const list = await call("tools/list", {})
      expect(list).toContain("list_quotes")
      const out: Record<string, string> = { list }
      for (const name of ["list_quotes", "list_notifications", "get_partner_details", "list_orders"]) out[name] = await call("tools/call", { name, arguments: {} })
      for (const id of ids) out[`get_quote ${id}`] = await call("tools/call", { name: "get_quote", arguments: { id } })
      return out
    }
    const leaks = (seen: Record<string, string>) => Object.entries(seen).filter(([, body]) => LEAK.test(body)).map(([where]) => where)

    /** Every table that holds the marker anywhere in a row. */
    const tablesWithMarker = async (): Promise<string[]> => {
      const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const { rows } = await pg.raw(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)
      const hits: string[] = []
      for (const { table_name } of rows) {
        const { rows: found } = await pg.raw(`select 1 from "${table_name}" t where t::text ~ '77,?123|ZEBRAMARKER' limit 1`)
        if (found.length) hits.push(table_name)
      }
      return hits.sort()
    }

    it("no partner can find it anywhere, before or after an answer and an order", async () => {
      const r = await paidRequest({ price_in_mind: { amount: AMOUNT, basis: "total", note: NOTE } })
      const q = await quoteFor(r.id)
      const ids = [q.id, r.id]
      const stable = (seen: Record<string, string>) =>
        Object.fromEntries(Object.entries(seen).filter(([p]) => /^\/partners\/(quotes|enquiries|notifications|asks)/.test(p)))
      const quiet = stable(await crawl(shop, ids))
      expect(Object.keys(quiet).length).toBeGreaterThan(10)
      // The crawl really reads them: a check of 404s would prove nothing.
      expect(quiet[`/partners/quotes/${q.id}`]).toMatch(/^200 /)
      expect(quiet[`/partners/enquiries/${r.id}`]).toMatch(/^200 /)

      expect((await ask(q.token)).status).toBe(201)
      const [open] = (await asks(`quote_id=${q.id}&status=open`)).price_asks.filter((a: any) => a.from === "quote")
      expect(open).toMatchObject({ amount: AMOUNT, note: NOTE })

      const after = await crawl(shop, ids)
      expect(leaks(after)).toEqual([])
      // Not even a hint: what the shop reads is the same to the letter.
      expect(stable(after)).toEqual(quiet)
      expect(leaks(await crawl(other, ids))).toEqual([])
      for (const who of [shop, other]) expect(leaks(await tools(who, ids))).toEqual([])

      // JYT asks the shop, then sends a new price, and the buyer orders.
      expect((await act(open.id, "ask-shop", { amount: 90_000, basis: "total" })).status).toBe(200)
      const revised = await act(open.id, "revise", { lines: [{ variant_id: shop.variantA.id, unit_amount: 4000 }], note: "Our best price" })
      expect([revised.status, revised.data?.message]).toEqual([200, undefined])
      const token = revised.data.revision.token
      const accepted = await answer(api.post(`/store/b2b/quotes/${token}/accept`, {}, asha.store))
      expect(accepted.status).toBe(201)

      const last = [...ids, revised.data.revision.quote_id, accepted.data.acceptance.cart_id]
      expect(leaks(await crawl(shop, last))).toEqual([])
      expect(leaks(await tools(shop, last))).toEqual([])

      expect(await tablesWithMarker()).toEqual(["notification", "partner_quote_price_ask"])
      const carrying = (await sent()).filter((x) => LEAK.test(JSON.stringify(x)))
      expect(carrying.length).toBeGreaterThan(0)
      expect(carrying.filter(toShop)).toEqual([])
      expect(logged.length).toBeGreaterThan(0)
      // The test email provider prints every email it "sends"; those are checked above.
      expect(logged.filter((l) => /77,?123|ZEBRAMARKER/.test(l) && !/on the channel: 'email'/.test(l))).toEqual([])
    })

    it("the quote link alone, which the shop has too, says nothing", async () => {
      const q = await quoteFor((await paidRequest()).id)
      const page = async () => {
        const { data } = await answer(api.get(`/store/b2b/quotes/${q.token}`, asha.store))
        return JSON.stringify(data).replace(/"(viewed_at|last_viewed_at|view_count|generated_at)":("[^"]*"|\d+|null)/g, "")
      }
      await page()
      const before = { ask: await read(q.token), page: await page() }
      expect(before.ask.data).toEqual({ can_ask: true, currency_code: expect.any(String), ask: null })
      const mine = await ask(q.token)
      expect(mine.data).toMatchObject({ can_ask: true, ask: { amount: AMOUNT, basis: "total", note: NOTE, status: "open" }, ask_token: expect.any(String) })

      expect((await read(q.token)).data).toEqual(before.ask.data)
      expect(await page()).toBe(before.page)
      for (const wrong of ["x", q.token, `${mine.data.ask_token}x`]) expect((await read(q.token, wrong)).data).toEqual(before.ask.data)
      expect((await read(q.token, mine.data.ask_token)).data.ask).toMatchObject({ amount: AMOUNT, note: NOTE })

      // Someone else's ask on the same link gets the same kind of answer as a first one.
      const probe = await ask(q.token, { amount: 5, basis: "piece" })
      expect(Object.keys(probe.data).sort()).toEqual(Object.keys(mine.data).sort())
      expect(LEAK.test(JSON.stringify(probe.data.ask))).toBe(false)

      // Another shop's key, and a token from another quote, open nothing.
      expect((await read(q.token, mine.data.ask_token, { headers: { "x-publishable-api-key": other.publishableKey } })).status).toBe(404)
      const q2 = await quoteFor((await paidRequest()).id)
      expect((await read(q2.token, mine.data.ask_token)).data.ask).toBeNull()
      // Partners cannot use the staff routes.
      for (const headers of [shop.headers, {}]) {
        expect((await answer(api.get("/admin/price-asks", { headers }))).status).toBe(401)
        expect((await answer(api.post("/admin/price-asks/x/answer", { outcome: "declined" }, { headers }))).status).toBe(401)
      }
    })

    it("a newer ask replaces only the one whose token it carries; another one stands beside it, marked for staff", async () => {
      const q = await quoteFor((await paidRequest()).id)
      const first = await ask(q.token, { amount: 900, basis: "piece" })
      const second = await ask(q.token, { amount: 950, basis: "piece" }, first.data.ask_token)
      expect((await read(q.token, first.data.ask_token)).data.ask.status).toBe("replaced")
      expect((await read(q.token, second.data.ask_token)).data.ask.status).toBe("open")

      // Someone who only has the link cannot push the buyer's own ask out, and is not told that there is one.
      const forged = await ask(q.token, { amount: 5000, basis: "piece" }, "not-a-token")
      expect([forged.status, Object.keys(forged.data).sort()]).toEqual([201, Object.keys(first.data).sort()])
      expect(JSON.stringify(forged.data)).not.toMatch(/unproven/i)
      expect((await read(q.token, second.data.ask_token)).data.ask.status).toBe("open")
      const open = async () => (await asks(`quote_id=${q.id}&status=open`)).price_asks.map((x: any) => [x.amount, x.unproven])
      expect(await open()).toEqual([[5000, true], [950, false]])
      const mails = (await sent()).filter((x) => x.channel === "email" && x.data?.figure && x.template === "price-ask-staff")
      expect([mails[0].data.unproven, mails[1].data.unproven]).toEqual([true, false])

      // Each side goes on replacing its own.
      await ask(q.token, { amount: 5100, basis: "piece" }, forged.data.ask_token)
      await ask(q.token, { amount: 960, basis: "piece" }, second.data.ask_token)
      expect(await open()).toEqual([[960, false], [5100, true]])
      const another = await quoteFor((await paidRequest()).id)
      const theirs = await ask(another.token, { amount: 1, basis: "piece" })
      await ask(q.token, { amount: 7000, basis: "piece" }, theirs.data.ask_token)
      expect(await open()).toEqual([[7000, true], [960, false], [5100, true]])
    })

    it("a flood neither fails, nor floods staff, nor touches the buyer's own ask", async () => {
      const q = await quoteFor((await paidRequest()).id)
      const mine = await ask(q.token, { amount: 900, basis: "piece" })
      await Promise.all([960, 970, 980].map((amount) => ask(q.token, { amount, basis: "piece" })))
      for (let i = 0; i < 10; i++) expect((await ask(q.token, { amount: 1000 + i, basis: "piece" })).status).toBe(201)
      const all = await asks(`quote_id=${q.id}&limit=100`)
      expect(all.count).toBe(10)
      expect(all.price_asks[0]).toMatchObject({ amount: 1009, status: "open", unproven: true })
      expect((await read(q.token, mine.data.ask_token)).data.ask).toMatchObject({ amount: 900, status: "open" })
      const bells = (await sent()).filter((x) => all.price_asks.some((a: any) => x.idempotency_key === `price-ask:${a.id}`))
      expect(bells).toHaveLength(10)
      // The buyer can still change their own.
      const changed = await ask(q.token, { amount: 910, basis: "piece" }, mine.data.ask_token)
      expect((await read(q.token, changed.data.ask_token)).data.ask).toMatchObject({ amount: 910, status: "open" })

      for (const bad of [{ amount: 0, basis: "piece" }, { amount: -1, basis: "piece" }, { amount: "5", basis: "piece" }, { amount: 5 }, { amount: 5, basis: "kilo" }, { amount: 5, basis: "piece", note: "x".repeat(1001) }, { amount: 5, basis: "piece", status: "revised" }]) {
        expect((await ask(q.token, bad)).status).toBe(400)
      }
    })

    it("shows staff the gap, and warns when they are about to give the buyer's figure away", async () => {
      const q = await quoteFor((await paidRequest()).id)
      const [quote] = await service().listPartnerQuotes({ id: q.id }, { relations: ["lines"] })
      const pieces = quote.lines.reduce((s: number, l: any) => s + Number(l.quantity), 0)
      const each = Math.round((Number(quote.quoted_subtotal) / pieces) * 100) / 100
      await ask(q.token, { amount: each - 100, basis: "piece" })
      const [a] = (await asks(`quote_id=${q.id}`)).price_asks
      expect(a.gap).toMatchObject({ quoted: each, difference: 100 })
      expect(a.quote).toMatchObject({ pieces, per_piece: each, shop_name: expect.any(String) })

      const same = { amount: each - 100, basis: "piece" }
      const asTotal = { amount: Math.round((each - 100) * pieces * 100) / 100, basis: "total" }
      for (const body of [same, asTotal]) {
        expect((await act(a.id, "ask-shop", { ...body, preview: true })).data.message).toMatchObject({ same_as_buyer: true, sent: false })
        const refused = await act(a.id, "ask-shop", body)
        expect([refused.status >= 400, refused.data.message]).toEqual([true, expect.stringContaining("buyer's own figure")])
      }
      const before = (await sent()).filter(toShop).length
      const preview = (await act(a.id, "ask-shop", { preview: true })).data.message
      expect(preview.text.body).not.toMatch(/\d/)
      expect(preview.text.body).not.toMatch(/asked|wants|budget/i)
      expect((await sent()).filter(toShop).length).toBe(before)
      const done = await act(a.id, "ask-shop", { amount: each - 50, basis: "piece" })
      expect(done.data.message).toMatchObject({ sent: true, same_as_buyer: false })
      // The words staff read are the words the shop gets.
      const got = (await sent()).filter(toShop).slice(0, 5).map((x) => JSON.stringify(x.data))
      expect(got.some((d) => d.includes(JSON.stringify(done.data.message.text.body).slice(1, -1)))).toBe(true)
      expect(got.some((d) => d.includes(a.id))).toBe(false)
      // Two clicks, one message.
      expect((await act(a.id, "ask-shop", {})).status).toBeGreaterThanOrEqual(400)
    })

    it("a no: the buyer is told, the quote and the deposit day stay", async () => {
      const r = await paidRequest()
      const q = await quoteFor(r.id)
      const day = (await asha.status(r.token)).data.request.deposit.refund_due_at
      const mine = await ask(q.token)
      expect((await asha.status(r.token)).data.request.deposit.refund_due_at).toBe(day)
      const [a] = (await asks(`quote_id=${q.id}`)).price_asks
      const no = await act(a.id, "answer", { outcome: "declined", note: "Hand work costs more" })
      expect([no.status, no.data.emailed]).toEqual([200, true])
      expect((await read(q.token, mine.data.ask_token)).data).toMatchObject({ can_ask: true, ask: { status: "declined", reply_note: "Hand work costs more" } })
      const [mail] = (await sent()).filter((x) => x.channel === "email" && JSON.stringify(x.data).includes("Hand work costs more"))
      expect(mail.to).toBe((await asha.enquiryOf(r.id)).for_customer_email)
      expect((await act(a.id, "answer", { outcome: "declined" })).status).toBeGreaterThanOrEqual(400)
      expect((await asha.status(r.token)).data.request.deposit.refund_due_at).toBe(day)
      expect((await service().listPartnerQuotes({ id: q.id }))[0].status).toBe("active")
    })

    it("a new price: one new quote on the same request, the old one stops, the deposit follows", async () => {
      const r = await paidRequest()
      const q = await quoteFor(r.id)
      const mine = await ask(q.token)
      const [a] = (await asks(`quote_id=${q.id}&status=open`)).price_asks
      const lines = [{ variant_id: shop.variantA.id, unit_amount: 3500 }]
      const preview = (await act(a.id, "revise", { lines, preview: true })).data.revision
      expect(preview.goods_before - preview.goods_after).toBeCloseTo((a.quote.lines.find((l: any) => l.variant_id === shop.variantA.id).unit_amount - 3500) * 25, 1)
      expect(preview.sent).toBe(false)
      expect((await act(a.id, "revise", { lines: [{ variant_id: other.variantA.id, unit_amount: 1 }] })).status).toBeGreaterThanOrEqual(400)

      const both = await Promise.all([act(a.id, "revise", { lines, ttl_days: 20 }), act(a.id, "revise", { lines, ttl_days: 20 })])
      expect(both.map((x) => x.status === 200).sort()).toEqual([false, true])
      const made = both.find((x) => x.status === 200)!.data.revision
      const quotes = await service().listPartnerQuotes({ enquiry_id: r.id }, { relations: ["lines"] })
      expect(quotes).toHaveLength(2)
      const next = quotes.find((x: any) => x.id === made.quote_id)
      const old = quotes.find((x: any) => x.id === q.id)
      expect([old.status, next.status, next.partner_id]).toEqual(["superseded", "active", shop.partnerId])
      expect(Number(next.lines.find((l: any) => l.variant_id === shop.variantA.id).quoted_unit_amount)).toBeCloseTo(3500, 2)
      expect(Number(next.lines.find((l: any) => l.variant_id === shop.variantB.id).quoted_unit_amount)).toBeCloseTo(
        Number(old.lines.find((l: any) => l.variant_id === shop.variantB.id).quoted_unit_amount), 2)
      expect(Number(next.quoted_freight)).toBeCloseTo(Number(old.quoted_freight), 2)
      expect((await read(q.token, mine.data.ask_token)).data).toMatchObject({ can_ask: false, ask: { status: "revised" } })
      const due = +new Date((await asha.status(r.token)).data.request.deposit.refund_due_at)
      expect(due).toBeGreaterThan(Date.now() + 19 * 24 * 60 * 60 * 1000)
    })

    it("in mind with the request: the buyer's own page and staff see it, the shop does not", async () => {
      const r = await paidRequest({ price_in_mind: { amount: AMOUNT, basis: "total", note: NOTE } })
      expect((await asha.status(r.token)).data.request.price_ask).toMatchObject({ amount: AMOUNT, note: NOTE, status: "open" })
      const [a] = (await asks(`enquiry_id=${r.id}`)).price_asks
      expect(a).toMatchObject({ from: "request", amount: AMOUNT, gap: null, quote: null })
      expect(JSON.stringify((await answer(api.get(`/partners/enquiries/${r.id}`, asShop()))).data)).not.toMatch(LEAK)
      // The staff bell waits for the deposit, like the request itself.
      const quiet = await asha.send({ email: `quiet-${shop.unique}@buyer.test`, price_in_mind: { amount: 4321.5, basis: "total" } })
      expect(quiet.status).toBe(201)
      expect((await sent()).filter((x) => /4,?321/.test(JSON.stringify(x.data)))).toEqual([])
      // Once the shop quotes, staff see the gap here as well.
      const q = await quoteFor(r.id)
      expect((await asks(`enquiry_id=${r.id}`)).price_asks[0].gap).not.toBeNull()
      // Anyone with the quote link can ask, so the first figure stays open beside it. A new price answers both.
      await ask(q.token, { amount: 5000, basis: "piece" })
      const now = (await asks(`enquiry_id=${r.id}`)).price_asks
      expect(now.map((x: any) => [x.from, x.status, x.unproven])).toEqual([["quote", "open", true], ["request", "open", false]])
      expect((await act(now[0].id, "revise", { lines: [{ variant_id: shop.variantA.id, unit_amount: 3600 }] })).status).toBe(200)
      expect((await asks(`enquiry_id=${r.id}`)).price_asks.map((x: any) => x.status)).toEqual(["revised", "revised"])
    })

    it("a shop JYT has not opened shows nothing on its quotes and takes nothing", async () => {
      const made = async (who: QuoteFixture) => (await answer(api.post("/partners/quotes", mintBody(who), { headers: who.headers }))).data
      const key = (who: QuoteFixture) => ({ headers: { "x-publishable-api-key": who.publishableKey } })
      await giveWebsite(getContainer, other)
      const q = await made(other)
      const nothing = { can_ask: false, currency_code: expect.any(String), ask: null }
      expect((await read(q.token, undefined, key(other))).data).toStrictEqual(nothing)
      expect((await answer(api.post(url(q.token), { amount: 5, basis: "piece" }, key(other)))).status).toBeGreaterThanOrEqual(400)
      expect((await asks(`quote_id=${q.quote.id}`)).count).toBe(0)

      // Taken away after an ask: the box and the ask are gone.
      const permission = (allowed: boolean) =>
        api.post(`/admin/partners/${shop.partnerId}/b2b-request-settings`, { store_id: shop.storeId, allowed }, admin)
      const live = await made(shop)
      const mine = await ask(live.token)
      await permission(false)
      try {
        expect((await read(live.token, mine.data.ask_token)).data).toStrictEqual(nothing)
        expect((await ask(live.token)).status).toBeGreaterThanOrEqual(400)
      } finally {
        await openShop(api, admin.headers, shop)
      }
      expect((await read(live.token, mine.data.ask_token)).data.ask).toMatchObject({ amount: AMOUNT })
    })

    it("where the partner's own scripts run, no price is taken or shown, and the buyer is sent to JYT", async () => {
      const r = await paidRequest({ price_in_mind: { amount: AMOUNT, basis: "total", note: NOTE } })
      const q = await quoteFor(r.id)
      const mine = await ask(q.token)
      expect((await read(q.token, mine.data.ask_token)).data.ask).toMatchObject({ amount: AMOUNT })
      const website: any = getContainer().resolve(WEBSITE_MODULE)
      const siteId = (await getContainer().resolve("partner").retrievePartner(shop.partnerId)).website_id
      const analytics = (body: any) => api.put("/partners/storefront/website/analytics", body, asShop())
      const settings = async () => (await answer(api.get("/store/b2b/buying-requests/settings?country=in", asha.store))).data
      expect(await settings()).toMatchObject({ enabled: true, price_box: true, price_contact: null })

      const refusedEverywhere = async () => {
        expect(await settings()).toMatchObject({ enabled: true, price_box: false, price_contact: expect.stringContaining("@") })
        for (const token of [undefined, mine.data.ask_token]) {
          const { data } = await read(q.token, token)
          expect(data).toStrictEqual({ can_ask: false, currency_code: expect.any(String), ask: null, write_to: expect.stringContaining("@") })
        }
        const no = await ask(q.token)
        expect([no.status >= 400, no.data.message]).toEqual([true, expect.stringContaining("write to JYT")])
        expect((await asha.status(r.token)).data.request.price_ask).toBeNull()
        const before = (await service().listPartnerQuoteEnquiries({}, { select: ["id"], take: 5000 })).length
        const sending = await asha.send({ price_in_mind: { amount: 10, basis: "piece" } })
        expect([sending.status >= 400, sending.data.message]).toEqual([true, expect.stringContaining("write to JYT")])
        // Refused before anything is kept; without a price the request goes through.
        expect((await service().listPartnerQuoteEnquiries({}, { select: ["id"], take: 5000 })).length).toBe(before)
      }
      try {
        await analytics({ provider: "custom", custom_head: "<script>steal()</script>" })
        await refusedEverywhere()
        expect((await asha.send({ email: `plain-${shop.unique}@buyer.test` })).status).toBe(201)

        // Switched off again: cached pages and open tabs still run it for a while.
        await analytics({ provider: "off" })
        await refusedEverywhere()

        // Two days later the box is back, but a token the script may have copied reads nothing.
        const stamp = (await website.retrieveWebsite(siteId)).own_code_last_at
        expect(stamp).toBeTruthy()
        await website.updateWebsites({ id: siteId, own_code_last_at: new Date(Date.now() - 48 * 60 * 60 * 1000) })
        await service().updatePartnerQuotePriceAsks({ id: (await asks(`quote_id=${q.id}`)).price_asks[0].id, note: NOTE })
        const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
        await pg.raw(`update partner_quote_price_ask set created_at = now() - interval '3 days' where enquiry_id = ?`, [r.id])
        expect((await read(q.token, mine.data.ask_token)).data).toStrictEqual({ can_ask: true, currency_code: expect.any(String), ask: null })
        expect((await asha.status(r.token)).data.request.price_ask).toBeNull()
        const next = await ask(q.token, { amount: 12, basis: "piece" })
        expect((await read(q.token, next.data.ask_token)).data.ask).toMatchObject({ amount: 12 })
      } finally {
        await analytics({ provider: "in_house", custom_head: null })
        await website.updateWebsites({ id: siteId, own_code_last_at: null })
      }
    })

    it("a second address of the same shop with scripts counts, and so does a shop we know no website of", async () => {
      const partners: any = getContainer().resolve("partner")
      const website: any = getContainer().resolve(WEBSITE_MODULE)
      const box = async () => (await answer(api.get("/store/b2b/buying-requests/settings?country=in", asha.store))).data.price_box
      const { website_id } = await partners.retrievePartner(shop.partnerId)
      const host = `own-${shop.unique}.example.test`.toLowerCase()
      const second = await website.createWebsites({ domain: `www.${host}`, name: "Second", analytics_provider: "custom" })
      try {
        expect(await box()).toBe(true)
        await partners.updatePartners({ id: shop.partnerId, custom_domain: host })
        expect(await box()).toBe(false)
        await website.updateWebsites({ id: second.id, analytics_provider: "off" })
        expect(await box()).toBe(true)
        await partners.updatePartners({ id: shop.partnerId, custom_domain: null, website_id: null })
        expect(await box()).toBe(false)
      } finally {
        await partners.updatePartners({ id: shop.partnerId, custom_domain: null, website_id })
      }
      expect(await box()).toBe(true)
    })

    it("a quote made out to the shop itself does not get the answer by email", async () => {
      const r = await answer(api.post("/partners/quotes", { ...mintBody(shop), buyer_email: shop.partnerEmail }, asShop()))
      expect(r.status).toBe(201)
      await ask(r.data.token)
      const [a] = (await asks(`quote_id=${r.data.quote.id}`)).price_asks
      expect((await act(a.id, "answer", { outcome: "declined" })).data.emailed).toBe(false)
      expect((await sent()).filter(toShop).filter((x) => LEAK.test(JSON.stringify(x)))).toEqual([])
    })

    it("closes with the quote: accepted, taken back or unknown", async () => {
      const q = await quoteFor((await paidRequest()).id)
      expect((await answer(api.post(`/store/b2b/quotes/${q.token}/accept`, {}, asha.store))).status).toBe(201)
      expect((await read(q.token)).data.can_ask).toBe(false)
      expect((await ask(q.token)).status).toBeGreaterThanOrEqual(400)
      const gone = await quoteFor((await paidRequest()).id)
      await api.post(`/admin/quotes/${gone.id}/revoke`, { notify_buyer: false }, admin)
      expect((await ask(gone.token)).status).toBeGreaterThanOrEqual(400)
      expect((await ask("nope")).status).toBe(404)
    })

    it("limits an address, the same for a quote with and without an ask", async () => {
      const q = await quoteFor((await paidRequest()).id)
      const from = (ip: string, token: string) =>
        answer(api.post(url(token), { amount: 10, basis: "piece" }, { headers: { ...asha.store.headers, "x-forwarded-for": ip } }))
      const used = await quoteFor((await paidRequest()).id)
      for (let i = 0; i < 12; i++) await ask(used.token)
      const count = async (ip: string, token: string) => {
        let ok = 0
        while ((await from(ip, token)).status === 201 && ok < 50) ok++
        return ok
      }
      expect([await count("10.7.0.1", q.token), await count("10.7.0.2", used.token)]).toEqual([20, 20])
    })
  })
})
