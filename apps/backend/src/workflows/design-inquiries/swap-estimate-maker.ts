import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { isStalled, STALL_DAYS } from "../../lib/producer-run-sends"
import { retrieveRunForProducer } from "../../lib/producer-run-access"
import { runStepKindForRun } from "../../lib/run-add-steps"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { jobPattern } from "../../modules/inventory_orders/lib/sample-price"
import { PARTNER_MODULE } from "../../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { attachProductionRunTasksWorkflow } from "../production-runs/attach-production-run-tasks"
import { sendPartnerText } from "../whatsapp/send-partner-text"
import { ESTIMATE_RUN_SOURCE } from "./estimate-job-constants"
import { currencyOfRun } from "../../lib/work-orders/own-currency"

/**
 * Swap the maker of a producer's job (founder 2026-12-28, shape A).
 *
 * After `STALL_DAYS` (10) with no change on the maker's run, the PRODUCER — or
 * JYT staff — moves the job to another maker:
 *
 *  - the stalled maker keeps the pieces they made and handed over, and is paid
 *    for exactly those (#3095): their run shrinks to that count, at the agreed
 *    rate; with none made, their run is cancelled and no money moves;
 *  - the new maker gets a new run for the remainder AT THE SAME AGREED RATE
 *    (the producer pays nothing more, JYT tops nothing up) and must accept it;
 *  - the job, the accepted estimate and the producer's own run now point at
 *    the new run; later stages wait on it too;
 *  - no second swap until the new maker's run has been quiet `STALL_DAYS`.
 *
 * A Medusa workflow under a lock on the run; every record change has a
 * compensation. Messages to both makers and the producer go after it.
 */

export const SWAP_OPEN_STATUSES = new Set(["sent_to_partner", "in_progress"])
export const MOVED_REASON = "Job moved to another maker"

export type SwapMakerInput = {
  run_id: string
  new_maker_id: string
  actor_type: "partner" | "admin"
  actor_id: string
  reason: string
}

type SwapPlan = {
  old_run_id: string
  old_maker_id: string | null
  parent_run_id: string | null
  parent_sub_partner_id: string | null
  producer_partner_id: string | null
  job_id: string
  /** The job's maker before the swap — restored on undo. */
  job_maker_id: string
  response_id: string | null
  design_id: string
  quantity: number
  made: number
  remaining: number
  old_amount: number
  new_amount: number
  unit_rate: number
  currency: string | null
  later_run_ids: string[]
  old_run_before: { quantity: number; partner_cost_estimate: number | null; status: string; cancelled_reason: string | null; metadata: Record<string, any> }
  new_run_fields: Record<string, any>
}

/**
 * PURE — split a job between the stalled maker (what they made) and the new
 * maker (the rest), at the agreed rate. Amounts add up to the agreed total.
 */
export function splitJobForSwap(args: { quantity: number; made: number; agreed_total: number }) {
  const quantity = Math.max(0, Number(args.quantity) || 0)
  const made = Math.min(quantity, Math.max(0, Math.floor(Number(args.made) || 0)))
  const total = Math.max(0, Number(args.agreed_total) || 0)
  const oldAmount = quantity > 0 ? Math.round((total * made) / quantity * 100) / 100 : 0
  return {
    made,
    remaining: quantity - made,
    old_amount: oldAmount,
    new_amount: Math.round((total - oldAmount) * 100) / 100,
    unit_rate: quantity > 0 ? Math.round((total / quantity) * 100) / 100 : 0,
  }
}

/** Pieces the stalled maker made and handed over: the largest count we have, never above the run. */
async function piecesMadeOnRun(container: any, run: any): Promise<number> {
  const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const rows: any[] = await transfers.listGoodsTransfers({ production_run_id: run.id }, { take: 500 }).catch(() => [])
  const handed = rows
    .filter((t) => t.status === "in_transit" || t.status === "delivered")
    .reduce((s, t) => s + (Number(t.quantity) || 0), 0)
  const made = Math.max(Number(run.produced_quantity) || 0, Number(run.arrived_quantity) || 0, handed)
  return Math.min(made, Number(run.quantity) || 0)
}

