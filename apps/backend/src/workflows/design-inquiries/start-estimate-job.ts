import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import partnerOrderLink from "../../links/partner-order"
import { PARTNER_MODULE } from "../../modules/partner"

import { materialHoldForJob } from "../../lib/jyt-materials"
import { takeBackSecondPatterns } from "../../lib/sample-price"
import { onlyWarehouse, requestsWithLaterStage } from "../../lib/producer-parcels"
import { partnerOwnLocationIds } from "../../lib/producer-run-access"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { notifyMakersNotChosen } from "../../lib/estimate-not-chosen-notice"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { makingIn, pickedFabric } from "../../modules/design_inquiry/lib/fabric-options"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { billReleased } from "../../modules/inventory_orders/lib/purchase-bill"
import { MATERIAL_HOLD_MESSAGE } from "../../modules/inventory_orders/lib/jyt-material"
import { isSamplePriced, jobPattern } from "../../modules/inventory_orders/lib/sample-price"
import { makerOwedForJob, makerOwedOnJob } from "../../modules/inventory_orders/lib/purchase-bill-job"
import { plannedSizes } from "../../lib/design-sizes"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import type ProductionRunService from "../../modules/production_runs/service"
import { linkDesignPartnerWorkflow } from "../designs/partner/link-design-to-partner"
import { resolveUnifiedOrderIdByLink } from "../inventory_orders/dual-write-unified-order"
import { runStepKindForTechnique } from "../../lib/production-run-steps"
import { attachProductionRunTasksWorkflow } from "../production-runs/attach-production-run-tasks"
import { createProductionRunWorkflow } from "../production-runs/create-production-run"
import { projectRunToUnifiedOrder } from "../production-runs/dual-write-unified-run-order"
import { sendPartnerText } from "../whatsapp/send-partner-text"
import { findEarlierStage } from "./earlier-stage"
import { flagLaterStageWithoutEarlier, repointLaterStages, undoRepointLaterStages, type RepointedStage } from "./later-stage-hold"
import { ESTIMATE_RUN_ROLE, ESTIMATE_RUN_SOURCE } from "./estimate-job-constants"
import { formatMoney } from "../inventory_orders/lib/order-whatsapp-text"

/**
 * #2753 S2e — the producer's money is in: give the maker the job.
 *
 * Runs once per billed job, after PayU confirms a payment on its bill (the
 * deposit, or the full amount). Two runs, the shape an admin split uses:
 *
 *  · the PRODUCER's run (parent): their own production, so
 *    `metadata.source: "partner.self_serve"` — the agreed total shows as THEIR
 *    expense and is never a payable (#2028). It waits at `approved` until the
 *    maker accepts; the existing accept flips a parent to `in_progress`.
 *
 *  · the MAKER's run (child): `partner_id` = the maker, `sent_to_partner`,
 *    carrying the agreed total as `partner_cost_estimate`. The maker accepts /
 *    declines / starts / finishes it with the screens they already have, and
 *    on completion it is ordinary commissioned work we pay through a payout.
 *
 * The price is the estimate's, frozen at acceptance — never recomputed from a
 * rate card that may have moved since.
 *
 * 🔴 PayU sends its webhook twice. The job is claimed with ONE conditional
 * UPDATE (awaiting_payment → sent), so two settles cannot make two jobs; the
 * loser stops at the claim.
 */

export const JOB_ALREADY_STARTED = "This job has already been sent to the maker"

