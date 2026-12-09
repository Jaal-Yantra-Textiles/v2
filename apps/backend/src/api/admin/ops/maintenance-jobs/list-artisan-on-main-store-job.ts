import { z } from "@medusajs/framework/zod"

import { listArtisanOnMainStore } from "../../../../lib/artisan-main-store-listing"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const paramsSchema = z.object({
  partner_id: z.string().min(1),
  product_ids: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      (Array.isArray(v) ? v : String(v ?? "").split(","))
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  domestic_amount: z.coerce.number().positive(),
  international_amount: z.coerce.number().positive(),
  /** e.g. "inr:3200,gbp:30" */
  international_overrides: z
    .string()
    .optional()
    .transform((v) =>
      Object.fromEntries(
        String(v ?? "")
          .split(",")
          .map((p) => p.split(":").map((s) => s.trim()))
          .filter(([k, n]) => k && n && Number.isFinite(Number(n)))
          .map(([k, n]) => [k.toLowerCase(), Number(n)])
      )
    ),
  cut_percent: z.coerce.number().min(15).max(20).optional().default(15),
})

/**
 * #859 + #2732 — list a `core_channel_listing` artisan's products on the MAIN
 * store: her own drop-ship profile and point at her address, flat home-country
 * and international rates she ships herself, the point on the main channel, and
 * the product on the drop-ship rails so her share (100% − cut) is recorded per
 * sale. First case: Le Ciricotte. Dry-run lists every step; apply makes them.
 */
export const listArtisanOnMainStoreJob: MaintenanceJob = {
  id: "list-artisan-on-main-store",
  label: "List an artisan's products on the main store",
  description:
    "For a partner who chose to sell through the main store (selling_mode core_channel_listing): create her drop-ship profile and a ship-from point at her address (never her own warehouse), two flat manual rates she ships herself (her country; every other country the store sells to, converted per currency, with overrides like inr:3200), link the point to the main channel, give the point a stock level, move the product onto her profile, add it to the main channel, and mark it drop-ship with JYT's cut (default 15%) so her share is recorded per sale and she sees the order under Ship for sellers. Idempotent. Dry-run previews; apply writes.",
  params: [
    { name: "partner_id", type: "string", required: true, description: "The artisan partner id" },
    { name: "product_ids", type: "string", required: false, description: "Comma-separated product ids (default: every product she owns)" },
    { name: "domestic_amount", type: "number", required: true, description: "Flat rate in her own country, in her currency (e.g. 18)" },
    { name: "international_amount", type: "number", required: true, description: "Flat rate to every other country, in her currency (e.g. 35)" },
    { name: "international_overrides", type: "string", required: false, description: "Fixed amounts per currency, e.g. inr:3200" },
    { name: "cut_percent", type: "number", required: false, description: "JYT's cut, 15–20 (default 15)" },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const p = paramsSchema.parse(params)
    const r = await listArtisanOnMainStore(
      container,
      {
        partner_id: p.partner_id,
        product_ids: p.product_ids,
        domestic_amount: p.domestic_amount,
        international_amount: p.international_amount,
        international_overrides: p.international_overrides,
        cut_percent: p.cut_percent,
      },
      { dryRun: dry_run }
    )
    const changes: MaintenanceChange[] = r.steps.map((s) => ({
      entity: "artisan_listing",
      id: p.partner_id,
      field: s.step,
      before: null,
      after: s.detail,
      note: s.done ? "done" : dry_run ? "would do" : "skipped",
    }))
    return {
      job_id: "list-artisan-on-main-store",
      dry_run,
      applied: !dry_run,
      summary: `${dry_run ? "Would list" : "Listed"} ${p.partner_id}'s products on the main store (point ${r.point_id ?? "new"}, profile ${r.profile_id ?? "new"})`,
      changes,
    }
  },
}