/** Read and refuse; no change. */
const planSwapStep = createStep(
  "swap-estimate-maker-plan",
  async (input: SwapMakerInput, { container }) => {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const run: any =
      input.actor_type === "partner"
        ? await retrieveRunForProducer(container, input.run_id, input.actor_id)
        : await runs.retrieveProductionRun(input.run_id).catch(() => null)
    if (!run) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${input.run_id} not found`)
    const meta = run.metadata ?? {}
    if (meta.source !== ESTIMATE_RUN_SOURCE || !meta.purchase_bill_job_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a maker's run on a producer's job can be moved to another maker.")
    }
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const job: any = await bills.retrievePurchaseBillJob(meta.purchase_bill_job_id).catch(() => null)
    if (!job || job.status !== "sent" || job.production_run_id !== run.id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This run is not the job's current maker run, or the job is closed.")
    }

    if (job.own_fabric) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This job is made in the maker's own fabric, so it cannot move to another maker. Ask JYT to stop it, then ask another maker for a price."
      )
    }

    // The first maker made the pattern and keeps its pay; a new maker needs one of their own.
    if (run.started_at && jobPattern(job) > 0) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This maker has started the sample and made its pattern, so it cannot move to another maker. Ask JYT to stop it, then ask another maker for a sample."
      )
    }

    // A run the swapped-in maker turned down can be moved again at once.
    const declinedSwap = run.status === "awaiting_reassignment" && !!meta.swapped_from_run_id
    if (!declinedSwap) {
      if (!SWAP_OPEN_STATUSES.has(String(run.status))) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This job is ${String(run.status).replace(/_/g, " ")}; there is no maker to replace.`)
      }
      if (!isStalled(run)) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `The maker can be replaced once the job has had no progress for ${STALL_DAYS} days.`
        )
      }
    }

    const producer = meta.producer_partner_id ?? null
    if (input.new_maker_id === run.partner_id || input.new_maker_id === producer) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose a different maker.")
    }
    const partners: any = container.resolve(PARTNER_MODULE)
    const newMaker: any = await partners.retrievePartner(input.new_maker_id).catch(() => null)
    if (!newMaker || newMaker.status !== "active") {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "That maker was not found or is not active.")
    }

    const quantity = Number(run.quantity) || 0
    const made = declinedSwap ? 0 : await piecesMadeOnRun(container, run)
    const agreedTotal = Number(run.partner_cost_estimate) || 0
    const split = splitJobForSwap({ quantity, made, agreed_total: agreedTotal })
    if (split.remaining <= 0) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Every piece of this job is already made; there is nothing to move.")
    }

    const parent: any = run.parent_run_id ? await runs.retrieveProductionRun(run.parent_run_id).catch(() => null) : null
    const all: any[] = await runs.listProductionRuns(
      { design_id: run.design_id },
      { select: ["id", "status", "depends_on_run_ids"], take: null }
    )
    const later = all.filter(
      (r) => r.status !== "completed" && r.status !== "cancelled" && (r.depends_on_run_ids ?? []).includes(run.id)
    )

    const plan: SwapPlan = {
      old_run_id: run.id,
      old_maker_id: run.partner_id ?? run.previous_partner_id ?? null,
      parent_run_id: run.parent_run_id ?? null,
      parent_sub_partner_id: parent?.sub_partner_id ?? null,
      producer_partner_id: producer,
      job_id: job.id,
      job_maker_id: job.maker_partner_id,
      response_id: meta.design_inquiry_response_id ?? null,
      design_id: run.design_id,
      quantity,
      made: split.made,
      remaining: split.remaining,
      old_amount: split.old_amount,
      new_amount: split.new_amount,
      unit_rate: split.unit_rate,
      currency: run.cost_currency ?? null,
      later_run_ids: later.map((r) => r.id),
      old_run_before: {
        quantity,
        partner_cost_estimate: run.partner_cost_estimate ?? null,
        status: run.status,
        cancelled_reason: run.cancelled_reason ?? null,
        metadata: meta,
      },
      new_run_fields: {
        parent_run_id: run.parent_run_id ?? null,
        role: run.role ?? null,
        design_id: run.design_id,
        snapshot: run.snapshot ?? null,
        captured_at: run.captured_at ?? null,
        run_type: run.run_type ?? "production",
        depends_on_run_ids: run.depends_on_run_ids ?? null,
        cost_type: "total",
        fixed_pay: run.fixed_pay ?? null,
        cost_currency: run.cost_currency ?? null,
        // A place JYT set stays set: moving the job is not a way round it. The
        // producer's only warehouse, filled in for them, stays right too.
        ...(run.send_to_set_by === "jyt" || run.send_to_set_by === "default"
          ? {
              send_to_kind: run.send_to_kind,
              send_to_location_id: run.send_to_location_id ?? null,
              send_to_order_id: run.send_to_order_id ?? null,
              send_to_set_by: run.send_to_set_by,
            }
          : {}),
        metadata: { ...meta, swapped_from_run_id: run.id, swap_reason: input.reason, swapped_at: new Date().toISOString() },
      },
    }
    return new StepResponse(plan)
  }
)

