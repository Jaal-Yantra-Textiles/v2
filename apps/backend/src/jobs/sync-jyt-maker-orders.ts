import type { MedusaContainer } from "@medusajs/framework/types"

import { sweepMakerOrders } from "../lib/jyt-maker-fulfilment"
import { receiveMakerStock } from "../lib/jyt-maker-stock"
import { sweepOrderReferrals } from "../lib/jyt-order-referral"
import { syncSharedProducts } from "../lib/jyt-link-share-products"
import { sendNetworkStatus } from "../lib/jyt-network"
import type { SyncPart, SyncResult } from "../lib/jyt-link-server"
import { sendServerReport } from "../lib/jyt-server-report"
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
  // What each part did, told to JYT at the end (`failed` covers a part that
  // threw and one that says it could not reach JYT or had orders fail).
  const went: Partial<Record<SyncPart, SyncResult>> = {}
  const part = async <T>(name: string, run: () => Promise<T>, key?: SyncPart): Promise<T | null> => {
    try {
      const out: any = await run()
      if (key) went[key] = out?.failed > 0 || out?.reason === "error" ? "failed" : "ok"
      return out
    } catch (e: any) {
      if (key) went[key] = "failed"
      logger?.warn?.(`[jyt-link] ${name} failed: ${e?.message || e}`)
      return null
    }
  }
  const orders = await part("maker orders", () => sweepMakerOrders(container), "maker_orders")
  const referrals = await part("referral reports", () => sweepOrderReferrals(container), "referrals")
  const stock = await part("stock received", () => receiveMakerStock(container), "stock")
  // #3090 the products the seller shares with JYT (only when they switched it on).
  const network = await part("network status", () => sendNetworkStatus(container), "network")
  const listings = await part("shared products", () => syncSharedProducts(container), "listings")
  // #343 a dedicated store's own emails: install any that are missing (never
  // replaces a row). A no-op on JYT. Runs within 10 minutes of a boot.
  const emails = await part("store email templates", () => installStoreEmailTemplates(container))
  // #3062 slice 4 — where the store's production jobs on JYT stand (emits
  // production.status_changed / quality_check_due / goods_shipped / goods_received).
  const production = await part("production jobs", () => syncProductionJobs(container), "production")
  // Which build this server runs and how the above went: shown to the partner
  // in Settings → Dedicated server, and to JYT staff.
  const server = await part("server report", () => sendServerReport(container, went))
  return { server, orders, referrals, stock, network, listings, emails, production }
}

export const config = {
  name: "sync-jyt-maker-orders",
  schedule: "*/10 * * * *",
}
