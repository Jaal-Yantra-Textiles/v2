import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import { resolveMediaFiles } from "../../api/partners/media-urls"
import { emailMakerEstimateAsked } from "../../lib/estimate-emails"
import { ruleOnRequest, samplePriceRule } from "../../modules/inventory_orders/lib/sample-price"
import { inspectionLocationId } from "../../lib/jyt-inspection"
import { assertMakerOpen } from "../../lib/maker-search"
import { ratesForProduct } from "../../lib/rates-for-product"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../lib/partner-plan-features"
import {
  type EarlierPrice,
  SAMPLE_FIRST_LOCK,
  STAGES_TOGETHER,
  assertSampleFirstAllowed,
  clearWayForSample,
  earlierPricePrefill,
  isAcceptedNow,
  markSampleSent,
  sampleFirstLockKey,
} from "../../lib/sample-first"
import { readDesignSizes } from "../../lib/design-sizes"
import { assertStageCanFollow, createStageAfter } from "../../lib/sample-stage"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import {
  EstimateFacets,
  EstimatePrefill,
  MAX_MAKERS_PER_REQUEST,
  prefillFromRates,
} from "../../modules/design_inquiry/lib/estimate"
import { type FabricMode, fabricOptionsProblem, picksOne } from "../../modules/design_inquiry/lib/fabric-options"
import {
  type SamplePurpose,
  prefillForQuantity,
  sampleQuantityProblem,
  withMaterialText,
} from "../../modules/design_inquiry/lib/sample"
import { sizesProblem, withDesignSizes, withSizeText } from "../../modules/design_inquiry/lib/request-details"
import type DesignInquiryService from "../../modules/design_inquiry/service"
import { PARTNER_CAPABILITY_MODULE } from "../../modules/partner_capability"
import { PUBLIC_CARD } from "../../modules/partner_capability/lib/rate-kind"
import { sendPartnerText } from "../whatsapp/send-partner-text"
import { grantProspectAccess, grantProspectAccessStep } from "./create-design-inquiry"
import { withdrawEstimateAcceptanceWorkflow } from "./withdraw-estimate-acceptance"

export { MAX_MAKERS_PER_REQUEST }

/**
 * #2753 S2c — a producer asks makers what it would cost to make their design.
 *
 * One `design_inquiry` of kind `estimate`, one empty response per maker, each
 * carrying the figures the maker's own rate card gives for this ask. The maker
 * opens a form already filled in from their card, edits, submits; the estimate
 * then holds for 14 days. Accepting one (S2d) is the next slice.
 */

export type CreateEstimateRequestInput = {
  producer_partner_id: string
  design_id: string
  design_name: string
  maker_ids: string[]
  facets: EstimateFacets
  note?: string | null
  reference_media_ids?: string[] | null
  /**
   * #2935 — this request is a LATER STAGE of another estimate request on the
   * same design (embroidery after stitching). The maker's job will wait for
   * the earlier maker's pieces.
   */
  after_inquiry_id?: string | null
  /** `sample`: `facets.quantity` is the sample's, `full_quantity` the order that may follow. */
  purpose?: SamplePurpose
  full_quantity?: number | null
  /** Sample only: the materials are a choice (`pick_one`), or the sample is made in `each`. */
  fabric_mode?: FabricMode | null
  /** A sample asked for after this maker's full-order price is in: that answer (lib/sample-first.ts). */
  instead_of_response_id?: string | null
  /** The producer wants JYT to inspect the pieces, for a fee (lib/jyt-inspection.ts). */
  jyt_inspection?: boolean | null
  /** JYT staff sending it for the producer. The producer's own rules still apply. */
  sent_by_user_id?: string | null
}

/**
 * The rules, checked before anything is written:
 * - the caller has the producer plan;
 * - 1..5 distinct makers, each someone else, active, taking outside work;
 * - reference images are this design's own media (a maker is shown the design,
 *   so a stray id would leak somebody else's file);
 * - a sample says how many the full order is, and its stages are all samples of
 *   the same order;
 * - a material picked from stock is one of this design's own.
 */
