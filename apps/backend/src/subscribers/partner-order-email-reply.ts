import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOnly } from "../lib/instance-profile"
import { savePartnerOrderReply } from "../lib/partner-order-reply"

/**
 * A partner's reply to our order email is saved on the order the moment the
 * email is stored, by plain matching (lib/partner-order-reply.ts). It does not
 * wait for a visual flow to be switched on or for an AI step to answer.
 * Every other email is left alone here.
 */
async function partnerOrderEmailReplyHandler({ event, container }: SubscriberArgs<{ id?: string }>) {
  const id = event.data?.id
  if (!id) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const result = await savePartnerOrderReply(container, id)
    if (result.outcome !== "not_a_reply") {
      logger.info(`[partner-order-reply] ${id}: ${result.outcome}`)
    }
  } catch (e: any) {
    logger.error(`[partner-order-reply] ${id} failed: ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = {
  event: "inbound_emails.inbound-email.created",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(partnerOrderEmailReplyHandler)
