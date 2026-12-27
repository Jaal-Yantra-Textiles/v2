import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { networkOnly } from "../lib/instance-profile"
import { createPartnerNotification } from "../lib/notifications/create-partner-notification"
import { PRODUCER_RECEIVED_GOODS_EVENT } from "../workflows/production-runs/producer-receive-goods"

/**
 * The producer counted the maker's pieces in: the maker hears it, once per
 * transfer. Emitted by `producerReceiveGoodsWorkflow` only after it succeeded.
 */
async function producerReceivedGoods({
  event: { data },
  container,
}: SubscriberArgs<{ run_id: string; transfer_id: string; maker_partner_id: string; received_quantity: number }>) {
  if (!data?.maker_partner_id) return
  await createPartnerNotification(container as any, {
    partner_id: data.maker_partner_id,
    title: "The producer received your pieces",
    description: `${data.received_quantity} piece(s) were counted in by the producer.`,
    url: `/production-runs/${data.run_id}`,
    resource_type: "production_run",
    resource_id: data.run_id,
    trigger_type: "producer_received_goods",
    idempotency_key: `producer_received_goods:${data.transfer_id}`,
  } as any).catch(() => null)
}

export default networkOnly(producerReceivedGoods)

export const config: SubscriberConfig = { event: PRODUCER_RECEIVED_GOODS_EVENT }
