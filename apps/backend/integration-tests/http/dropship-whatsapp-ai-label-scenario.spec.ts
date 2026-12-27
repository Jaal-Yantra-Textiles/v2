/**
 * A drop-ship maker books a courier by TYPING on WhatsApp (#3096 follow-up),
 * end to end through the real signed webhook:
 *
 *   "accept 1043" → accepted (no money moves, so no ask)
 *   "1043 ready 900g ship it" → asked "Book a delhivery courier for order
 *   #1043, 900 g, pickup from …? Yes / No" — NOTHING booked yet
 *   → "Yes" → one label (Delhivery stand-in), AWB in the reply
 *   → "Yes" again → "already booked, AWB …", still one label.
 *
 * Also: another maker typing the same order number → "not on your list",
 * nothing booked; "label for my last order" with two open orders → asked
 * which; a typed "YES <number>" books; an expired ask books nothing; a run
 * message ("help") still goes the run way.
 *
 * Stand-ins: the planner's MODEL (its answer per message is fixed below — the
 * handler, ownership checks, confirm step and booking are all real);
 * Delhivery (`DELHIVERY_STUB=1`); WhatsApp sends are recorded, not sent.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/dropship-whatsapp-ai-label-scenario.spec.ts
 */
const ENV = {
  ENABLE_CARRIER_FULFILLMENT: "1",
  DELHIVERY_API_TOKEN: "test-delhivery-token",
  DELHIVERY_STUB: "1",
  WHATSAPP_APP_SECRET: "ds_test_app_secret",
} as const
const savedEnv: Record<string, string | undefined> = {}
for (const [k, v] of Object.entries(ENV)) {
  savedEnv[k] = process.env[k]
  process.env[k] = v
}
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