export async function assertEstimateRequestAllowed(
  container: any,
  input: Pick<
    CreateEstimateRequestInput,
    | "producer_partner_id"
    | "design_id"
    | "maker_ids"
    | "reference_media_ids"
    | "after_inquiry_id"
    | "facets"
    | "purpose"
    | "full_quantity"
    | "fabric_mode"
    | "instead_of_response_id"
    | "jyt_inspection"
  >
): Promise<{ maker_ids: string[] }> {
    const producer = await partnerHasPlanFeature(
      container as any,
      input.producer_partner_id,
      PLAN_FEATURE_PRODUCER
    )
    if (!producer) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Asking makers for estimates is part of the producer plan"
      )
    }

    const makerIds = Array.from(new Set(input.maker_ids.filter(Boolean)))
    if (!makerIds.length || makerIds.length > MAX_MAKERS_PER_REQUEST) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Choose between 1 and ${MAX_MAKERS_PER_REQUEST} makers`
      )
    }
    for (const makerId of makerIds) {
      await assertMakerOpen(container as any, input.producer_partner_id, makerId)
    }

    const refs = input.reference_media_ids ?? []
    if (refs.length) {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "design",
        fields: ["id", "media_files"],
        filters: { id: input.design_id },
      })
      const own = new Set<string>(
        ((data?.[0]?.media_files as any[]) ?? [])
          .map((m: any) => (typeof m === "string" ? m : m?.id))
          .filter(Boolean)
      )
      const foreign = refs.filter((id) => !own.has(id))
      if (foreign.length) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Reference images must be this design's own photos (not: ${foreign.join(", ")})`
        )
      }
    }

    if (input.jyt_inspection) await inspectionLocationId(container)

    const purpose = input.purpose ?? "production"
    const problem = sampleQuantityProblem({
      purpose,
      quantity: input.facets.quantity,
      full_quantity: input.full_quantity,
    })
    if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
    const noChoice = fabricOptionsProblem({ ...input, ...input.facets, purpose, fabric_mode: input.fabric_mode })
    if (noChoice) throw new MedusaError(MedusaError.Types.INVALID_DATA, noChoice)

    const itemIds = Array.from(
      new Set((input.facets.materials ?? []).map((m) => m.inventory_item_id).filter(Boolean))
    ) as string[]
    if (itemIds.length) {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "design",
        fields: ["id", "inventory_items.id"],
        filters: { id: input.design_id },
      })
      const linked = new Set(((data?.[0]?.inventory_items as any[]) ?? []).map((i: any) => i?.id))
      if (itemIds.some((id) => !linked.has(id))) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "Add the material to this design first, then choose it here")
      }
    }

    if (input.after_inquiry_id) {
      const service: DesignInquiryService = container.resolve(DESIGN_INQUIRY_MODULE)
      const [earlier]: any[] = await (service as any).listDesignInquiries(
        {
          id: input.after_inquiry_id,
          design_id: input.design_id,
          kind: "estimate",
          requested_by_partner_id: input.producer_partner_id,
        },
        { take: 1 }
      )
      if (!earlier) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "The earlier stage must be one of your own estimate requests on this design"
        )
      }
      // Asked again when the stage is created, under the earlier stage's lock.
      await assertStageCanFollow(service, earlier.id)
      if (
        (earlier.purpose ?? "production") !== purpose ||
        (purpose === "sample" && Number(earlier.full_quantity) !== Number(input.full_quantity))
      ) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Every stage must be for the same thing: all for the sample of one order, or all for the full order"
        )
      }
    }

    // The 10% on the fabric and what is taken for it both come from these metres.
    const noMetres =
      purpose === "sample" && !input.after_inquiry_id && samplePriceRule()
        ? (input.facets.materials ?? []).find((m) => m.source === "jyt" && !(Number(m.metres_per_piece) > 0))
        : null
    if (noMetres) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Say how much ${noMetres.name} one piece needs, so the sample can be priced`)
    }

    if (input.facets.full_sizes?.length && purpose !== "sample") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Only a sample has sizes for a full order apart")
    }
    for (const [sizes, pieces, what] of [
      [input.facets.sizes, input.facets.quantity, purpose === "sample" ? "pieces for the sample" : "pieces"],
      [input.facets.full_sizes, Number(input.full_quantity), "pieces for the full order"],
    ] as const) {
      const wrong = sizesProblem(sizes, pieces, what)
      if (wrong) throw new MedusaError(MedusaError.Types.INVALID_DATA, wrong)
    }
    // Throws when a size is not the design's.
    await facetsFromDesign(container, input.design_id, input.facets)

    if (input.instead_of_response_id) {
      await assertSampleFirstAllowed(container, {
        producer_partner_id: input.producer_partner_id,
        design_id: input.design_id,
        maker_ids: makerIds,
        technique: input.facets.technique,
        purpose,
        response_id: input.instead_of_response_id,
      })
      if (input.after_inquiry_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, STAGES_TOGETHER)
    }

    return { maker_ids: makerIds }
}

/** The ask with each size's measurements as the design has them now, never as the browser sent them. */
export async function facetsFromDesign(container: any, designId: string, facets: EstimateFacets): Promise<EstimateFacets> {
  if (!facets.sizes?.length && !facets.full_sizes?.length) return facets
  const own = await readDesignSizes(container, designId)
  try {
    return withSizeText({
      ...facets,
      sizes: withDesignSizes(facets.sizes, own),
      full_sizes: withDesignSizes(facets.full_sizes, own),
    })
  } catch (e: any) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
  }
}

const readFacetsStep = createStep("read-estimate-facets", async (input: CreateEstimateRequestInput, { container }) =>
  new StepResponse(withMaterialText(await facetsFromDesign(container, input.design_id, input.facets), input.fabric_mode ?? "all"))
)

/** The price the sample goes in front of, read under its lock; what an earlier press left unsent is gone. */
const earlierPriceStep = createStep(
  "read-earlier-price",
  async (input: CreateEstimateRequestInput, { container }) => {
    if (!input.instead_of_response_id) return new StepResponse(null as EarlierPrice | null)
    await clearWayForSample(container, input.instead_of_response_id)
    return new StepResponse(
      (await assertSampleFirstAllowed(container, {
        producer_partner_id: input.producer_partner_id,
        design_id: input.design_id,
        maker_ids: Array.from(new Set(input.maker_ids)),
        technique: input.facets.technique,
        purpose: input.purpose,
        response_id: input.instead_of_response_id,
      })) as EarlierPrice | null
    )
  }
)

/**
 * The earlier price's unpaid acceptance is taken back, then the sample request
 * goes out. Last but the messages: a payment that lands first makes this throw,
 * the unsent request is removed, and nobody was told anything.
 */
const sendSampleFirstStep = createStep(
  "send-sample-first",
  async (
    input: { inquiry_id: string; earlier: EarlierPrice | null; producer_partner_id: string; design_id: string },
    { container }
  ) => {
    if (!input.earlier) return new StepResponse(false)
    if (await isAcceptedNow(container, input.earlier)) {
      await withdrawEstimateAcceptanceWorkflow(container).run({
        input: {
          producer_partner_id: input.producer_partner_id,
          design_id: input.design_id,
          inquiry_id: input.earlier.inquiry_id,
        },
      })
    }
    await markSampleSent(container, input.inquiry_id)
    return new StepResponse(true)
  }
)

/**
 * The step is the rules above and nothing else. They are a plain function so
 * the batch route (#2947, several stages sent together) can check EVERY stage
 * before the first one is created and its makers are messaged.
 */
const validateEstimateRequestStep = createStep(
  "validate-estimate-request",
  async (input: CreateEstimateRequestInput, { container }) =>
    new StepResponse(await assertEstimateRequestAllowed(container, input))
)

/** Each maker's card, read now, turned into the figures their form opens with. */
const prefillEstimatesStep = createStep(
  "prefill-estimates-from-rate-cards",
  async (
    input: { design_id: string; maker_ids: string[]; facets: EstimateFacets; full_quantity: number | null; earlier: EarlierPrice | null },
    { container }
  ) => {
    const service: any = container.resolve(PARTNER_CAPABILITY_MODULE)
    const all = await service.listPartnerCapabilityRates(
      { partner_id: input.maker_ids, technique: input.facets.technique, status: "confirmed", ...PUBLIC_CARD },
      { take: input.maker_ids.length * 50, order: { observed_at: "DESC" } }
    )
    const { data: designs } = await container
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({ entity: "design", fields: ["id", "product_type"], filters: { id: input.design_id } })
    const rates = await ratesForProduct(container, all, designs[0]?.product_type)
    const byMaker: Record<string, { price: EstimatePrefill | null; full: EstimatePrefill | null }> = {}
    for (const id of input.maker_ids) {
      const own = (rates as any[]).filter((r) => r.partner_id === id)
      byMaker[id] = input.full_quantity
        ? {
            price: prefillForQuantity(own, input.facets),
            full: prefillForQuantity(own, { ...input.facets, quantity: input.full_quantity }),
          }
        : { price: prefillFromRates(own, input.facets), full: null }
      if (input.earlier && input.full_quantity) byMaker[id].full = earlierPricePrefill(input.earlier, input.full_quantity)
    }
    return new StepResponse(byMaker)
  }
)

const createEstimateInquiryStep = createStep(
  "create-estimate-inquiry",
  async (
    input: {
      design_id: string
      title: string
      note?: string | null
      reference_media_ids?: string[] | null
      producer_partner_id: string
      after_inquiry_id?: string | null
      facets: EstimateFacets
      maker_ids: string[]
      prefills: Record<string, { price: EstimatePrefill | null; full: EstimatePrefill | null }>
      purpose: SamplePurpose
      full_quantity: number | null
      jyt_inspection: boolean
      fabric_mode: FabricMode
      sent_by_user_id: string | null
      earlier: EarlierPrice | null
    },
    { container }
  ) => {
    const service: DesignInquiryService = container.resolve(DESIGN_INQUIRY_MODULE)
    const rule = input.purpose === "sample" ? samplePriceRule() : null
    // One fabric listed is no choice: it counts as picked.
    const only = picksOne(input) && input.facets.materials?.length === 1 ? input.facets.materials[0].inventory_item_id : null
    const inquiry: any = await createStageAfter(container, input.after_inquiry_id, () =>
      service.createDesignInquiries({
        design_id: input.design_id,
        title: input.title,
        brief_note: input.note ?? null,
        reference_media_ids: input.reference_media_ids?.length ? input.reference_media_ids : null,
        status: "open",
        kind: "estimate",
        requested_by_partner_id: input.producer_partner_id,
        facets: input.facets,
        after_inquiry_id: input.after_inquiry_id ?? null,
        purpose: input.purpose,
        full_quantity: input.full_quantity,
        // Kept on the request, so what a sample costs never moves once it is sent.
        sample_maker_bps: rule?.maker_bps ?? null,
        sample_jyt_bps: rule?.jyt_bps ?? null,
        sample_pattern_fee: rule?.pattern_fee ?? null,
        fabric_mode: input.fabric_mode,
        picked_fabric_id: only ?? null,
        picked_fabric_at: only ? new Date() : null,
        jyt_inspection: input.jyt_inspection,
        sent_by: input.sent_by_user_id ? "staff" : "partner",
        sent_by_user_id: input.sent_by_user_id,
        sample_instead_of_response_id: input.earlier?.response_id ?? null,
        waits_to_send_at: input.earlier ? new Date() : null,
      } as any)
    )

    const created = await service.createDesignInquiryResponses(
      input.maker_ids.map((partner_id) => ({
        inquiry_id: inquiry.id,
        partner_id,
        invited_at: new Date(),
        prefill: input.prefills[partner_id]?.price ?? null,
        full_prefill: input.prefills[partner_id]?.full ?? null,
      })) as any
    )
    const responses = Array.isArray(created) ? created : [created]
    return new StepResponse({ inquiry, responses }, { inquiryId: inquiry.id })
  },
  async (rollback: { inquiryId?: string } | undefined, { container }) => {
    if (!rollback?.inquiryId) return
    const service: DesignInquiryService = container.resolve(DESIGN_INQUIRY_MODULE)
    await service.deleteDesignInquiries(rollback.inquiryId)
  }
)

/** The picture for the maker's email: the first photo the producer picked, else the design's own. */
async function designPhoto(container: any, designId: string, mediaIds?: string[] | null): Promise<string | null> {
  try {
    const picked = await resolveMediaFiles(container, mediaIds)
    const image = picked.find((m) => !m.type || String(m.type).startsWith("image/"))
    if (image?.url) return image.url
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "design",
      fields: ["id", "thumbnail_url"],
      filters: { id: designId },
    })
    return data?.[0]?.thumbnail_url ?? null
  } catch {
    return null
  }
}

/**
 * Tell each maker: the bell (push + in-app), one WhatsApp line and one email. Best-effort
 * and counted — the request exists whether or not a message got through, and
 * silence from a maker who never heard must not read as a no.
 */
type MakersAsked = {
  inquiry_id: string
  design_id: string
  design_name: string
  facets: EstimateFacets
  note?: string | null
  reference_media_ids?: string[] | null
  full_quantity: number | null
  /** Priced by the sample rule: JYT keeps nothing of the maker's price. */
  sample_rule?: boolean
  responses: Array<{ id: string; partner_id: string; prefill?: EstimatePrefill | null }>
}

export async function tellMakersAsked(container: any, input: MakersAsked) {
    const base = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
    const url = `/inquiries/${input.inquiry_id}`
    let bell = 0
    let whatsapp = 0
    let email = 0
    const failed: string[] = []
    const photo_url = await designPhoto(container, input.design_id, input.reference_media_ids)
    for (const r of input.responses) {
      const work = input.facets.technique.replace(/_/g, " ")
      const ask = input.full_quantity
        ? `a sample of ${input.facets.quantity} × ${work}, then ${input.full_quantity} if it is approved`
        : `${input.facets.quantity} × ${work}`
      // Only a maker with a saved rate for this work finds a price filled in.
      const filled = !!r.prefill
      try {
        await createPartnerNotification(container as any, {
          partner_id: r.partner_id,
          title: "New estimate request",
          description: `${input.design_name}: ${ask}. ${
            input.full_quantity
              ? "Give your price for both."
              : filled
                ? "Your rate card has filled in a price — check it and send."
                : "Enter your price and send it."
          }`,
          url,
          resource_type: "design_inquiry",
          resource_id: input.inquiry_id,
          trigger_type: "estimate_request",
          idempotency_key: `estimate_request:${r.id}`,
        } as any)
        bell++
      } catch {
        failed.push(`${r.partner_id}:bell`)
      }
      try {
        const out = await sendPartnerText(container as any, {
          partner_id: r.partner_id,
          context_type: "estimate_request",
          context_id: r.id,
          compose: ({ greet_name }) =>
            // The wording staff approved. The two prices of a sample are in the bell, the email and the form.
            `Namaste ${greet_name}, a producer would like your estimate for "${input.design_name}" (${input.facets.quantity} × ${work}). ` +
            (filled
              ? `Your rate card has pre-filled a price; check it and send: ${base}${url}`
              : `Please enter your price and send it: ${base}${url}`),
        })
        if (out.sent) whatsapp++
      } catch {
        failed.push(`${r.partner_id}:whatsapp`)
      }
      const to = await emailMakerEstimateAsked(container, r.partner_id, r.id, {
        inquiry_id: input.inquiry_id,
        design_name: input.design_name,
        facets: input.facets,
        full_quantity: input.full_quantity,
        note: input.note,
        photo_url,
        price_filled_in: filled,
        no_commission: input.sample_rule,
      })
      if (to.length) email++
      else failed.push(`${r.partner_id}:email`)
    }
    return { bell, whatsapp, email, failed }
}

const notifyMakersStep = createStep("notify-makers-of-estimate-request", async (input: MakersAsked, { container }) =>
  new StepResponse(await tellMakersAsked(container, input))
)

/** A request that is written but whose makers were never told (see repairHalfSentSamples). */
export async function tellMakersOfRequest(container: any, inquiryId: string) {
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [inquiry] = await service.listDesignInquiries({ id: inquiryId }, { relations: ["responses"], take: 1 })
  if (!inquiry) return
  await grantProspectAccess(container, {
    design_id: inquiry.design_id,
    partner_ids: (inquiry.responses ?? []).map((r: any) => r.partner_id),
  })
  const { data } = await (container.resolve(ContainerRegistrationKeys.QUERY) as any).graph({
    entity: "design",
    fields: ["id", "name"],
    filters: { id: inquiry.design_id },
  })
  await tellMakersAsked(container, {
    inquiry_id: inquiry.id,
    design_id: inquiry.design_id,
    design_name: data?.[0]?.name ?? "your design",
    facets: inquiry.facets,
    note: inquiry.brief_note,
    reference_media_ids: inquiry.reference_media_ids,
    full_quantity: inquiry.full_quantity ?? null,
    sample_rule: !!ruleOnRequest(inquiry),
    responses: inquiry.responses ?? [],
  })
}

export const createEstimateRequestWorkflow = createWorkflow(
  "create-estimate-request",
  function (request: CreateEstimateRequestInput) {
    const lockKey = transform({ request }, ({ request }) => sampleFirstLockKey(String(request.instead_of_response_id)))
    when("sample-first-lock", { request }, ({ request }) => !!request.instead_of_response_id).then(() => {
      acquireLockStep({ key: lockKey, ...SAMPLE_FIRST_LOCK }).config({ name: "sample-first-lock-step" })
    })
    const { maker_ids } = validateEstimateRequestStep(request)
    const earlier = earlierPriceStep(request)
    const facets = readFacetsStep(request)
    const input = transform({ request, facets }, ({ request, facets }) => ({ ...request, facets }))
    const prefillInput = transform({ input, maker_ids, earlier }, ({ input, maker_ids, earlier }) => ({
      earlier,
      design_id: input.design_id,
      maker_ids,
      facets: input.facets,
      full_quantity: input.full_quantity ?? null,
    }))
    const prefills = prefillEstimatesStep(prefillInput)

    const createInput = transform({ input, maker_ids, prefills, earlier }, ({ input, maker_ids, prefills, earlier }) => ({
      earlier,
      design_id: input.design_id,
      title: `${input.purpose === "sample" ? "Sample" : "Estimate"}: ${input.design_name}`,
      note: input.note ?? null,
      reference_media_ids: input.reference_media_ids ?? null,
      producer_partner_id: input.producer_partner_id,
      after_inquiry_id: input.after_inquiry_id ?? null,
      facets: input.facets,
      maker_ids,
      prefills,
      purpose: input.purpose ?? ("production" as const),
      full_quantity: input.full_quantity ?? null,
      jyt_inspection: !!input.jyt_inspection,
      fabric_mode: input.fabric_mode ?? "all",
      sent_by_user_id: input.sent_by_user_id ?? null,
    }))
    const created = createEstimateInquiryStep(createInput)

    const access = transform({ input, maker_ids }, ({ input, maker_ids }) => ({
      design_id: input.design_id,
      partner_ids: maker_ids,
    }))
    grantProspectAccessStep(access)

    sendSampleFirstStep(
      transform({ input, created, earlier }, ({ input, created, earlier }) => ({
        inquiry_id: created.inquiry.id,
        earlier,
        producer_partner_id: input.producer_partner_id,
        design_id: input.design_id,
      }))
    )

    const notifyInput = transform({ input, created }, ({ input, created }) => ({
      inquiry_id: created.inquiry.id,
      design_id: input.design_id,
      design_name: input.design_name,
      facets: input.facets,
      note: input.note ?? null,
      reference_media_ids: input.reference_media_ids ?? null,
      full_quantity: input.full_quantity ?? null,
      sample_rule: !!ruleOnRequest(created.inquiry),
      responses: (created.responses as any[]).map((r) => ({
        id: r.id as string,
        partner_id: r.partner_id as string,
        prefill: (r.prefill ?? null) as EstimatePrefill | null,
      })),
    }))
    const notifications = notifyMakersStep(notifyInput)
    when("sample-first-unlock", { request }, ({ request }) => !!request.instead_of_response_id).then(() => {
      releaseLockStep({ key: lockKey }).config({ name: "sample-first-unlock-step" })
    })

    return new WorkflowResponse({
      inquiry: created.inquiry,
      responses: created.responses,
      notifications,
    })
  }
)
