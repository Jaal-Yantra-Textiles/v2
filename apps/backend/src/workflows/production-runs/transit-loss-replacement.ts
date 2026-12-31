import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"

import { waiveNextBillStep } from "../../lib/payments/waive-bill-step"
import { assertMakerOpen } from "../../lib/maker-search"
import {
  assertMayChoose,
  claimTransitLossChoice,
  LOSS_ALREADY_CHOSEN,
  loadTransitLoss,
  releaseTransitLossChoice,
} from "../../lib/transit-loss-choice"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { type OwnFabricOnJob, ownFabricOnJob, partOfOwnFabric } from "../../modules/inventory_orders/lib/own-fabric"
import { isSamplePriced, jobPattern } from "../../modules/inventory_orders/lib/sample-price"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"

/**
 * Founder 2026-12-28 — the producer takes a transit loss as a REPLACEMENT:
 * a new job for the lost pieces, at JYT's cost.
 *
 * Same design, same estimate request, the maker who made the lost pieces (or
 * one the producer picks), quantity = pieces lost, priced at the producer's own
 * per-piece price from the original job. The job goes on its own bill, which
 * is waived in full straight away: the producer pays nothing, the maker is
 * paid as normal for the work, JYT carries the cost.
 *
 * Steps, each undone if a later one fails:
 *   1. read and refuse (nothing to undo)
 *   2. claim the choice (conditional on no choice yet) — undo: release it
 *   3. make the bill + job — undo: delete both
 *   4. point the loss at them (cleared by 2's undo)
 *   5. waive the whole bill: this starts the maker's job, like a payment would
 */

export type TransitLossReplacementInput = {
  transit_loss_id: string
  /** The producer acting, or null when staff act for them. */
  partner_id: string | null
  actor_id: string | null
  /** Another maker for the replacement; default the maker who made the lost pieces. */
  maker_partner_id?: string | null
}

type ReplacementPlan = {
  transit_loss_id: string
  producer_partner_id: string
  design_id: string
  design_inquiry_id: string
  design_inquiry_response_id: string
  maker_partner_id: string
  quantity: number
  amount: number
  commission_bps: number | null
  /** The maker's own fabric for the pieces made again: no commission on it. */
  own_fabric: OwnFabricOnJob | null
  currency_code: string
  /** The original job's picked steps (founder 2026-12-29); null = JYT's defaults. JYT's check is added last when the job starts. */
  task_template_ids: string[] | null
  /** The producer paid for an inspection: the remade pieces go to JYT too, for nothing more. */
  inspection_location_id: string | null
}

const num = (v: unknown) => {
  const n = typeof v === "object" && v !== null && "value" in (v as any) ? Number((v as any).value) : Number(v)
  return Number.isFinite(n) ? n : 0
}

export const NO_JOB_TO_REPEAT =
  "This loss is not on a maker's job billed through JYT, so there is no job to repeat. Take it as credit, or ask JYT."

const validateReplacementStep = createStep(
  "transit-loss-replacement-validate",
  async (input: TransitLossReplacementInput, { container }) => {
    const row = await loadTransitLoss(container, input.transit_loss_id)
    assertMayChoose(row, input.partner_id)

    const run: any = await (container.resolve(PRODUCTION_RUNS_MODULE) as any)
      .retrieveProductionRun(row.production_run_id)
      .catch(() => null)
    const jobId = run?.metadata?.purchase_bill_job_id
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const [job] = jobId ? await bills.listPurchaseBillJobs({ id: jobId }, { relations: ["bill"] }) : []
    if (!job || job.bill?.buyer_partner_id !== row.producer_partner_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NO_JOB_TO_REPEAT)
    }
    const maker = input.maker_partner_id || job.maker_partner_id
    if (maker !== job.maker_partner_id) {
      // A maker the producer picks must be taking outside work, and is never the producer.
      await assertMakerOpen(container as any, row.producer_partner_id, maker)
    } else if (maker === row.producer_partner_id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "You cannot send work to yourself as the maker")
    }
    const quantity = Math.round(num(row.pieces_lost))
    // JYT pays the maker for the piece again, not its own fee on it; the pattern is still there.
    const amount = Math.round(
      isSamplePriced(job) ? ((num(job.maker_amount) - jobPattern(job)) / Math.max(1, num(job.quantity))) * quantity : num(row.amount)
    )
    if (!(quantity > 0) || !(amount > 0)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This loss has no pieces to remake.")
    }
    const plan: ReplacementPlan = {
      transit_loss_id: row.id,
      producer_partner_id: row.producer_partner_id,
      design_id: job.design_id,
      design_inquiry_id: job.design_inquiry_id,
      design_inquiry_response_id: job.design_inquiry_response_id,
      maker_partner_id: maker,
      quantity,
      amount,
      commission_bps: job.commission_bps ?? null,
      own_fabric: isSamplePriced(job) ? null : partOfOwnFabric(ownFabricOnJob(job), quantity / Math.max(1, num(job.quantity))),
      currency_code: String(job.bill?.currency_code || row.currency_code || "inr").toLowerCase(),
      task_template_ids: Array.isArray(job.task_template_ids) && job.task_template_ids.length ? job.task_template_ids : null,
      inspection_location_id: job.inspection_location_id ?? null,
    }
    return new StepResponse(plan)
  }
)

