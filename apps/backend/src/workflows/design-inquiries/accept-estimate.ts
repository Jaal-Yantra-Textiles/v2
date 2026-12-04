import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"

import { assertMakerOpen } from "../../lib/maker-search"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../lib/partner-plan-features"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { whyNotAcceptable } from "../../modules/design_inquiry/lib/estimate"
import type DesignInquiryService from "../../modules/design_inquiry/service"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import type ProductionRunService from "../../modules/production_runs/service"
import { createProductionRunWorkflow } from "../production-runs/create-production-run"
import { projectRunToUnifiedOrder } from "../production-runs/dual-write-unified-run-order"
import { sendPartnerText } from "../whatsapp/send-partner-text"

/**
 * #2753 S2d — a producer accepts a maker's firm estimate.
 *
 * Two runs, the shape an admin split already uses (parent + stage child):
 *
 *  · the PRODUCER's run (parent): their own production, so
 *    `metadata.source: "partner.self_serve"` — the agreed total shows as THEIR
 *    expense and is never a payable (#2028). It waits at `approved` until the
 *    maker accepts; the existing accept flips a parent to `in_progress`.
 *
 *  · the MAKER's run (child): `partner_id` = the maker, `sent_to_partner`,
 *    carrying the agreed total as `partner_cost_estimate`. Because every
 *    partner lifecycle route keys on `partner_id`, the maker accepts / declines
 *    / starts / finishes it with the screens they already have, and on
 *    completion it is ordinary commissioned work we pay through a payout
 *    (`source: "partner.estimate_accepted"` is deliberately NOT self-serve).
 *
 * The price is the estimate's, frozen at acceptance: unit_price × quantity +
 * setup_fee as the maker sent it — never recomputed from a rate card that may
 * have moved since.
 */

export const ESTIMATE_RUN_SOURCE = "partner.estimate_accepted"
export const ESTIMATE_RUN_ROLE = "maker"

export type AcceptEstimateInput = {
  producer_partner_id: string
  design_id: string
  design_name: string
  inquiry_id: string
  response_id: string
}

type Accepted = {
  inquiry_id: string
  response_id: string
  maker_id: string
  quantity: number
  unit: string
  unit_price: number
  setup_fee: number
  total: number
  currency_code: string
  lead_time_days: number | null
  firm_until: string | null
}

const validateAcceptEstimateStep = createStep(
  "validate-accept-estimate",
  async (input: AcceptEstimateInput, { container }) => {
    const service: DesignInquiryService = container.resolve(DESIGN_INQUIRY_MODULE)
    const [inquiry]: any[] = await (service as any).listDesignInquiries(
      {
        id: input.inquiry_id,
        design_id: input.design_id,
        kind: "estimate",
        requested_by_partner_id: input.producer_partner_id,
      },
      { relations: ["responses"], take: 1 }
    )
    // Someone else's request, or not an estimate request: it does not exist.
    if (!inquiry) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found")
    }
    const responses: any[] = inquiry.responses ?? []
    const response = responses.find((r) => r.id === input.response_id)
    if (!response) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate not found on this request")
    }

    const why = whyNotAcceptable(response, responses, new Date())
    if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)

    if (!(await partnerHasPlanFeature(container as any, input.producer_partner_id, PLAN_FEATURE_PRODUCER))) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Accepting estimates is part of the producer plan"
      )
    }
    // A maker who has since stopped taking outside work is not handed a job.
    await assertMakerOpen(container as any, input.producer_partner_id, response.partner_id)

    const accepted: Accepted = {
      inquiry_id: inquiry.id,
      response_id: response.id,
      maker_id: response.partner_id,
      quantity: Number(response.quantity ?? inquiry.facets?.quantity ?? 1),
      unit: response.unit ?? "piece",
      unit_price: Number(response.unit_price),
      setup_fee: Number(response.setup_fee ?? 0),
      total: Number(response.indicative_price),
      currency_code: String(response.currency_code || "inr").toLowerCase(),
      lead_time_days: response.lead_time_days ?? null,
      firm_until: response.firm_until ? new Date(response.firm_until).toISOString() : null,
    }
    return new StepResponse(accepted)
  }
)

/**
 * Claim the estimate BEFORE any run exists, so two clicks cannot both pass
 * validation and make two jobs: the second sees `accepted_at` on a sibling.
 */
const claimEstimateStep = createStep(
  "claim-estimate",
  async (input: { response_id: string; inquiry_id: string }, { container }) => {
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const siblings: any[] = await service.listDesignInquiryResponses(
      { inquiry_id: input.inquiry_id },
      { select: ["id", "accepted_at"] }
    )
    if (siblings.some((s) => s.accepted_at)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "An estimate on this request has already been accepted"
      )
    }
    await service.updateDesignInquiryResponses({ id: input.response_id, accepted_at: new Date() })
    return new StepResponse(true, input.response_id)
  },
  async (responseId: string | undefined, { container }) => {
    if (!responseId) return
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.updateDesignInquiryResponses({ id: responseId, accepted_at: null, production_run_id: null })
  }
)

