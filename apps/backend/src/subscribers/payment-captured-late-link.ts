import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, PaymentEvents } from "@medusajs/framework/utils"

import { reviewLatePayment } from "../lib/payments/order-link-refresh"

/** Money that arrives on a replaced payment link: say what is still owed. */
export default async function paymentCapturedLateLink({ event, container }: SubscriberArgs<{ id?: string }>) {
  if (!event.data?.id) return
  try {
    await reviewLatePayment(container, event.data.id)
  } catch (e: any) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.error(`[payment-link] payment ${event.data.id} could not be checked against its link: ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = { event: PaymentEvents.CAPTURED }
