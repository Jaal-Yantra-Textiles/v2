import type { MedusaContainer } from "@medusajs/framework/types"

import { isStoreInstance } from "../instance-profile"
import { storeEmailBranding, type StoreEmailBranding } from "./branding"

/**
 * On a dedicated store, the `store` variables every email renders with, and
 * the address a buyer's reply should reach. Null on JYT (its templates do not
 * use them) and when the lookup fails — an email is never held up by it.
 */
export async function storeEmailSendContext(
  container: MedusaContainer
): Promise<{ store: StoreEmailBranding; reply_to: string | null } | null> {
  if (!isStoreInstance()) return null
  try {
    const store = await storeEmailBranding(container)
    return { store, reply_to: store.support_email }
  } catch (e: any) {
    try {
      ;(container.resolve("logger") as any)?.warn?.(`[store-emails] branding lookup failed: ${e?.message ?? e}`)
    } catch {
      // no logger
    }
    return null
  }
}