type JobContext = {
  job_id: string
  bill_id: string
  producer_partner_id: string
  design_id: string
  design_name: string
  inquiry_id: string
  response_id: string
  maker_id: string
  quantity: number
  unit: string
  unit_price: number
  setup_fee: number
  total: number
  /** #2791 — what the maker is paid: `total` less JYT's share. */
  maker_total: number
  /** The part of it paid once whatever the pieces: a sample's pattern. */
  fixed_pay: number | null
  commission_bps: number | null
  currency_code: string
  lead_time_days: number | null
  firm_until: string | null
  /**
   * #2935 — the earlier stage's maker run this job waits on (stitching before
   * embroidery). NULL for a job that stands alone and starts at once.
   */
  after_run_id: string | null
  /** The earlier stage's request, when this job is a later stage. */
  after_inquiry_id: string | null
  /** A later stage whose earlier job is gone: held, never sent with no pieces to work on. */
  earlier_missing: boolean
  /** Founder 2026-12-28 — this job remakes pieces lost in transit (its bill is waived by JYT). */
  replacement: boolean
  /** The steps the producer picked (task template ids), or null for the defaults. */
  task_template_ids: string[] | null
  /** `sample`: the pieces are for the producer to look at, never put on sale. */
  run_type: "production" | "sample"
  /** The request's technique slug — picks the default steps. */
  technique: string | null
  /** The fabric the producer picked from the ones on the request. */
  picked_fabric: string | null
  /** JYT inspects these pieces: its warehouse, where the maker sends them. */
  inspection_location_id: string | null
  /** The pieces per size the maker was asked for. */
  planned_output: { size_label: string; color: null; quantity: number }[] | null
}

const claimBilledJobStep = createStep(
  "claim-billed-estimate-job",
  async (input: { job_id: string }, { container }) => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    // 🔴 Raw SQL on purpose: a service update with a status selector is a
    // read-then-write (see send-to-partner's claim, #780).
    const claimed = await pg.raw(
      `update inventory_purchase_bill_job set status = 'sent', updated_at = now()
        where id = ? and status = 'awaiting_payment' and deleted_at is null
        returning id`,
      [input.job_id]
    )
    if (!(claimed?.rows ?? []).length) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, JOB_ALREADY_STARTED)
    }
    return new StepResponse(true, input.job_id)
  },
  async (jobId: string | undefined, { container }) => {
    if (!jobId) return
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(
      `update inventory_purchase_bill_job set status = 'awaiting_payment', production_run_id = null, updated_at = now()
        where id = ? and status = 'sent'`,
      [jobId]
    )
  }
)

const loadBilledJobStep = createStep(
  "load-billed-estimate-job",
  async (input: { job_id: string }, { container }) => {
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const job: any = await bills.retrievePurchaseBillJob(input.job_id, { relations: ["bill"] })
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const response: any = await inquiries.retrieveDesignInquiryResponse(job.design_inquiry_response_id)

    let designName = "your design"
    try {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: job.design_id } })
      designName = data?.[0]?.name || designName
    } catch {
      /* a job without its design's name still goes out */
    }

    // #2935 — a later stage waits on the earlier maker's run. Accept refuses a
    // later stage until the earlier one is a job, so a missing run here means
    // the earlier job was withdrawn since: start this one standalone and say so.
    // Founder 2026-12-28 — a replacement for pieces lost in transit is priced
    // on its own (the lost pieces only, no setup fee) and never waits on an
    // earlier stage: the pieces it remakes were already past it.
    const replacement = !!job.replaces_transit_loss_id
    let technique: string | null = null
    let runType: "production" | "sample" = "production"
    // Not caught: a failed read must not turn a sample into goods for sale.
    // The job goes back to waiting and is retried. No row = the defaults.
    const [asked]: any[] = await inquiries.listDesignInquiries({ id: job.design_inquiry_id }, { take: 1 })
    technique = asked?.facets?.technique ?? null
    if (asked?.purpose === "sample") runType = "sample"
    const picked = pickedFabric(asked)
    const agreed = picked ? makingIn(response, picked.inventory_item_id) : { unit_price: Number(response.unit_price ?? 0), total: Number(response.indicative_price ?? job.amount) }

    let afterRunId: string | null = null
    const earlier = replacement ? null : await findEarlierStage(container, job.design_inquiry_id).catch(() => null)
    if (earlier) {
      afterRunId = earlier.maker_run_id
      if (!afterRunId) {
        // It used to start standalone: the maker got a job with no pieces to
        // work on. Now it is held until a new earlier maker's run exists.
        const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
        logger?.warn?.(`[estimate-job] ${job.id} is a later stage of ${earlier.inquiry_id}, which has no job any more; held`)
      }
    }

    const ctx: JobContext = {
      job_id: job.id,
      bill_id: job.bill_id ?? job.bill?.id,
      producer_partner_id: job.bill?.buyer_partner_id,
      design_id: job.design_id,
      design_name: designName,
      inquiry_id: job.design_inquiry_id,
      response_id: job.design_inquiry_response_id,
      maker_id: job.maker_partner_id,
      quantity: Number(job.quantity),
      unit: response.unit ?? "piece",
      unit_price: replacement ? Math.round((Number(job.amount) / Math.max(1, Number(job.quantity))) * 100) / 100 : agreed.unit_price,
      setup_fee: replacement ? 0 : Number(response.setup_fee ?? 0),
      // The estimate's own total (paise and all) is what the maker is owed;
      // the bill carries it rounded to whole rupees for PayU. A replacement's
      // job carries its own price: the lost pieces only.
      // A sample: their price, their 10% and the pattern.
      total: isSamplePriced(job) ? makerOwedOnJob(job, []).total : replacement ? Number(job.amount) : agreed.total,
      // #2791 — the maker's run carries what the MAKER is paid (JYT's share off).
      maker_total: isSamplePriced(job) ? makerOwedOnJob(job, []).total : makerOwedForJob(replacement ? Number(job.amount) : agreed.total, [], job.commission_bps),
      fixed_pay: jobPattern(job) || null,
      commission_bps: job.commission_bps ?? null,
      currency_code: String(job.bill?.currency_code || "inr").toLowerCase(),
      lead_time_days: response.lead_time_days ?? null,
      firm_until: response.firm_until ? new Date(response.firm_until).toISOString() : null,
      after_run_id: afterRunId,
      after_inquiry_id: earlier?.inquiry_id ?? null,
      earlier_missing: !!earlier && !afterRunId,
      replacement,
      task_template_ids: Array.isArray(job.task_template_ids) && job.task_template_ids.length ? job.task_template_ids : null,
      technique,
      picked_fabric: picked?.name ?? null,
      inspection_location_id: job.inspection_location_id ?? null,
      run_type: runType,
      planned_output: await plannedSizes(container, {
        design_id: job.design_id,
        sizes: asked?.facets?.sizes,
        quantity: Number(job.quantity),
      }),
    }
    return new StepResponse(ctx)
  }
)

