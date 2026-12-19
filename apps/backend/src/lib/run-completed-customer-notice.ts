/**
 * Tell the design's customer that production is finished.
 *
 * Founder 2026-12-19, after closing Sreeni's trouser run from the admin: the
 * "Production complete" email only ever went out when a partner ticked off the
 * LAST TASK in their app (production-run-task-updated). Completing a run from
 * the admin, or with the partner's own Complete button, sent the customer
 * nothing. Now every completion comes through here (the
 * `production_run.completed` subscriber), and the admin can send it by hand for
 * a run that closed before this existed.
 *
 * It QUEUES a `design_notice` row; the flush job sends it about a minute later,
 * batched with any other designs of the same customer (see design-notices.ts).
 *
 * Rules, each one a reason the email does NOT go:
 *  - the run is not completed, or has no design;
 *  - another run for the same design and order line is still open (stitching
 *    waits on embroidery: the customer hears once, when the LAST stage closes);
 *  - nobody is linked to the design as its customer (the order link does not
 *    count; see design-customer-link);
 *  - it was already queued or sent for this order line (unless `force`).
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import designCustomerLink from "../links/design-customer-link"
import { DESIGN_MODULE } from "../modules/designs"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { queueDesignNotice } from "./design-notices"

export type RunCustomerNoticeStatus =
  | "queued"
  | "would_queue"
  | "already_queued"
  | "already_sent"
  | "not_completed"
  | "no_design"
  | "no_customer"
  | "stages_pending"

export type RunCustomerNoticeResult = {
  status: RunCustomerNoticeStatus
  /** Plain words for the admin UI and the MCP tool. */
  message: string
  production_run_id: string
  design_id: string | null
  design_name: string | null
  customer: { id: string; email: string | null; name: string | null } | null
  /** One email per order line (or per root run when there is no order). */
  notice_key: string | null
  /** Open runs that hold the email back (stages_pending). */
  pending_run_ids: string[]
  /** When the earlier notice went (already_sent). */
  sent_at: string | null
}

const TERMINAL = ["completed", "cancelled"]

/**
 * PURE. The other runs of the same design job that are still open. A run that
 * is the PARENT of another is skipped: in the task-driven path the parent is
 * closed just after the child's event fires, so reading it as "pending" would
 * lose the email.
 */
export function openSiblingStages(
  run: { id: string; order_line_item_id?: string | null; parent_run_id?: string | null },
  designRuns: Array<{ id: string; status?: string | null; order_line_item_id?: string | null; parent_run_id?: string | null }>
): string[] {
  const parentIds = new Set(designRuns.map((r) => r.parent_run_id).filter(Boolean) as string[])
  if (run.parent_run_id) parentIds.add(run.parent_run_id)
  const sameJob = (r: (typeof designRuns)[number]) =>
    run.order_line_item_id
      ? r.order_line_item_id === run.order_line_item_id
      : !!run.parent_run_id && r.parent_run_id === run.parent_run_id
  return designRuns
    .filter((r) => r.id !== run.id && !parentIds.has(r.id) && sameJob(r))
    .filter((r) => !TERMINAL.includes(String(r.status ?? "")))
    .map((r) => r.id)
}

/** PURE. One customer email per order line; per root run without an order. */
export function runNoticeKey(run: {
  id: string
  order_line_item_id?: string | null
  parent_run_id?: string | null
}): string {
  return run.order_line_item_id ? `line:${run.order_line_item_id}` : `run:${run.parent_run_id ?? run.id}`
}