/**
 * The stalled maker's run: shrunk to the pieces made (paid for those), or —
 * none made — cancelled with no money moving. Undo: exactly as it was.
 */
export const closeOldRunStep = createStep(
  "swap-estimate-maker-close-old-run",
  async (plan: SwapPlan, { container }) => {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const swappedOut = { at: new Date().toISOString(), made: plan.made, by_quantity: plan.quantity }
    if (plan.made > 0) {
      await runs.updateProductionRuns({
        id: plan.old_run_id,
        quantity: plan.made,
        partner_cost_estimate: plan.old_amount,
        metadata: { ...plan.old_run_before.metadata, swapped_out: swappedOut },
      })
    } else {
      // A direct status write: the `production_run.cancelled` event (which
      // credits the producer's bill for unmade pieces) must NOT fire — the
      // new maker makes them, on the same money.
      await runs.updateProductionRuns({
        id: plan.old_run_id,
        status: "cancelled",
        cancelled_reason: MOVED_REASON,
        metadata: { ...plan.old_run_before.metadata, swapped_out: swappedOut },
      })
    }
    return new StepResponse(true, { id: plan.old_run_id, ...plan.old_run_before })
  },
  async (before, { container }) => {
    if (!before) return
    await (container.resolve(PRODUCTION_RUNS_MODULE) as any).updateProductionRuns({
      id: before.id,
      quantity: before.quantity,
      partner_cost_estimate: before.partner_cost_estimate,
      status: before.status,
      cancelled_reason: before.cancelled_reason,
      metadata: before.metadata,
    })
  }
)

/** The new maker's run for the remainder, at the agreed rate, waiting for them to accept. Undo: deleted. */
export const createNewMakerRunStep = createStep(
  "swap-estimate-maker-new-run",
  async (input: { plan: SwapPlan; new_maker_id: string }, { container }) => {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const created: any = await runs.createProductionRuns({
      ...input.plan.new_run_fields,
      partner_id: input.new_maker_id,
      quantity: input.plan.remaining,
      partner_cost_estimate: input.plan.new_amount,
      status: "sent_to_partner",
    })
    return new StepResponse({ id: created.id as string }, created.id as string)
  },
  async (id, { container }) => {
    if (!id) return
    await (container.resolve(PRODUCTION_RUNS_MODULE) as any).deleteProductionRuns(id)
  }
)

/**
 * The job, the accepted estimate and the producer's run now point at the new
 * run; later stages wait on it too. Undo: every pointer as it was.
 */
type RepointUndo = {
  job_id: string
  job_maker_id: string
  old_run_id: string
  response_id: string | null
  parent_run_id: string | null
  parent_sub_partner_id: string | null
  later: { id: string; depends_on_run_ids: string[] }[]
}

async function undoRepoint(container: any, prev: RepointUndo) {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
  await bills.updatePurchaseBillJobs({ id: prev.job_id, production_run_id: prev.old_run_id, maker_partner_id: prev.job_maker_id })
  if (prev.response_id) await inquiries.updateDesignInquiryResponses({ id: prev.response_id, production_run_id: prev.old_run_id })
  if (prev.parent_run_id) await runs.updateProductionRuns({ id: prev.parent_run_id, sub_partner_id: prev.parent_sub_partner_id })
  for (const l of prev.later) await runs.updateProductionRuns({ id: l.id, depends_on_run_ids: l.depends_on_run_ids })
}

