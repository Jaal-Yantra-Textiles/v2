/**
 * A drop-ship maker works an order from their PHONE (#3096 follow-up), end to
 * end through the real routes:
 *
 *   store checkout → order placed → maker told on every channel (bell + push,
 *   WhatsApp with Accept / Decline / Open buttons, email) → "Accept" tapped on
 *   WhatsApp (via the signed webhook) → "Book label" tapped, weight replied →
 *   courier label booked (Delhivery stand-in) → admin marks it shipped → the
 *   maker's pay is owed once, at the figure fixed when they accepted.
 *
 * Who may act: a tap from ANOTHER partner's phone carrying this order's button
 * id changes nothing; a double tap is one action; a second "Book label" after
 * a label is booked books nothing.
 *
 * Stand-ins: Delhivery (`DELHIVERY_STUB=1`); WhatsApp sends are recorded, not
 * sent; the buyer's payment is marked paid out of band (as a PayU link would).
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/dropship-maker-actions-scenario.spec.ts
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

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { attempt, dropshipScenario, eventually } from "../helpers/dropship-scenario"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { DROPSHIP_MAKER_NEW_TEMPLATE_KEY } from "../../src/lib/dropship-maker-email"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  describe("a drop-ship maker works an order from WhatsApp", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const ds = dropshipScenario({ api, container })

    let seller: QuoteFixture
    let sellerHeaders: { headers: Record<string, string> }
    let storeHeaders: { headers: Record<string, string> }
    let adminHeaders: { headers: Record<string, string> }

    beforeAll(async () => {
      seller = await setupQuoteFixture(api(), container)
      sellerHeaders = { headers: seller.headers }
      storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      await ds.makeProducer(seller.partnerId)
      await createAdminUser(container())
      adminHeaders = await getAuthHeaders(api())
    })
    beforeEach(() => ds.spyWhatsApp())
    afterEach(() => ds.restoreWhatsApp())

    const payable = async (makerId: string) =>
      (await api().get(`/admin/payment-submissions/payable-dropship?partner_id=${makerId}&include_paid=true`, adminHeaders)).data

    it("new order on every channel; Accept and Book label from WhatsApp, once each; another phone changes nothing; the pay is owed once", async () => {
      const maker = await ds.makeMaker()
      const stranger = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)

      // ── New order: told once on each channel ──────────────────────────────
      const bell = await eventually(async () => {
        const h = await ds.heard(maker.id, orderId)
        return h.length >= 2 ? h : null
      })
      expect(bell).toEqual([
        ["feed", "dropship.order_placed"],
        ["push", "dropship.order_placed"],
      ])
      // WhatsApp: one interactive message, inside the window, with three buttons.
      const toMaker = ds.sentTo(maker.phone)
      expect(toMaker.map((m) => m.type)).toEqual(["interactive"])
      const buttons = toMaker[0].payload.action.buttons.map((b: any) => b.reply)
      expect(buttons).toEqual([
        { id: `ds_acc_${orderId}`, title: "Accept" },
        { id: `ds_dec_${orderId}`, title: "Decline" },
        { id: `ds_open_${orderId}`, title: "Open order" },
      ])
      expect(toMaker[0].payload.body.text).toMatch(/new order to ship for/)
      // …and the same message sits in the maker's thread, once.
      const thread = (await ds.threadOut(maker.id)).filter(([, ct, cid]) => ct === "dropship_order" && cid === `${orderId}:${maker.id}`)
      expect(thread.map(([t]) => t)).toEqual(["interactive"])
      // Email: one, to the maker's admin, with portal links (no action link).
      const mails = await eventually(async () => {
        const m = await ds.emailsTo(maker.email, DROPSHIP_MAKER_NEW_TEMPLATE_KEY)
        return m.length ? m : null
      })
      expect(mails).toHaveLength(1)
      expect(mails![0].data._template_subject).toMatch(/^New order #\d+ to ship for /)
      expect(mails![0].data._template_html_content).toContain(`/orders/ship-for-sellers/${orderId}`)
      // The stranger heard nothing about it.
      expect(await ds.heard(stranger.id, orderId)).toEqual([])
      expect(ds.sentTo(stranger.phone)).toEqual([])

      // ── Accept from ANOTHER partner's phone: refused, nothing written ──────
      const fromStranger = await ds.inbound(stranger.phone, { button: { id: `ds_acc_${orderId}`, title: "Accept" } })
      expect(fromStranger.map((m) => m.to)).toEqual([stranger.phone])
      expect(fromStranger[0].payload).toMatch(/not on your list/)
      expect((await ds.myShipment(maker, orderId))?.status).toBe("new")

      // ── Accept from the maker's phone ───────────────────────────────────────
      const accepted = await ds.inbound(maker.phone, { button: { id: `ds_acc_${orderId}`, title: "Accept" } })
      expect(accepted).toHaveLength(1)
      expect(accepted[0].type).toBe("interactive")
      expect(accepted[0].payload.body.text).toMatch(/^Accepted order #\d+\. You will be paid ₹59,500 once the courier has it\./)
      expect(accepted[0].payload.action.buttons.map((b: any) => b.reply.title)).toEqual(["Book label", "Open order"])
      const afterAccept = await ds.myShipment(maker, orderId)
      expect(afterAccept.status).toBe("accepted")
      // The pay is fixed now: 2 × ₹35,000 goods, the seller keeps 15% → ₹59,500.
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const readOrder = async () =>
        (await query.graph({ entity: "order", fields: ["id", "metadata", "fulfillments.id", "fulfillments.canceled_at"], filters: { id: orderId } })).data[0]
      const o1 = await readOrder()
      expect(o1.metadata.dropship_supplier_pay.total).toBe(59500)
      const acceptedAt = o1.metadata.dropship_supplier.accepted_at

      // A double tap is one action: nothing changes, and it says so.
      const again = await ds.inbound(maker.phone, { button: { id: `ds_acc_${orderId}`, title: "Accept" } })
      expect(again.map((m) => m.type)).toEqual(["text"])
      expect(again[0].payload).toMatch(/already accepted/)
      const o2 = await readOrder()
      expect(o2.metadata.dropship_supplier.accepted_at).toBe(acceptedAt)
      expect(o2.metadata.dropship_supplier_pay.total).toBe(59500)

      // ── Book label: asked for the weight, then booked once ─────────────────
      const ask = await ds.inbound(maker.phone, { button: { id: `ds_lbl_${orderId}`, title: "Book label" } })
      expect(ask[0].payload).toMatch(/Reply with the packed parcel's weight in grams .* delhivery label/)
      // A stranger replying with a weight books nothing (no ask is live in THEIR thread).
      await ds.inbound(stranger.phone, { text: "900" })
      expect((await ds.myShipment(maker, orderId)).status).toBe("accepted")

      const booked = await ds.inbound(maker.phone, { text: "0.9 kg" })
      expect(booked).toHaveLength(1)
      const awb = (await ds.myShipment(maker, orderId)).shipment?.awb as string
      expect(awb).toBeTruthy()
      expect(booked[0].payload).toContain(`Label booked for order #`)
      expect(booked[0].payload).toContain(`(900 g, delhivery). AWB: ${awb}.`)
      const s1 = await ds.myShipment(maker, orderId)
      expect(s1.status).toBe("label_booked")
      const live = (await readOrder()).fulfillments.filter((f: any) => !f.canceled_at)
      expect(live).toHaveLength(1)

      // The same weight again is just text now (the ask was used); a second
      // "Book label" tap is refused with the AWB; still ONE fulfilment.
      const second = await ds.inbound(maker.phone, { button: { id: `ds_lbl_${orderId}`, title: "Book label" } })
      expect(second[0].payload).toBe(`A label is already booked for order #${s1.display_id}: AWB ${awb}.`)
      expect((await readOrder()).fulfillments.filter((f: any) => !f.canceled_at)).toHaveLength(1)

      // Not owed before the courier has it.
      expect((await payable(maker.id)).count).toBe(0)

      // ── Shipped (admin marks the courier pickup) → owed once, ₹59,500 ──────
      const fid = s1.shipment.fulfillment_id as string
      const { data: [withItems] } = await query.graph({ entity: "order", fields: ["id", "items.id", "items.quantity"], filters: { id: orderId } })
      const item = withItems.items[0]
      const shipped = await attempt(
        api().post(
          `/admin/orders/${orderId}/fulfillments/${fid}/shipments`,
          {
            items: [{ id: item.id, quantity: item.quantity }],
            labels: [{ tracking_number: awb, tracking_url: "https://example.test", label_url: "https://example.test/label.pdf" }],
          },
          adminHeaders
        )
      )
      expect(shipped.status).toBe(200)
      const owed = await payable(maker.id)
      expect(owed.count).toBe(1)
      expect(owed.payable_dropship[0]).toEqual(
        expect.objectContaining({ order_id: orderId, amount: 59500, payable: 59500, awb })
      )
      // Nobody else is owed for it.
      expect((await payable(stranger.id)).count).toBe(0)
    })
  })
})