// The model boundary the planner uses: `generateObject` answers from `answers`
// (keyed by the message text), and model resolution never reaches a network.
const answers = new Map<string, Record<string, any>>()
jest.mock("ai", () => {
  const actual = jest.requireActual("ai")
  return {
    ...actual,
    generateObject: jest.fn(async (args: any) => {
      // The prompt may arrive as `prompt` or as `messages` (provider-shaped).
      const parts: string[] = []
      if (typeof args?.prompt === "string") parts.push(args.prompt)
      for (const m of args?.messages || []) {
        if (typeof m?.content === "string") parts.push(m.content)
        else for (const c of m?.content || []) if (typeof c?.text === "string") parts.push(c.text)
      }
      const all = parts.join("\n")
      const text = all.slice(all.lastIndexOf("message: ") + "message: ".length)
      const a = answers.get(text.trim())
      if (!a) throw new Error(`no stubbed model answer for: ${text}`)
      return {
        object: { language: "english", run_id: null, quantity: null, rejected_quantity: null, notes: null, ...a },
      }
    }),
  }
})
jest.mock("../../src/workflows/whatsapp/whatsapp-model", () => ({
  resolveWhatsAppModel: jest.fn(async () => ({ model: {}, providerType: "openai", source: "env", modelId: "stub" })),
}))

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { dropshipScenario } from "../helpers/dropship-scenario"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PENDING_CONFIRM_KEY } from "../../src/lib/dropship-whatsapp-ai"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  describe("a drop-ship maker books a courier by typing", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const ds = dropshipScenario({ api, container })

    let seller: QuoteFixture
    let sellerHeaders: { headers: Record<string, string> }
    let storeHeaders: { headers: Record<string, string> }

    beforeAll(async () => {
      seller = await setupQuoteFixture(api(), container)
      sellerHeaders = { headers: seller.headers }
      storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      await ds.makeProducer(seller.partnerId)
    })
    beforeEach(() => {
      answers.clear()
      ds.spyWhatsApp()
    })
    afterEach(() => ds.restoreWhatsApp())

    const liveFulfilments = async (orderId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "order", fields: ["id", "fulfillments.id", "fulfillments.canceled_at"], filters: { id: orderId } })
      return (data[0]?.fulfillments || []).filter((f: any) => !f.canceled_at)
    }
    /** The new-order WhatsApp is sent after the order lands; wait for it so it is not read as a reply. */
    const newOrderAlerts = async (phone: string, count: number) => {
      for (let i = 0; i < 80 && ds.sentTo(phone).length < count; i++) await new Promise((r) => setTimeout(r, 250))
      expect(ds.sentTo(phone)).toHaveLength(count)
    }
    const say = (text: string, answer: Record<string, any>) => {
      answers.set(text, answer)
      return text
    }

    it("typed: accept, then 'ready 900g ship it' asks first; Yes books once; another maker's phone books nothing", async () => {
      const maker = await ds.makeMaker()
      const stranger = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      const n = (await ds.myShipment(maker, orderId)).display_id as number
      expect(typeof n).toBe("number")
      await newOrderAlerts(maker.phone, 1)

      // ── "accept 1043": straight through (no money moves), same as the button ──
      const acc = await ds.inbound(maker.phone, { text: say(`accept ${n}`, { action: "ds_accept", order_ref: String(n) }) })
      expect(acc).toHaveLength(1)
      expect(acc[0].payload.body.text).toMatch(new RegExp(`^Accepted order #${n}\\. You will be paid ₹59,500`))
      expect((await ds.myShipment(maker, orderId)).status).toBe("accepted")

      // ── "ready 900g ship it": ASKED, nothing booked ────────────────────────
      const typed = say(`order ${n} ready, 900 g, ship it`, { action: "ds_book_label", order_ref: String(n), weight_grams: 900 })
      const ask = await ds.inbound(maker.phone, { text: typed })
      expect(ask).toHaveLength(1)
      expect(ask[0].type).toBe("interactive")
      const point = (await ds.myShipment(maker, orderId)).ship_from.name as string
      expect(ask[0].payload.body.text).toBe(`Book a delhivery courier for order #${n}, 900 g, pickup from ${point}?\nTap Yes to confirm, or type YES ${n}.`)
      expect(ask[0].payload.action.buttons.map((b: any) => b.reply)).toEqual([
        { id: `ds_cy_${orderId}`, title: "Yes" },
        { id: `ds_cn_${orderId}`, title: "No" },
      ])
      expect((await ds.myShipment(maker, orderId)).status).toBe("accepted")
      expect(await liveFulfilments(orderId)).toHaveLength(0)

      // ── Another maker types the same order and taps that order's Yes: nothing ──
      const s1 = await ds.inbound(stranger.phone, { text: say(`${n} ready 900g ship it`, { action: "ds_book_label", order_ref: String(n), weight_grams: 900 }) })
      expect(s1.map((m) => m.to)).toEqual([stranger.phone])
      expect(s1[0].payload).toMatch(/not on your list/)
      const s2 = await ds.inbound(stranger.phone, { button: { id: `ds_cy_${orderId}`, title: "Yes" } })
      expect(s2[0].payload).toMatch(/not on your list/)
      expect(await liveFulfilments(orderId)).toHaveLength(0)

      // ── "Yes": one label ───────────────────────────────────────────────────
      const yes = await ds.inbound(maker.phone, { button: { id: `ds_cy_${orderId}`, title: "Yes" } })
      expect(yes).toHaveLength(1)
      const after = await ds.myShipment(maker, orderId)
      expect(after.status).toBe("label_booked")
      const awb = after.shipment?.awb as string
      expect(awb).toBeTruthy()
      expect(yes[0].payload).toContain(`Label booked for order #${n} (900 g, delhivery). AWB: ${awb}.`)
      expect(await liveFulfilments(orderId)).toHaveLength(1)

      // ── "Yes" again: says so, books nothing more ───────────────────────────
      const again = await ds.inbound(maker.phone, { button: { id: `ds_cy_${orderId}`, title: "Yes" } })
      expect(again[0].payload).toBe(`A label is already booked for order #${n}: AWB ${awb}.`)
      expect(await liveFulfilments(orderId)).toHaveLength(1)
    })

    it("two 'Yes' taps at the same moment book ONE waybill (#3104 review)", async () => {
      const maker = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      const n = (await ds.myShipment(maker, orderId)).display_id as number
      await newOrderAlerts(maker.phone, 1)
      await ds.inbound(maker.phone, { button: { id: `ds_acc_${orderId}`, title: "Accept" } })
      const ask = await ds.inbound(maker.phone, { text: say(`${n} ready 900 g`, { action: "ds_book_label", order_ref: String(n), weight_grams: 900 }) })
      expect(ask[0].payload.action.buttons[0].reply.id).toBe(`ds_cy_${orderId}`)

      // Two taps, fired together (two webhook calls, two message ids).
      const before = ds.sentTo(maker.phone).length
      await Promise.all([
        ds.inbound(maker.phone, { button: { id: `ds_cy_${orderId}`, title: "Yes" } }),
        ds.inbound(maker.phone, { button: { id: `ds_cy_${orderId}`, title: "Yes" } }),
      ])
      // Wait for both replies (the second may land after the first's courier call).
      for (let i = 0; i < 80 && ds.sentTo(maker.phone).length < before + 2; i++) await new Promise((r) => setTimeout(r, 250))
      const replies = ds.sentTo(maker.phone).slice(before).map((m) => String(m.payload))
      expect(replies).toHaveLength(2)

      const after = await ds.myShipment(maker, orderId)
      expect(after.status).toBe("label_booked")
      expect(await liveFulfilments(orderId)).toHaveLength(1)
      expect(replies.filter((r) => r.startsWith(`Label booked for order #${n}`))).toHaveLength(1)
      // The other tap is told it is in hand / already booked; never a second label.
      expect(replies.filter((r) => /^(Already working on order|A label is already booked for order)/.test(r))).toHaveLength(1)
    })

    it("'my last order' with two open → asks which; typed YES books; an expired ask books nothing; 'help' still goes the run way", async () => {
      const maker = await ds.makeMaker()
      const a = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      const b = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      const na = (await ds.myShipment(maker, a)).display_id as number
      const nb = (await ds.myShipment(maker, b)).display_id as number
      await newOrderAlerts(maker.phone, 2)

      // ── Ambiguous: two orders could be meant → asked, nothing booked ───────
      const which = await ds.inbound(maker.phone, { text: say("label for my last order 800gm", { action: "ds_book_label", order_ref: "last", weight_grams: 800 }) })
      expect(which).toHaveLength(1)
      expect(which[0].payload.body.text).toMatch(/^Which order do you want to book a courier for\?/)
      expect(which[0].payload.action.buttons.map((x: any) => x.reply.title).sort()).toEqual([`#${na}`, `#${nb}`].sort())
      expect(await liveFulfilments(a)).toHaveLength(0)
      expect(await liveFulfilments(b)).toHaveLength(0)

      // ── Typed "YES <number>" answers the ask (Hinglish request, kilo units) ──
      const ask = await ds.inbound(maker.phone, {
        text: say(`${nb} pack ho gaya 1.2 kg courier bhej do`, { action: "ds_book_label", order_ref: String(nb), weight_grams: 1200, language: "hinglish" }),
      })
      expect(ask[0].payload.body.text).toMatch(new RegExp(`for order #${nb}, 1200 g,`))
      expect(ask[0].payload.body.text).toContain(`type YES ${nb}`)
      // A "YES" naming ANOTHER order is not an answer to this ask: nothing booked.
      // (It falls through to the planner; a harmless reading, so the reply is the run help.)
      answers.set(`YES ${na}`, { action: "help" })
      await ds.inbound(maker.phone, { text: `YES ${na}` })
      expect(await liveFulfilments(b)).toHaveLength(0)
      const typedYes = await ds.inbound(maker.phone, { text: `YES ${nb}` })
      const sb = await ds.myShipment(maker, b)
      expect(sb.status).toBe("label_booked")
      expect(typedYes[0].payload).toContain(`Label booked for order #${nb} (1200 g, delhivery). AWB: ${sb.shipment.awb}.`)
      expect(await liveFulfilments(b)).toHaveLength(1)

      // ── Expired ask: books nothing ─────────────────────────────────────────
      const askA = await ds.inbound(maker.phone, { text: say(`${na} ready 700 g`, { action: "ds_book_label", order_ref: String(na), weight_grams: 700 }) })
      expect(askA[0].payload.body.text).toMatch(new RegExp(`for order #${na}, 700 g,`))
      // arrange: 31 minutes pass — the clock has no route, so the stored ask is aged directly.
      const messaging: any = container().resolve(MESSAGING_MODULE)
      const [convs] = await messaging.listAndCountMessagingConversations({ partner_id: maker.id })
      const conv = convs[0]
      expect(conv.metadata[PENDING_CONFIRM_KEY]).toEqual(expect.objectContaining({ kind: "label", order_id: a, weight_grams: 700 }))
      await messaging.updateMessagingConversations({
        id: conv.id,
        metadata: { ...conv.metadata, [PENDING_CONFIRM_KEY]: { ...conv.metadata[PENDING_CONFIRM_KEY], asked_at: new Date(Date.now() - 31 * 60 * 1000).toISOString() } },
      })
      const late = await ds.inbound(maker.phone, { button: { id: `ds_cy_${a}`, title: "Yes" } })
      expect(late[0].payload).toMatch(/^That confirmation has expired or is for another order\. Nothing was booked\./)
      expect(await liveFulfilments(a)).toHaveLength(0)
      expect((await ds.myShipment(maker, a)).status).toBe("new")

      // ── A run message still goes the run way, untouched by drop-ship ───────
      const help = await ds.inbound(maker.phone, { text: say("help", { action: "help" }) })
      expect(help.length).toBeGreaterThan(0)
      expect(JSON.stringify(help)).not.toMatch(/courier|not on your list|Which order/)
      expect(await liveFulfilments(a)).toHaveLength(0)
    })
  })
})
