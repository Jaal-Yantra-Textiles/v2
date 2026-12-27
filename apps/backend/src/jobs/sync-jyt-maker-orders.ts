import type { MedusaContainer } from "@medusajs/framework/types"

import { sweepMakerOrders } from "../lib/jyt-maker-fulfilment"
import { receiveMakerStock } from "../lib/jyt-maker-stock"
import { sweepOrderReferrals } from "../lib/jyt-order-referral"
import { syncSharedProducts } from "../lib/jyt-link-share-products"
import { sendNetworkStatus } from "../lib/jyt-network"
import { syncProductionJobs } from "../lib/jyt-production-link"
import { installStoreEmailTemplates } from "../lib/store-email-templates/install"

/**
 * #3062 — on a dedicated instance, every 10 minutes: send JYT any order with
 * maker lines it has not received yet, withdraw cancelled ones, and read how
 * the rest are going (released, label booked, shipped, delivered), putting
 * the maker's parcel on the buyer's order. Then two smaller catch-ups: tell
 * JYT about a referral code it never heard of, and add stock the seller
 * bought from a maker once it is delivered, and keep the products the
 * seller shares with JYT up to date (#3090). A no-op where the link is not set
 * up. Each part is on its own: one failing never stops the others.
 */
export default async function syncJytMakerOrdersJob(container: MedusaContainer) {
  const logger: any = container.resolve("logger")
  const part = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run()
    } catch (e: any) {
      logger?.warn?.(`[jyt-link] ${name} failed: ${e?.message || e}`)
      return null
    }
  }
  const orders = await part("maker orders", () => sweepMakerOrders(container))
  const referrals = await part("referral reports", () => sweepOrderReferrals(container))
  const stock = await part("stock received", () => receiveMakerStock(container))
  // #3090 the products the seller shares with JYT (only when they switched it on).
  const network = await part("network status", () => sendNetworkStatus(container))
  const listings = await part("shared products", () => syncSharedProducts(container))
  // #343 a dedicated store's own emails: install any that are missing (never
  // replaces a row). A no-op on JYT. Runs within 10 minutes of a boot.
  const emails = await part("store email templates", () => installStoreEmailTemplates(container))
  // #3062 slice 4 — where the store's production jobs on JYT stand (emits
  // production.status_changed / quality_check_due / goods_shipped / goods_received).
  const production = await part("production jobs", () => syncProductionJobs(container))
  return { orders, referrals, stock, network, listings, emails, production }
}

export const config = {
  name: "sync-jyt-maker-orders",
  schedule: "*/10 * * * *",
}
