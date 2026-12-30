import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { resolveMediaFiles } from "../../api/partners/media-urls"
import { emailMakerEstimateAsked } from "../../lib/estimate-emails"
import { assertMakerOpen } from "../../lib/maker-search"
import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../lib/partner-plan-features"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import {
  EstimateFacets,
  EstimatePrefill,
  MAX_MAKERS_PER_REQUEST,
  prefillFromRates,
} from "../../modules/design_inquiry/lib/estimate"
import {
  type SamplePurpose,
  prefillForQuantity,
  sampleQuantityProblem,
  withMaterialText,
} from "../../modules/design_inquiry/lib/sample"
import type DesignInquiryService from "../../modules/design_inquiry/service"
import { PARTNER_CAPABILITY_MODULE } from "../../modules/partner_capability"
import { sendPartnerText } from "../whatsapp/send-partner-text"
import { grantProspectAccessStep } from "./create-design-inquiry"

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

    const purpose = input.purpose ?? "production"
    const problem = sampleQuantityProblem({
      purpose,
      quantity: input.facets.quantity,
      full_quantity: input.full_quantity,
    })
    if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)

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
      if (earlier.cancelled_at) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "The earlier stage was cancelled")
      }
      if (
        (earlier.purpose ?? "production") !== purpose ||
        (purpose === "sample" && Number(earlier.full_quantity) !== Number(input.full_quantity))
      ) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Every stage must be for the same thing: all for the sample of one order, or all for the full order"
        )
      }
      if (purpose === "sample") {
        const [decided] = await (service as any).listDesignSampleDecisions({ inquiry_id: earlier.id }, { take: 1 })
        if (decided) {
          throw new MedusaError(MedusaError.Types.INVALID_DATA, "You already decided on that sample. Send a new request instead")
        }
      }
    }

    return { maker_ids: makerIds }
}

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
    input: { maker_ids: string[]; facets: EstimateFacets; full_quantity: number | null },
    { container }
  ) => {
    const service: any = container.resolve(PARTNER_CAPABILITY_MODULE)
    const rates = await service.listPartnerCapabilityRates(
      { partner_id: input.maker_ids, technique: input.facets.technique, status: "confirmed" },
      { take: input.maker_ids.length * 50, order: { observed_at: "DESC" } }
    )
    const byMaker: Record<string, { price: EstimatePrefill | null; full: EstimatePrefill | null }> = {}
    for (const id of input.maker_ids) {
      const own = (rates as any[]).filter((r) => r.partner_id === id)
      byMaker[id] = input.full_quantity
        ? {
            price: prefillForQuantity(own, input.facets),
            full: prefillForQuantity(own, { ...input.facets, quantity: input.full_quantity }),
          }
        : { price: prefillFromRates(own, input.facets), full: null }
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
      sent_by_user_id: string | null
    },
    { container }
  ) => {
    const service: DesignInquiryService = container.resolve(DESIGN_INQUIRY_MODULE)
    const inquiry: any = await service.createDesignInquiries({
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
      sent_by: input.sent_by_user_id ? "staff" : "partner",
      sent_by_user_id: input.sent_by_user_id,
    } as any)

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
const notifyMakersStep = createStep(
  "notify-makers-of-estimate-request",
  async (
    input: {
      inquiry_id: string
      design_id: string
      design_name: string
      facets: EstimateFacets
      note?: string | null
      reference_media_ids?: string[] | null
      full_quantity: number | null
      responses: Array<{ id: string; partner_id: string; prefill?: EstimatePrefill | null }>
    },
    { container }
  ) => {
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
      })
      if (to.length) email++
      else failed.push(`${r.partner_id}:email`)
    }
    return new StepResponse({ bell, whatsapp, email, failed })
  }
)

export const createEstimateRequestWorkflow = createWorkflow(
  "create-estimate-request",
  function (request: CreateEstimateRequestInput) {
    const { maker_ids } = validateEstimateRequestStep(request)
    const input = transform({ request }, ({ request }) => ({ ...request, facets: withMaterialText(request.facets) }))
    const prefillInput = transform({ input, maker_ids }, ({ input, maker_ids }) => ({
      maker_ids,
      facets: input.facets,
      full_quantity: input.full_quantity ?? null,
    }))
    const prefills = prefillEstimatesStep(prefillInput)

    const createInput = transform({ input, maker_ids, prefills }, ({ input, maker_ids, prefills }) => ({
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
      sent_by_user_id: input.sent_by_user_id ?? null,
    }))
    const created = createEstimateInquiryStep(createInput)

    const access = transform({ input, maker_ids }, ({ input, maker_ids }) => ({
      design_id: input.design_id,
      partner_ids: maker_ids,
    }))
    grantProspectAccessStep(access)

    const notifyInput = transform({ input, created }, ({ input, created }) => ({
      inquiry_id: created.inquiry.id,
      design_id: input.design_id,
      design_name: input.design_name,
      facets: input.facets,
      note: input.note ?? null,
      reference_media_ids: input.reference_media_ids ?? null,
      full_quantity: input.full_quantity ?? null,
      responses: (created.responses as any[]).map((r) => ({
        id: r.id as string,
        partner_id: r.partner_id as string,
        prefill: (r.prefill ?? null) as EstimatePrefill | null,
      })),
    }))
    const notifications = notifyMakersStep(notifyInput)

    return new WorkflowResponse({
      inquiry: created.inquiry,
      responses: created.responses,
      notifications,
    })
  }
)
