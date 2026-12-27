/**
 * ADVERSARIAL round 2 — drop-ship courier booking from WhatsApp (#3104/#3117).
 *
 * Same stand-ins as the builder's spec: the planner's model answers are fixed,
 * Delhivery is stubbed, WhatsApp sends are recorded. Each test asserts what
 * SHOULD happen; a bug is an it.todo naming the file:line with its repro as it.skip.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/adversarial-whatsapp-booking-scenario.spec.ts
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
import { cancelOrderWorkflow } from "@medusajs/medusa/core-flows"

import { dropshipScenario } from "../helpers/dropship-scenario"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import { PENDING_CONFIRM_KEY } from "../../src/lib/dropship-whatsapp-ai"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  describe("adversarial: booking a drop-ship courier from WhatsApp", () => {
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

    it("YES after the seller cancelled the order books nothing", async () => {
      const maker = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      const n = (await ds.myShipment(maker, orderId)).display_id as number
      await newOrderAlerts(maker.phone, 1)
      await ds.inbound(maker.phone, { text: say(`accept ${n}`, { action: "ds_accept", order_ref: String(n) }) })
      const ask = await ds.inbound(maker.phone, { text: say(`${n} ready 900 g`, { action: "ds_book_label", order_ref: String(n), weight_grams: 900 }) })
      expect(ask[0].payload.body.text).toContain(`type YES ${n}`)

      // arrange: the seller cancels the order (no partner route needed for the attack — the core workflow, as admin would).
      await cancelOrderWorkflow(container()).run({ input: { order_id: orderId } as any })

      const typed = await ds.inbound(maker.phone, { text: `YES ${n}` })
      const tapped = await ds.inbound(maker.phone, { button: { id: `ds_cy_${orderId}`, title: "Yes" } })
      // eslint-disable-next-line no-console
      console.log(`[adversarial] YES after cancel → ${JSON.stringify(typed.map((m) => m.payload)).slice(0, 200)} | tap → ${JSON.stringify(tapped.map((m) => m.payload)).slice(0, 200)}`)
      expect(await liveFulfilments(orderId)).toHaveLength(0)
    })

    it("a maker cannot decline an order once its label is booked — by the reason button sent straight, with no prompt", async () => {
      const maker = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      const n = (await ds.myShipment(maker, orderId)).display_id as number
      await newOrderAlerts(maker.phone, 1)
      await ds.inbound(maker.phone, { text: say(`accept ${n}`, { action: "ds_accept", order_ref: String(n) }) })
      await ds.inbound(maker.phone, { text: say(`${n} ready 900 g`, { action: "ds_book_label", order_ref: String(n), weight_grams: 900 }) })
      await ds.inbound(maker.phone, { button: { id: `ds_cy_${orderId}`, title: "Yes" } })
      expect((await ds.myShipment(maker, orderId)).status).toBe("label_booked")

      const dec = await ds.inbound(maker.phone, { button: { id: `ds_dec_${orderId}`, title: "Decline" } })
      const dr = await ds.inbound(maker.phone, { button: { id: `ds_dr_stock_${orderId}`, title: "Out of stock" } })
      // eslint-disable-next-line no-console
      console.log(`[adversarial] decline after label → ${JSON.stringify(dec.map((m) => m.payload)).slice(0, 160)} | reason → ${JSON.stringify(dr.map((m) => m.payload)).slice(0, 160)}`)
      expect((await ds.myShipment(maker, orderId)).status).toBe("label_booked")
      expect(await liveFulfilments(orderId)).toHaveLength(1)
    })

    it("a weight reply 30 minutes and 1 second after the ask books nothing", async () => {
      const maker = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      const n = (await ds.myShipment(maker, orderId)).display_id as number
      await newOrderAlerts(maker.phone, 1)
      await ds.inbound(maker.phone, { text: say(`accept ${n}`, { action: "ds_accept", order_ref: String(n) }) })
      await ds.inbound(maker.phone, { text: say(`${n} ready 900 g`, { action: "ds_book_label", order_ref: String(n), weight_grams: 900 }) })
      // arrange: the ask is aged to 30 min 1 s — the clock has no route.
      const messaging: any = container().resolve(MESSAGING_MODULE)
      const [convs] = await messaging.listAndCountMessagingConversations({ partner_id: maker.id })
      const conv = convs[0]
      await messaging.updateMessagingConversations({
        id: conv.id,
        metadata: { ...conv.metadata, [PENDING_CONFIRM_KEY]: { ...conv.metadata[PENDING_CONFIRM_KEY], asked_at: new Date(Date.now() - (30 * 60 + 1) * 1000).toISOString() } },
      })
      answers.set(`YES ${n}`, { action: "help" })
      await ds.inbound(maker.phone, { text: `YES ${n}` })
      expect(await liveFulfilments(orderId)).toHaveLength(0)
      expect((await ds.myShipment(maker, orderId)).status).toBe("accepted")
    })
  })
})
