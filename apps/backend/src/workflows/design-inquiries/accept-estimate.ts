import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import {
  type ClubPlan,
  FABRIC_FIRST_STAGE_ONLY,
  moveFabricToBill,
  planClubbedFabric,
  returnFabricFromBill,
  settleOpenFabricLinks,
} from "../../lib/design-fabric"
import { activatePaidBillMaterials, sendBillOrdersToSuppliers } from "../../lib/payments/purchase-bill-payu"
import { estimateCourier, producerPaysCourier } from "../../lib/courier-terms"
import { inspectionColumns, inspectionToBill } from "../../lib/jyt-inspection"
import { assertMakerOpen } from "../../lib/maker-search"
import { ownFabricFor, readFabricOffers, whyNotThisFabric } from "../../lib/maker-fabric-offer"
import { requirePickedFabric } from "../../lib/request-fabric"
import { assertNotHeldBySample } from "../../lib/sample-first"
import { type SampleFabricWaiting, type SamplePrice, fabricWithoutPrice, readSamplePrices, samplePatternLockKey } from "../../lib/sample-price"
import { resolvePartnerTemplateSelection } from "../../lib/partner-task-templates"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../lib/partner-plan-features"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { whyNotAcceptable } from "../../modules/design_inquiry/lib/estimate"
import { NO_FABRIC_PICKED, makingIn, oneOfEach, picksOne } from "../../modules/design_inquiry/lib/fabric-options"
import { replacedItems, withoutReplaced } from "../../modules/design_inquiry/lib/own-fabric-offer"
import type { RequestMaterial } from "../../modules/design_inquiry/lib/sample"
import type DesignInquiryService from "../../modules/design_inquiry/service"
import { findEarlierStage, whyEarlierStageBlocksAccept } from "./earlier-stage"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import type { FabricPieces } from "../../modules/inventory_orders/lib/fabric-pieces"
import type { OwnFabricOnJob } from "../../modules/inventory_orders/lib/own-fabric"
import { r2 } from "../../modules/inventory_orders/lib/paise"
import { fabricShare, ruleOnRequest } from "../../modules/inventory_orders/lib/sample-price"
import { clubbedPrice, depositPct } from "../../modules/inventory_orders/lib/clubbed-bill"
import type { BillMode } from "../../modules/inventory_orders/lib/purchase-bill"
import { resolveRetailFeeRates } from "../../modules/partner_billing/resolve-fee-rate"
import { BILL_LOCK, openPurchaseBillPaymentStep, purchaseBillLockKey } from "../inventory_orders/purchase-bill"
import {
  applyTransitLossCreditsToBill,
  cancelTransitLossCreditAdjustments,
  refreshBillCreditStatus,
} from "../../lib/transit-loss-choice"
import { startBillJobs } from "./start-estimate-job"

export { ESTIMATE_RUN_ROLE, ESTIMATE_RUN_SOURCE } from "./estimate-job-constants"

/**
 * #2753 S2d/S2e — a producer accepts a maker's firm estimate, and pays for it.
 *
 * Accepting does NOT hand the maker a job. It claims the estimate (one per
 * request), puts the job on a producer purchase bill — the same bill, PayU
 * link, deposit / balance arithmetic, credits and refunds as material
 * purchases — and opens the payment. Once PayU confirms money on the bill (the
 * deposit, or the full amount) `startBillJobs` makes the runs and tells the
 * maker (start-estimate-job.ts). Founder, 2026-12-05: "estimate deposit needs
 * to be made".
 *
 * The price is the estimate's, frozen at acceptance: unit_price × quantity +
 * setup_fee as the maker sent it — never recomputed from a rate card that may
 * have moved since. The bill asks for it in whole rupees (PayU).
 */

export type AcceptEstimateInput = {
  producer_partner_id: string
  design_id: string
  inquiry_id: string
  response_id: string
  payment_mode?: BillMode
  deposit_pct?: number
  /**
   * The steps the maker will work through, task template ids in order: JYT's
   * or the producer's own. Leave out for JYT's defaults for the technique.
   */
  task_template_ids?: string[] | null
  /**
   * One price for the finished design (founder 2026-12-29): unpaid fabric to
   * put on the same bill. JYT material lines of this design, and purchases
   * from other partners, which then go straight to this maker. Leave both out
   * and the bill holds the maker's work alone.
   */
  jyt_material_line_ids?: string[] | null
  purchase_ids?: string[] | null
  /** What the producer saw for the maker's work: refused when it has changed since. */
  expected_amount?: number | null
  /** The maker's own fabric, verified by JYT, in place of the one on the request. */
  maker_fabric_offer_id?: string | null
  /** The producer was shown who pays the courier and what it may cost. Without it the courier is never billed. */
  courier_terms_shown?: boolean
  /** What they saw for JYT's inspection, 0 for none: refused when it has changed since. */
  expected_inspection_amount?: number | null
}