export async function notifyCustomerOfCompletedRun(
  container: any,
  runId: string,
  opts: { preview?: boolean; force?: boolean; actor?: { type: string; id: string | null } } = {}
): Promise<RunCustomerNoticeResult> {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const designs: any = container.resolve(DESIGN_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const run = await runs.retrieveProductionRun(runId)
  const base: RunCustomerNoticeResult = {
    status: "not_completed",
    message: "",
    production_run_id: runId,
    design_id: run.design_id ?? null,
    design_name: null,
    customer: null,
    notice_key: null,
    pending_run_ids: [],
    sent_at: null,
  }

  if (String(run.status) !== "completed") {
    return { ...base, status: "not_completed", message: "The run is not completed yet, so there is nothing to tell the customer." }
  }
  if (!run.design_id) {
    return { ...base, status: "no_design", message: "This run has no design, so there is no customer to tell." }
  }

  const design = await designs.retrieveDesign(run.design_id).catch(() => null)
  base.design_name = design?.name ?? null

  const { data: links } = await query.graph({
    entity: designCustomerLink.entryPoint,
    fields: ["customer_id"],
    filters: { design_id: run.design_id },
  })
  const customerId = (links || []).map((l: any) => l?.customer_id).find(Boolean) ?? null
  if (customerId) {
    const c: any = await container
      .resolve(Modules.CUSTOMER)
      .retrieveCustomer(customerId)
      .catch(() => null)
    const name = [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim()
    base.customer = { id: customerId, email: c?.email ?? null, name: name || null }
  }

  const designRuns = await runs.listProductionRuns({ design_id: run.design_id }, { take: 500 })
  const pending = openSiblingStages(run, designRuns || [])
  base.notice_key = runNoticeKey(run)

  if (pending.length) {
    return {
      ...base,
      status: "stages_pending",
      pending_run_ids: pending,
      message: `Another stage of this design is still open (${pending.join(", ")}). The customer is told when the last one completes.`,
    }
  }
  if (!base.customer) {
    return {
      ...base,
      status: "no_customer",
      message: "No customer is attached to this design, so no email can go. Attach one on the design first.",
    }
  }

  const earlier = ((await designs.listDesignNotices(
    { design_id: run.design_id, kind: "production_completed" },
    { take: 200, order: { created_at: "DESC" } }
  )) || []).find((n: any) => n?.payload?.notice_key === base.notice_key)

  if (earlier && !opts.force) {
    return earlier.sent_at
      ? {
          ...base,
          status: "already_sent",
          sent_at: new Date(earlier.sent_at).toISOString(),
          message: `${base.customer.email ?? "The customer"} was already sent this email. Send again to repeat it.`,
        }
      : {
          ...base,
          status: "already_queued",
          message: `The email to ${base.customer.email ?? "the customer"} is already queued and goes out within a minute or two.`,
        }
  }

  if (opts.preview) {
    return {
      ...base,
      status: "would_queue",
      message: `Would email ${base.customer.email ?? "the customer"}: "Production complete for your design: ${base.design_name ?? "their design"}".`,
    }
  }

  const designUrl = design?.metadata?.base_product_handle
    ? `${process.env.STORE_URL || ""}/products/${design.metadata.base_product_handle}/design?designId=${design.id}`
    : null

  await queueDesignNotice(container, {
    kind: "production_completed",
    design_id: run.design_id,
    design_name: base.design_name ?? "",
    design_url: designUrl,
    customer_id: base.customer.id,
    payload: { production_run_id: runId, notice_key: base.notice_key, forced: !!opts.force },
  })

  await runs
    .createProductionRunActivities({
      production_run_id: runId,
      activity_type: "system",
      kind: "customer_notified",
      actor_type: opts.actor?.type ?? "system",
      actor_id: opts.actor?.id ?? null,
      partner_id: run.partner_id ?? null,
      channel: "email",
      message_id: null,
      template_name: "design-production-completed",
      recipient: base.customer.email,
      summary: `"Production complete" email queued to ${base.customer.email ?? base.customer.id}`,
      payload: { notice_key: base.notice_key, forced: !!opts.force },
      occurred_at: new Date(),
    } as any)
    .catch(() => undefined)

  return {
    ...base,
    status: "queued",
    message: `Queued: ${base.customer.email ?? "the customer"} gets "Production complete" within a minute or two.`,
  }
}
