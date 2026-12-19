/**
 * A customer who already got the "how it works" welcome email
 * (`design-assigned`) should not be walked through the process again for
 * every new design. Founder 2026-12-20: "a customer who is already there and
 * has been sent the email of how the designs work ... should only get a new
 * email saying they know how it's going to work".
 *
 * Returning = an earlier welcome actually went out to them: either a sent
 * `assigned` design notice (the queue, since 2026-12-05) or a
 * `design-assigned` row in the email log (covers everything before the queue).
 * Any read error counts as NOT returning: the full welcome is the safe default,
 * a short "you know how this works" to a first-timer is the bad mistake.
 */
import { Modules } from "@medusajs/framework/utils"

import { DESIGN_MODULE } from "../modules/designs"
import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"

export const WELCOME_TEMPLATE = "design-assigned"
export const WELCOME_BACK_TEMPLATE = "design-assigned-returning"

/** PURE. Which welcome to send. */
export function pickWelcomeTemplate(input: { hadWelcome: boolean; welcomeBackExists: boolean }): string {
  return input.hadWelcome && input.welcomeBackExists ? WELCOME_BACK_TEMPLATE : WELCOME_TEMPLATE
}

/** PURE. Did an earlier welcome go out, ignoring the notices being sent now? */
export function hadEarlierWelcome(input: {
  notices: Array<{ id: string; sent_at?: unknown }>
  excludeIds: string[]
  loggedWelcomes: number
}): boolean {
  const skip = new Set(input.excludeIds)
  return input.loggedWelcomes > 0 || input.notices.some((n) => !skip.has(n.id) && !!n.sent_at)
}

export async function chooseWelcomeTemplate(
  container: any,
  input: { customerId: string; excludeNoticeIds: string[] }
): Promise<string> {
  try {
    const designs: any = container.resolve(DESIGN_MODULE)
    const notices = await designs.listDesignNotices(
      { customer_id: input.customerId, kind: "assigned" },
      { take: 50, select: ["id", "sent_at"] }
    )

    let loggedWelcomes = 0
    const customer: any = await container.resolve(Modules.CUSTOMER).retrieveCustomer(input.customerId).catch(() => null)
    if (customer?.email) {
      const logged = await container
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ to: customer.email, template: WELCOME_TEMPLATE }, { take: 1, select: ["id"] })
        .catch(() => [])
      loggedWelcomes = (logged || []).length
    }

    const hadWelcome = hadEarlierWelcome({ notices: notices || [], excludeIds: input.excludeNoticeIds, loggedWelcomes })
    if (!hadWelcome) return WELCOME_TEMPLATE

    const welcomeBackExists = await container
      .resolve(EMAIL_TEMPLATES_MODULE)
      .getTemplateByKey(WELCOME_BACK_TEMPLATE)
      .then((t: any) => !!t && t.is_active !== false)
      .catch(() => false)
    return pickWelcomeTemplate({ hadWelcome, welcomeBackExists })
  } catch {
    return WELCOME_TEMPLATE
  }
}