const createMakerRunStep = createStep(
  "create-maker-run-from-estimate",
  async (input: { parent_run_id: string; job: JobContext }, { container }) => {
    const runs: ProductionRunService = container.resolve(PRODUCTION_RUNS_MODULE)
    const parent: any = await runs.retrieveProductionRun(input.parent_run_id)
    const a = input.job
    // The pieces go to the producer's warehouse when they have just one, unless
    // a later maker is waiting for them. Several or none: the producer says.
    const home = (await requestsWithLaterStage(container, [a.inquiry_id])).size
      ? null
      : onlyWarehouse(await partnerOwnLocationIds(container, a.producer_partner_id))
    const child: any = await runs.createProductionRuns({
      parent_run_id: parent.id,
      role: ESTIMATE_RUN_ROLE,
      design_id: parent.design_id,
      partner_id: a.maker_id,
      quantity: a.quantity,
      planned_output: a.planned_output,
      snapshot: parent.snapshot,
      captured_at: parent.captured_at,
      run_type: parent.run_type ?? "production",
      // #2935 — a later stage waits for the earlier maker's pieces; the
      // estimate-stage release starts it (see lib/estimate-stage.ts).
      status: a.after_run_id || a.earlier_missing ? "approved" : "sent_to_partner",
      ...(a.after_run_id ? { depends_on_run_ids: [a.after_run_id] } : {}),
      partner_cost_estimate: a.maker_total,
      cost_type: "total",
      fixed_pay: a.fixed_pay,
      cost_currency: a.currency_code,
      // Set by JYT, so neither the producer nor the maker can point it elsewhere.
      ...(a.inspection_location_id
        ? { send_to_kind: "location", send_to_location_id: a.inspection_location_id, send_to_order_id: null, send_to_set_by: "jyt" }
        : home
          ? { send_to_kind: "location", send_to_location_id: home, send_to_set_by: "default" }
          : {}),
      metadata: {
        source: ESTIMATE_RUN_SOURCE,
        producer_partner_id: a.producer_partner_id,
        design_inquiry_id: a.inquiry_id,
        design_inquiry_response_id: a.response_id,
        purchase_bill_id: a.bill_id,
        purchase_bill_job_id: a.job_id,
        estimate: {
          unit: a.unit,
          unit_price: a.unit_price,
          setup_fee: a.setup_fee,
          total: a.total,
          commission_bps: a.commission_bps,
          maker_receives: a.maker_total,
          lead_time_days: a.lead_time_days,
          firm_until: a.firm_until,
        },
        ...(a.after_inquiry_id
          ? {
              stage: {
                after_run_id: a.after_run_id,
                after_inquiry_id: a.after_inquiry_id,
                ...(a.earlier_missing ? { earlier_gone: { at: new Date().toISOString() } } : {}),
              },
            }
          : {}),
      },
    } as any)
    return new StepResponse(child, child.id)
  },
  async (childId: string | undefined, { container }) => {
    if (!childId) return
    const runs: ProductionRunService = container.resolve(PRODUCTION_RUNS_MODULE)
    await runs.deleteProductionRuns(childId)
  }
)

