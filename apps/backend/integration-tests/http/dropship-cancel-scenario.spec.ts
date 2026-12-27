/**
 * Drop-ship on a SHARED store when the order does not go to plan, end to end
 * through the real routes (#3096 and its follow-up):
 *
 *   1. Cancelled after the maker accepted, before a label: the maker is told
 *      ONCE on each channel (bell + push, WhatsApp, email) that no label had
 *      been booked; the order leaves their list; nothing is ever owed.
 *   2. A label booked WITHOUT accepting, then the order is cancelled (the
 *      fulfilment first — Medusa will not cancel an order with a live one —
 *      which does NOT void the waybill at the courier). The maker is still told
 *      once per channel, truthfully: the booking is still open, don't hand it
 *      over. Staff and the seller are told once to cancel the live AWB.
 *   2b. The courier booking is voided first (admin cancel-shipment): the maker
 *      hears the label was cancelled too; nobody is asked to cancel it again.
 *   3. The maker declines a shared-store order before a label (from the app):
 *      it leaves their list, the seller and JYT staff are told once, the
 *      maker's fixed pay is taken off and the store fee goes back onto the
 *      whole sale; nothing is refunded; never owed. An old WhatsApp "Accept"
 *      tap then changes nothing.
 *   4. Declining from WhatsApp (reason list) works the same; after a label is
 *      booked a decline is refused, in the app and on WhatsApp.
 *
 * Stand-ins: Delhivery (`DELHIVERY_STUB=1`); WhatsApp sends are recorded; the
 * buyer's payment is marked paid out of band (as a PayU link would).
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/dropship-cancel-scenario.spec.ts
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
import { attempt, dropshipScenario, eventually, sleep, type Maker } from "../helpers/dropship-scenario"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { DROPSHIP_MAKER_CANCELLED_TEMPLATE_KEY } from "../../src/lib/dropship-maker-email"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  describe("drop-ship on a shared store: cancel and decline", () => {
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
    const payoutLineRefused = async (makerId: string, orderId: string) => {
      const line = await attempt(api().post("/admin/payment-submissions", { partner_id: makerId, dropship_lines: [{ order_id: orderId }] }, adminHeaders))
      expect(line.status).toBe(400)
      expect(line.data.message).toMatch(/not a drop-ship order this partner has shipped/)
    }
    const readOrder = async (orderId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      return (await query.graph({ entity: "order", fields: ["id", "display_id", "metadata"], filters: { id: orderId } })).data[0]
    }
    const placedAndAccepted = async (maker: Maker) => {
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      await eventually(async () => (await ds.heard(maker.id, orderId)).length >= 2)
      const accepted = await api().post(`/partners/dropship-shipments/${orderId}/accept`, {}, maker.headers)
      expect(accepted.data.shipment.status).toBe("accepted")
      expect(accepted.data.supplier_pay.amount).toBe(59500)
      return orderId
    }
    const bookLabel = async (maker: Maker, orderId: string) => {
      const label = await attempt(
        api().post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "delhivery", weight_grams: 900, dimensions_cm: { length: 40, width: 30, height: 5 } }, maker.headers)
      )
      expect(label.status).toBe(200)
      expect(label.data.shipment.status).toBe("label_booked")
      return label.data.shipment.shipment as { fulfillment_id: string; awb: string }
    }
    /** The cancel notice, on each channel. */
    const cancelNotices = async (maker: Maker, orderId: string) => {
      const bell = (await ds.heard(maker.id, orderId)).filter(([, t]) => t === "dropship.order_cancelled")
      const thread = (await ds.threadOut(maker.id)).filter(([, ct, cid]) => ct === "dropship_order" && cid === `${orderId}:${maker.id}:cancelled`)
      const mails = (await ds.emailsTo(maker.email, DROPSHIP_MAKER_CANCELLED_TEMPLATE_KEY)).filter((m) => m.resource_id === orderId)
      return { bell, thread, mails }
    }

    it("cancelled after accept, before a label: the maker is told once on each channel; off their list; never owed", async () => {
      const maker = await ds.makeMaker()
      const orderId = await placedAndAccepted(maker)

      const cancelled = await attempt(api().post(`/admin/orders/${orderId}/cancel`, {}, adminHeaders))
      expect(cancelled.status).toBe(200)

      const n = await eventually(async () => {
        const x = await cancelNotices(maker, orderId)
        return x.bell.length >= 2 && x.thread.length && x.mails.length ? x : null
      })
      expect(n!.bell).toEqual([
        ["feed", "dropship.order_cancelled"],
        ["push", "dropship.order_cancelled"],
      ])
      expect(n!.thread).toHaveLength(1)
      expect(n!.thread[0][3]).toMatch(/was CANCELLED\. Please do not ship it/)
      expect(n!.thread[0][3]).toMatch(/No courier label had been booked/)
      expect(n!.mails).toHaveLength(1)
      expect(n!.mails[0].data._template_html_content).toContain("No courier label had been booked")

      // Gone from the list; no label can be booked; never owed.
      expect(await ds.myShipment(maker, orderId)).toBeUndefined()
      const label = await attempt(api().post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "delhivery", weight_grams: 900 }, maker.headers))
      expect(label.status).toBe(404)
      expect((await payable(maker.id)).count).toBe(0)
      await payoutLineRefused(maker.id, orderId)

      // Still once each, a moment later.
      await sleep(1500)
      const later = await cancelNotices(maker, orderId)
      expect([later.bell.length, later.thread.length, later.mails.length]).toEqual([2, 1, 1])
    })

    it("label booked WITHOUT accepting, then the buyer cancels: the maker is still told once per channel; the courier booking is still open, so the message says so and staff + the seller are told once to cancel it; never owed", async () => {
      const maker = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      await eventually(async () => (await ds.heard(maker.id, orderId)).length >= 2)
      const ref = `#${(await readOrder(orderId)).display_id}`
      // Straight to the label: Book label is allowed while the order is still "new".
      const { fulfillment_id: fid, awb } = await bookLabel(maker, orderId)
      expect(awb).toBeTruthy()
      expect((await readOrder(orderId)).metadata.dropship_supplier).toBeUndefined()

      // Medusa refuses to cancel an order with a live fulfilment; cancelling the
      // fulfilment (manual option) does NOT cancel the waybill at the courier.
      const tooEarly = await attempt(api().post(`/admin/orders/${orderId}/cancel`, {}, adminHeaders))
      expect(tooEarly.status).toBeGreaterThanOrEqual(400)
      const fc = await attempt(api().post(`/admin/orders/${orderId}/fulfillments/${fid}/cancel`, {}, adminHeaders))
      expect(fc.status).toBe(200)
      const cancelled = await attempt(api().post(`/admin/orders/${orderId}/cancel`, {}, adminHeaders))
      expect(cancelled.status).toBe(200)

      const n = await eventually(async () => {
        const x = await cancelNotices(maker, orderId)
        return x.bell.length >= 2 && x.thread.length && x.mails.length ? x : null
      })
      expect(n!.bell).toEqual([
        ["feed", "dropship.order_cancelled"],
        ["push", "dropship.order_cancelled"],
      ])
      expect(n!.thread).toHaveLength(1)
      expect(n!.thread[0][3]).toContain(
        `The courier booking (AWB ${awb}) is still open. JYT or the seller will cancel it. Do not hand the parcel to the courier.`
      )
      expect(n!.thread[0][3]).not.toMatch(/was cancelled too/)
      expect(n!.mails).toHaveLength(1)
      expect(n!.mails[0].data._template_html_content).toContain(`AWB <strong>${awb}</strong>) is still open`)
      expect(n!.mails[0].data._template_html_content).not.toContain("was cancelled too")

      // Staff and the seller: once each, that a live AWB needs cancelling at the courier.
      const staff = await eventually(async () => {
        const rows = await ds.adminFeed(`Cancelled order ${ref} still has a live courier booking`)
        return rows.length ? rows : null
      })
      expect(staff).toHaveLength(1)
      expect(staff![0].data.description).toContain(`AWB ${awb}`)
      const sellerTold = await eventually(async () => {
        const rows = (await ds.heard(seller.partnerId, orderId)).filter(([, t]) => t === "dropship.cancelled_awb_open")
        return rows.length >= 2 ? rows : null
      })
      expect(sellerTold).toEqual([
        ["feed", "dropship.cancelled_awb_open"],
        ["push", "dropship.cancelled_awb_open"],
      ])

      expect(await ds.myShipment(maker, orderId)).toBeUndefined()
      expect((await payable(maker.id)).count).toBe(0)
      await payoutLineRefused(maker.id, orderId)

      await sleep(1500)
      const later = await cancelNotices(maker, orderId)
      expect([later.bell.length, later.thread.length, later.mails.length]).toEqual([2, 1, 1])
      expect(await ds.adminFeed(`Cancelled order ${ref} still has a live courier booking`)).toHaveLength(1)
    })

    it("courier booking cancelled first (admin cancel-shipment), then the order: the maker hears the label was cancelled too; nobody is asked to cancel it again", async () => {
      const maker = await ds.makeMaker()
      const orderId = await placedAndAccepted(maker)
      const ref = `#${(await readOrder(orderId)).display_id}`
      const { fulfillment_id: fid, awb } = await bookLabel(maker, orderId)
      expect(awb).toBeTruthy()

      const voided = await attempt(
        api().post(`/admin/orders/${orderId}/fulfillments/${fid}/cancel-shipment`, { reason: "buyer cancelled", notify_customer: false }, adminHeaders)
      )
      expect(voided.status).toBe(200)
      const fc = await attempt(api().post(`/admin/orders/${orderId}/fulfillments/${fid}/cancel`, {}, adminHeaders))
      expect(fc.status).toBe(200)
      const cancelled = await attempt(api().post(`/admin/orders/${orderId}/cancel`, {}, adminHeaders))
      expect(cancelled.status).toBe(200)

      const n = await eventually(async () => {
        const x = await cancelNotices(maker, orderId)
        return x.bell.length >= 2 && x.thread.length && x.mails.length ? x : null
      })
      expect(n!.bell.map(([c]) => c)).toEqual(["feed", "push"])
      expect(n!.thread).toHaveLength(1)
      expect(n!.thread[0][3]).toContain(`The courier label (AWB ${awb}) was cancelled too. Do not hand the parcel to the courier.`)
      expect(n!.mails).toHaveLength(1)
      expect(n!.mails[0].data._template_html_content).toContain(`AWB <strong>${awb}</strong>) was cancelled too`)

      await sleep(1500)
      expect(await ds.adminFeed(`Cancelled order ${ref} still has a live courier booking`)).toHaveLength(0)
      expect((await ds.heard(seller.partnerId, orderId)).filter(([, t]) => t === "dropship.cancelled_awb_open")).toHaveLength(0)

      expect(await ds.myShipment(maker, orderId)).toBeUndefined()
      expect((await payable(maker.id)).count).toBe(0)
      await payoutLineRefused(maker.id, orderId)
    })

    it("a shared-store maker declines before a label: seller and staff told once, pay taken off, fee back on the whole sale, never owed; an old Accept tap changes nothing", async () => {
      const maker = await ds.makeMaker()
      const orderId = await placedAndAccepted(maker)
      const ref = `#${(await readOrder(orderId)).display_id}`

      // The seller's store fee was on their cut (goods − the maker's ₹59,500).
      const feeRow = async () =>
        ((await api().get(`/admin/partners/${seller.partnerId}/fees`, adminHeaders)).data.fees as any[]).find(
          (f) => f.order_id === orderId && f.fee_type === "retail_split"
        )
      const before = await eventually(feeRow)
      expect(before).toBeTruthy()
      const feeBefore = Number(before.fee_amount)

      // A reason is required.
      const noReason = await attempt(api().post(`/partners/dropship-shipments/${orderId}/decline`, { reason: "" }, maker.headers))
      expect(noReason.status).toBe(400)
      expect((await ds.myShipment(maker, orderId))?.status).toBe("accepted")

      const declined = await attempt(api().post(`/partners/dropship-shipments/${orderId}/decline`, { reason: "Out of indigo until March" }, maker.headers))
      expect(declined.status).toBe(200)
      expect(declined.data).toEqual({ declined: true, order_id: orderId })

      // Off the maker's list; their acceptance and fixed pay are gone; the decline is recorded.
      expect(await ds.myShipment(maker, orderId)).toBeUndefined()
      const o = await readOrder(orderId)
      expect(o.metadata.dropship_supplier).toBeUndefined()
      expect(o.metadata.dropship_supplier_pay).toBeUndefined()
      expect(o.metadata.dropship_declines).toEqual([
        expect.objectContaining({ partner_id: maker.id, reason: "Out of indigo until March" }),
      ])

      // The seller is told once (bell + push); JYT staff once on the admin feed.
      const sellerHeard = await eventually(async () => {
        const d = (await ds.heard(seller.partnerId, orderId)).filter(([, t]) => t === "dropship.order_declined")
        return d.length >= 2 ? d : null
      })
      expect(sellerHeard).toEqual([
        ["feed", "dropship.order_declined"],
        ["push", "dropship.order_declined"],
      ])
      const staff = await ds.adminFeed(`Drop-ship maker declined order ${ref}`)
      expect(staff).toHaveLength(1)
      expect(staff[0].data.description).toMatch(/Nothing was refunded and no other maker was chosen/)

      // The fee is now on the whole sale (the maker is not paid), so it went up.
      const after = await feeRow()
      expect(Number(after.fee_amount)).toBeGreaterThan(feeBefore)
      expect(after.metadata.commission_on_seller_cut).toBe(false)

      // Never owed; a payout line is refused; the order itself is NOT cancelled or refunded.
      expect((await payable(maker.id)).count).toBe(0)
      await payoutLineRefused(maker.id, orderId)
      const adminOrder = (await api().get(`/admin/orders/${orderId}?fields=id,status`, adminHeaders)).data.order
      expect(adminOrder.status).not.toBe("canceled")

      // An old WhatsApp "Accept" tap on that order changes nothing.
      const stale = await ds.inbound(maker.phone, { button: { id: `ds_acc_${orderId}`, title: "Accept" } })
      expect(stale[0].payload).toMatch(/not on your list/)
      expect(await ds.myShipment(maker, orderId)).toBeUndefined()

      // A second decline finds nothing to decline; the seller is not told twice.
      const twice = await attempt(api().post(`/partners/dropship-shipments/${orderId}/decline`, { reason: "again" }, maker.headers))
      expect(twice.status).toBe(404)
      await sleep(1000)
      expect((await ds.heard(seller.partnerId, orderId)).filter(([, t]) => t === "dropship.order_declined")).toHaveLength(2)
    })

    it("declining from WhatsApp uses the reason list; after a label a decline is refused in the app and on WhatsApp", async () => {
      // ── Before a label: Decline → reasons → declined ───────────────────────
      const maker = await ds.makeMaker()
      const orderId = await ds.orderFromMaker(seller, sellerHeaders, storeHeaders, maker)
      await eventually(async () => (await ds.heard(maker.id, orderId)).length >= 2)
      const prompt = await ds.inbound(maker.phone, { button: { id: `ds_dec_${orderId}`, title: "Decline" } })
      expect(prompt[0].type).toBe("interactive")
      const rows = prompt[0].payload.action.sections[0].rows.map((r: any) => r.id)
      expect(rows).toEqual([`ds_dr_stock_${orderId}`, `ds_dr_time_${orderId}`, `ds_dr_other_${orderId}`])
      const done = await ds.inbound(maker.phone, { list: { id: `ds_dr_stock_${orderId}`, title: "Out of stock" } })
      expect(done[0].payload).toMatch(/^Declined order #\d+\. The seller has been told/)
      expect(await ds.myShipment(maker, orderId)).toBeUndefined()
      expect((await readOrder(orderId)).metadata.dropship_declines).toEqual([
        expect.objectContaining({ partner_id: maker.id, reason: "Out of stock" }),
      ])

      // ── After a label: refused both ways, the order stays theirs ───────────
      const maker2 = await ds.makeMaker()
      const order2 = await placedAndAccepted(maker2)
      const { awb } = await bookLabel(maker2, order2)
      const inApp = await attempt(api().post(`/partners/dropship-shipments/${order2}/decline`, { reason: "Changed my mind" }, maker2.headers))
      expect(inApp.status).toBe(400)
      expect(inApp.data.message).toMatch(/A courier label is booked for this order/)
      const onWa = await ds.inbound(maker2.phone, { button: { id: `ds_dec_${order2}`, title: "Decline" } })
      expect(onWa[0].payload).toMatch(/A courier label is booked for this order/)
      const still = await ds.myShipment(maker2, order2)
      expect(still.status).toBe("label_booked")
      expect(still.shipment.awb).toBe(awb)
      expect((await readOrder(order2)).metadata.dropship_declines).toBeUndefined()
    })
  })
})
