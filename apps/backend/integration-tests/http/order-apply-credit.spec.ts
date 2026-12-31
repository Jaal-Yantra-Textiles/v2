// spec pass ledger proof: temporary line, removed before review
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { mintBody, setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import {
  markSystemSessionPaidOutOfBand,
  pickTestPaymentProvider,
} from "../helpers/pick-payment-provider"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PAYMENT_SCHEDULE_MODULE } from "../../src/modules/payment_schedule"
import {
  ORDER_CREDIT_APPLIED_FROM,
  ORDER_CREDIT_APPLIED_HTML,
  ORDER_CREDIT_APPLIED_SUBJECT,
} from "../../src/lib/payments/order-credit-applied-template"

jest.setTimeout(180 * 1000)

/**
 * #176 — apply a credit for money the buyer paid outside the system.
 *
 * A deposit order is placed and its deposit captured, so it owes the balance.
 * Preview changes nothing; an apply needs confirm; a credit above what is owed
 * is refused; a confirmed credit books a credit line, lowers what is owed AND
 * the schedule's balance, and emails the buyer; a raised balance is refused.
 */
setupSharedTestSuite(() => {
  describe("apply order credit", () => {
    let seed: QuoteFixture
    let adminHeaders: Record<string, any>
    let storeHeaders: Record<string, string>

    const container = () => getSharedTestEnv().getContainer()
    const schedules = () => container().resolve(PAYMENT_SCHEDULE_MODULE) as any

    beforeAll(async () => {
      const { api, getContainer } = getSharedTestEnv()
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
      seed = await setupQuoteFixture(api, getContainer)
      storeHeaders = { "x-publishable-api-key": seed.publishableKey }
    })

    const placedDepositOrder = async () => {
      const { api } = getSharedTestEnv()
      const minted = (
        await api.post(
          "/partners/quotes",
          mintBody(seed, {
            buyer_email: `credit-${seed.unique}-${Date.now()}@jaalyantra.test`,
            deposit_pct: 30,
          }),
          { headers: seed.headers }
        )
      ).data
      const accepted = await api.post(
        `/store/b2b/quotes/${minted.token}/accept`,
        {
          shipping_address: {
            first_name: "Rune",
            last_name: "Buyer",
            address_1: "9 Marine Drive",
            city: "Mumbai",
            province: "MH",
            postal_code: "400001",
            country_code: "in",
            phone: "+919000000000",
          },
        },
        { headers: storeHeaders }
      )
      const cartId = accepted.data.acceptance?.cart_id
      const payColl = await api.post(
        "/store/payment-collections",
        { cart_id: cartId },
        { headers: storeHeaders }
      )
      const collection = payColl.data.payment_collection
      const providers = (
        await api.get(`/store/payment-providers?region_id=${seed.regionId}`, {
          headers: storeHeaders,
        })
      ).data.payment_providers
      await api.post(
        `/store/payment-collections/${collection.id}/payment-sessions`,
        { provider_id: pickTestPaymentProvider(providers)!.id },
        { headers: storeHeaders }
      )
      await markSystemSessionPaidOutOfBand(container(), collection.id)
      const complete = await api.post(`/store/carts/${cartId}/complete`, {}, {
        headers: storeHeaders,
      })
      const orderId = complete.data.order.id as string

      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data: paid } = await query.graph({
        entity: "order",
        fields: ["id", "payment_collections.payments.id", "payment_collections.payments.amount"],
        filters: { id: orderId },
      })
      const payments = (paid[0].payment_collections ?? []).flatMap((c: any) => c.payments ?? [])
      for (const p of payments) {
        await api.post(`/admin/payments/${p.id}/capture`, {}, adminHeaders)
      }
      for (let i = 0; i < 40; i++) {
        const s = await schedules().findByOrderId(orderId)
        if (s?.deposit_status === "paid") break
        await new Promise((r) => setTimeout(r, 250))
      }
      return { orderId, payment: payments[0] }
    }

    const orderMetadata = async (orderId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["id", "metadata"],
        filters: { id: orderId },
      })
      return data[0]?.metadata ?? {}
    }

    const readOrder = async (orderId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["id", "total", "summary", "metadata", "credit_lines.id", "credit_lines.amount", "credit_lines.reference", "credit_lines.reference_id"],
        filters: { id: orderId },
      })
      return data[0]
    }
    const owed = (o: any) => Math.round(Number(o.summary?.pending_difference) * 100) / 100
    const creditMails = async (orderId: string) => {
      const notifications: any = container().resolve(Modules.NOTIFICATION)
      return (await notifications.listNotifications({ template: "order-credit-applied" })).filter(
        (n: any) => n.data?.order_id === orderId
      )
    }

    it("previews without changing anything, refuses unconfirmed and oversized credits, then applies", async () => {
      const { api } = getSharedTestEnv()
      const { orderId } = await placedDepositOrder()
      const url = `/admin/orders/${orderId}/apply-credit`

      const before = await readOrder(orderId)
      const owedBefore = owed(before)
      const schedBefore = await schedules().findByOrderId(orderId)
      const balanceBefore = Number(schedBefore.balance_amount)
      const totalDueBefore = Number(schedBefore.total_due)
      expect(owedBefore).toBeGreaterThan(10)
      expect(schedBefore.balance_status).toBe("not_due")

      const reason = "Paid directly by bank transfer"

      // Preview: amounts and rendered email, nothing written, nothing sent.
      const preview = await api.post(url, { amount: 10, reason, preview: true }, adminHeaders)
      expect(preview.status).toBe(200)
      expect(preview.data.applied).toBe(false)
      expect(preview.data.owed_before).toBe(owedBefore)
      expect(preview.data.owed_after).toBe(Math.round((owedBefore - 10) * 100) / 100)
      expect(preview.data.schedule_change.balance_amount).toEqual({
        before: balanceBefore,
        after: Math.round((balanceBefore - 10) * 100) / 100,
      })
      expect(preview.data.email.to).toMatch(/@jaalyantra\.test$/)
      expect(preview.data.email.template_source).toBe("repo")
      expect(preview.data.email.subject).toContain("off order #")
      expect(preview.data.email.html).toContain(reason)

      const afterPreview = await readOrder(orderId)
      expect(afterPreview.credit_lines ?? []).toHaveLength((before.credit_lines ?? []).length)
      expect(owed(afterPreview)).toBe(owedBefore)
      expect(Number((await schedules().findByOrderId(orderId)).balance_amount)).toBe(balanceBefore)
      expect(await creditMails(orderId)).toHaveLength(0)

      // Without confirm: refused.
      const unconfirmed = await api.post(url, { amount: 10, reason }, adminHeaders).catch((e: any) => e.response)
      expect(unconfirmed.status).toBe(400)
      expect(unconfirmed.data.message).toMatch(/confirm:true/)

      // More than is owed: refused, even with confirm.
      const tooMuch = await api
        .post(url, { amount: owedBefore + 1, reason, confirm: true }, adminHeaders)
        .catch((e: any) => e.response)
      expect(tooMuch.status).toBe(400)
      expect(tooMuch.data.message).toMatch(/more than/)

      // Unknown fields are rejected by the validator.
      const stray = await api
        .post(url, { amount: 10, reason, preview: true, bogus: 1 }, adminHeaders)
        .catch((e: any) => e.response)
      expect(stray.status).toBe(400)

      const stillBefore = await readOrder(orderId)
      expect(stillBefore.credit_lines ?? []).toHaveLength((before.credit_lines ?? []).length)

      // The send renders through the live template row (as the refund email
      // does); the preview above used the code copy because none existed yet.
      await api.post(
        "/admin/email-templates",
        {
          name: "Order Credit Applied",
          template_key: "order-credit-applied",
          subject: ORDER_CREDIT_APPLIED_SUBJECT,
          html_content: ORDER_CREDIT_APPLIED_HTML,
          from: ORDER_CREDIT_APPLIED_FROM,
          variables: { credit_amount: "credit" },
          template_type: "transactional",
        },
        adminHeaders
      )

      // Apply.
      const applied = await api.post(url, { amount: 10, reason, confirm: true }, adminHeaders)
      expect(applied.status).toBe(200)
      expect(applied.data.applied).toBe(true)
      expect(applied.data.warnings).toEqual([])
      expect(applied.data.owed_after).toBe(Math.round((owedBefore - 10) * 100) / 100)
      expect(applied.data.credit_line).toMatchObject({ amount: 10, reference: "order", reference_id: orderId })
      expect(applied.data.email.sent).toBe(true)

      // Read the rows back.
      const after = await readOrder(orderId)
      expect(owed(after)).toBe(Math.round((owedBefore - 10) * 100) / 100)
      expect((after.credit_lines ?? []).length).toBe((before.credit_lines ?? []).length + 1)
      const sched = await schedules().findByOrderId(orderId)
      expect(Number(sched.balance_amount)).toBe(Math.round((balanceBefore - 10) * 100) / 100)
      expect(Number(sched.total_due)).toBe(Math.round((totalDueBefore - 10) * 100) / 100)
      expect(sched.balance_status).toBe("not_due")
      expect(after.metadata.credits_applied).toHaveLength(1)
      expect(after.metadata.credits_applied[0]).toMatchObject({ amount: 10, reason })
      expect(after.metadata.credit_emails_sent).toHaveLength(1)
      expect(await creditMails(orderId)).toHaveLength(1)

      // A raised balance (a link for the old amount is out): refused.
      await schedules().updatePaymentSchedules({ id: sched.id, balance_status: "due" })
      const raised = await api
        .post(url, { amount: 5, reason, confirm: true }, adminHeaders)
        .catch((e: any) => e.response)
      expect(raised.status).toBe(400)
      expect(raised.data.message).toMatch(/already been raised/)
      expect(((await readOrder(orderId)).credit_lines ?? []).length).toBe((after.credit_lines ?? []).length)
    })
  })
})