/** This job comes after another: that one's pieces go to this maker now, not to the filled-in warehouse. */
const clearEarlierDefaultPlaceStep = createStep(
  "clear-earlier-stage-default-place",
  async (input: { after_run_id: string | null }, { container }) => {
    if (!input.after_run_id) return new StepResponse(null, null)
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const { rows } = await pg.raw(
      `with old as (select id, send_to_location_id from production_runs where id = ? and send_to_set_by = 'default' for update)
       update production_runs r
          set send_to_kind = null, send_to_location_id = null, send_to_set_by = null, updated_at = now()
         from old where r.id = old.id
       returning old.id, old.send_to_location_id`,
      [input.after_run_id]
    )
    return new StepResponse(null, rows[0] ?? null)
  },
  async (old: { id: string; send_to_location_id: string } | null | undefined, { container }) => {
    if (!old) return
    await (container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any).raw(
      `update production_runs set send_to_kind = 'location', send_to_location_id = ?, send_to_set_by = 'default', updated_at = now()
        where id = ? and send_to_kind is null`,
      [old.send_to_location_id, old.id]
    )
  }
)

/**
 * The PRODUCER owns their run's work order (the D3 partner↔order link), so
 * "View job" opens it. The projection only links a partner once a run is
 * sent / in progress, and this run waits at `approved` for the maker — so,
 * found in the browser run 2026-12-05, the producer's own job 404'd. Only the
 * producer is linked here: the maker works their own run's order, and linking
 * them as a sub-partner would show them the same job twice.
 */
const linkProducerToJobOrderStep = createStep(
  "link-producer-to-estimate-job-order",
  async (input: { parent_run_id: string; producer_partner_id: string }, { container }) => {
    const orderId = (await resolveUnifiedOrderIdByLink(container as any, "production_runs", input.parent_run_id)) ?? null
    if (!orderId) return new StepResponse<{ linked: boolean; order_id: string | null }>({ linked: false, order_id: null })
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: existing } = await query.graph({
      entity: partnerOrderLink.entryPoint,
      fields: ["order_id"],
      filters: { partner_id: input.producer_partner_id, order_id: orderId },
    }).catch(() => ({ data: [] }))
    if (!(existing ?? []).length) {
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      await link.create([
        {
          [PARTNER_MODULE]: { partner_id: input.producer_partner_id },
          [Modules.ORDER]: { order_id: orderId },
          data: { partner_id: input.producer_partner_id, order_id: orderId, assigned_at: new Date().toISOString() },
        },
      ])
    }
    return new StepResponse<{ linked: boolean; order_id: string | null }>({ linked: true, order_id: orderId })
  }
)

/** The maker's work-order line, so the run shows in their orders. Idempotent. */
const projectMakerRunStep = createStep(
  "project-maker-run-to-work-order",
  async (input: { run_id: string }, { container }) => {
    const result = await projectRunToUnifiedOrder(container as any, input.run_id)
    return new StepResponse(result)
  }
)

const recordJobStartedStep = createStep(
  "record-estimate-job-started",
  async (input: { job_id: string; response_id: string; run_id: string; replacement?: boolean }, { container }) => {
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await bills.updatePurchaseBillJobs({ id: input.job_id, production_run_id: input.run_id })
    // A replacement job leaves the estimate pointing at the original run.
    if (input.replacement) return new StepResponse(true, undefined as string | undefined)
    await inquiries.updateDesignInquiryResponses({ id: input.response_id, production_run_id: input.run_id })
    return new StepResponse(true, input.response_id)
  },
  async (responseId: string | undefined, { container }) => {
    if (!responseId) return
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await inquiries.updateDesignInquiryResponses({ id: responseId, production_run_id: null })
  }
)

