import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { VISUAL_FLOWS_MODULE } from "../../../../modules/visual_flows"
import { PRODUCT_CUSTOMS_FLOW_DEFS } from "../../../../scripts/seed-product-customs-flow"
import {
  fillProductCustomsFacts,
  listCustomsReview,
} from "../../../../workflows/customs/product-customs-facts"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * Fill the customs facts of products: HS/HSN code, country of origin, material.
 *
 * This is the step the visual flow "Product customs facts" runs (through the
 * `run_maintenance_job` node), and it can be run by hand from Data Plumbing or
 * the admin MCP `run_maintenance_job` tool.
 *
 * - `product_id`: that product (what the flow passes when a product is created
 *   or updated). Several ids may be given, comma-separated.
 * - no `product_id`: the next `limit` products that miss a product-level HS
 *   code or origin and have not been checked as they stand. `cursor` starts
 *   after a given product id; the result carries `next_cursor`.
 * - `mode=review`: lists open proposals and what the flow has written. Reads
 *   only, whatever `dry_run` says.
 *
 * It never overwrites a value that is already there, writes only at HIGH
 * confidence, and stores everything else on `metadata.customs_proposal`.
 * Rules and their sources: apps/docs/notes/PRODUCT_CUSTOMS_FLOW.md.
 */

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v)
const bool = z.preprocess((v) => {
  const b = blankToUndefined(v)
  if (typeof b === "string") return ["true", "1", "yes", "on"].includes(b.trim().toLowerCase())
  return b
}, z.boolean().optional())

const paramsSchema = z.object({
  product_id: z.preprocess(blankToUndefined, z.string().trim().optional()),
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(200).optional()),
  cursor: z.preprocess(blankToUndefined, z.string().trim().optional()),
  use_ai: bool,
  ai_write_threshold: z.preprocess(blankToUndefined, z.coerce.number().min(0.5).max(1).optional()),
  force: bool,
  mode: z.preprocess(blankToUndefined, z.enum(["fill", "review"]).optional()),
})

export const FILL_PRODUCT_CUSTOMS_FACTS_JOB_ID = "fill-product-customs-facts"

