/**
 * A SHARED-store partner's money, end to end, through the routes the apps use.
 *
 * Two halves of the same partner economy, neither of them a dedicated instance:
 *
 *   1. SELLING. A buyer checks out on the partner's store (on JYT's shared
 *      server). JYT's gateway takes the money, so JYT accrues the store fee
 *      (2% gateway + 15% commission on the order total) and, once the order is
 *      delivered and the 7-day return window has passed, owes the seller the
 *      items' price before tax less that fee. Paid as a `store_sale` payout line.
 *
 *   2. MAKING. JYT sends a design to the partner as a maker (produce → work
 *      order → production run). The maker accepts, starts, finishes and
 *      completes it, entering what was made and their price. A work order
 *      carries NO fee (#2262 A). The completed run is payable at produced ×
 *      the maker's rate, as a run payout line.
 *
 * Payments are stubbed: the buyer "pays" through the system provider with the
 * same server-only `external_payment` marker a paid PayU link writes
 * (`markSystemSessionPaidOutOfBand`). No PayU, Stripe or courier is called.
 *
 * The runner restores the database before EVERY test, so each `it` places its
 * own sale or run. What survives is only what `beforeAll` made.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import {
  FLAT_FREIGHT_AMOUNT,
  setupQuoteFixture,
  VARIANT_A_PRICE,
  type QuoteFixture,
} from "../helpers/setup-quote-fixture"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

type Headers = { headers: Record<string, string> }

setupSharedTestSuite(() => {
  describe("a shared-store partner: sell, make, get paid", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const query = () => container().resolve(ContainerRegistrationKeys.QUERY) as any
    const knex = () => container().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any

    let seller: QuoteFixture
    let storeHeaders: Headers
    let adminHeaders: Headers
    let other: QuoteFixture

    const fail = (e: any) => e.response

    // ── selling helpers ────────────────────────────────────────────────────

    /** A buyer checks out on the seller's store and "pays" (stub). */
    const placeSale = async (quantity = 1) => {
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer-${seller.unique}-${Math.random().toString(36).slice(2, 7)}@jaalyantra.test`,
            items: [{ variant_id: seller.variantA.id, quantity }],
            shipping_address: {
              first_name: "Shared",
              last_name: "Buyer",
              address_1: "4 Lal Chowk",
              city: "Srinagar",
              province: "JK",
              postal_code: "190002",
              country_code: "in",
              phone: "+919000000001",
            },
          },
          storeHeaders
        )
      ).data.cart
      const ship = await api()
        .post(`/store/carts/${cart.id}/shipping-methods`, { option_id: seller.shippingOptionId }, storeHeaders)
        .catch(fail)
      expect(ship.status).toBe(200)
      const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data
        .payment_collection
      await markSystemSessionPaidOutOfBand(container(), pc.id)
      const done = await api().post(`/store/carts/${cart.id}/complete`, {}, storeHeaders).catch(fail)
      expect(done.data?.type).toBe("order")
      return done.data.order.id as string
    }

    const readOrder = async (orderId: string) => {
      const { data } = await query().graph({
        entity: "order",
        fields: [
          "id",
          "total",
          "currency_code",
          "items.id",
          "items.quantity",
          "payment_collections.payments.id",
          "payment_collections.payments.data",
        ],
        filters: { id: orderId },
      })
      return data[0]
    }

    /** The fee row(s) JYT accrued on the order, waiting for the async subscriber. */
    const feesFor = async (orderId: string, want = 1) => {
      const billing: any = container().resolve("partner_billing")
      let rows: any[] = []
      for (let i = 0; i < 40; i++) {
        rows = await billing.listPartnerFees({ order_id: orderId })
        if (rows.length >= want) break
        await new Promise((r) => setTimeout(r, 250))
      }
      return rows
    }

    /** Ship and deliver every item, then move the delivery `daysAgo` into the past. */
    const deliver = async (orderId: string, daysAgo: number) => {
      const order = await readOrder(orderId)
      const made = await api()
        .post(
          `/admin/orders/${orderId}/fulfillments`,
          {
            location_id: seller.locationId,
            items: order.items.map((i: any) => ({ id: i.id, quantity: i.quantity })),
          },
          adminHeaders
        )
        .catch(fail)
      expect(made.status).toBe(200)
      const { data } = await query().graph({
        entity: "order",
        fields: ["id", "fulfillments.id", "fulfillments.canceled_at"],
        filters: { id: orderId },
      })
      const fid = data[0].fulfillments.find((f: any) => !f.canceled_at).id as string
      const delivered = await api()
        .post(`/admin/orders/${orderId}/fulfillments/${fid}/mark-as-delivered`, {}, adminHeaders)
        .catch(fail)
      expect(delivered.status).toBe(200)
      if (daysAgo > 0) {
        await knex()("fulfillment")
          .where({ id: fid })
          .update({ delivered_at: new Date(Date.now() - daysAgo * 86400000) })
      }
      return fid
    }

    const storeSales = async (partnerId: string, extra = "") =>
      (
        await api().get(
          `/admin/payment-submissions/settleable-store-sales?partner_id=${partnerId}${extra}`,
          adminHeaders
        )
      ).data

    const saleRow = async (orderId: string) =>
      (await storeSales(seller.partnerId, "&include_pending=true&include_paid=true")).store_sales.find(
        (r: any) => r.order_id === orderId
      )

    const payStoreSale = (partnerId: string, orderId: string, body: Record<string, unknown> = {}) =>
      api()
        .post("/admin/payment-submissions", { partner_id: partnerId, store_sale_lines: [{ order_id: orderId }], ...body }, adminHeaders)
        .catch(fail)

    const owedRow = async (partnerId: string) =>
      (await api().get("/admin/payment-submissions/partners-owed", adminHeaders)).data.partners_owed.find(
        (r: any) => r.partner_id === partnerId
      )

    // ── making helpers ─────────────────────────────────────────────────────

    /** A maker with a login and a warehouse to bank finished goods in. */
    const makeMaker = async (tag: string) => {
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const email = `maker-${tag}-${unique}@jyt.test`
      const password = "supersecret"
      await api().post("/auth/partner/emailpass/register", { email, password })
      const l1 = await api().post("/auth/partner/emailpass", { email, password })
      const p = await api().post(
        "/partners",
        { name: `Maker ${tag} ${unique}`, handle: `maker-${tag}-${unique}`, admin: { email, first_name: "M", last_name: "K" } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = p.data.partner.id as string
      // Trusted (0% held): this scenario is about WHAT a run pays, once. How
      // much is held back until quality is known is run-qa-retention-scenario.
      await (container().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active", payout_retention_bps: 0 })
      const stock: any = container().resolve(Modules.STOCK_LOCATION)
      const wh = await stock.createStockLocations({
        name: `Maker workshop ${unique}`,
        address: { address_1: "12 Residency Road", city: "Srinagar", country_code: "IN", postal_code: "190001" },
      })
      await (container().resolve(ContainerRegistrationKeys.LINK) as any).create({
        [PARTNER_MODULE]: { partner_id: id },
        [Modules.STOCK_LOCATION]: { stock_location_id: wh.id },
      })
      const l2 = await api().post("/auth/partner/emailpass", { email, password })
      return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } as Headers }
    }

    /** JYT sends one design to the maker through the "Send to Production" door. */
    const produceFor = async (makerId: string, quantity: number) => {
      const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
      const design = await api().post(
        "/admin/designs",
        {
          name: `Scenario Design ${unique}`,
          description: "shared-store money scenario",
          design_type: "Original",
          status: "Approved",
          priority: "Medium",
          estimated_cost: 5000,
          cost_currency: "inr",
          size_sets: [{ size_label: "M", measurements: { chest: 40 } }],
        },
        adminHeaders
      )
      expect(design.status).toBe(201)
      const designId = design.data.design.id as string
      const template = await (container().resolve("tasks") as any).createTaskTemplates({
        name: `scenario-${unique}`,
        description: "scenario dispatch template",
        priority: "medium",
        estimated_duration: 60,
        required_fields: {},
        eventable: false,
        notifiable: false,
        message_template: "",
        metadata: { workflow_type: "production_run" },
      })
      const templateId = (Array.isArray(template) ? template[0] : template).id
      const res = await api()
        .post(
          "/admin/designs/produce",
          { designs: [{ design_id: designId, template_ids: [templateId], quantity }], partner_id: makerId, collate: "new" },
          adminHeaders
        )
        .catch(fail)
      expect(res.status).toBe(200)
      const produced = res.data.design_production
      expect(produced.dispatched).toEqual([designId])
      return { designId, runId: produced.run_ids[0] as string, workOrderId: produced.work_order_id as string }
    }

    /** The maker's own flow: accept → start → finish → complete with output and price. */
    const makeAndComplete = async (runId: string, maker: { headers: Headers }, produced: number, rejected: number, rate: number) => {
      for (const step of ["accept", "start", "finish"]) {
        const r = await api().post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers).catch(fail)
        expect([step, r.status]).toEqual([step, 200])
      }
      const body = { produced_quantity: produced, partner_cost_estimate: rate, cost_type: "per_unit" }
      // Units neither made nor reported as rejects are refused: every piece
      // ordered must be accounted for.
      const short = await api().post(`/partners/production-runs/${runId}/complete`, body, maker.headers).catch(fail)
      expect(short.status).toBe(400)
      expect(short.data.message).toMatch(/unaccounted/)
      const done = await api()
        .post(
          `/partners/production-runs/${runId}/complete`,
          { ...body, rejected_quantity: rejected, rejection_reason: "stitching_defect" },
          maker.headers
        )
        .catch(fail)
      if (done.status !== 200) console.log("[complete]", done.status, JSON.stringify(done.data))
      expect(done.status).toBe(200)
      expect(done.data.production_run.status).toBe("completed")
    }

    /** Bank details to pay into: approving a payout without them is refused. */
    const addBankAccount = async (partnerId: string) => {
      const r = await api()
        .post(
          `/admin/payments/partners/${partnerId}/methods`,
          { type: "bank_account", account_name: "Scenario", account_number: "123456", bank_name: "PNB", ifsc_code: "PUNB0000001" },
          adminHeaders
        )
        .catch(fail)
      expect(r.status).toBeLessThan(300)
    }

    const review = (id: string, body: Record<string, unknown>) =>
      api().post(`/admin/payment-submissions/${id}/review`, body, adminHeaders).catch(fail)
    const submissionStatus = async (id: string) =>
      (await api().get(`/admin/payment-submissions/${id}`, adminHeaders)).data.payment_submission.status

    const payableRuns = async (partnerId: string) =>
      (await api().get(`/admin/payment-submissions/payable-runs?partner_id=${partnerId}`, adminHeaders)).data
        .payable_runs as any[]

    beforeAll(async () => {
      await createAdminUser(container())
      adminHeaders = await getAuthHeaders(api())
      await ensureHouseStoreRegion(container())
      seller = await setupQuoteFixture(api(), container)
      storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      other = await setupQuoteFixture(api(), container)
    })

    // ── 1. selling ─────────────────────────────────────────────────────────

    it("a store sale: JYT accrues 2% + 15%, owes the seller the goods less the fee once the return window passes, and pays it once", async () => {
      const orderId = await placeSale(1)
      const order = await readOrder(orderId)
      // The fixture region has no tax: total = the item + the flat freight.
      expect(Number(order.total)).toBe(VARIANT_A_PRICE + FLAT_FREIGHT_AMOUNT) // 50,000

      // The fee is accrued at placement on the WHOLE order total (shipping too).
      const fees = await feesFor(orderId)
      expect(fees).toHaveLength(1)
      const fee = fees[0]
      expect(fee).toMatchObject({ fee_type: "retail_split", status: "accrued", partner_id: seller.partnerId })
      expect(Number(fee.payment_gateway_bps)).toBe(200)
      expect(Number(fee.commission_bps)).toBe(1500)
      expect(Number(fee.payment_gateway_amount)).toBe(1000) // 2% of 50,000
      expect(Number(fee.commission_amount)).toBe(7500) // 15% of 50,000
      expect(Number(fee.fee_amount)).toBe(8500)

      // Not delivered: nothing owed, and a payout is refused.
      expect(await saleRow(orderId)).toEqual(
        expect.objectContaining({ status: "awaiting_delivery", collected_by: "jyt", payable: 0 })
      )
      expect((await payStoreSale(seller.partnerId, orderId)).status).toBe(400)

      // Delivered today: inside the 7-day window, still nothing owed.
      const fid = await deliver(orderId, 0)
      expect(await saleRow(orderId)).toEqual(expect.objectContaining({ status: "return_window", payable: 0 }))
      expect((await storeSales(seller.partnerId)).count).toBe(0)

      // Eight days on: the goods (35,000 before tax; the buyer's freight is the
      // courier's) less JYT's 8,500 fee = 26,500.
      await knex()("fulfillment").where({ id: fid }).update({ delivered_at: new Date(Date.now() - 8 * 86400000) })
      const due = (await storeSales(seller.partnerId)).store_sales
      expect(due).toEqual([
        expect.objectContaining({
          order_id: orderId,
          status: "payable",
          collected_by: "jyt",
          goods: 35000,
          fee: 8500,
          refunded: 0,
          amount: 26500,
          payable: 26500,
        }),
      ])
      expect((await owedRow(seller.partnerId))?.unbilled_store_sales).toBe(26500)

      // Another partner can neither see the sale nor bill it.
      expect((await storeSales(other.partnerId, "&include_pending=true")).store_sales.some((r: any) => r.order_id === orderId)).toBe(false)
      expect((await payStoreSale(other.partnerId, orderId)).status).toBe(400)

      // A line above what is owed is refused.
      const over = await api()
        .post(
          "/admin/payment-submissions",
          { partner_id: seller.partnerId, store_sale_lines: [{ order_id: orderId, amount: 26501 }] },
          adminHeaders
        )
        .catch(fail)
      expect(over.status).toBe(400)

      // Pay it: one store_sale line for the whole 26,500. Read the payout back.
      const paid = await payStoreSale(seller.partnerId, orderId)
      expect(paid.status).toBe(201)
      const sub = paid.data.payment_submission ?? paid.data.submission
      const stored = (await api().get(`/admin/payment-submissions/${sub.id}`, adminHeaders)).data.payment_submission
      expect(Number(stored.total_amount)).toBe(26500)
      const line = (stored.items || []).find((i: any) => i.source_type === "store_sale")
      expect(line).toEqual(expect.objectContaining({ order_id: orderId }))
      expect(Number(line.amount)).toBe(26500)

      // Billed, not paid: nothing left to bill, and never owed twice.
      expect((await storeSales(seller.partnerId)).count).toBe(0)
      expect(await saleRow(orderId)).toEqual(expect.objectContaining({ claimed: 26500, payable: 0 }))
      expect((await payStoreSale(seller.partnerId, orderId)).status).toBe(400)

      // Approving needs somewhere to pay the money: refused without bank details.
      const noBank = await review(sub.id, { action: "approve" })
      expect(noBank.status).toBe(400)
      expect(noBank.data.message).toMatch(/no payment method/)
      expect(await submissionStatus(sub.id)).toBe("Pending")
      await addBankAccount(seller.partnerId)
      expect((await review(sub.id, { action: "approve" })).status).toBe(200)
      expect(await submissionStatus(sub.id)).toBe("Approved")
      // Approved stays billed: still not owed again.
      expect((await storeSales(seller.partnerId)).count).toBe(0)
      expect((await payStoreSale(seller.partnerId, orderId)).status).toBe(400)
    })

    it("a REJECTED payout frees the sale to be billed again — at the same figure, once", async () => {
      const orderId = await placeSale(1)
      await feesFor(orderId)
      await deliver(orderId, 8)
      const first = await payStoreSale(seller.partnerId, orderId)
      expect(first.status).toBe(201)
      const sub = first.data.payment_submission ?? first.data.submission
      expect((await storeSales(seller.partnerId)).count).toBe(0)

      const rejected = await review(sub.id, { action: "reject", rejection_reason: "wrong bank" })
      expect(rejected.status).toBe(200)
      expect(await submissionStatus(sub.id)).toBe("Rejected")

      // Owed again, in full: a rejected payout paid nothing.
      expect(await saleRow(orderId)).toEqual(expect.objectContaining({ status: "payable", claimed: 0, payable: 26500 }))
      const second = await payStoreSale(seller.partnerId, orderId)
      expect(second.status).toBe(201)
      expect((await payStoreSale(seller.partnerId, orderId)).status).toBe(400)
    })

    it("a refund before the payout comes off the seller's share; a cancelled order is owed nothing and its fee is reversed", async () => {
      // Refund ₹5,000 of a delivered sale before anyone is paid.
      const orderId = await placeSale(1)
      await feesFor(orderId)
      await deliver(orderId, 8)
      const order = await readOrder(orderId)
      const paymentId = order.payment_collections[0].payments[0].id
      // The stub marks the payment paid out of band, which records no capture.
      await api().post(`/admin/payments/${paymentId}/capture`, {}, adminHeaders).catch(fail)
      const refund = await api()
        .post(`/admin/payments/${paymentId}/refund`, { amount: 5000 }, adminHeaders)
        .catch(fail)
      expect(refund.status).toBe(200)
      expect(await saleRow(orderId)).toEqual(
        expect.objectContaining({ status: "payable", refunded: 5000, fee: 8500, amount: 21500, payable: 21500 })
      )
      const paid = await payStoreSale(seller.partnerId, orderId)
      expect(paid.status).toBe(201)
      expect(Number((paid.data.payment_submission ?? paid.data.submission).total_amount)).toBe(21500)

      // A second sale is cancelled before it ships.
      const cancelledId = await placeSale(1)
      expect((await feesFor(cancelledId))[0].status).toBe("accrued")
      const cancel = await api().post(`/admin/orders/${cancelledId}/cancel`, {}, adminHeaders).catch(fail)
      expect(cancel.status).toBe(200)
      let fees: any[] = []
      for (let i = 0; i < 40; i++) {
        fees = await feesFor(cancelledId)
        if (fees[0]?.status === "reversed") break
        await new Promise((r) => setTimeout(r, 250))
      }
      expect(fees.map((f) => f.status)).toEqual(["reversed"])
      expect(await saleRow(cancelledId)).toBeUndefined()
      expect((await payStoreSale(seller.partnerId, cancelledId)).status).toBe(400)
    })

    it("the order says what the payout pays: before and after a part refund, after a refund that follows the payout, a full refund and a cancel", async () => {
      const shown = async (id: string) =>
        (await api().get(`/partners/orders/${id}/partner-fee`, { headers: seller.headers })).data
      const refund = async (id: string, amount: number) => {
        const paymentId = (await readOrder(id)).payment_collections[0].payments[0].id
        await api().post(`/admin/payments/${paymentId}/capture`, {}, adminHeaders).catch(fail)
        const r = await api().post(`/admin/payments/${paymentId}/refund`, { amount }, adminHeaders).catch(fail)
        expect(r.status).toBe(200)
      }
      // Always the same row the payout is made from.
      const agrees = async (id: string) => {
        const [{ payout, display }, row] = [await shown(id), await saleRow(id)]
        expect(payout.amount).toBe(row.amount)
        expect(payout.refunded).toBe(row.refunded)
        expect(payout.paid).toBe(row.claimed)
        expect(display.net_payout).toBe(row.amount)
        return payout
      }

      const orderId = await placeSale(1)
      await feesFor(orderId)
      expect(await agrees(orderId)).toMatchObject({ state: "awaiting_delivery", amount: 26500, refunded: 0, currency_code: "inr" })
      await deliver(orderId, 8)

      // A part refund before the payout.
      await refund(orderId, 5000)
      expect(await agrees(orderId)).toMatchObject({ state: "payable", refunded: 5000, amount: 21500, paid: 0, to_recover: 0 })

      // Paid, then refunded some more: the overpaid part is said out loud.
      expect((await payStoreSale(seller.partnerId, orderId)).status).toBe(201)
      expect(await agrees(orderId)).toMatchObject({ amount: 21500, paid: 21500, to_recover: 0 })
      await refund(orderId, 1500)
      expect(await agrees(orderId)).toMatchObject({ refunded: 6500, amount: 20000, paid: 21500, to_recover: 1500 })

      // Everything refunded: nothing is received, never a minus figure.
      const whole = await placeSale(1)
      await feesFor(whole)
      await deliver(whole, 8)
      await refund(whole, VARIANT_A_PRICE + FLAT_FREIGHT_AMOUNT)
      expect(await agrees(whole)).toMatchObject({ amount: 0, to_recover: 0 })

      // Cancelled: nothing, though the fee row still remembers the old total.
      const gone = await placeSale(1)
      await feesFor(gone)
      expect((await api().post(`/admin/orders/${gone}/cancel`, {}, adminHeaders).catch(fail)).status).toBe(200)
      expect(await shown(gone)).toMatchObject({ payout: { state: "cancelled", amount: 0, to_recover: 0 }, display: { net_payout: 0 } })

      // The admin order page reads the same figure.
      const admin = (await api().get(`/admin/orders/${orderId}/partner-fee`, adminHeaders)).data
      expect(admin.payout).toMatchObject({ amount: 20000, to_recover: 1500 })
    })

    it("the seller took the money into their OWN account: JYT owes nothing, whatever happens next", async () => {
      const orderId = await placeSale(1)
      await feesFor(orderId)
      // The marker the PayU provider writes for a payment on the seller's own merchant key.
      const order = await readOrder(orderId)
      const payment = order.payment_collections[0].payments[0]
      await knex()("payment")
        .where({ id: payment.id })
        .update({ data: JSON.stringify({ ...(payment.data || {}), partner_merchant_key: "seller-own-key" }) })

      await deliver(orderId, 8)
      expect(await saleRow(orderId)).toEqual(
        expect.objectContaining({ status: "seller_collected", collected_by: "seller", payable: 0 })
      )
      expect((await storeSales(seller.partnerId)).count).toBe(0)
      expect((await payStoreSale(seller.partnerId, orderId)).status).toBe(400)
      expect((await owedRow(seller.partnerId))?.unbilled_store_sales ?? 0).toBe(0)
    })

    // ── 2. making ──────────────────────────────────────────────────────────

    it("JYT sends a design to a maker: no fee on the work order, the completed run is payable at produced × rate, once, and only to that maker", async () => {
      const maker = await makeMaker("a")
      const stranger = await makeMaker("b")
      const { runId, workOrderId } = await produceFor(maker.id, 10)
      expect(workOrderId).toBeTruthy()

      // Sent, not yet made: not payable.
      const { data: sent } = await query().graph({
        entity: "production_runs",
        fields: ["id", "status", "partner_id"],
        filters: { id: runId },
      })
      expect(sent[0]).toMatchObject({ status: "sent_to_partner", partner_id: maker.id })
      expect((await payableRuns(maker.id)).some((r) => r.run_id === runId)).toBe(false)

      // Another partner cannot act on it.
      const intrude = await api().post(`/partners/production-runs/${runId}/accept`, {}, stranger.headers).catch(fail)
      expect(intrude.status).toBeGreaterThanOrEqual(400)

      // The maker makes 8 good pieces of the 10 (2 rejected) at ₹1,200 each.
      await makeAndComplete(runId, maker, 8, 2, 1200)

      // A work order is a purchase FROM the partner: no commission on it (#2262 A).
      expect(await (container().resolve("partner_billing") as any).listPartnerFees({ order_id: workOrderId })).toEqual([])

      // The payable screen offers what was MADE: 8 × 1,200 = 9,600.
      const row = (await payableRuns(maker.id)).find((r) => r.run_id === runId)
      expect(row).toEqual(
        expect.objectContaining({
          produced_quantity: 8,
          rejected_quantity: 2,
          payable_quantity: 8,
          quantity_basis: "produced",
          unit_amount: 1200,
          amount: 9600,
          payable: true,
          billing_status: "billed",
        })
      )
      expect((await payableRuns(stranger.id)).some((r) => r.run_id === runId)).toBe(false)

      // Completion pre-fills ONE Draft payout for the run (auto-draft), at the
      // SAME figure the payable screen offers: the 8 made, not the 10 ordered
      // (#3095, founder 2026-12-27: pay for what was made).
      const draftId = row.billed.submission_id as string
      expect(row.billed).toEqual(expect.objectContaining({ status: "Draft", quantity: 8, claimed_quantity: 8 }))
      const draft = (await api().get(`/admin/payment-submissions/${draftId}`, adminHeaders)).data.payment_submission
      expect(draft.partner_id).toBe(maker.id)
      expect(Number(draft.total_amount)).toBe(9600)
      const [line] = (draft.items ?? []) as any[]
      expect(line).toEqual(expect.objectContaining({ quantity: 8 }))
      expect(Number(line.amount)).toBe(9600)
      expect(Number(line.unit_amount)).toBe(1200)

      // Already claimed: a second payout for the run is refused, and the
      // stranger cannot be paid for it at all.
      const again = (partnerId: string, quantity = 8) =>
        api()
          .post(
            "/admin/payment-submissions",
            {
              partner_id: partnerId,
              design_ids: [row.design_id],
              quantities: { [row.design_id]: quantity },
              unit_amounts: { [row.design_id]: 1200 },
              production_run_ids: { [row.design_id]: [runId] },
            },
            adminHeaders
          )
          .catch(fail)
      expect((await again(maker.id)).status).toBe(400)
      expect((await again(stranger.id)).status).toBe(400)
      // #3095 — and the 2 rejected pieces can't be billed by hand either: all
      // 10 ordered are accounted for (8 made + 2 rejected), so nothing is left.
      expect((await again(maker.id, 2)).status).toBe(400)

      // Staff send the draft for review and approve it (bank details first).
      const submitted = await api().post(`/admin/payment-submissions/${draftId}/submit`, {}, adminHeaders).catch(fail)
      expect(submitted.status).toBe(200)
      expect(await submissionStatus(draftId)).toBe("Pending")
      expect((await review(draftId, { action: "approve" })).status).toBe(400)
      await addBankAccount(maker.id)
      expect((await review(draftId, { action: "approve" })).status).toBe(200)
      expect(await submissionStatus(draftId)).toBe("Approved")
      expect((await again(maker.id)).status).toBe(400)
    })

  })
})
