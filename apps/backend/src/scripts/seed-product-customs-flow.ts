/**
 * Seed: Product customs facts — two visual flows.
 *
 * Fills the product-level HS/HSN code, the country of origin ("Made in India")
 * and the material on products, so GST reads the right slab (fabric and
 * carpets, HS chapters 50–60, are 5% at any price) and labels carry an HSN.
 *
 * 1. "Product customs facts"  (NEW products)
 *      trigger: product.product.created / product.product.updated
 *        → inspect            run_maintenance_job fill-product-customs-facts
 *                             (product_id = the product in the event)
 *        → needs_review?      condition: inspect.proposed > 0
 *            true  → notify_review   admin feed: "needs a customs code review"
 *            false → log_result      one line in the execution log
 *
 * 2. "Product customs facts — catalogue backfill"  (OLD products)
 *      trigger: schedule, minute 15 of every hour
 *        → inspect            same job, no product_id: the next 40 products
 *                             that miss a code or origin and are not yet checked
 *        → log_result
 *
 * The work is one maintenance job (`fill-product-customs-facts`), so the flow,
 * Data Plumbing and the admin MCP all run the same code. Both flows share it.
 *
 * 🔴 Both flows are seeded INACTIVE. Installing them changes nothing; a flow
 * runs only after someone sets it to Active in the editor.
 *
 * The event flow's own write fires product.product.updated again. That second
 * run finds the product already checked as it stands and writes nothing, so it
 * ends there.
 *
 * Idempotent: a flow is looked up by its name and left exactly as it is when
 * it exists. Running this twice creates nothing the second time.
 *
 * Run:
 *   npx medusa exec ./src/scripts/seed-product-customs-flow.ts
 * or, with no shell, the Data Plumbing job `install-product-customs-flows`.
 *
 * Docs: apps/docs/notes/PRODUCT_CUSTOMS_FLOW.md
 */

import { VISUAL_FLOWS_MODULE } from "../modules/visual_flows"
import VisualFlowService from "../modules/visual_flows/service"

export const CUSTOMS_JOB_ID = "fill-product-customs-facts"
export const EVENT_FLOW_NAME = "Product customs facts"
export const BACKFILL_FLOW_NAME = "Product customs facts — catalogue backfill"

export const PRODUCT_EVENTS = ["product.product.created", "product.product.updated"]
/** Minute 15 of every hour. The job stops finding work once the catalogue is done. */
export const BACKFILL_CRON = "15 * * * *"
export const BACKFILL_BATCH = 40

const X = 500
const X_LEFT = 220
const X_RIGHT = 780

// ─── Flow 1: new / edited products ──────────────────────────────────────────

const inspectOneOptions = {
  job_id: CUSTOMS_JOB_ID,
  // An event carries no dry_run, so the flow applies. A manual run of the flow
  // may pass { "dry_run": true } (and "limit" / "cursor" with no "id") to
  // preview a batch from the editor.
  dry_run: "{{ $trigger.payload.dry_run }}",
  params: {
    product_id: "{{ $trigger.payload.id }}",
    limit: "{{ $trigger.payload.limit }}",
    cursor: "{{ $trigger.payload.cursor }}",
  },
}
const needsReviewOptions = {
  condition_mode: "expression" as const,
  filter_rule: { "inspect.proposed": { _gt: 0 } },
}
const notifyReviewOptions = {
  title: "Customs code needs a review",
  description: "{{ inspect.summary }}",
  channel: "feed",
  trigger_type: "product.customs_review",
  resource_type: "product",
  resource_id: "{{ $trigger.payload.id }}",
  url: "/products/{{ $trigger.payload.id }}",
}
const logOneOptions = { message: "Product customs facts — {{ inspect.summary }}" }

