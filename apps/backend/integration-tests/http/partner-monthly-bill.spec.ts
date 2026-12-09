import { Modules } from "@medusajs/framework/utils"
import type { IOrderModuleService } from "@medusajs/types"

import { setupSharedTestSuite, getSharedTestEnv } from "./shared-test-setup"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_BILLING_MODULE } from "../../src/modules/partner_billing"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"

jest.setTimeout(120 * 1000)

/**
 * #2732 — the monthly partner bill, end to end against the database:
 * grant an offer over HTTP, preview the December bill, apply it, and read
 * back what it claimed. A JYT-collected sale's fee must stay out of the bill.
 */
setupSharedTestSuite(() => {
  describe("monthly partner bill (#2732)", () => {
    let adminHeaders: { headers: Record<string, string> }

    beforeAll(async () => {
      const { api, getContainer } = getSharedTestEnv()
      await createAdminUser(getContainer())
      adminHeaders = await getAuthHeaders(api)
    })

    async function createPartner(unique: number) {
      const { api } = getSharedTestEnv()
      const email = `monthly-bill-${unique}@jyt.test`
      const password = "supersecret"
      await api.post("/auth/partner/emailpass/register", { email, password })
      const login = await api.post("/auth/partner/emailpass", { email, password })
      const res = await api.post(
        "/partners",
        {
          name: `Monthly Bill ${unique}`,
          handle: `monthly-bill-${unique}`,
          admin: { email, first_name: "Test", last_name: "Partner" },
        },
        { headers: { Authorization: `Bearer ${login.data.token}` } }
      )
      expect(res.status).toBe(200)
      return res.data.partner.id as string
    }

    it("bills a December renewal, applies 2 free months once, and never bills a JYT-collected fee", async () => {
      const { api, getContainer } = getSharedTestEnv()
      const container = getContainer()
      const unique = Date.now()
      const partnerId = await createPartner(unique)

      const plans: any = container.resolve(PARTNER_PLAN_MODULE)
      const billing: any = container.resolve(PARTNER_BILLING_MODULE)

      // A paid monthly plan whose renewal fell on 15 Dec 2026 and is pending.
      const plan = await plans.createPartnerPlans({
        name: "Own payment account (test)",
        slug: `own-account-test-${unique}`,
        price: 1000,
        currency_code: "inr",
        interval: "monthly",
        is_active: true,
        features: {},
      })
      // The partner signup may already have assigned the free plan; cancel it
      // so this partner has exactly one paid subscription.
      const pre: any[] = await plans.listPartnerSubscriptions({ partner_id: partnerId })
      for (const s of pre) await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
      const sub = await plans.createPartnerSubscriptions({
        partner_id: partnerId,
        plan_id: plan.id,
        status: "past_due",
        payment_provider: "manual",
        current_period_start: new Date("2026-11-15T00:00:00Z"),
        current_period_end: new Date("2026-12-15T00:00:00Z"),
      })
      const renewal = await plans.createSubscriptionPayments({
        subscription_id: sub.id,
        amount: 1000,
        currency_code: "inr",
        status: "pending",
        provider: "manual",
        period_start: new Date("2026-12-15T00:00:00Z"),
        period_end: new Date("2027-01-15T00:00:00Z"),
      })

      // A fee on a sale JYT collected (no partner payment account on it).
      const orders = container.resolve(Modules.ORDER) as IOrderModuleService
      const order: any = await orders.createOrders({
        currency_code: "inr",
        email: `monthly-bill-${unique}@jyt.test`,
        items: [{ title: "Shawl", quantity: 1, unit_price: 10000 }],
      } as any)
      const jytFee = await billing.createPartnerFees({
        partner_id: partnerId,
        order_id: order.id,
        order_total: 10000,
        currency_code: "inr",
        fee_basis: "percentage",
        fee_rate: 1700,
        fee_amount: 1700,
        fee_type: "retail_split",
        payment_gateway_bps: 200,
        payment_gateway_amount: 200,
        commission_bps: 1500,
        commission_amount: 1500,
        status: "accrued",
        accrued_at: new Date("2026-12-10T00:00:00Z"),
      })

      // 2 free months, granted over HTTP; a repeat with the same once_key is a no-op.
      const grant = {
        kind: "free_plan_months",
        value: 2,
        reason: "10 production runs",
        once_key: "ten-runs-2-free",
      }
      const g1 = await api.post(`/admin/partners/${partnerId}/billing-offers`, grant, adminHeaders)
      expect(g1.status).toBe(201)
      const g2 = await api.post(`/admin/partners/${partnerId}/billing-offers`, grant, adminHeaders)
      expect(g2.status).toBe(200)
      expect(g2.data.created).toBe(false)
      expect(g2.data.offer.id).toBe(g1.data.offer.id)

      const run = (preview: boolean) =>
        api.post(
          "/admin/ops/maintenance-jobs/generate-partner-bills/run",
          { dry_run: preview, params: { run_at: "2027-01-01T03:00:00Z", partner_ids: partnerId } },
          adminHeaders
        )

      // Preview: one bill, plan ₹1,000 waived by a free month, nothing written.
      const pv = await run(true)
      expect(pv.status).toBe(200)
      const prow = pv.data.result.changes.find((c: any) => c.note === "would_create")
      expect(prow.after).toMatchObject({ plan: 1000, fees: 0, discount: 1000, due_by_link: 0 })
      expect(await billing.listPartnerBills({ partner_id: partnerId })).toHaveLength(0)

      // Apply.
      const ap = await run(false)
      expect(ap.status).toBe(200)
      const bills: any[] = await billing.listPartnerBills({ partner_id: partnerId })
      expect(bills).toHaveLength(1)
      expect(Number(bills[0].plan_amount)).toBe(1000)
      expect(Number(bills[0].discount_amount)).toBe(1000)
      expect(Number(bills[0].amount_due)).toBe(0)
      expect(bills[0].status).toBe("paid")

      // The offer has 1 month left; the renewal is claimed by the bill.
      const offer = await billing.retrievePartnerBillingOffer(g1.data.offer.id)
      expect(offer.remaining).toBe(1)
      expect(offer.status).toBe("active")
      const pay = await plans.retrieveSubscriptionPayment(renewal.id)
      expect(pay.metadata?.bill_id).toBe(bills[0].id)

      // The JYT-collected fee was not billed.
      const fee = await billing.retrievePartnerFee(jytFee.id)
      expect(fee.status).toBe("accrued")

      // Re-running never makes a second bill.
      const again = await run(false)
      expect(again.data.result.changes.find((c: any) => c.note === "exists")).toBeTruthy()
      expect(await billing.listPartnerBills({ partner_id: partnerId })).toHaveLength(1)

      // The admin read shows both.
      const read = await api.get(`/admin/partners/${partnerId}/billing`, adminHeaders)
      expect(read.data.bills).toHaveLength(1)
      expect(read.data.offers).toHaveLength(1)
    })
  })
})