export type AcceptedEstimate = {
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
  /** The fabric picked from the ones on the request; null when there was no choice. */
  picked_fabric_id: string | null
  /** The maker's own fabric, priced for these pieces. */
  own_fabric: OwnFabricOnJob | null
}

const hasFabric = (input: AcceptEstimateInput) =>
  !!(input.jyt_material_line_ids?.length || input.purchase_ids?.length)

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
    if (inquiry.cancelled_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, ESTIMATE_REQUEST_CANCELLED)
    const responses: any[] = inquiry.responses ?? []
    const response = responses.find((r) => r.id === input.response_id)
    if (!response) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate not found on this request")
    }

    const why = whyNotAcceptable(response, responses, new Date())
    if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)

    // #2935 — a later stage is accepted only once the earlier stage is a job.
    const stageBlock = whyEarlierStageBlocksAccept(await findEarlierStage(container, inquiry.id))
    if (stageBlock) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, stageBlock)

    if (!(await partnerHasPlanFeature(container as any, input.producer_partner_id, PLAN_FEATURE_PRODUCER))) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Accepting estimates is part of the producer plan"
      )
    }
    // A maker who has since stopped taking outside work is not handed a job.
    await assertMakerOpen(container as any, input.producer_partner_id, response.partner_id)

    const currency = String(response.currency_code || "inr").toLowerCase()
    if (currency !== "inr") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payment through JYT is in INR; this estimate is in ${currency.toUpperCase()}.`
      )
    }

    const offer = (await readFabricOffers(container, [response.id])).get(response.id)
    // The approved sample was made in it: the full order is too, asked for or not.
    const own = input.maker_fabric_offer_id || offer?.from_offer_id ? offer : null
    if (input.maker_fabric_offer_id || own) {
      const why = offer?.id === (input.maker_fabric_offer_id ?? offer?.id) ? whyNotThisFabric(offer, response, Number(response.quantity ?? inquiry.facets?.quantity ?? 1)) : PRICE_CHANGED
      if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
    }
    const picked = own ? null : requirePickedFabric(inquiry)
    const making = picked
      ? makingIn(response, picked.inventory_item_id)
      : { unit_price: Number(response.unit_price), total: Number(response.indicative_price) }

    const accepted: AcceptedEstimate = {
      inquiry_id: inquiry.id,
      response_id: response.id,
      maker_id: response.partner_id,
      quantity: Number(response.quantity ?? inquiry.facets?.quantity ?? 1),
      unit: response.unit ?? "piece",
      unit_price: making.unit_price,
      setup_fee: Number(response.setup_fee ?? 0),
      total: making.total,
      currency_code: currency,
      lead_time_days: response.lead_time_days ?? null,
      firm_until: response.firm_until ? new Date(response.firm_until).toISOString() : null,
      picked_fabric_id: picked?.inventory_item_id ?? null,
      own_fabric: own ? ownFabricFor(own, Number(response.quantity ?? inquiry.facets?.quantity ?? 1)) : null,
    }
    // The producer's pick of steps: refused here, before anything is billed,
    // if it names a template that is not JYT's or theirs.
    if (input.task_template_ids?.length) {
      await resolvePartnerTemplateSelection(container, input.producer_partner_id, input.task_template_ids)
    }
    if (!(Math.round(accepted.total) > 0)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This estimate has no price to pay")
    }
    return new StepResponse(accepted)
  }
)

/** Which fabric goes on the bill, checked before anything changes. An empty plan when none was chosen. */
const planFabricStep = createStep(
  "plan-estimate-fabric",
  async (input: { request: AcceptEstimateInput; accepted: AcceptedEstimate }, { container }) => {
    const { request, accepted } = input
    const empty: ClubPlan = {
      producer_partner_id: request.producer_partner_id,
      design_id: request.design_id,
      maker_partner_id: accepted.maker_id,
      maker_location_id: null,
      fabric: [],
    }
    if (!hasFabric(request)) return new StepResponse({ plan: empty, lock_keys: [] as string[] })
    if (await findEarlierStage(container, accepted.inquiry_id)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, FABRIC_FIRST_STAGE_ONLY)
    }
    if ((accepted.picked_fabric_id || accepted.own_fabric) && request.jyt_material_line_ids?.length) {
      const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
      const [inquiry] = await service.listDesignInquiries({ id: accepted.inquiry_id }, { take: 1 })
      const own = accepted.own_fabric ? (await readFabricOffers(container, [accepted.response_id])).get(accepted.response_id) : null
      const others = own
        ? replacedItems(inquiry, own)
        : (inquiry?.facets?.materials ?? []).map((m: any) => m.inventory_item_id).filter((id: any) => id !== accepted.picked_fabric_id)
      const lines: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillMaterials(
        { id: request.jyt_material_line_ids },
        { take: null }
      )
      if (lines.some((l) => others.includes(l.inventory_item_id))) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, accepted.own_fabric ? "You chose the maker's own fabric, so JYT's does not go on this bill" : "Only the fabric you picked goes on this bill")
      }
    }
    const plan = await planClubbedFabric(container, {
      producer_partner_id: request.producer_partner_id,
      design_id: request.design_id,
      maker_partner_id: accepted.maker_id,
      material_line_ids: request.jyt_material_line_ids ?? [],
      purchase_ids: request.purchase_ids ?? [],
    })
    const oldBills = Array.from(new Set(plan.fabric.map((f) => f.bill_id).filter(Boolean))) as string[]
    return new StepResponse({ plan, lock_keys: oldBills.sort().map(purchaseBillLockKey) })
  }
)

/** Under the old bills' locks: PayU says whether their open links were paid meanwhile. */
const settleFabricLinksStep = createStep("settle-estimate-fabric-links", async (input: { plan: ClubPlan }, { container }) => {
  await settleOpenFabricLinks(container, input.plan.fabric.map((f) => f.bill_id).filter(Boolean) as string[])
  return new StepResponse(true)
})

/** The fabric leaves its own unpaid bill for this one. Undo: back where it was. */
const moveFabricStep = createStep(
  "move-fabric-to-estimate-bill",
  async (input: { bill_id: string; plan: ClubPlan }, { container }) => {
    if (!input.plan.fabric.length) return new StepResponse(false, null as string | null)
    await moveFabricToBill(container, input.bill_id, input.plan)
    return new StepResponse(true, input.bill_id as string | null)
  },
  async (billId: string | null | undefined, { container }) => {
    if (billId) await returnFabricFromBill(container, billId)
  }
)

/**
 * Claim the estimate BEFORE anything is billed, so two clicks cannot both pass
 * validation and make two bills.
 *
 * 🔴 It used to read the siblings, then write `accepted_at` — a read-then-write:
 * two requests landing together both read "none accepted" and both wrote
 * (#2753, found reviewing S2e). Now one transaction locks the REQUEST row
 * first, so a second accept on any estimate of that request waits, then sees
 * the first one's `accepted_at` with a fresh snapshot and stops.
 */
export const ESTIMATE_ALREADY_ACCEPTED = "An estimate on this request has already been accepted"

export const PRICE_CHANGED = "The price changed since you opened it. Look at it again before you accept."

export const ESTIMATE_REQUEST_CANCELLED = "This request was cancelled, so no price on it can be accepted"

const claimEstimateStep = createStep(
  "claim-estimate",
  async (input: { response_id: string; inquiry_id: string; picked_fabric_id: string | null; own_offer_id: string | null }, { container }) => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.transaction(async (trx: any) => {
      const row = await trx.raw(`select cancelled_at, fabric_mode, picked_fabric_id from design_inquiry where id = ? for update`, [input.inquiry_id])
      if ((row?.rows ?? [])[0]?.cancelled_at) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, ESTIMATE_REQUEST_CANCELLED)
      }
      const now = (row?.rows ?? [])[0]
      if (!input.own_offer_id && picksOne(now) && (!now.picked_fabric_id || now.picked_fabric_id !== input.picked_fabric_id)) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, now.picked_fabric_id ? PRICE_CHANGED : NO_FABRIC_PICKED)
      }
      const taken = await trx.raw(
        `select id from design_inquiry_response
          where inquiry_id = ? and accepted_at is not null and deleted_at is null limit 1`,
        [input.inquiry_id]
      )
      if ((taken?.rows ?? []).length) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, ESTIMATE_ALREADY_ACCEPTED)
      }
      // The producer asked this maker for a sample first: the full order waits.
      await assertNotHeldBySample(trx, input.response_id)
      await trx.raw(
        `update design_inquiry_response set accepted_at = now(), updated_at = now()
          where id = ? and inquiry_id = ? and deleted_at is null`,
        [input.response_id, input.inquiry_id]
      )
      // The maker's fabric, still the one that was priced: they change it under their answer's row, held here.
      if (input.own_offer_id) {
        const still = await trx.raw(
          `select id from design_inquiry_fabric_offer
            where id = ? and response_id = ? and status = 'verified' and deleted_at is null for update`,
          [input.own_offer_id, input.response_id]
        )
        if (!(still?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, PRICE_CHANGED)
      }
    })
    return new StepResponse(true, input.response_id)
  },
  async (responseId: string | undefined, { container }) => {
    if (!responseId) return
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.updateDesignInquiryResponses({ id: responseId, accepted_at: null, production_run_id: null })
  }
)

/** A sample made in each fabric: what a check, and the credit for one failed piece, go by. */
const fabricPiecesOf = (inquiry: any, price: SamplePrice): FabricPieces[] =>
  (inquiry.facets.materials as RequestMaterial[]).map((m) => ({
    inventory_item_id: m.inventory_item_id as string,
    name: m.name,
    pieces: Number(m.pieces),
    fabric_extra: fabricShare(
      [
        ...price.fabric.filter((f) => f.inventory_item_id === m.inventory_item_id).map((f) => f.share_on),
        ...price.fabric_waiting.filter((f) => f.inventory_item_id === m.inventory_item_id).map((f) => f.cost),
      ],
      price.rule.maker_bps
    ),
  }))

/** What the job costs, read after the claim: from then on the maker's price can no longer change. */
async function priceOfJob(
  container: any,
  a: AcceptedEstimate,
  input: { producer_partner_id: string; design_id: string }
): Promise<{ total: number; job: Record<string, unknown>; inspection: number; fabric_waiting?: SampleFabricWaiting[] }> {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [asked] = await service.listDesignInquiries({ id: a.inquiry_id }, { relations: ["responses"], take: 1 })
  const own = a.own_fabric
  const offer = own ? (await readFabricOffers(container, [a.response_id])).get(a.response_id) : null
  // Without the fabric theirs stands in for; what is left is priced as always.
  const inquiry = asked && offer ? withoutReplaced(asked, offer) : asked
  const agreed = await inspectionToBill(container, { ...input, inquiry: asked, response_id: a.response_id, own_fabric: offer })
  const inspection = agreed?.price.amount ?? 0
  if (inquiry && ruleOnRequest(inquiry)) {
    const response = inquiry.responses.find((r: any) => r.id === a.response_id)
    const sample = (
      await readSamplePrices(container, { ...input, inquiries: [{ ...inquiry, responses: [response] }] })
    ).get(a.response_id)
    // Not in stock is fine. No price or no metres is not: the maker's 10% on it would be lost without a word.
    const [noPrice] = sample ? fabricWithoutPrice(sample) : []
    if (noPrice) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `There is no price for ${noPrice} now. ${picksOne(inquiry) ? "Pick another fabric, or ask JYT for this one." : "Ask JYT for it, then accept."}`
      )
    }
    const price = sample?.job
    if (!price) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This estimate has no price to pay")
    return {
      total: price.amount + (own?.amount ?? 0),
      inspection,
      fabric_waiting: sample.fabric_waiting,
      job: {
        ...inspectionColumns(agreed),
        amount: price.amount + (own?.amount ?? 0),
        maker_amount: r2(price.maker_amount + (own?.maker ?? 0)),
        own_fabric: own,
        maker_extra_amount: price.maker_extra_amount,
        pattern_amount: price.pattern_amount,
        jyt_fee_amount: price.jyt_fee_amount,
        jyt_fee_gst_amount: price.jyt_fee_gst_amount,
        // The 10% above is all JYT takes on a sample.
        commission_bps: 0,
        fabric_pieces: oneOfEach(inquiry) ? fabricPiecesOf(inquiry, sample) : null,
      },
    }
  }
  // #2791 — JYT's share comes off the maker's pay; frozen now so a later
  // change of rate never moves a job already agreed. The maker's own
  // commission override wins over the platform default (15%).
  const { commission_bps } = await resolveRetailFeeRates(container, { partnerId: a.maker_id })
  const total = Math.round(a.total) + (own?.amount ?? 0)
  return { total: own ? total : a.total, inspection, job: { amount: total, commission_bps, own_fabric: own, ...inspectionColumns(agreed) } }
}

/** One bill for the job: the estimate's total, in full or as a deposit now and the balance later. */
const billEstimateJobStep = createStep(
  "bill-estimate-job",
  async (
    input: {
      accepted: AcceptedEstimate
      producer_partner_id: string
      design_id: string
      payment_mode?: BillMode
      deposit_pct?: number
      task_template_ids?: string[] | null
      plan: ClubPlan
      expected_amount?: number | null
      courier_terms_shown?: boolean
      expected_inspection_amount?: number | null
    },
    { container }
  ) => {
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const a = input.accepted
    const billIt = async () => {
      const price = await priceOfJob(container, a, input)
      if (input.expected_amount != null && Math.round(input.expected_amount) !== Math.round(price.total)) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, PRICE_CHANGED)
      }
      if (input.expected_inspection_amount != null && input.expected_inspection_amount !== price.inspection) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, PRICE_CHANGED)
      }
      // The inspection is paid like the maker's work: with a deposit, its share now and the rest later.
      const work = Math.round(price.total) + price.inspection
      const mode: BillMode = input.payment_mode ?? "deposit"
      const pct = mode === "deposit" ? depositPct(input.deposit_pct) : null
      // Fabric on the same bill: all of it is due first, with the making's deposit.
      const clubbed = input.plan.fabric.length
        ? clubbedPrice({
            making: work,
            fabric: input.plan.fabric.map((f) => f.amount),
            payment_mode: mode,
            deposit_pct: input.deposit_pct,
          })
        : null
      const bill = await svc.createPurchaseBills({
        buyer_partner_id: input.producer_partner_id,
        currency_code: a.currency_code,
        total: clubbed?.total ?? work,
        payment_mode: mode,
        deposit_pct: pct,
        first_payment_amount: clubbed?.due_now ?? null,
        metadata: { source: "estimate_job" },
      })
      const courier = !!input.courier_terms_shown && producerPaysCourier()
      const estimate = courier
        ? await estimateCourier(container, {
            producer_partner_id: input.producer_partner_id,
            inquiry_id: a.inquiry_id,
            response_id: a.response_id,
          })
        : null
      const job = await svc.createPurchaseBillJobs({
        bill_id: bill.id,
        design_id: input.design_id,
        design_inquiry_id: a.inquiry_id,
        design_inquiry_response_id: a.response_id,
        maker_partner_id: a.maker_id,
        quantity: a.quantity,
        ...price.job,
        task_template_ids: input.task_template_ids?.length ? Array.from(new Set(input.task_template_ids)) : null,
        courier_payer: courier ? "producer" : null,
        courier_estimate_paise: estimate ? Math.round(estimate.amount * 100) : null,
      })
      return { bill_id: bill.id as string, job_id: job.id as string, fabric_waiting: price.fabric_waiting ?? [] }
    }
    // Takes turns with a payment for another sample here: its pattern is then seen as made (takeBackSecondPatterns).
    const made = await (container.resolve(Modules.LOCKING) as any).execute(
      [samplePatternLockKey(input.design_id, a.maker_id)],
      billIt,
      { timeout: 15 }
    )
    return new StepResponse(made, made)
  },
  async (comp, { container }) => {
    if (!comp) return
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    try {
      await svc.deletePurchaseBillJobs(comp.job_id)
      await svc.deletePurchaseBills(comp.bill_id)
    } catch {
      /* best-effort rollback */
    }
  }
)

/**
 * Founder 2026-12-28 — pieces lost in transit on an earlier job that the
 * producer took as CREDIT come off this new production bill (at JYT's cost).
 * Undo: the credit adjustments are cancelled, so the credit is open again.
 */
const applyTransitLossCreditStep = createStep(
  "apply-transit-loss-credit",
  async (input: { bill_id: string }, { container }) => {
    const out = await applyTransitLossCreditsToBill(container, input.bill_id)
    // A bill the credit covers in full is `paid` (paid_by_credit_at), never "awaiting payment".
    if (out.applied > 0) await refreshBillCreditStatus(container, input.bill_id)
    return new StepResponse(
      { applied: out.applied, fully_covered: out.applied > 0 && out.owed_after <= 0 },
      out.adjustment_ids
    )
  },
  async (ids: string[] | undefined, { container }) => {
    await cancelTransitLossCreditAdjustments(container, ids ?? [])
  }
)

/** A bill the credit covers in full has nothing to pay: the maker's job goes out now. */
const startCreditCoveredJobStep = createStep(
  "start-credit-covered-estimate-job",
  async (input: { bill_id: string }, { container }) => {
    // Fabric on the bill goes out too, exactly as when money arrives.
    await sendBillOrdersToSuppliers(container, input.bill_id)
    await activatePaidBillMaterials(container, input.bill_id)
    const started = await startBillJobs(container, input.bill_id)
    return new StepResponse({ started_job_ids: started })
  }
)

const closeEstimateRequestStep = createStep(
  "close-estimate-request",
  async (input: { inquiry_id: string }, { container }) => {
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.updateDesignInquiries({ id: input.inquiry_id, status: "closed" })
    return new StepResponse(true, input.inquiry_id)
  },
  async (inquiryId: string | undefined, { container }) => {
    if (!inquiryId) return
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.updateDesignInquiries({ id: inquiryId, status: "open" })
  }
)

export const acceptEstimateWorkflow = createWorkflow(
  "accept-estimate",
  function (input: AcceptEstimateInput) {
    // Two taps, or this and "Pay" on the fabric alone, take turns.
    const buyerKey = transform({ input }, ({ input }) => `purchase-bill-create:${input.producer_partner_id}`)
    when("accept-estimate-lock-buyer", { input }, ({ input }) => hasFabric(input)).then(() => {
      acquireLockStep({ key: buyerKey, ...BILL_LOCK }).config({ name: "accept-estimate-lock-buyer-step" })
    })
    const accepted = validateAcceptEstimateStep(input)
    const planned = planFabricStep({ request: input, accepted })
    when("accept-estimate-lock-fabric", { planned }, ({ planned }) => planned.lock_keys.length > 0).then(() => {
      acquireLockStep({ key: planned.lock_keys, ...BILL_LOCK }).config({ name: "accept-estimate-lock-fabric-step" })
    })
    settleFabricLinksStep({ plan: planned.plan })
    claimEstimateStep({ response_id: input.response_id, inquiry_id: input.inquiry_id, picked_fabric_id: accepted.picked_fabric_id, own_offer_id: transform({ accepted }, ({ accepted }) => accepted.own_fabric?.offer_id ?? null) })
    const billed = billEstimateJobStep(
      transform({ input, accepted, planned }, ({ input, accepted, planned }) => ({
        accepted,
        plan: planned.plan,
        producer_partner_id: input.producer_partner_id,
        design_id: input.design_id,
        payment_mode: input.payment_mode,
        deposit_pct: input.deposit_pct,
        task_template_ids: input.task_template_ids ?? null,
        expected_amount: input.expected_amount ?? null,
        courier_terms_shown: input.courier_terms_shown,
        expected_inspection_amount: input.expected_inspection_amount ?? null,
      }))
    )
    moveFabricStep(transform({ billed, planned }, ({ billed, planned }) => ({ bill_id: billed.bill_id, plan: planned.plan })))
    const credit = applyTransitLossCreditStep(transform({ billed }, ({ billed }) => ({ bill_id: billed.bill_id })))
    closeEstimateRequestStep({ inquiry_id: input.inquiry_id })
    const payment = when("accept-estimate-needs-payment", { credit }, ({ credit }) => !credit.fully_covered).then(() =>
      openPurchaseBillPaymentStep(
        transform({ billed, input }, ({ billed, input }) => ({
          bill_id: billed.bill_id,
          buyer_partner_id: input.producer_partner_id,
        }))
      )
    )
    when("accept-estimate-credit-covered", { credit }, ({ credit }) => credit.fully_covered).then(() =>
      startCreditCoveredJobStep(transform({ billed }, ({ billed }) => ({ bill_id: billed.bill_id })))
    )
    when("accept-estimate-unlock-fabric", { planned }, ({ planned }) => planned.lock_keys.length > 0).then(() => {
      releaseLockStep({ key: planned.lock_keys }).config({ name: "accept-estimate-unlock-fabric-step" })
    })
    when("accept-estimate-unlock-buyer", { input }, ({ input }) => hasFabric(input)).then(() => {
      releaseLockStep({ key: buyerKey }).config({ name: "accept-estimate-unlock-buyer-step" })
    })
    return new WorkflowResponse({
      bill_id: billed.bill_id,
      job_id: billed.job_id,
      /** Fabric of the sample that is not in stock, to say before the producer pays. */
      fabric_waiting: billed.fabric_waiting,
      payment_id: transform({ payment }, ({ payment }) => (payment as any)?.payment_id ?? null),
      transit_loss_credit: transform({ credit }, ({ credit }) => credit.applied),
      accepted,
    })
  }
)