export const repointJobStep = createStep(
  "swap-estimate-maker-repoint",
  async (input: { plan: SwapPlan; new_run_id: string; new_maker_id: string }, { container }) => {
    const { plan, new_run_id } = input
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const undo: RepointUndo = {
      job_id: plan.job_id,
      job_maker_id: plan.job_maker_id,
      old_run_id: plan.old_run_id,
      response_id: plan.response_id ?? null,
      parent_run_id: plan.parent_run_id ?? null,
      parent_sub_partner_id: plan.parent_sub_partner_id ?? null,
      later: [],
    }

    try {
      // The job's maker is the CURRENT maker: rework/QC tasks, their notices, the
      // material hold and the job and bill reads all follow it. Money does not —
      // each run's payout keys on that run's own partner and share — so the
      // stalled maker is still paid for their pieces.
      await bills.updatePurchaseBillJobs({ id: plan.job_id, production_run_id: new_run_id, maker_partner_id: input.new_maker_id })
      if (plan.response_id) {
        await inquiries.updateDesignInquiryResponses({ id: plan.response_id, production_run_id: new_run_id })
      }
      if (plan.parent_run_id) {
        await runs.updateProductionRuns({ id: plan.parent_run_id, sub_partner_id: input.new_maker_id })
      }
      for (const id of plan.later_run_ids) {
        const r: any = await runs.retrieveProductionRun(id)
        const deps: string[] = r.depends_on_run_ids ?? []
        undo.later.push({ id, depends_on_run_ids: deps })
        // Still waits on the stalled maker's pieces (if any were made), and on the new maker's.
        const next = plan.made > 0 ? Array.from(new Set([...deps, new_run_id])) : deps.map((d) => (d === plan.old_run_id ? new_run_id : d))
        await runs.updateProductionRuns({ id, depends_on_run_ids: next })
      }
    } catch (e) {
      // A failing step's own compensation never runs: undo what this step wrote.
      await undoRepoint(container, undo).catch(() => null)
      throw e
    }
    return new StepResponse(true, undo)
  },
  async (prev, { container }) => {
    if (!prev) return
    await undoRepoint(container, prev)
  }
)

export const swapEstimateMakerWorkflow = createWorkflow("swap-estimate-maker", (input: SwapMakerInput) => {
  const key = transform({ input }, ({ input }) => `swap-estimate-maker:${input.run_id}`)
  acquireLockStep({ key, timeout: 15, ttl: 60 })
  const plan = planSwapStep(input)
  closeOldRunStep(plan)
  const created = createNewMakerRunStep(transform({ plan, input }, ({ plan, input }) => ({ plan, new_maker_id: input.new_maker_id })))
  repointJobStep(
    transform({ plan, input, created }, ({ plan, input, created }) => ({ plan, new_run_id: created.id, new_maker_id: input.new_maker_id }))
  )
  releaseLockStep({ key })
  return new WorkflowResponse({ plan, new_run_id: created.id })
})

export type SwapMakerResult = {
  old_run_id: string
  new_run_id: string
  made: number
  remaining: number
  old_maker_paid_for: number
  new_maker_amount: number
  unit_rate: number
}

const money = (n: number, cur: string | null) => `${cur && cur.toLowerCase() !== "inr" ? cur.toUpperCase() + " " : "₹"}${Math.round(n).toLocaleString("en-IN")}`

