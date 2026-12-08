import { z } from "@medusajs/framework/zod"

import { PARTNER_BILLING_MODULE } from "../../../../modules/partner_billing"
import { syncStoreFeeLedger } from "../../../../lib/seller-store-settlement"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const MAX_SCAN = 2000

const paramsSchema = z.object({
  order_ids: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      (Array.isArray(v) ? v : String(v ?? "").split(","))
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  limit: z.coerce.number().int().positive().max(MAX_SCAN).optional().default(500),
})

/**
 * The store-fee LEDGER follows the payout (founder 2026-12-07): on a drop-ship
 * line JYT's 15% is on the seller's cut (goods − maker pay), not the whole
 * order. Fees accrued before this was synced at placement / accept / label /
 * order edit still say 17% of the whole order. This rewrites each `accrued`
 * split fee to the figure the payout already deducts. Orders with no drop-ship
 * line are left as they are. Idempotent; dry-run previews.
 */
export const syncStoreFeeLedgerJob: MaintenanceJob = {
  id: "sync-store-fee-ledger",
  label: "Sync store fee ledger to the seller's cut",
  description:
    "Rewrite accrued retail store fees (partner_fee, 2% + 15%) so a drop-ship line's 15% is charged on the seller's cut (goods − maker pay), matching what the seller payout already deducts. Provide order_ids, or omit to scan accrued retail fees (default 500, max 2000). Only orders with drop-ship lines change. Keeps the old figure in metadata.accrued_fee_amount. Dry-run previews; apply writes.",
  params: [
    { name: "order_ids", type: "string", required: false, description: "Comma-separated order ids (default: scan accrued retail fees)" },
    { name: "limit", type: "number", required: false, description: `Max fees to scan (default 500, max ${MAX_SCAN})` },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const { order_ids, limit } = paramsSchema.parse(params)
    let ids = order_ids
    if (!ids.length) {
      const billing: any = container.resolve(PARTNER_BILLING_MODULE)
      const rows: any[] = await billing.listPartnerFees(
        { status: "accrued", fee_type: "retail_split" },
        { take: limit, order: { created_at: "DESC" } }
      )
      ids = Array.from(new Set((rows || []).map((r) => String(r.order_id)).filter(Boolean)))
    }

    const changes: MaintenanceChange[] = []
    for (const orderId of ids) {
      for (const c of await syncStoreFeeLedger(container, orderId, { dryRun: dry_run })) {
        changes.push({
          entity: "partner_fee",
          id: c.id,
          field: "fee_amount",
          before: c.before,
          after: c.after,
          note: `order ${orderId}: drop-ship line, 15% on the seller's cut (commission now ${c.commission_after})`,
        })
      }
    }
    return {
      job_id: "sync-store-fee-ledger",
      dry_run,
      applied: !dry_run && changes.length > 0,
      summary: `${changes.length} fee(s) ${dry_run ? "would change" : "changed"} across ${ids.length} order(s) checked`,
      changes,
    }
  },
}
