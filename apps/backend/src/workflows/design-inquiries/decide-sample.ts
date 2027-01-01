import { MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, WorkflowResponse, createStep, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"

import { emailMakerSampleDecided } from "../../lib/estimate-emails"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import {
  type FullOrderPrice,
  type SampleChain,
  createStageAfter,
  estimateRequestLockKey,
  ownEstimateRequest,
  readFullOrderPrices,
  readSampleChain,
} from "../../lib/sample-stage"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import type { EstimateFacets } from "../../modules/design_inquiry/lib/estimate"
import { type FabricOffer, inMakersFabric } from "../../modules/design_inquiry/lib/own-fabric-offer"
import { facetsInUse, oneOfEach } from "../../modules/design_inquiry/lib/fabric-options"
import { type SamplePurpose, fullOrderFacets, fullPriceUntilOnceApproved } from "../../modules/design_inquiry/lib/sample"
import { grantProspectAccessStep } from "./create-design-inquiry"

/**
 * The producer has checked the sample: go on with the full order, or stop.
 *
 * Going on makes ONE full-order request per stage of the sample, to the same
 * maker, for the same work and materials, in the full quantity. Where the
 * maker's price for it still holds, the request is born answered and the
 * producer accepts and pays it with the screens they already have. Where it
 * does not (or another maker finished the sample), the maker is asked for it.
 *
 * A workflow because it writes several records that must all exist or none.
 * Two presses: the decision row is unique per round, so the second one stops
 * before anything is made, and each sample can become one full order only.
 */

export type DecideSampleInput = {
  producer_partner_id: string
  design_id: string
  design_name: string
  inquiry_id: string
  decision: "approve" | "stop"
  notes?: string | null
  /** A sample made in each fabric: the one the full order is made in. */
  fabric_id?: string | null
}

type StagePlan = {
  sample: any
  maker_id: string
  /** The maker's own answer to carry over: verdict, notes. Null when someone else finished the sample. */
  answer: any | null
  price: FullOrderPrice | null
  /** The sample was made in this maker's own fabric: the full order is too. */
  own_fabric: { offer: FabricOffer; option: number } | null
}

const uniqueHit = (e: any) => e?.code === "23505" || /already exists|duplicate key|unique/i.test(String(e?.message ?? ""))

/** Stopping needs no parcel; going on needs the sample in the producer's hands. */
const whyNotDecision = (chain: SampleChain, decision: "approve" | "stop") =>
  chain.blocked ?? (decision === "approve" ? chain.approve_blocked : chain.stop_blocked)

/** The full order's fabric, when the sample was made in several: which stage it belongs to, and never one that failed. */
function chosenFabric(chain: SampleChain, input: DecideSampleInput): { inquiry_id: string; fabric_id: string } | null {
  const stage = chain.stages.find((s) => oneOfEach(s.inquiry))
  if (input.decision !== "approve" || !stage) {
    if (input.fabric_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "There is no fabric to choose here")
    return null
  }
  const fabric = (stage.fabrics ?? []).find((f) => f.inventory_item_id === input.fabric_id)
  if (!input.fabric_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say which fabric the full order is made in")
  if (!fabric) throw new MedusaError(MedusaError.Types.INVALID_DATA, "The sample was not made in that fabric")
  if (fabric.state !== "passed") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `The piece in ${fabric.name} did not pass, so the full order cannot be made in it. Choose one that passed`)
  }
  return { inquiry_id: stage.inquiry.id, fabric_id: fabric.inventory_item_id }
}

const planDecisionStep = createStep("decide-sample-plan", async (input: DecideSampleInput, { container }) => {
  const inquiry = await ownEstimateRequest(container, input)
  const chain = await readSampleChain(container, inquiry)
  const blocked = whyNotDecision(chain, input.decision)
  if (blocked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, blocked)
  const fabric = chosenFabric(chain, input)
  const prices = await readFullOrderPrices(container, chain.stages.map((s) => s.accepted.id))
  const offerIds = chain.stages.map((s) => s.own_offer_id).filter(Boolean) as string[]
  const offers: FabricOffer[] = offerIds.length
    ? await (container.resolve(DESIGN_INQUIRY_MODULE) as any).listDesignInquiryFabricOffers({ id: offerIds }, { take: null })
    : []
  const stages: StagePlan[] = chain.stages.map((s) => {
    const offer = offers.find((o) => o.id === s.own_offer_id)
    const own = offer ? inMakersFabric(s.inquiry, offer) : null
    // The job moved to another maker: the price was never theirs, and must not reach them.
    const same = s.maker_id === s.accepted.partner_id
    return {
      sample: s.inquiry.id === fabric?.inquiry_id ? { ...s.inquiry, picked_fabric_id: fabric!.fabric_id } : own?.inquiry ?? s.inquiry,
      maker_id: s.maker_id as string,
      answer: same ? s.accepted : null,
      price: same ? prices.get(s.accepted.id) ?? null : null,
      own_fabric: same && offer && own ? { offer, option: own.option } : null,
    }
  })
  return new StepResponse({ stages, full_quantity: Number(inquiry.full_quantity) })
})

