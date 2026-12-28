import { z } from "@medusajs/framework/zod"

import { OutputLinesSchema } from "../../../../admin/production-runs/output-schema"

// Roadmap #6 Phase 4 — a partner creates a self-approved production run for
// their OWN design and makes it THEMSELVES.
//
// #2753 (founder 2026-12-05): the `outsourced` mode is RETIRED. It only wrote
// down a sub-partner — the maker was never told, never given a job, never
// paid. Getting another partner (or JYT, which makes through its makers) to
// make a design is the maker-estimate flow: ask makers → accept → deposit →
// the maker's own run. `outsourced` / `sub_partner_id` are refused with a
// pointer there, so an old app build gets a reason, not a silent record.
export const OUTSOURCED_RETIRED_MESSAGE =
  "Getting another maker to make this design is done through maker estimates: open the design and choose \"Ask makers\". A production run here is for making it yourself."

export const PartnerCreateProductionRunReq = z
  .object({
    quantity: z.number().positive().optional(),
    run_type: z.enum(["production", "sample"]).optional(),
    execution_mode: z.enum(["in_house", "outsourced"]).default("in_house"),
    sub_partner_id: z.string().optional(),
    metadata: z.record(z.string(), z.any()).optional(),
    /** #2271 — the expected split per size/colour. See output-schema.ts. */
    planned_output: OutputLinesSchema.nullish(),
    /**
     * The run's steps, task template ids in order (JYT's or yours). Leave out
     * for JYT's defaults: Pattern Cutting, Stitching, Finishing, Quality Check, JYT Quality Check.
     */
    task_template_ids: z.array(z.string().min(1)).min(1).max(30).optional(),
  })
  .refine((b) => b.execution_mode !== "outsourced" && !b.sub_partner_id, {
    message: OUTSOURCED_RETIRED_MESSAGE,
  })

export type PartnerCreateProductionRunReq = z.infer<
  typeof PartnerCreateProductionRunReq
>