export const fillProductCustomsFactsJob: MaintenanceJob = {
  id: FILL_PRODUCT_CUSTOMS_FACTS_JOB_ID,
  label: "Fill product customs facts (HSN code, origin, material)",
  description:
    "Looks at products that miss a product-level HS/HSN code or country of origin and fills what it can be sure of: rules first (handloom cotton dhurrie, silk and cotton fabric by the metre, shawls and scarves), then the AI classifier for the rest. Writes only at high confidence and never over a value that is already there; everything else is stored as a proposal on the product (metadata.customs_proposal) for a person to accept. Dry-run lists every write and proposal with its reason. mode=review lists open proposals and past automatic writes.",
  params: [
    { name: "product_id", type: "string", required: false, description: "One product id (or several, comma-separated). Omit to work through the catalogue." },
    { name: "limit", type: "number", required: false, description: "Catalogue mode: how many products to inspect in this run (default 25, max 200)." },
    { name: "cursor", type: "string", required: false, description: "Catalogue mode: start after this product id (use next_cursor from the last run)." },
    { name: "use_ai", type: "boolean", required: false, description: "Ask the AI classifier where no rule applies (default true). false = rules only." },
    { name: "ai_write_threshold", type: "number", required: false, description: "AI confidence needed to write a finished-piece code without review (default 0.9)." },
    { name: "force", type: "boolean", required: false, description: "Look again at products already checked as they stand." },
    { name: "mode", type: "string", required: false, description: "'fill' (default) or 'review' (list open proposals and automatic writes; reads only)." },
  ],
  run: async (container, { dry_run, params }) => {
    const parsed = paramsSchema.safeParse(params ?? {})
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Invalid params: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`
      )
    }
    const p = parsed.data

    if (p.mode === "review") {
      const review = await listCustomsReview(container, { limit: p.limit })
      const changes: MaintenanceChange[] = [
        ...review.proposals.map((r) => ({
          entity: "product",
          id: r.product_id,
          field: "metadata.customs_proposal",
          after: r.proposal,
          note: `${r.title} — needs review`,
        })),
        ...review.written.map((r) => ({
          entity: "product",
          id: r.product_id,
          field: "metadata.customs_auto",
          after: r.auto,
          note: `${r.title} — written automatically (current code: ${r.hs_code ?? "none"})`,
        })),
      ]
      return {
        job_id: FILL_PRODUCT_CUSTOMS_FACTS_JOB_ID,
        dry_run: true,
        applied: false,
        summary: `${review.proposals.length} product(s) wait for a customs review; ${review.written.length} carry an automatic write. ${review.scanned} products read. Nothing written.`,
        changes,
        proposals: review.proposals,
        written_products: review.written,
      } as MaintenanceJobResult
    }

    const productIds = (p.product_id ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)

    const result = await fillProductCustomsFacts(container, {
      productIds,
      limit: p.limit,
      cursor: p.cursor,
      dryRun: dry_run,
      useAi: p.use_ai,
      aiWriteThreshold: p.ai_write_threshold,
      force: p.force,
    })

    const verb = dry_run ? "would be" : "were"
    const summary =
      `${result.inspected} product(s) inspected: ${result.written} ${verb} written, ` +
      `${result.proposed} ${verb} put up for review, ${result.nothing_to_do} had nothing to fill` +
      (result.already_checked ? `, ${result.already_checked} skipped as already checked` : "") +
      `. AI ${result.ai.configured ? `asked ${result.ai.asked} time(s), answered ${result.ai.answered}` : "not switched on (rules only)"}` +
      (result.has_more ? `. More to do: next_cursor=${result.next_cursor}` : "") +
      (result.errors.length ? `. ${result.errors.length} error(s)` : "") +
      (dry_run ? ". Nothing written." : ".")

    return {
      job_id: FILL_PRODUCT_CUSTOMS_FACTS_JOB_ID,
      dry_run,
      applied: !dry_run && (result.written > 0 || result.proposed > 0),
      summary,
      changes: result.changes,
      ...(result.errors.length ? { errors: result.errors } : {}),
      // Scalars a flow's condition node can branch on, and the per-product detail.
      inspected: result.inspected,
      written: result.written,
      proposed: result.proposed,
      already_checked: result.already_checked,
      next_cursor: result.next_cursor,
      has_more: result.has_more,
      ai: result.ai,
      inspections: result.inspections,
    } as MaintenanceJobResult
  },
}

/**
 * Install the two "Product customs facts" visual flows from Data Plumbing, with
 * no shell. Same definitions as `scripts/seed-product-customs-flow.ts`.
 * Idempotent by flow name, and both flows are created INACTIVE: installing
 * changes nothing until someone switches a flow on in the editor.
 */
export const installProductCustomsFlowsJob: MaintenanceJob = {
  id: "install-product-customs-flows",
  label: "Install the 'Product customs facts' visual flows",
  description:
    "Creates the visual flows 'Product customs facts' (runs when a product is created or updated) and 'Product customs facts — catalogue backfill' (hourly batches over existing products). Both are created INACTIVE: nothing runs until you switch one on in the flow editor. Safe to run again: a flow that already exists is left exactly as it is.",
  params: [],
  run: async (container, { dry_run }) => {
    const service: any = container.resolve(VISUAL_FLOWS_MODULE)
    const changes: MaintenanceChange[] = []
    const lines: string[] = []

    for (const def of PRODUCT_CUSTOMS_FLOW_DEFS) {
      const [existing] = await service.listVisualFlows({ name: def.name })
      if (existing) {
        lines.push(`"${def.name}" already installed (${existing.id}, ${existing.status})`)
        continue
      }
      let createdId: string | null = null
      if (!dry_run) {
        const flow = await service.createCompleteFlow({
          flow: {
            name: def.name,
            description: def.description,
            status: def.status,
            trigger_type: def.trigger_type,
            trigger_config: def.trigger_config,
            canvas_state: def.canvas_state,
          },
          operations: def.operations,
          connections: def.connections,
        })
        createdId = flow?.id ?? null
      }
      changes.push({
        entity: "visual_flow",
        id: createdId ?? "(new)",
        field: "created",
        after: { name: def.name, status: def.status, trigger: def.trigger_type },
      })
      lines.push(`${dry_run ? "would create" : "created"} "${def.name}" (${def.status})`)
    }

    return {
      job_id: installProductCustomsFlowsJob.id,
      dry_run,
      applied: !dry_run && changes.length > 0,
      summary: `${lines.join("; ")}.${changes.length ? " Flows are inactive until switched on in the editor." : ""}`,
      changes,
    }
  },
}