/** Run the swap, then tell both makers and the producer (never undone). */
export async function swapEstimateMaker(container: any, input: SwapMakerInput): Promise<SwapMakerResult> {
  const out: any = await swapEstimateMakerWorkflow(container).run({ input, throwOnError: false })
  if (out.errors?.length) {
    const err = out.errors[0]?.error
    throw err instanceof Error ? err : new MedusaError(err?.type ?? MedusaError.Types.UNEXPECTED_STATE, err?.message ?? String(err))
  }
  const plan: SwapPlan = out.result.plan
  const newRunId: string = out.result.new_run_id
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)

  // The new maker carries on the SAME steps the stalled maker had (the old
  // run's, else JYT's defaults for the work), JYT's check last. After the swap
  // is safely written: a failure here never undoes it — staff are told and add
  // the steps (POST /admin/production-runs/:id/add-steps).
  try {
    const newRun: any = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(newRunId)
    const steps: any = await attachProductionRunTasksWorkflow(container).run({
      input: {
        production_run_id: newRunId,
        copy_from_run_id: plan.old_run_id,
        kind: await runStepKindForRun(container, newRun),
        enforce_jyt_check: true,
      },
      throwOnError: false,
    })
    const why = steps.errors?.[0]?.error?.message ?? steps.result?.skipped
    if (why) throw new Error(String(why))
  } catch (e: any) {
    logger?.error?.(`[swap-maker] run ${newRunId} has no steps: ${e?.message}`)
    await (container.resolve(Modules.NOTIFICATION) as any)
      .createNotifications([
        {
          to: "",
          channel: "feed",
          template: "admin-ui",
          data: {
            title: "A swapped job has no steps",
            description: `Run ${newRunId} (moved from ${plan.old_run_id}) could not be given its steps: ${e?.message}. Add them from the run (add steps).`,
          },
        },
      ])
      .catch(() => null)
  }

  const tell = async (partnerId: string | null, title: string, body: string, url: string, key: string) => {
    if (!partnerId) return
    await createPartnerNotification(container, {
      partner_id: partnerId,
      title,
      description: body,
      url,
      resource_type: "production_run",
      resource_id: url.split("/").pop(),
      trigger_type: "estimate_maker_swapped",
      idempotency_key: key,
    } as any).catch((e: any) => logger?.warn?.(`[swap-maker] bell to ${partnerId}: ${e?.message}`))
    await sendPartnerText(container, {
      partner_id: partnerId,
      context_type: "estimate_maker_swapped",
      context_id: key,
      compose: ({ greet_name }) => `Namaste ${greet_name}, ${body}`,
    }).catch((e: any) => logger?.warn?.(`[swap-maker] WhatsApp to ${partnerId}: ${e?.message}`))
  }

  // What the makers read is in the job's own currency; a failed read never undoes the swap.
  const currency = await currencyOfRun(container, {
    id: plan.old_run_id,
    cost_currency: plan.currency,
    design_id: plan.design_id,
  }).catch(() => plan.currency)

  // The stalled maker.
  if (plan.old_run_before.status !== "awaiting_reassignment") {
    await tell(
      plan.old_maker_id,
      plan.made > 0 ? "Job reduced to the pieces you made" : MOVED_REASON,
      plan.made > 0
        ? `this job had no progress for ${STALL_DAYS} days, so the rest has moved to another maker. You keep the ${plan.made} piece(s) you made and are paid ${money(plan.old_amount, currency)} for them: finish and hand them over as usual.`
        : `this job had no progress for ${STALL_DAYS} days and has moved to another maker. Nothing was made, so nothing is due either way.`,
      `/production-runs/${plan.old_run_id}`,
      `estimate_maker_swapped_out:${plan.old_run_id}`
    )
  }
  // The new maker: the rate is the old agreed rate, and they must accept.
  await tell(
    newRunId ? (await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(newRunId)).partner_id : null,
    "New job — accept at the agreed rate",
    `a producer's job needs a new maker: ${plan.remaining} piece(s) at the agreed rate of ${money(plan.unit_rate, currency)} a piece, ${money(plan.new_amount, currency)} in all. This rate is fixed (it is what the producer already paid for). Accept the job if you can make it at this rate, or decline.`,
    `/production-runs/${newRunId}`,
    `estimate_maker_swapped_in:${newRunId}`
  )
  // The producer.
  await tell(
    plan.producer_partner_id,
    "Your job moved to a new maker",
    `${plan.remaining} piece(s) of your job went to a new maker at the same rate; you pay nothing more.` +
      (plan.made > 0 ? ` The first maker keeps the ${plan.made} piece(s) they made.` : ""),
    `/production-runs/${newRunId}`,
    `estimate_maker_swapped_producer:${newRunId}`
  )

  try {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    for (const [runId, summary] of [
      [plan.old_run_id, `Maker replaced (${input.actor_type}): ${plan.made} made stay here, ${plan.remaining} moved to run ${newRunId}. ${input.reason}`],
      [newRunId, `Took over ${plan.remaining} piece(s) from run ${plan.old_run_id} at the agreed rate.`],
    ] as const) {
      await runs.createProductionRunActivities({
        production_run_id: runId,
        activity_type: "lifecycle_event",
        kind: "maker_swapped",
        actor_type: input.actor_type,
        actor_id: input.actor_id,
        partner_id: input.actor_type === "partner" ? input.actor_id : null,
        channel: null,
        message_id: null,
        template_name: null,
        recipient: null,
        summary: String(summary).slice(0, 500),
        payload: { old_run_id: plan.old_run_id, new_run_id: newRunId, made: plan.made, remaining: plan.remaining },
        occurred_at: new Date(),
      })
    }
  } catch {
    // timeline only
  }

  return {
    old_run_id: plan.old_run_id,
    new_run_id: newRunId,
    made: plan.made,
    remaining: plan.remaining,
    old_maker_paid_for: plan.old_amount,
    new_maker_amount: plan.new_amount,
    unit_rate: plan.unit_rate,
  }
}
