import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * A bounce used to be invisible (2026-12-03): Resend reported a hard bounce
 * two seconds after order #5024's confirmation went out (a mistyped address), we suppressed the address, and the notification row
 * still read "success". Nobody knew a paying customer had no confirmation.
 *
 * Now the bounce is matched to the exact email we sent (Resend's
 * `data.email_id` is our notification's `external_id`): a hard bounce or a
 * spam complaint marks it failed, and every bounce posts to the admin feed.
 */

export type BounceReason = "hard_bounce" | "soft_bounce" | "spam_complaint" | string

const TEMPLATE_NAMES: Record<string, string> = {
  "order-placed": "order confirmation",
  "order-shipped": "shipping update",
  "order-canceled": "order cancellation",
  "order-refunded": "refund email",
  "order-payment-link": "payment link",
  "design-order-cancelled": "design order cancellation",
  "partner-created-from-admin": "partner invite",
  "partner-order-placed": "new-order alert to the partner",
}

/** PURE — the feed alert for a bounce, in plain words. */
export function bounceAlert(
  template: string | null | undefined,
  to: string,
  reason: BounceReason
): { title: string; description: string; marks_failed: boolean } {
  const what = (template && TEMPLATE_NAMES[template]) || (template ? `"${template}" email` : "an email")
  const marksFailed = reason === "hard_bounce" || reason === "spam_complaint"
  if (reason === "spam_complaint") {
    return {
      title: `Marked as spam: ${what} to ${to}`,
      description: `${to} reported our ${what} as spam. The address is now suppressed, so they will get no more email from us.`,
      marks_failed: true,
    }
  }
  if (reason === "soft_bounce") {
    return {
      title: `Delivery trouble: ${what} to ${to}`,
      description: `Our ${what} to ${to} soft-bounced (mailbox full or temporarily unavailable). It may still arrive; if it matters, contact them another way.`,
      marks_failed: false,
    }
  }
  return {
    title: `Bounced: ${what} to ${to}`,
    description: `Our ${what} to ${to} bounced: the address does not exist or refuses mail, so it never arrived. Check the address with the customer, correct it on the order, and send the email again.`,
    marks_failed: marksFailed,
  }
}

/**
 * Mark the sent notification failed (hard bounce / complaint) and tell the
 * admin feed. Never throws: the suppression that already happened must not
 * be undone by a failure here.
 */
export async function flagBouncedNotification(
  scope: any,
  input: { email_id: string | null | undefined; email: string; reason: BounceReason }
): Promise<{ matched: number; alerted: boolean }> {
  const logger: any = scope.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const notifications: any = scope.resolve(Modules.NOTIFICATION)
    let rows: any[] = []
    if (input.email_id) {
      rows = await notifications
        .listNotifications({ external_id: input.email_id }, { select: ["id", "template", "to", "channel", "status"] })
        .catch(() => [])
    }
    const sent = rows.filter((r) => r.channel === "email")
    const template = sent[0]?.template ?? null
    const alert = bounceAlert(template, input.email, input.reason)

    if (alert.marks_failed) {
      for (const r of sent) {
        if (r.status === "failure") continue
        await notifications.updateNotifications({ id: r.id, status: "failure" }).catch((e: any) =>
          logger.warn(`[Resend Events] could not mark ${r.id} failed: ${e?.message ?? e}`)
        )
      }
    }

    await notifications.createNotifications([
      {
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: { title: alert.title, description: alert.description },
      },
    ])
    return { matched: sent.length, alerted: true }
  } catch (e: any) {
    logger.warn(`[Resend Events] bounce alert failed for ${input.email}: ${e?.message ?? e}`)
    return { matched: 0, alerted: false }
  }
}
