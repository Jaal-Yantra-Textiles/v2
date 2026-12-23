import {
  SubscriberArgs,
  type SubscriberConfig,
} from "@medusajs/framework"

import { buildResetUrl, resolveCustomerResetOrigin } from "../lib/auth/customer-reset-link"
import { sendPasswordResetWorkflow } from "../workflows/email/send-notification-email"

/**
 * Where each actor's reset link lands. Every app has its own
 * `/reset-password` page that calls `updateProvider(<actor>, …)`, so a link
 * to the wrong app cannot work: the admin page would try to reset a `user`
 * with an investor's token.
 *
 * `customer` here is the MAIN store only. A customer who asked from a
 * partner's store is sent back to that store: see
 * `resolveCustomerResetOrigin` (lib/auth/customer-reset-link.ts).
 */
export const resetUrlPrefixFor = (actorType: string): string => {
  switch (actorType) {
    case "customer":
      return "https://cicilabel.com"
    case "partner":
      return "https://partner.jaalyantra.com"
    case "investor":
      return "https://invest.jaalyantra.com"
    default:
      return "https://v3.jaalyantra.com/app"
  }
}

export default async function resetPasswordTokenHandler({
  event: { data: {
    entity_id: email,
    token,
    actor_type,
    metadata,
  } },
  container,
}: SubscriberArgs<{
  entity_id: string
  token: string
  actor_type: string
  metadata?: Record<string, unknown> | null
}>) {
  let origin = resetUrlPrefixFor(actor_type)
  let storeName: string | null = null
  if (actor_type === "customer") {
    const resolved = await resolveCustomerResetOrigin(container, metadata)
    origin = resolved.origin
    storeName = resolved.store_name
  }

  // Execute the password reset email workflow
  await sendPasswordResetWorkflow(container).run({
    input: {
      email,
      resetUrl: buildResetUrl(origin, token, email),
      storeName,
    },
  })
}

export const config: SubscriberConfig = {
  event: "auth.password_reset",
}
