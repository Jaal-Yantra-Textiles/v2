import { MedusaContainer } from "@medusajs/framework/types"
import { PARTNER_PLAN_MODULE } from "../modules/partner-plan"
import PartnerPlanService from "../modules/partner-plan/service"
import {
  SubscriptionStatus,
  SubscriptionPaymentStatus,
  PaymentProvider,
} from "../modules/partner-plan/types"
import {
  alreadyReminded,
  renewalReminderStage,
  sendRenewalReminder,
  MONTHLY_BILL_BILLING,
} from "../lib/partner-plan-renewal-email"
import { nextPeriodEnd, rollPaidPlanForward } from "../lib/partner-plan-period"
import { networkOnly } from "../lib/instance-profile"

/**
 * Subscription Renewal & Expiry Check
 *
 * Runs daily at midnight to:
 * 1. Auto-renew free plan subscriptions
 * 2. Roll a paid plan into its next period at the renewal date, with a
 *    pending renewal the monthly partner bill collects (#2732, postpaid)
 * 3. Expire subscriptions that are past_due for 7+ days (legacy prepaid ones;
 *    a monthly-bill plan is paused / ended by chase-partner-bills)
 * 4. Email the partner about a paid plan: renewing soon, payment due, last
 *    reminder, ended (#2732 — until then all of the above happened silently)
 */
async function checkSubscriptionExpiry(
  container: MedusaContainer
) {
  const logger = container.resolve("logger")
  const service: PartnerPlanService = container.resolve(PARTNER_PLAN_MODULE)

  try {
    const now = new Date()

    const [subscriptions] = await service.listAndCountPartnerSubscriptions(
      {},
      { take: 500, relations: ["plan", "payments"] }
    )

    let renewed = 0
    let rolled = 0
    let expired = 0

    for (const sub of subscriptions) {
      if (sub.status !== SubscriptionStatus.ACTIVE && sub.status !== SubscriptionStatus.PAST_DUE) {
        continue
      }

      if (!sub.current_period_end || new Date(sub.current_period_end) > now) {
        continue // Not due yet
      }

      const plan = sub.plan as any

      // Free plans — auto-renew silently
      if (plan && plan.price === 0) {
        const newEnd = nextPeriodEnd(now, plan?.interval)

        await service.updatePartnerSubscriptions({
          id: sub.id,
          status: SubscriptionStatus.ACTIVE,
          current_period_start: now,
          current_period_end: newEnd,
        })

        // Record a $0 payment record
        await service.createSubscriptionPayments({
          subscription_id: sub.id,
          amount: 0,
          currency_code: plan.currency_code || "inr",
          status: SubscriptionPaymentStatus.COMPLETED,
          provider: PaymentProvider.MANUAL,
          period_start: now,
          period_end: newEnd,
          paid_at: now,
        })

        renewed++
        continue
      }

      // Paid plans — check if already past_due
      if (sub.status === SubscriptionStatus.PAST_DUE) {
        // If past_due for more than 7 days, expire
        const periodEnd = new Date(sub.current_period_end)
        const daysPastDue = Math.floor(
          (now.getTime() - periodEnd.getTime()) / (1000 * 60 * 60 * 24)
        )

        if (daysPastDue > 7) {
          await service.updatePartnerSubscriptions({
            id: sub.id,
            status: SubscriptionStatus.EXPIRED,
          })
          expired++
        }
        continue
      }

      // Active paid plan at its renewal date (#2732): POSTPAID. The plan rolls
      // into its next period and the renewal waits, pending, for the monthly
      // bill on the 1st. It pauses only if that bill goes unpaid
      // (chase-partner-bills), never on the renewal date itself.
      // current_period_end is non-null here: the loop skipped subs without one.
      const roll = rollPaidPlanForward({ current_period_end: sub.current_period_end as Date }, plan)
      await service.updatePartnerSubscriptions({
        id: sub.id,
        ...roll.subscription,
        metadata: { ...((sub as any).metadata || {}), billing: MONTHLY_BILL_BILLING },
      })
      await service.createSubscriptionPayments({
        subscription_id: sub.id,
        amount: plan.price,
        currency_code: plan.currency_code || "inr",
        status: SubscriptionPaymentStatus.PENDING,
        provider: sub.payment_provider || PaymentProvider.MANUAL,
        ...roll.payment,
      })

      rolled++
    }

    // Reminders read the state AFTER the moves above, so a plan that went
    // past_due tonight gets its "payment due" mail tonight.
    let reminded = 0
    try {
      const [current] = await service.listAndCountPartnerSubscriptions(
        { status: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE, SubscriptionStatus.EXPIRED] } as any,
        { take: 500, relations: ["plan"] }
      )
      for (const sub of current) {
        const stage = renewalReminderStage(sub, now)
        if (!stage || alreadyReminded(sub, stage)) continue
        const r = await sendRenewalReminder(container, sub, stage, {
          updateSubscription: (id, metadata) =>
            service.updatePartnerSubscriptions({ id, metadata }),
        })
        if (r.sent) reminded++
      }
    } catch (e: any) {
      logger.warn(`[subscription-check] reminders skipped: ${e?.message || e}`)
    }

    if (renewed + rolled + expired + reminded > 0) {
      logger.info(
        `[subscription-check] Renewed: ${renewed}, Rolled to next bill: ${rolled}, Expired: ${expired}, Reminded: ${reminded}`
      )
    }
  } catch (e) {
    logger.error("[subscription-check] Error:", e)
  }
}

export const config = {
  name: "check-subscription-expiry",
  schedule: "0 0 * * *", // Daily at midnight
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(checkSubscriptionExpiry)
