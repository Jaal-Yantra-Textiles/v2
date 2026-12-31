import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { isDropshipPoint } from "../../../../lib/dropship"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../../modules/payment_submissions"
import { PRODUCTION_RUNS_MODULE } from "../../../../modules/production_runs"
import { listPartnerRunClaims } from "../../../../workflows/payment_submissions/lib/run-claims"

import type { MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * #2732 — remove the production runs a drop-ship fulfilment minted on the
 * SELLER.
 *
 * Until the fix beside this job, `order.fulfillment_created` minted a completed
 * "provenance" run for every fulfilled line, owned by the order's store owner.
 * On a drop-ship order that is the seller, who made nothing: the maker shipped
 * their own stock and is paid through the drop-ship ledger. The payouts screen
 * then offered the seller an unpriced "order run" for their own sale (order
 * #5024, 2026-12-07).
 *
 * A run is removed only when EVERY live fulfilment of its line shipped from a
 * drop-ship point, and no live payout line names it. Soft delete; nothing else
 * moves (no stock, no money).
 */

const paramsSchema = z.object({ order_id: z.string().min(1).optional() })

type Candidate = { run_id: string; order_id: string; partner_id: string | null; line_item_id: string | null }

export const removeDropshipProvenanceRunsJob: MaintenanceJob = {
  id: "remove-dropship-provenance-runs",
  label: "Remove production runs a drop-ship shipment created on the seller (#2732)",
  description:
    "A drop-ship order's fulfilment used to create a completed production run owned by the SELLER, which the payouts screen then offered as unpriced work. Removes (soft-deletes) those runs: only runs created by a fulfilment, whose line shipped only from a maker's drop-ship point, and that no live payout names. Optional order_id narrows it to one order. Dry-run lists the runs first.",
  params: [
    {
      name: "order_id",
      type: "string",
      required: false,
      description: "Only this order, e.g. 'order_...'. Omit to check every order.",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params || {})
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const { order_id } = parsed.data
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any

    const { data: runs } = await query.graph({
      entity: "production_runs",
      fields: ["id", "order_id", "order_line_item_id", "partner_id", "status", "metadata"],
      filters: order_id ? { order_id } : {},
    })
    const provenance = ((runs || []) as any[]).filter(
      (r) => r?.order_id && (r.metadata as any)?.source === "order.fulfillment_created"
    )

    const orderIds = [...new Set(provenance.map((r) => String(r.order_id)))]
    const fulfilmentsByOrder = new Map<string, any[]>()
    for (const id of orderIds) {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: [
          "id",
          "fulfillments.id",
          "fulfillments.canceled_at",
          "fulfillments.location_id",
          "fulfillments.items.line_item_id",
        ],
        filters: { id },
      })
      fulfilmentsByOrder.set(
        id,
        ((orders || [])[0]?.fulfillments || []).filter((f: any) => f && !f.canceled_at)
      )
    }

    const locationIds = [
      ...new Set(
        [...fulfilmentsByOrder.values()].flat().map((f: any) => f.location_id).filter(Boolean)
      ),
    ]
    const dropshipLocations = new Set<string>()
    if (locationIds.length) {
      const { data: locations } = await query.graph({
        entity: "stock_location",
        fields: ["id", "metadata"],
        filters: { id: locationIds },
      })
      for (const loc of locations || []) if (isDropshipPoint(loc)) dropshipLocations.add(String(loc.id))
    }

    const candidates: Candidate[] = []
    for (const run of provenance) {
      const covering = (fulfilmentsByOrder.get(String(run.order_id)) || []).filter((f: any) =>
        run.order_line_item_id
          ? (f.items || []).some((it: any) => it?.line_item_id === run.order_line_item_id)
          : true
      )
      if (!covering.length) continue
      if (!covering.every((f: any) => dropshipLocations.has(String(f.location_id)))) continue
      candidates.push({
        run_id: String(run.id),
        order_id: String(run.order_id),
        partner_id: run.partner_id ?? null,
        line_item_id: run.order_line_item_id ?? null,
      })
    }

    // A run a live payout already names is a money question, not a cleanup.
    const submissions = container.resolve(PAYMENT_SUBMISSIONS_MODULE) as any
    const claimed = new Map<string, string>()
    for (const partnerId of new Set(candidates.map((c) => c.partner_id).filter(Boolean) as string[])) {
      const claims = await listPartnerRunClaims(submissions, partnerId)
      for (const [runId, claim] of claims) claimed.set(runId, String(claim.submission_id))
    }

    const removable = candidates.filter((c) => !claimed.has(c.run_id))
    const held = candidates.filter((c) => claimed.has(c.run_id))

    const changes = [
      ...removable.map((c) => ({
        entity: "production_run",
        id: c.run_id,
        field: "deleted_at",
        before: `live (order ${c.order_id}, owner ${c.partner_id ?? "none"})`,
        after: dry_run ? "would be removed" : "removed",
      })),
      ...held.map((c) => ({
        entity: "production_run",
        id: c.run_id,
        field: "deleted_at",
        before: `live (order ${c.order_id})`,
        after: `kept: payout ${claimed.get(c.run_id)} names it`,
      })),
    ]

    if (!dry_run && removable.length) {
      const service = container.resolve(PRODUCTION_RUNS_MODULE) as any
      await service.softDeleteProductionRuns(removable.map((c) => c.run_id))
    }

    return {
      job_id: "remove-dropship-provenance-runs",
      dry_run,
      applied: !dry_run && removable.length > 0,
      summary: `${dry_run ? "Would remove" : "Removed"} ${removable.length} drop-ship run(s) created on the seller${
        held.length ? `; kept ${held.length} a payout names` : ""
      }`,
      changes,
    }
  },
}