/**
 * A new maker run for this request: later stages held because the earlier
 * maker dropped out now wait on it. Compensated: they go back to waiting.
 */
const repointLaterStagesStep = createStep(
  "repoint-later-estimate-stages",
  async (input: { inquiry_id: string; design_id: string; run_id: string; replacement?: boolean }, { container }) => {
    // A replacement remakes pieces already past this stage: later stages keep their run.
    if (input.replacement) return new StepResponse({ repointed_run_ids: [] as string[] }, [] as RepointedStage[])
    const moved = await repointLaterStages(container, input)
    return new StepResponse({ repointed_run_ids: moved.map((m) => m.run_id) }, moved)
  },
  async (moved: RepointedStage[] | undefined, { container }) => {
    await undoRepointLaterStages(container, moved)
  }
)

/** Held because the earlier job is gone: the producer and JYT are told (best-effort). */
const flagHeldLaterStageStep = createStep(
  "flag-held-later-estimate-stage",
  async (input: { run_id: string; job: JobContext }, { container }) => {
    if (!input.job.earlier_missing || !input.job.after_inquiry_id) return new StepResponse({ flagged: false })
    await flagLaterStageWithoutEarlier(container, {
      run_id: input.run_id,
      design_id: input.job.design_id,
      producer_partner_id: input.job.producer_partner_id,
      earlier_inquiry_id: input.job.after_inquiry_id,
    }).catch(() => null)
    return new StepResponse({ flagged: true })
  }
)

const notifyMakerOfJobStep = createStep(
  "notify-maker-estimate-job",
  async (input: { run_id: string; job: JobContext }, { container }) => {
    const base = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
    const url = `/production-runs/${input.run_id}`
    const a = input.job
    // #2791 — tell the maker what THEY receive, and why it is less than the quote.
    const pct = a.commission_bps ? a.commission_bps / 100 : 0
    const money = pct
      ? `${formatMoney(a.total, a.currency_code)} (you receive ${formatMoney(a.maker_total, a.currency_code)} after JYT's ${pct}%)`
      : formatMoney(a.total, a.currency_code)
    const what = `${a.quantity} ${a.unit}${a.quantity === 1 ? "" : "s"}${a.picked_fabric ? ` in ${a.picked_fabric}` : ""}`
    const sent = { bell: false, whatsapp: false }
    if (a.replacement) {
      // Founder 2026-12-28 — pieces lost in transit, remade at JYT's cost.
      try {
        await createPartnerNotification(container as any, {
          partner_id: a.maker_id,
          title: "Replacement job",
          description: `${a.design_name}: ${what} to replace pieces lost in transit, for ${money}. Accept the job to start.`,
          url,
          resource_type: "production_run",
          resource_id: input.run_id,
          trigger_type: "estimate_accepted",
          idempotency_key: `transit_loss_replacement:${a.job_id}`,
        } as any)
        sent.bell = true
      } catch {
        /* best-effort */
      }
      try {
        const out = await sendPartnerText(container as any, {
          partner_id: a.maker_id,
          context_type: "transit_loss_replacement",
          context_id: a.job_id,
          compose: ({ greet_name }) =>
            `Namaste ${greet_name}, a replacement job for "${a.design_name}": ${what} to replace pieces lost in transit, ` +
            `for ${money}. Please accept the job to start: ${base}${url}`,
        })
        sent.whatsapp = Boolean(out.sent)
      } catch {
        /* best-effort */
      }
      return new StepResponse({ ...sent, not_chosen: [] as string[] })
    }
    try {
      await createPartnerNotification(container as any, {
        partner_id: a.maker_id,
        title: "Your estimate was accepted",
        description: a.after_run_id || a.earlier_missing
          ? `${a.design_name}: ${what} for ${money}. It starts when the pieces from the earlier stage reach you; we will tell you.`
          : `${a.design_name}: ${what} for ${money}. Accept the job to start.`,
        url,
        resource_type: "production_run",
        resource_id: input.run_id,
        trigger_type: "estimate_accepted",
        idempotency_key: `estimate_accepted:${a.response_id}`,
      } as any)
      sent.bell = true
    } catch {
      /* best-effort */
    }
    try {
      const out = await sendPartnerText(container as any, {
        partner_id: a.maker_id,
        context_type: "estimate_accepted",
        context_id: a.response_id,
        compose: ({ greet_name }) =>
          a.after_run_id || a.earlier_missing
            ? `Namaste ${greet_name}, your estimate for "${a.design_name}" was accepted: ` +
              `${what} for ${money}. The pieces come to you from the earlier stage first; ` +
              `we will message you when they arrive. Details: ${base}${url}`
            : `Namaste ${greet_name}, your estimate for "${a.design_name}" was accepted: ` +
              `${what} for ${money}. Please accept the job to start: ${base}${url}`,
      })
      sent.whatsapp = Boolean(out.sent)
    } catch {
      /* best-effort */
    }
    // #3096 gap 2 — the makers who were not chosen hear so, once.
    const notChosen = await notifyMakersNotChosen(container as any, {
      inquiry_id: a.inquiry_id,
      chosen_response_id: a.response_id,
      chosen_maker_id: a.maker_id,
      design_name: a.design_name,
    }).catch(() => [] as string[])
    return new StepResponse({ ...sent, not_chosen: notChosen })
  }
)