export const EVENT_FLOW_DEF = {
  name: EVENT_FLOW_NAME,
  description:
    "When a product is created or updated: fill its HS/HSN code, country of origin and " +
    "material if they are empty. Rules first, AI second. Writes only when sure and never " +
    "over a value that is already there; anything else is saved on the product as a " +
    "proposal (metadata.customs_proposal) and announced in the admin feed. " +
    "Every write and its reason is in this flow's execution log.",
  status: "inactive" as const,
  trigger_type: "event" as const,
  trigger_config: { event_types: PRODUCT_EVENTS },

  canvas_state: {
    viewport: { x: 0, y: 0, zoom: 0.9 },
    nodes: [
      { id: "trigger",       type: "trigger",   position: { x: X, y: -20 },        data: { label: "Product created or updated", triggerType: "event", triggerConfig: { event_types: PRODUCT_EVENTS } } },
      { id: "inspect",       type: "operation", position: { x: X, y: 140 },        data: { label: "Inspect product: HSN, origin, material", operationKey: "inspect", operationType: "run_maintenance_job", options: inspectOneOptions } },
      { id: "needs_review",  type: "operation", position: { x: X, y: 300 },        data: { label: "Anything left for a person?", operationKey: "needs_review", operationType: "condition", options: needsReviewOptions } },
      { id: "notify_review", type: "operation", position: { x: X_LEFT, y: 460 },   data: { label: "Tell admin: needs review", operationKey: "notify_review", operationType: "notification", options: notifyReviewOptions } },
      { id: "log_result",    type: "operation", position: { x: X_RIGHT, y: 460 },  data: { label: "Log what was done", operationKey: "log_result", operationType: "log", options: logOneOptions } },
    ],
    edges: [
      { id: "e-0", source: "trigger",      sourceHandle: "default", target: "inspect",       targetHandle: "default" },
      { id: "e-1", source: "inspect",      sourceHandle: "default", target: "needs_review",  targetHandle: "default" },
      { id: "e-2", source: "needs_review", sourceHandle: "success", target: "notify_review", targetHandle: "default" },
      { id: "e-3", source: "needs_review", sourceHandle: "failure", target: "log_result",    targetHandle: "default" },
    ],
  },

  operations: [
    { operation_key: "inspect",       operation_type: "run_maintenance_job", name: "Inspect product: HSN, origin, material", sort_order: 0, position_x: X,       position_y: 140, options: inspectOneOptions },
    { operation_key: "needs_review",  operation_type: "condition",           name: "Anything left for a person?",            sort_order: 1, position_x: X,       position_y: 300, options: needsReviewOptions },
    { operation_key: "notify_review", operation_type: "notification",        name: "Tell admin: needs review",               sort_order: 2, position_x: X_LEFT,  position_y: 460, options: notifyReviewOptions },
    { operation_key: "log_result",    operation_type: "log",                 name: "Log what was done",                      sort_order: 3, position_x: X_RIGHT, position_y: 460, options: logOneOptions },
  ],

  connections: [
    { source_id: "trigger",      source_handle: "default", target_id: "inspect",       connection_type: "default" as const },
    { source_id: "inspect",      source_handle: "default", target_id: "needs_review",  connection_type: "default" as const },
    { source_id: "needs_review", source_handle: "success", target_id: "notify_review", connection_type: "success" as const },
    { source_id: "needs_review", source_handle: "failure", target_id: "log_result",    connection_type: "failure" as const },
  ],
}

// ─── Flow 2: the existing catalogue, in batches ─────────────────────────────

const inspectBatchOptions = {
  job_id: CUSTOMS_JOB_ID,
  dry_run: false,
  params: { limit: BACKFILL_BATCH },
}
const logBatchOptions = { message: "Product customs backfill — {{ inspect.summary }}" }

export const BACKFILL_FLOW_DEF = {
  name: BACKFILL_FLOW_NAME,
  description:
    `Every hour: inspect the next ${BACKFILL_BATCH} existing products that miss an HS/HSN code or ` +
    "country of origin and have not been checked yet, and fill what is sure (same rules as " +
    "'Product customs facts'). Checked products are skipped next time, so it works through " +
    "the catalogue and then finds nothing to do. Switch it off once the summary says so.",
  status: "inactive" as const,
  trigger_type: "schedule" as const,
  trigger_config: { cron: BACKFILL_CRON },

  canvas_state: {
    viewport: { x: 0, y: 0, zoom: 0.9 },
    nodes: [
      { id: "trigger",    type: "trigger",   position: { x: X, y: -20 }, data: { label: "Every hour (minute 15)", triggerType: "schedule", triggerConfig: { cron: BACKFILL_CRON } } },
      { id: "inspect",    type: "operation", position: { x: X, y: 140 }, data: { label: `Inspect next ${BACKFILL_BATCH} products`, operationKey: "inspect", operationType: "run_maintenance_job", options: inspectBatchOptions } },
      { id: "log_result", type: "operation", position: { x: X, y: 300 }, data: { label: "Log what was done", operationKey: "log_result", operationType: "log", options: logBatchOptions } },
    ],
    edges: [
      { id: "e-0", source: "trigger", sourceHandle: "default", target: "inspect",    targetHandle: "default" },
      { id: "e-1", source: "inspect", sourceHandle: "default", target: "log_result", targetHandle: "default" },
    ],
  },

  operations: [
    { operation_key: "inspect",    operation_type: "run_maintenance_job", name: `Inspect next ${BACKFILL_BATCH} products`, sort_order: 0, position_x: X, position_y: 140, options: inspectBatchOptions },
    { operation_key: "log_result", operation_type: "log",                 name: "Log what was done",                       sort_order: 1, position_x: X, position_y: 300, options: logBatchOptions },
  ],

  connections: [
    { source_id: "trigger", source_handle: "default", target_id: "inspect",    connection_type: "default" as const },
    { source_id: "inspect", source_handle: "default", target_id: "log_result", connection_type: "default" as const },
  ],
}

export const PRODUCT_CUSTOMS_FLOW_DEFS = [EVENT_FLOW_DEF, BACKFILL_FLOW_DEF]

// ─── Runner ─────────────────────────────────────────────────────────────────

export default async function seedProductCustomsFlow({ container }: { container: any }) {
  const service: VisualFlowService = container.resolve(VISUAL_FLOWS_MODULE)

  for (const def of PRODUCT_CUSTOMS_FLOW_DEFS) {
    const [existing] = await service.listVisualFlows({ name: def.name } as any)
    if (existing) {
      console.log(`Flow "${def.name}" already exists (${existing.id}, ${existing.status}) — left as it is.`)
      continue
    }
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
    console.log(`Created flow "${def.name}": ${flow.id} (INACTIVE). Open /app/visual-flows/${flow.id}`)
  }
  console.log(`Nothing runs until a flow is set to Active in the editor.`)
}
