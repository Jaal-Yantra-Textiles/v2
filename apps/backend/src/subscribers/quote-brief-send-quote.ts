import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"

import { autoQuoteBrief, BRIEF_AUTO_QUOTE_EVENT } from "../lib/quotes/auto-quote"

/** #2608: the buyer sent a brief whose quote may go by itself. */
export default async function quoteBriefSendQuote({ event, container }: SubscriberArgs<{ id: string }>) {
  await autoQuoteBrief(container as any, event.data.id)
}

export const config: SubscriberConfig = {
  event: BRIEF_AUTO_QUOTE_EVENT,
  context: { subscriberId: "quote-brief-send-quote" },
}