const recordDecisionStep = createStep(
  "decide-sample-record",
  async (input: DecideSampleInput, { container }) => {
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    try {
      const row = await (container.resolve(Modules.LOCKING) as any).execute(
        [estimateRequestLockKey(input.inquiry_id)],
        async () => {
          // Looked at again: a stage may have been added since the plan was made.
          const chain = await readSampleChain(container, await ownEstimateRequest(container, input))
          const blocked = whyNotDecision(chain, input.decision)
          if (blocked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, blocked)
          const fabric = chosenFabric(chain, input)
          const made = await service.createDesignSampleDecisions({
            inquiry_id: input.inquiry_id,
            round: 1,
            decision: input.decision,
            notes: input.notes?.trim() || null,
            decided_by_partner_id: input.producer_partner_id,
          })
          if (fabric) await service.updateDesignInquiries({ id: fabric.inquiry_id, picked_fabric_id: fabric.fabric_id, picked_fabric_at: new Date() })
          return { id: made.id as string, fabric_on: fabric?.inquiry_id ?? null }
        },
        { timeout: 10 }
      )
      return new StepResponse({ id: row.id as string }, row as { id: string; fabric_on: string | null })
    } catch (e: any) {
      if (uniqueHit(e)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You already decided on this sample")
      throw e
    }
  },
  async (done, { container }) => {
    if (!done) return
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.deleteDesignSampleDecisions(done.id)
    if (done.fabric_on) await service.updateDesignInquiries({ id: done.fabric_on, picked_fabric_id: null, picked_fabric_at: null })
  }
)

type Made = { inquiry_id: string; response_id: string; maker_id: string; confirm: boolean }

const createFullOrderRequestsStep = createStep(
  "decide-sample-full-orders",
  async (input: { request: DecideSampleInput; stages: StagePlan[] }, { container }) => {
    if (input.request.decision !== "approve") return new StepResponse([] as Made[], [] as string[])
    const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const approvedAt = new Date()
    const made: Made[] = []
    const fullOf = new Map<string, string>()
    try {
      for (const s of input.stages) {
        const quantity = Number(s.sample.full_quantity)
        const after = s.sample.after_inquiry_id ? fullOf.get(s.sample.after_inquiry_id) ?? null : null
        const inquiry = await createStageAfter<any>(container, after, () =>
          service.createDesignInquiries({
            design_id: s.sample.design_id,
            title: `Estimate: ${input.request.design_name}`,
            brief_note: s.sample.brief_note ?? null,
            reference_media_ids: s.sample.reference_media_ids ?? null,
            status: "open",
            kind: "estimate",
            purpose: "production" as SamplePurpose,
            requested_by_partner_id: input.request.producer_partner_id,
            facets: fullOrderFacets(facetsInUse(s.sample) as EstimateFacets, quantity),
            after_inquiry_id: after,
            sample_of_inquiry_id: s.sample.id,
          })
        )
        fullOf.set(s.sample.id, inquiry.id)
        made.push({ inquiry_id: inquiry.id, response_id: "", maker_id: s.maker_id, confirm: true })
        const p = s.price
        const agreed = !!p?.holds
        const response = await service.createDesignInquiryResponses({
          inquiry_id: inquiry.id,
          partner_id: s.maker_id,
          invited_at: new Date(),
          ...(agreed && p
            ? {
                verdict: s.answer.verdict,
                quantity: p.quantity,
                unit: p.unit,
                unit_price: p.unit_price,
                setup_fee: p.setup_fee,
                indicative_price: p.total,
                currency_code: p.currency_code,
                lead_time_days: p.lead_time_days,
                firm_until: fullPriceUntilOnceApproved(p.firm_until as Date, approvedAt),
                notes: s.answer.notes ?? null,
                submitted_at: s.answer.submitted_at,
              }
            : p
              ? {
                  // Their own earlier word, to check and send again.
                  prefill: {
                    rate_id: null,
                    unit: p.unit,
                    currency_code: p.currency_code,
                    unit_price: p.unit_price,
                    setup_fee: p.setup_fee,
                    lead_days: p.lead_time_days,
                    fits_quantity: true,
                    total: p.total,
                  },
                }
              : {}),
        })
        if (s.own_fabric) {
          const o = s.own_fabric.offer
          await service.createDesignInquiryFabricOffers({
            inquiry_id: inquiry.id,
            response_id: response.id,
            partner_id: o.partner_id,
            name: o.name,
            price_per_metre: Number(o.price_per_metre),
            metres_per_piece: o.metres_per_piece,
            metres_available: o.metres_available,
            photo_urls: o.photo_urls,
            replaces_option: s.own_fabric.option,
            // Seen, and now also made up into a sample the producer approved.
            status: "verified",
            from_offer_id: o.id,
          })
        }
        made[made.length - 1] = { inquiry_id: inquiry.id, response_id: response.id, maker_id: s.maker_id, confirm: !agreed }
      }
    } catch (e: any) {
      // A step that throws is not compensated: take back what it made so far.
      if (made.length) await service.deleteDesignInquiries(made.map((m) => m.inquiry_id)).catch(() => null)
      if (uniqueHit(e)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This sample already became a full order")
      throw e
    }
    return new StepResponse(made, made.map((m) => m.inquiry_id))
  },
  async (ids, { container }) => {
    if (ids?.length) await (container.resolve(DESIGN_INQUIRY_MODULE) as any).deleteDesignInquiries(ids)
  }
)

/** Bell and email to each maker, once. Best effort: the decision stands either way. */
const tellMakersStep = createStep(
  "decide-sample-tell-makers",
  async (
    input: { request: DecideSampleInput; decision_id: string; stages: StagePlan[]; made: Made[]; full_quantity: number },
    { container }
  ) => {
    const { request } = input
    const approved = request.decision === "approve"
    const to: { maker_id: string; inquiry_id: string; confirm: boolean }[] = approved
      ? input.made
      : Array.from(new Map(input.stages.map((s) => [s.maker_id, { maker_id: s.maker_id, inquiry_id: s.sample.id, confirm: false }])).values())
    for (const m of to) {
      await createPartnerNotification(container as any, {
        partner_id: m.maker_id,
        title: approved ? "Your sample was approved" : "The producer stops after the sample",
        description: !approved
          ? `${request.design_name}: there will be no full order. Your sample is still paid as agreed.`
          : m.confirm
            ? `${request.design_name}: please send your price for the full order of ${input.full_quantity}.`
            : `${request.design_name}: the full order of ${input.full_quantity} comes to you as soon as the producer has paid.`,
        url: `/inquiries/${m.inquiry_id}`,
        resource_type: "design_inquiry",
        resource_id: m.inquiry_id,
        trigger_type: "sample_decided",
        idempotency_key: `sample_decided:${input.decision_id}:${m.inquiry_id}:${m.maker_id}`,
      }).catch(() => null)
      await emailMakerSampleDecided(container, m.maker_id, {
        decision_id: input.decision_id,
        inquiry_id: m.inquiry_id,
        design_name: request.design_name,
        approved,
        confirm: m.confirm,
        full_quantity: input.full_quantity,
        notes: request.notes,
      })
    }
    return new StepResponse({ told: to.length })
  }
)

export const decideSampleWorkflow = createWorkflow("decide-sample", function (input: DecideSampleInput) {
  const plan = planDecisionStep(input)
  const decision = recordDecisionStep(input)
  const made = createFullOrderRequestsStep(transform({ input, plan }, ({ input, plan }) => ({ request: input, stages: plan.stages })))
  // The makers keep seeing the design (a maker who worked on it already does).
  grantProspectAccessStep(
    transform({ input, made }, ({ input, made }) => ({ design_id: input.design_id, partner_ids: made.map((m) => m.maker_id) }))
  )
  tellMakersStep(
    transform({ input, plan, decision, made }, ({ input, plan, decision, made }) => ({
      request: input,
      decision_id: decision.id,
      stages: plan.stages,
      made,
      full_quantity: plan.full_quantity,
    }))
  )
  return new WorkflowResponse({ decision_id: transform({ decision }, ({ decision }) => decision.id), full_requests: made })
})
