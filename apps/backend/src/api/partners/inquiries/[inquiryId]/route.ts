import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

import {
  listInquiryQuestions,
  listResponseAnswers,
  loadInquiryForPartner,
} from "../../../../modules/design_inquiry/lib/partner-inquiry-access"
import { resolveRetailFeeRates } from "../../../../modules/partner_billing/resolve-fee-rate"
import type { FabricPrice } from "../../../../modules/design_inquiry/lib/fabric-options"
import { picksOne } from "../../../../modules/design_inquiry/lib/fabric-options"
import { facetsForMaker } from "../../../../modules/design_inquiry/lib/sample"
import { readItemPhotos } from "../../../../lib/jyt-materials"
import { mayOfferFabric, offerForMaker, readFabricOffers } from "../../../../lib/maker-fabric-offer"
import { type FabricSupply, fabricForMaker, readRequestFabric } from "../../../../lib/request-fabric"
import { readSampleHolds } from "../../../../lib/sample-first"
import { readSamplePrices, samplePriceForMaker } from "../../../../lib/sample-price"
import { readFullOrderPrices } from "../../../../lib/sample-stage"
import { ORDER_INVENTORY_MODULE } from "../../../../modules/inventory_orders"
import { ownFabricOnJob } from "../../../../modules/inventory_orders/lib/own-fabric"
import { getPartnerFromAuthContext } from "../../helpers"
import { resolveMediaFiles } from "../../media-urls"

/**
 * GET /partners/inquiries/:inquiryId — the wizard, as this partner sees it.
 *
 * Questions in their generated order, this partner's own answers so far, the
 * design's name and reference images, and nothing whatsoever belonging to the
 * other partners asked.
 *
 * 🔑 The questions are the PERSISTED rows, never regenerated from the design's
 * current spec. A spec moves while sourcing runs — the inquiry records
 * `spec_version` precisely because of it — and a wizard that silently reworded
 * itself between being sent and being answered would make "yes we can do that"
 * unreadable, because it would no longer say which "that".
 */
type Choice = { maker_id: string; photos: Map<string, string | null>; prices: FabricPrice[] }