const createMakerRunStep = createStep(
  "create-maker-run-from-estimate",
  async (input: { parent_run_id: string; accepted: Accepted; producer_partner_id: string }, { container }) => {
    const runs: ProductionRunService = container.resolve(PRODUCTION_RUNS_MODULE)
    const parent: any = await runs.retrieveProductionRun(input.parent_run_id)
    const a = input.accepted
    const child: any = await runs.createProductionRuns({
      parent_run_id: parent.id,
      role: ESTIMATE_RUN_ROLE,
      design_id: parent.design_id,
      partner_id: a.maker_id,
      quantity: a.quantity,
      snapshot: parent.snapshot,
      captured_at: parent.captured_at,
      run_type: parent.run_type ?? "production",
      status: "sent_to_partner",
      partner_cost_estimate: a.total,
      cost_type: "total",
      cost_currency: a.currency_code,
      metadata: {
        source: ESTIMATE_RUN_SOURCE,
        producer_partner_id: input.producer_partner_id,
        design_inquiry_id: a.inquiry_id,
        design_inquiry_response_id: a.response_id,
        estimate: {
          unit: a.unit,
          unit_price: a.unit_price,
          setup_fee: a.setup_fee,
          total: a.total,
          lead_time_days: a.lead_time_days,
          firm_until: a.firm_until,
        },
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

/**
 * The maker's work-order line, so the run shows in their orders (the partner
 * app reads work orders). Best-effort: the run is real either way, and a
 * failed projection is repairable, a thrown one would undo an accepted price.
 */
const projectMakerRunStep = createStep(
  "project-maker-run-to-work-order",
  async (input: { run_id: string }, { container }) => {
    const result = await projectRunToUnifiedOrder(container as any, input.run_id)
    return new StepResponse(result)
  }
)

const recordAcceptanceStep = createStep(
  "record-estimate-acceptance",
  async (input: { response_id: string; inquiry_id: string; run_id: string }, { container }) => {
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.updateDesignInquiryResponses({ id: input.response_id, production_run_id: input.run_id })
    await service.updateDesignInquiries({ id: input.inquiry_id, status: "closed" })
    return new StepResponse(true, input.inquiry_id)
  },
  async (inquiryId: string | undefined, { container }) => {
    if (!inquiryId) return
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.updateDesignInquiries({ id: inquiryId, status: "open" })
  }
)

const notifyMakerOfAcceptanceStep = createStep(
  "notify-maker-estimate-accepted",
  async (input: { run_id: string; accepted: Accepted; design_name: string }, { container }) => {
    const base = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
    const url = `/production-runs/${input.run_id}`
    const a = input.accepted
    const money = `₹${a.total.toLocaleString("en-IN")}`
    const sent = { bell: false, whatsapp: false }
    try {
      await createPartnerNotification(container as any, {
        partner_id: a.maker_id,
        title: "Your estimate was accepted",
        description: `${input.design_name}: ${a.quantity} ${a.unit} for ${money}. Accept the job to start.`,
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
          `Namaste ${greet_name}, your estimate for "${input.design_name}" was accepted: ` +
          `${a.quantity} ${a.unit} for ${money}. Please accept the job to start: ${base}${url}`,
      })
      sent.whatsapp = Boolean(out.sent)
    } catch {
      /* best-effort */
    }
    return new StepResponse(sent)
  }
)

export const acceptEstimateWorkflow = createWorkflow(
  "accept-estimate",
  function (input: AcceptEstimateInput) {
    const accepted = validateAcceptEstimateStep(input)
    claimEstimateStep({ response_id: input.response_id, inquiry_id: input.inquiry_id })

    const parentInput = transform({ input, accepted }, ({ input, accepted }) => ({
      design_id: input.design_id,
      partner_id: input.producer_partner_id,
      quantity: accepted.quantity,
      run_type: "production" as const,
      // Waits for the maker; their accept moves it to in_progress.
      status: "approved" as const,
      execution_mode: "outsourced" as const,
      sub_partner_id: accepted.maker_id,
      metadata: {
        source: "partner.self_serve",
        design_inquiry_id: accepted.inquiry_id,
        design_inquiry_response_id: accepted.response_id,
      },
    }))
    const parent = createProductionRunWorkflow.runAsStep({ input: parentInput })

    const parentId = transform({ parent }, ({ parent }) => String((parent as any).id))
    const child = createMakerRunStep(
      transform({ parentId, accepted, input }, ({ parentId, accepted, input }) => ({
        parent_run_id: parentId,
        accepted,
        producer_partner_id: input.producer_partner_id,
      }))
    )
    const childId = transform({ child }, ({ child }) => String((child as any).id))
    projectMakerRunStep(transform({ childId }, ({ childId }) => ({ run_id: childId })))
    recordAcceptanceStep(
      transform({ input, childId }, ({ input, childId }) => ({
        response_id: input.response_id,
        inquiry_id: input.inquiry_id,
        run_id: childId,
      }))
    )
    const notified = notifyMakerOfAcceptanceStep(
      transform({ childId, accepted, input }, ({ childId, accepted, input }) => ({
        run_id: childId,
        accepted,
        design_name: input.design_name,
      }))
    )

    return new WorkflowResponse({ parent, maker_run: child, accepted, notified })
  }
)