export const startEstimateJobWorkflow = createWorkflow(
  "start-estimate-job",
  function (input: { job_id: string }) {
    claimBilledJobStep(input)
    const job = loadBilledJobStep(input)

    const parentInput = transform({ job }, ({ job }) => ({
      design_id: job.design_id,
      partner_id: job.producer_partner_id,
      quantity: job.quantity,
      planned_output: job.planned_output,
      run_type: job.run_type,
      // Waits for the maker; their accept moves it to in_progress.
      status: "approved" as const,
      execution_mode: "outsourced" as const,
      sub_partner_id: job.maker_id,
      metadata: {
        source: "partner.self_serve",
        design_inquiry_id: job.inquiry_id,
        design_inquiry_response_id: job.response_id,
        purchase_bill_id: job.bill_id,
      },
    }))
    const parent = createProductionRunWorkflow.runAsStep({ input: parentInput })

    const parentId = transform({ parent }, ({ parent }) => String((parent as any).id))
    linkProducerToJobOrderStep(
      transform({ parentId, job }, ({ parentId, job }) => ({
        parent_run_id: parentId,
        producer_partner_id: job.producer_partner_id,
      }))
    )
    const child = createMakerRunStep(
      transform({ parentId, job }, ({ parentId, job }) => ({ parent_run_id: parentId, job }))
    )
    clearEarlierDefaultPlaceStep(transform({ job }, ({ job }) => ({ after_run_id: job.after_run_id ?? null })))
    const childId = transform({ child }, ({ child }) => String((child as any).id))
    // The maker's steps (founder 2026-12-28): the producer's pick, else JYT's
    // defaults for the technique. Same task creator as admin dispatch. A
    // later stage waiting at `approved` gets its steps now too.
    attachProductionRunTasksWorkflow.runAsStep({
      input: transform({ childId, job }, ({ childId, job }) => ({
        production_run_id: childId,
        template_ids: job.task_template_ids,
        picked_by_partner_id: job.producer_partner_id,
        kind: runStepKindForTechnique(job.technique),
        fallback_to_defaults: true,
        enforce_jyt_check: true,
      })),
    })
    projectMakerRunStep(transform({ childId }, ({ childId }) => ({ run_id: childId })))
    recordJobStartedStep(
      transform({ job, childId }, ({ job, childId }) => ({
        job_id: job.job_id,
        response_id: job.response_id,
        run_id: childId,
        replacement: job.replacement,
      }))
    )
    repointLaterStagesStep(
      transform({ childId, job }, ({ childId, job }) => ({
        inquiry_id: job.inquiry_id,
        design_id: job.design_id,
        run_id: childId,
        replacement: job.replacement,
      }))
    )
    flagHeldLaterStageStep(transform({ childId, job }, ({ childId, job }) => ({ run_id: childId, job })))
    const notified = notifyMakerOfJobStep(
      transform({ childId, job }, ({ childId, job }) => ({ run_id: childId, job }))
    )
    return new WorkflowResponse({ parent, maker_run: child, notified })
  }
)

