import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, PaymentEvents } from "@medusajs/framework/utils"

import { confirmEnquiryDeposit } from "../lib/buying-requests/deposit"
import { depositForCollection } from "../lib/buying-requests/deposit-lookup"
import { networkOnly } from "../lib/instance-profile"

/** The deposit on a buying request arrived: give the request to the shop's partner (#2984). */
async function paymentCapturedEnquiryDeposit({ event, container }: SubscriberArgs<{ id?: string }>) {
  if (!event.data?.id) return
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "payment",
      fields: ["id", "payment_collection_id"],
      filters: { id: event.data.id },
    })
    const deposit = await depositForCollection(container, data?.[0]?.payment_collection_id)
    if (deposit) await confirmEnquiryDeposit(container, deposit.id)
  } catch (e: any) {
    // The hourly job confirms it later.
    ;(container.resolve(ContainerRegistrationKeys.LOGGER) as any).error(
      `[buying-request] payment ${event.data.id} not checked against a deposit: ${e?.message ?? e}`
    )
  }
}

export const config: SubscriberConfig = { event: PaymentEvents.CAPTURED }

export default networkOnly(paymentCapturedEnquiryDeposit)