const withFabric = (shown: any, asked: any, supply: FabricSupply[], choice: Choice | null) =>
  shown?.materials
    ? {
        ...shown,
        // Same order as asked; the stock item itself is never shown.
        materials: shown.materials.map((m: any, i: number) => {
          const id = asked.materials[i].inventory_item_id
          const stock = asked.materials[i].source === "jyt" ? supply.find((s) => s.inventory_item_id === id) : undefined
          return {
            ...m,
            ...fabricForMaker(stock),
            ...(choice
              ? {
                  /** How the maker names it when they give it a price of its own. */
                  option: i,
                  photo: choice.photos.get(id) ?? null,
                  /** Metres of it already with this maker, for this producer. */
                  held_here: stock ? stock.held_at[choice.maker_id] ?? 0 : null,
                  your_unit_price: choice.prices.find((p) => p.inventory_item_id === id)?.unit_price ?? null,
                }
              : {}),
          }
        }),
      }
    : shown

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner?.id) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  // Throws 404 — not 403 — when this partner was not invited. Being uninvited
  // and not existing are the same answer: the existence of an inquiry names a
  // design being sourced, and that is itself the confidential part.
  const { inquiry, response } = await loadInquiryForPartner(req.scope, {
    inquiry_id: req.params.inquiryId,
    partner_id: partner.id,
  })

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const choice = picksOne(inquiry)
  const [questions, answers, referenceMedia, fullOrder, fabric, hold, samplePrice, photos, offer, job] = await Promise.all([
    listInquiryQuestions(req.scope, inquiry.id),
    listResponseAnswers(req.scope, response.id),
    /**
     * 🔴 The moodboard (#1543). `reference_media_ids` has been returned since
     * this route was written, as bare ids — so a designer attached the
     * references that explain what they are asking for, and the partner was
     * asked "can you make this?" while being shown NOTHING. Nothing errored;
     * the field was populated and the array was right there in the response.
     */
    resolveMediaFiles(req.scope, inquiry.reference_media_ids ?? []),
    inquiry.purpose === "sample" ? readFullOrderPrices(req.scope, [response.id]).then((m) => m.get(response.id) ?? null) : null,
    inquiry.kind === "estimate" && inquiry.requested_by_partner_id
      ? readRequestFabric(req.scope, {
          producer_partner_id: inquiry.requested_by_partner_id,
          design_id: inquiry.design_id,
          asks: [{ id: inquiry.id, materials: inquiry.facets?.materials, pieces: Number(inquiry.facets?.quantity), full_pieces: inquiry.full_quantity }],
        }).then((m) => m.get(inquiry.id) ?? [])
      : [],
    readSampleHolds(req.scope, [response.id]).then((m) => m.get(response.id)),
    inquiry.requested_by_partner_id
      ? readSamplePrices(req.scope, {
          producer_partner_id: inquiry.requested_by_partner_id,
          design_id: inquiry.design_id,
          inquiries: [{ ...inquiry, responses: [response] }],
          show_without_stock: true,
        }).then((m) => m.get(response.id))
      : undefined,
    readItemPhotos(req.scope, choice ? (inquiry.facets?.materials ?? []).map((m: any) => m.inventory_item_id) : []),
    readFabricOffers(req.scope, [response.id]).then((m) => m.get(response.id)),
    response.accepted_at
      ? (req.scope.resolve(ORDER_INVENTORY_MODULE) as any)
          .listPurchaseBillJobs({ design_inquiry_response_id: response.id, status: ["awaiting_payment", "sent"] }, { take: 1 })
          .then((rows: any[]) => rows[0])
      : null,
  ])

  let design: any = null
  if (inquiry.design_id) {
    const { data = [] } = await query.graph({
      entity: "design",
      // Deliberately narrow. A prospect grant is read access to an UNRELEASED
      // design (#1496 shape); they are shown what they need to answer the
      // questions and not the costings, the customer, or who else was asked.
      fields: ["id", "name", "description", "thumbnail_url"],
      filters: { id: inquiry.design_id },
    })
    design = (data ?? [])[0] ?? null
  }

  // #2791 — on a producer's estimate request, JYT keeps a share of the maker's
  // price (15% unless this maker has an override). Shown before they send, so
  // "you quote ₹X, you receive ₹Y" is never a surprise on the payout.
  const commissionBps =
    inquiry.kind === "estimate"
      ? (await resolveRetailFeeRates(req.scope, { partnerId: partner.id })).commission_bps
      : null

  return res.json({
    inquiry: {
      id: inquiry.id,
      design_id: inquiry.design_id,
      title: inquiry.title,
      brief_note: inquiry.brief_note ?? null,
      reference_media_ids: inquiry.reference_media_ids ?? [],
      /** Render from THIS. The ids above are what is stored, not what is shown. */
      reference_media: referenceMedia,
      spec_version: inquiry.spec_version ?? null,
      status: inquiry.status,
      // #2753 S2c — an estimate request carries the ask as facets, no questions.
      kind: inquiry.kind ?? "questions",
      facets: withFabric(
        facetsForMaker(inquiry.facets, inquiry.full_quantity, choice ? { picked_id: response.accepted_at ? inquiry.picked_fabric_id : null } : null),
        inquiry.facets,
        fabric,
        choice ? { maker_id: partner.id, photos, prices: response.fabric_prices ?? [] } : null
      ),
      purpose: inquiry.purpose ?? "production",
      full_quantity: inquiry.full_quantity ?? null,
      /** JYT inspects the pieces: the maker sends them to JYT, not to the producer. */
      jyt_inspection: !!inquiry.jyt_inspection,
      /** This full order follows a sample this maker made. */
      after_sample: !!inquiry.sample_of_inquiry_id,
      /** The producer wants a sample before the order this maker already priced: answer there instead. */
      sample_first_request_id: hold?.state === "waiting_sample" ? hold.request_id : null,
      /** This sample stands before an earlier price of theirs, which is filled in for them to confirm or change. */
      before_earlier_price: !!inquiry.sample_instead_of_response_id,
      cancelled_at: inquiry.cancelled_at ?? null,
      cancel_reason: inquiry.cancel_reason ?? null,
      created_at: inquiry.created_at,
      closed_at: inquiry.closed_at ?? null,
    },
    design,
    questions,
    response: {
      id: response.id,
      verdict: response.verdict ?? null,
      lead_time_days: response.lead_time_days ?? null,
      indicative_price: response.indicative_price ?? null,
      currency_code: response.currency_code ?? null,
      notes: response.notes ?? null,
      // #2753 S2c — the estimate, and what the maker's rate card pre-filled.
      quantity: response.quantity ?? null,
      unit: response.unit ?? null,
      unit_price: response.unit_price == null ? null : Number(response.unit_price),
      setup_fee: response.setup_fee == null ? null : Number(response.setup_fee),
      firm_until: response.firm_until ?? null,
      prefill: response.prefill ?? null,
      /** On a sample request: this maker's price for the full order, and what their rate card says for it. */
      full_order: fullOrder,
      full_prefill: response.full_prefill ?? null,
      /** On a sample: what they get on top of their own price, and the pattern. */
      pattern_fee: response.pattern_fee ?? null,
      /** All the pieces, packed, as they weighed it. */
      parcel: response.parcel ?? null,
      sample_price: samplePriceForMaker(samplePrice),
      /** Their own fabric on this request, and whether JYT verified it. `chosen`: the producer took it. */
      fabric_offer: offer ? { ...offerForMaker(offer), chosen: !!offer && ownFabricOnJob(job)?.offer_id === offer.id } : null,
      can_offer_fabric: mayOfferFabric(inquiry, response),
      /** #2791 — JYT's share of an accepted estimate, basis points (null when none applies). */
      commission_bps: samplePrice ? null : commissionBps,
      /** On a sample: JYT's share of the FULL order's price. */
      full_order_commission_bps: inquiry.purpose === "sample" ? commissionBps : null,
      channel: response.channel,
      invited_at: response.invited_at ?? null,
      submitted_at: response.submitted_at ?? null,
    },
    answers,
  })
}