/**
 * Send every job on a paid bill that has not gone out yet. Each on its own —
 * one failure must not hold back the others, and the money is already real.
 * Safe to repeat (PayU's second webhook): a job already sent stops at the claim.
 */
export async function startBillJobs(container: any, billId: string): Promise<string[]> {
  const started = await startWaitingBillJobs(container, billId)
  // A clubbed bill: the fabric bought for this job is set aside for its run.
  // Runs on every call, so a repeat webhook heals one that was interrupted.
  await (require("../../lib/supplier-to-maker") as typeof import("../../lib/supplier-to-maker")).tieBillOrdersToJobs(container, billId)
  // Fabric pointed at one of these makers before the job had a run.
  await tieDropOrdersForBill(container, billId)
  return started
}

async function startWaitingBillJobs(container: any, billId: string): Promise<string[]> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const jobs: any[] = await bills.listPurchaseBillJobs({ bill_id: billId, status: "awaiting_payment" })
  if (!jobs.length) return []
  // Money is in (all of the first payment on a clubbed bill), or the producer's
  // transit-loss credit covers the bill in full (founder 2026-12-28).
  const bill: any = await bills.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] }).catch(() => null)
  if (!bill || !billReleased(bill, bill.payments ?? [], bill.adjustments ?? [])) return []

  const started: string[] = []
  for (const job of jobs) {
    // One pattern for a design and maker: this one is paid, so an unpaid second one goes.
    await takeBackSecondPatterns(container, job, bill.buyer_partner_id).catch((e: any) =>
      logger?.error?.(`[estimate-job] job=${job.id} is paid, but another accepted sample still asks for a pattern: ${e?.message ?? e}`)
    )
    try {
      // #2990 — JYT fabric on this design: the job waits until it is paid for
      // and counted in at this maker. The job stays `awaiting_payment`; paying
      // the material or the maker's count calls this again.
      const hold = await materialHoldForJob(container, job)
      if (hold) {
        logger?.info?.(`[estimate-job] bill=${billId} job=${job.id} waits: ${MATERIAL_HOLD_MESSAGE[hold]}`)
        continue
      }
      await startEstimateJobWorkflow(container).run({ input: { job_id: job.id } })
      started.push(job.id)
      // The maker now works this design: a full design link, not the prospect
      // view the request gave them. Best-effort, like a self-serve outsourced run.
      await linkDesignPartnerWorkflow(container)
        .run({ input: { design_id: job.design_id, partners: [{ partner_id: job.maker_partner_id }] } })
        .catch(() => null)
    } catch (e: any) {
      if (String(e?.message ?? "").includes(JOB_ALREADY_STARTED)) continue
      logger?.error?.(`[estimate-job] bill=${billId} paid but job=${job.id} could not be sent: ${e?.message ?? e}`)
      try {
        const notifications: any = container.resolve(Modules.NOTIFICATION)
        await notifications.createNotifications([
          {
            to: "",
            channel: "feed",
            template: "admin-ui",
            data: {
              title: "Paid maker job not sent",
              description: `Bill ${billId} is paid but the maker's job ${job.id} could not be sent: ${e?.message ?? e}. A repeat PayU webhook will retry; otherwise ask engineering.`,
            },
          },
        ])
      } catch {
        /* the log line above still records it */
      }
    }
  }
  return started
}

/** Never throws: the jobs have gone out either way. */
async function tieDropOrdersForBill(container: any, billId: string): Promise<void> {
  try {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const bill = await svc.retrievePurchaseBill(billId, { relations: ["jobs"] })
    const { tieDropOrdersToRun } = require("../../lib/purchase-drop") as typeof import("../../lib/purchase-drop")
    for (const j of (bill?.jobs ?? []) as any[]) {
      if (j.status !== "sent" || !j.production_run_id) continue
      await tieDropOrdersToRun(container, {
        design_id: j.design_id,
        maker_partner_id: j.maker_partner_id,
        production_run_id: j.production_run_id,
        buyer_partner_id: bill.buyer_partner_id,
      })
    }
  } catch {
    /* best-effort */
  }
}