const claimReplacementChoiceStep = createStep(
  "transit-loss-replacement-claim",
  async (input: { transit_loss_id: string; actor_id: string | null }, { container }) => {
    const ok = await claimTransitLossChoice(container, input.transit_loss_id, "replacement", input.actor_id)
    if (!ok) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, LOSS_ALREADY_CHOSEN)
    return new StepResponse(true, input.transit_loss_id)
  },
  async (id: string | undefined, { container }) => {
    if (!id) return
    await releaseTransitLossChoice(container, id, "replacement")
  }
)

const createReplacementBillStep = createStep(
  "transit-loss-replacement-bill",
  async (plan: ReplacementPlan, { container }) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const bill = await svc.createPurchaseBills({
      buyer_partner_id: plan.producer_partner_id,
      currency_code: plan.currency_code,
      total: plan.amount,
      payment_mode: "full",
      deposit_pct: null,
      metadata: { source: "estimate_job" },
    })
    let job: any
    try {
      job = await svc.createPurchaseBillJobs({
        bill_id: bill.id,
        design_id: plan.design_id,
        design_inquiry_id: plan.design_inquiry_id,
        design_inquiry_response_id: plan.design_inquiry_response_id,
        maker_partner_id: plan.maker_partner_id,
        quantity: plan.quantity,
        amount: plan.amount,
        commission_bps: plan.commission_bps,
        own_fabric: plan.own_fabric,
        task_template_ids: plan.task_template_ids,
        inspection_location_id: plan.inspection_location_id,
        replaces_transit_loss_id: plan.transit_loss_id,
      })
    } catch (e) {
      await svc.deletePurchaseBills(bill.id).catch(() => null)
      throw e
    }
    return new StepResponse({ bill_id: bill.id as string, job_id: job.id as string }, { bill_id: bill.id, job_id: job.id })
  },
  async (comp, { container }) => {
    if (!comp) return
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    await svc.deletePurchaseBillJobs(comp.job_id).catch(() => null)
    await svc.deletePurchaseBills(comp.bill_id).catch(() => null)
  }
)

const linkReplacementStep = createStep(
  "transit-loss-replacement-link",
  async (input: { transit_loss_id: string; bill_id: string; job_id: string }, { container }) => {
    await (container.resolve(FULLFILLED_ORDERS_MODULE) as any).updateTransitLosses({
      id: input.transit_loss_id,
      replacement_bill_id: input.bill_id,
      replacement_job_id: input.job_id,
    })
    return new StepResponse(true)
  }
)

const waiveReplacementBillStep = createStep(
  "transit-loss-replacement-waive",
  async (input: { bill_id: string; transit_loss_id: string; actor_id: string | null }, { container }) => {
    const out = await waiveNextBillStep(container, {
      bill_id: input.bill_id,
      whole: true,
      reason: `Replacement for pieces lost in transit (${input.transit_loss_id}), at JYT's cost`,
      by: input.actor_id,
    })
    return new StepResponse({ started_job_ids: out.started_job_ids })
  }
)

export const transitLossReplacementWorkflow = createWorkflow(
  "transit-loss-replacement",
  function (input: TransitLossReplacementInput) {
    const plan = validateReplacementStep(input)
    claimReplacementChoiceStep(
      transform({ input }, ({ input }) => ({ transit_loss_id: input.transit_loss_id, actor_id: input.actor_id }))
    )
    const made = createReplacementBillStep(plan)
    linkReplacementStep(
      transform({ input, made }, ({ input, made }) => ({
        transit_loss_id: input.transit_loss_id,
        bill_id: made.bill_id,
        job_id: made.job_id,
      }))
    )
    const waived = waiveReplacementBillStep(
      transform({ input, made }, ({ input, made }) => ({
        bill_id: made.bill_id,
        transit_loss_id: input.transit_loss_id,
        actor_id: input.actor_id,
      }))
    )
    return new WorkflowResponse({
      transit_loss_id: input.transit_loss_id,
      bill_id: made.bill_id,
      job_id: made.job_id,
      started_job_ids: waived.started_job_ids,
    })
  }
)
