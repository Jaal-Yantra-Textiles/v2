import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_BILLING_MODULE } from "../../src/modules/partner_billing"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { chasePartnerBills, settlePartnerBillFromPayu } from "../../src/lib/partner-bill-payment"
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import checkSubscriptionExpiry from "../../src/jobs/check-subscription-expiry"

jest.setTimeout(120 * 1000)

/**
 * #2732 PR B — a monthly bill gets paid (or does not), against the database:
 * the overdue bill pauses the plan; paying it (PayU webhook, verified)
 * completes the renewal and switches the plan back on; a second webhook
 * records nothing twice; staff can mark a bank-paid bill with a reference.
 */
setupSharedTestSuite(() => {
  describe("monthly partner bill — getting paid (#2732)", () => {
    let adminHeaders: { headers: Record<string, string> }

    beforeAll(async () => {
      const { api, getContainer } = getSharedTestEnv()
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    async function partnerWithBill(unique: number) {
      const { api, getContainer } = getSharedTestEnv()
      const container = getContainer()
      const email = `bill-pay-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: "supersecret" })
      const login = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })
      const created = await api.post(
        "/partners",
        { name: `Bill Pay ${unique}`, handle: `bill-pay-${unique}`, admin: { email, first_name: "Asha", last_name: "P" } },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      const partnerId = created.data.partner.id as string
      // The first token predates the partner; a fresh login carries the partner as actor.
      const relogin = await api.post("/auth/partner/emailpass", { email, password: "supersecret" })

      const plans: any = container.resolve(PARTNER_PLAN_MODULE)
      const billing: any = container.resolve(PARTNER_BILLING_MODULE)
      for (const s of await plans.listPartnerSubscriptions({ partner_id: partnerId })) {
        await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
      }
      const plan = await plans.createPartnerPlans({
        name: "Own payment account (pay test)",
        slug: `own-account-pay-${unique}`,
        price: 1000,
        currency_code: "inr",
        interval: "monthly",
        is_active: true,
        features: {},
      })
      const sub = await plans.createPartnerSubscriptions({
        partner_id: partnerId,
        plan_id: plan.id,
        status: "active",
        payment_provider: "manual",
        current_period_start: new Date("2026-12-15T00:00:00Z"),
        current_period_end: new Date("2027-01-15T00:00:00Z"),
      })
      const renewal = await plans.createSubscriptionPayments({
        subscription_id: sub.id,
        amount: 1000,
        currency_code: "inr",
        status: "pending",
        provider: "manual",
        period_start: new Date("2027-01-15T00:00:00Z"),
        period_end: new Date("2027-02-15T00:00:00Z"),
      })
      const sentAt = new Date("2027-01-01T03:30:00Z")
      const bill = await billing.createPartnerBills({
        partner_id: partnerId,
        period_start: new Date("2026-12-01T00:00:00Z"),
        period_end: new Date("2027-01-01T00:00:00Z"),
        status: "open",
        plan_amount: 1000,
        fees_amount: 0,
        discount_amount: 0,
        deducted_amount: 0,
        amount_due: 1000,
        lines: [{ type: "plan", label: "Plan", amount: 1000 }],
        subscription_id: sub.id,
        sent_at: sentAt,
        payment_url: "https://u.payu.in/test",
        payment_reference: `inv-test-${unique}`,
      })
      await plans.updateSubscriptionPayments({ id: renewal.id, metadata: { bill_id: bill.id } })
      return { partnerId, sub, renewal, bill, sentAt, token: relogin.data.token as string }
    }

    it("an overdue bill pauses the plan; the PayU payment switches it back on, once", async () => {
      const container = getSharedTestEnv().getContainer()
      const plans: any = container.resolve(PARTNER_PLAN_MODULE)
      const billing: any = container.resolve(PARTNER_BILLING_MODULE)
      const { sub, renewal, bill, sentAt } = await partnerWithBill(Date.now())

      // Day 14: overdue → the plan pauses (dry run first changes nothing).
      const day14 = new Date(sentAt.getTime() + 14 * 86400000)
      const preview = await chasePartnerBills(container, { now: day14, dryRun: true })
      expect(preview.find((r) => r.bill_id === bill.id)).toMatchObject({ stage: "overdue", plan: "active → past_due" })
      expect((await plans.retrievePartnerSubscription(sub.id)).status).toBe("active")

      await chasePartnerBills(container, { now: day14 })
      const paused = await plans.retrievePartnerSubscription(sub.id)
      expect(paused.status).toBe("past_due")
      expect(paused.metadata?.billing).toBe("monthly_bill")

      // A webhook PayU does not confirm records nothing.
      const refused = await settlePartnerBillFromPayu(container, bill.id, { txnid: "t-1" }, {
        verifyTransaction: async () => ({ paid: false } as any),
        verifyInvoice: async () => ({ paid: false }),
      })
      expect(refused.reason).toBe("not_verified")
      expect((await billing.retrievePartnerBill(bill.id)).status).toBe("open")

      // The real one, through the shared link webhook.
      const verified = { verifyTransaction: async (_t: string, _m?: number, ref?: string) => ({ paid: true, raw: { udf1: ref } } as any) }
      const payload = { udf1: `ptbill:${bill.id}`, txnid: "t-2", status: "success" }
      const first = await processPayuLinkWebhook(container, payload, verified as any)
      expect(first).toMatchObject({ completed: true, reason: "paid" })

      const paid = await billing.retrievePartnerBill(bill.id)
      expect(paid.status).toBe("paid")
      expect(paid.payment_reference).toBe("t-2")
      expect((await plans.retrieveSubscriptionPayment(renewal.id)).status).toBe("completed")
      const back = await plans.retrievePartnerSubscription(sub.id)
      expect(back.status).toBe("active")
      expect(new Date(back.current_period_end).toISOString()).toBe("2027-02-15T00:00:00.000Z")

      // PayU's second webhook: nothing recorded twice.
      const second = await processPayuLinkWebhook(container, payload, verified as any)
      expect(second.reason).toBe("already_paid")
      const payments = await plans.listSubscriptionPayments({ subscription_id: sub.id })
      expect(payments.filter((p: any) => p.status === "completed")).toHaveLength(1)
    })

    it("staff mark a bank-paid bill with a reference; the send route previews without sending", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const { partnerId, renewal, bill } = await partnerWithBill(Date.now() + 1)

      const pv = await api.post(`/admin/partners/${partnerId}/billing/${bill.id}/send`, { preview: true }, adminHeaders)
      expect(pv.status).toBe(200)
      expect(pv.data.result.subject).toMatch(/December 2026/)
      expect(pv.data.result.sent).toBe(false)

      const noRef = await api
        .post(`/admin/partners/${partnerId}/billing/${bill.id}/mark-paid`, {}, adminHeaders)
        .catch((e: any) => e.response)
      expect(noRef.status).toBe(400)

      const ok = await api.post(
        `/admin/partners/${partnerId}/billing/${bill.id}/mark-paid`,
        { reference: "UTR123456" },
        adminHeaders
      )
      expect(ok.status).toBe(200)
      expect(ok.data.bill.status).toBe("paid")
      expect(ok.data.bill.payment_reference).toBe("UTR123456")
      expect((await plans.retrieveSubscriptionPayment(renewal.id)).status).toBe("completed")
    })

    it("at its renewal date a paid plan rolls on, with the renewal pending for the bill", async () => {
      const container = getSharedTestEnv().getContainer()
      const plans: any = container.resolve(PARTNER_PLAN_MODULE)
      const { sub } = await partnerWithBill(Date.now() + 2)
      const endedAt = new Date(Date.now() - 2 * 86400000)
      await plans.updatePartnerSubscriptions({ id: sub.id, status: "active", current_period_end: endedAt })

      await checkSubscriptionExpiry(container as any)

      const after = await plans.retrievePartnerSubscription(sub.id)
      expect(after.status).toBe("active")
      expect(after.metadata?.billing).toBe("monthly_bill")
      expect(new Date(after.current_period_start).toISOString()).toBe(endedAt.toISOString())
      expect(new Date(after.current_period_end).getTime()).toBeGreaterThan(Date.now())
      const pending = (await plans.listSubscriptionPayments({ subscription_id: sub.id, status: "pending" }))
        .filter((p: any) => new Date(p.period_start).toISOString() === endedAt.toISOString())
      expect(pending).toHaveLength(1)
      expect(Number(pending[0].amount)).toBe(1000)
    })

    it("a partner reads only their own bills and offers, with the Pay link only while open", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const billing: any = getContainer().resolve(PARTNER_BILLING_MODULE)
      const mine = await partnerWithBill(Date.now() + 3)
      const other = await partnerWithBill(Date.now() + 4)
      await billing.createPartnerBills({
        partner_id: mine.partnerId,
        period_start: new Date("2026-11-01T00:00:00Z"),
        period_end: new Date("2026-12-01T00:00:00Z"),
        status: "void",
        plan_amount: 0, fees_amount: 0, discount_amount: 0, deducted_amount: 0, amount_due: 0,
        lines: [],
      })
      await billing.createPartnerBillingOffers({
        partner_id: mine.partnerId, kind: "free_plan_months", value: 2, remaining: 2,
        status: "active", reason: "10 production runs completed", source: "visual_flow",
      })

      const res = await api.get("/partners/billing", { headers: { Authorization: `Bearer ${mine.token}` } })
      expect(res.status).toBe(200)
      expect(res.data.bills.map((b: any) => b.id)).toEqual([mine.bill.id]) // void hidden, other's absent
      expect(res.data.bills[0]).toMatchObject({ status: "open", amount_due: 1000, pay_url: "https://u.payu.in/test" })
      expect(res.data.bills[0].metadata).toBeUndefined()
      expect(res.data.offers).toEqual([
        expect.objectContaining({ kind: "free_plan_months", value: 2, remaining: 2, status: "active" }),
      ])

      await api.post(
        `/admin/partners/${mine.partnerId}/billing/${mine.bill.id}/mark-paid`,
        { reference: "UTR-P1" },
        adminHeaders
      )
      const after = await api.get("/partners/billing", { headers: { Authorization: `Bearer ${mine.token}` } })
      expect(after.data.bills[0]).toMatchObject({ status: "paid", pay_url: null })

      const theirs = await api.get("/partners/billing", { headers: { Authorization: `Bearer ${other.token}` } })
      expect(theirs.data.bills.map((b: any) => b.id)).toEqual([other.bill.id])
      expect(theirs.data.offers).toEqual([])
    })
  })
})
