import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../../../../../modules/design_inquiry"
import type DesignInquiryService from "../../../../../modules/design_inquiry/service"
import {
  inquiryWriteRefusal,
  listInquiryQuestions,
  listResponseAnswers,
  loadInquiryForPartner,
} from "../../../../../modules/design_inquiry/lib/partner-inquiry-access"
import { saveInquiryAnswers } from "../../../../../modules/design_inquiry/lib/save-inquiry-answers"
import { estimateFromSubmission } from "../../../../../modules/design_inquiry/lib/estimate"
import { fabricPricesFromMaker } from "../../../../../modules/design_inquiry/lib/fabric-options"
import { emailProducerEstimateAnswered, estimateAnswerChanged } from "../../../../../lib/estimate-emails"
import { createPartnerNotification } from "../../../../../lib/notifications/create-partner-notification"
import { formatMoney } from "../../../../../workflows/inventory_orders/lib/order-whatsapp-text"
import { readSampleHolds } from "../../../../../lib/sample-first"
import { agreedFullOrderPrice, estimateRequestLockKey, readFullOrderPrices, saveFullOrderPrice } from "../../../../../lib/sample-stage"
import { patternFromMaker } from "../../../../../lib/sample-price"
import { fullOrderPrice, raisesAgreedPrice } from "../../../../../modules/design_inquiry/lib/sample"
import { getPartnerFromAuthContext } from "../../../helpers"
import type { PartnerPostInquirySubmitReq } from "../../validators"

/** What the maker reads before giving a price. */
const askText = (i: any) => JSON.stringify([i?.facets ?? null, i?.brief_note ?? null, i?.reference_media_ids ?? null])

/**
 * POST /partners/inquiries/:inquiryId/submit — the partner's verdict.
 *
 * 🔑 Submitting is not final while the inquiry is open. A partner who finds a
 * better yarn on Thursday should be able to say so, and a wizard that locks on
 * first submit teaches people to delay answering until they are certain —
 * which is exactly the silence this whole feature exists to end. `submitted_at`
 * moves to the latest submission; the previous verdict is simply replaced,
 * because the comparison shows what a partner says they can make TODAY.
 *
 * 🔴 `channel` is written as `wizard` from the route, never taken from the
 * body. It records how an answer arrived, and the channels have different
 * reliability: an `admin` row is someone typing up a WhatsApp conversation
 * from memory, a `wizard` row is the partner's own structured answer. A caller
 * able to set it could dress up hearsay as evidence — and the whole point of
 * keeping the field is being able to tell the two apart later.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerPostInquirySubmitReq>,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner?.id) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const { inquiry, response } = await loadInquiryForPartner(req.scope, {
    inquiry_id: req.params.inquiryId,
    partner_id: partner.id,
  })

  const isSample = (inquiry as any).purpose === "sample"
  const refusal = inquiryWriteRefusal(inquiry)
  if (refusal) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
  }

  const body = ((req as any).validatedBody ||
    req.body) as PartnerPostInquirySubmitReq

  /**
   * #2753 S2c — an estimate request: the maker's price, built from its parts
   * and firm for 14 days from THIS submission. Re-submitting while open
   * replaces it and restarts the 14 days: the producer sees today's price.
   */
  const isEstimate = (inquiry as any).kind === "estimate"
  let estimate: ReturnType<typeof estimateFromSubmission> | null = null
  let full: ReturnType<typeof fullOrderPrice> | null = null
  let pattern: Record<string, unknown> = {}
  if (isEstimate) {
    try {
      estimate = estimateFromSubmission(
        body,
        {
          quantity: Number((inquiry as any).facets?.quantity ?? 1),
          quantity_fixed: isSample,
          unit: (response as any).prefill?.unit ?? null,
        },
        new Date()
      )
      if (isSample && body.verdict !== "cannot_make") {
        if (!(Number(estimate.indicative_price) >= 1)) throw new Error("Give your price for the sample too")
        full = fullOrderPrice(body.full_order, Number((inquiry as any).full_quantity), new Date())
      }
      pattern = {
        ...patternFromMaker(inquiry, response, body.pattern_fee, new Date()),
        ...fabricPricesFromMaker(inquiry as any, body.fabric_prices),
      }
    } catch (e: any) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
    }
  }

  // Also what was agreed with the sample: saying no first empties their answer here, not that price.
  const agreed = estimate?.unit_price != null ? await agreedFullOrderPrice(req.scope, inquiry as any, partner.id) : null
  if (
    (inquiry as any).sample_of_inquiry_id &&
    estimate?.unit_price != null &&
    [response as any, agreed].some((a) => a && raisesAgreedPrice(a, estimate!, new Date()))
  ) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The producer approved the sample at this price. You can lower it or say you can't make it, but not raise it while it holds."
    )
  }

  /**
   * Answers first, verdict second.
   *
   * If a question id is wrong or a photograph is not theirs to attach,
   * `saveInquiryAnswers` throws and nothing is written — including the
   * verdict. The reverse order would leave a response marked submitted
   * alongside the answers it was supposed to be a summary of, missing. A
   * partially submitted reply that says `can_make` is worse than an unanswered
   * one, because someone acts on it.
   */
  const saved = await saveInquiryAnswers(req.scope, {
    response: { id: response.id, partner_id: partner.id },
    questions: await listInquiryQuestions(req.scope, inquiry.id),
    answers: body.answers ?? [],
  })

  const service: DesignInquiryService = req.scope.resolve(DESIGN_INQUIRY_MODULE)
  const submittedAt = new Date()
  // Copied before the write: is this a first price, a changed one, or the same again?
  const before = { ...(response as any) }
  const fullBefore = isSample ? (await readFullOrderPrices(req.scope, [response.id])).get(response.id) : null

  /**
   * 🔴 NOT array-destructured. `updateX` returns whatever the inner service
   * returns: the `{ selector, data }` bulk form yields an ARRAY, the bare
   * entity form used here yields a SINGLE OBJECT. Destructuring it throws
   * `TypeError: (intermediate value) is not iterable` — after the write has
   * landed, so the caller sees a failure and retries something that already
   * ran. That shipped once on the quote revoke route and is not worth
   * rediscovering here.
   */
  // Takes turns with the producer cancelling: a price never lands on a request
  // they already took back.
  const save = (data: Record<string, unknown>) =>
    (req.scope.resolve(Modules.LOCKING) as any).execute(
      [estimateRequestLockKey(inquiry.id)],
      async () => {
        const [now] = await service.listDesignInquiries({ id: inquiry.id } as any, { take: 1 })
        const late = inquiryWriteRefusal(now as any)
        if (late) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, late)
        // Changed since this answer was read: the price would be for another ask.
        if (isEstimate && askText(now) !== askText(inquiry)) {
          throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The producer just changed this request. Look at it again, then send your price.")
        }
        const hold = (await readSampleHolds(req.scope, [response.id])).get(response.id)
        if (hold) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            "The producer asked you for a sample first. Give both prices on that request"
          )
        }
        // Accepted a moment ago: the producer is paying the price they saw.
        const [mine] = await service.listDesignInquiryResponses({ id: response.id } as any, { take: 1 })
        if ((mine as any)?.accepted_at) {
          throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The producer just accepted your price, so it can no longer change.")
        }
        // The full order's price first: a sample answer is never shown without it.
        if (isSample) await saveFullOrderPrice(req.scope, response as any, full, String(data.currency_code ?? "inr"))
        const saved = await service.updateDesignInquiryResponses(data as any)
        // A new price for the full order: the earlier one it was asked instead of is closed for good.
        const earlierId = (inquiry as any).sample_instead_of_response_id
        if (full && earlierId) await service.updateDesignInquiryResponses({ id: earlierId, replaced_at: submittedAt } as any)
        return saved
      },
      { timeout: 10 }
    )
  const updated: any = await save({
    id: response.id,
    verdict: body.verdict,
    lead_time_days: body.lead_time_days ?? null,
    indicative_price: estimate ? estimate.indicative_price : body.indicative_price ?? null,
    currency_code: body.currency_code
      ? String(body.currency_code).toLowerCase()
      : estimate
        ? ((response as any).prefill?.currency_code ?? "inr")
        : null,
    ...(estimate
      ? {
          quantity: estimate.quantity,
          unit: estimate.unit,
          unit_price: estimate.unit_price,
          setup_fee: estimate.setup_fee,
          firm_until: estimate.firm_until,
        }
      : {}),
    ...pattern,
    notes: body.notes ?? null,
    ...(body.parcel === undefined ? {} : { parcel: body.parcel }),
    channel: "wizard",
    submitted_at: submittedAt,
  })

  const answers = await listResponseAnswers(req.scope, response.id)

  // Tell the producer an estimate came in. Best-effort: the answer is saved.
  const producerId = (inquiry as any).requested_by_partner_id
  if (isEstimate && producerId) {
    await createPartnerNotification(req.scope as any, {
      partner_id: producerId,
      title: body.verdict === "cannot_make" ? "A maker declined" : "New estimate",
      description:
        body.verdict === "cannot_make"
          ? `${partner.name ?? "A maker"} can't make this one.`
          : `${partner.name ?? "A maker"}: ${formatMoney(Number(estimate?.indicative_price), updated?.currency_code)} for ${estimate?.quantity}${
              full ? ` (the sample), then ${formatMoney(full.total, updated?.currency_code)} for ${full.quantity}` : ""
            }, firm for 14 days.${
              full
                ? ` The price for ${full.quantity} holds until ${full.firm_until.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}.`
                : ""
            }`,
      url: `/designs/${(inquiry as any).design_id}`,
      resource_type: "design_inquiry",
      resource_id: inquiry.id,
      trigger_type: "estimate_received",
      idempotency_key: `estimate_received:${response.id}:${Date.now()}`,
    } as any).catch(() => undefined)

    const after = {
      verdict: body.verdict,
      unit_price: estimate?.unit_price ?? null,
      quantity: estimate?.quantity ?? null,
      setup_fee: estimate?.setup_fee ?? null,
      lead_time_days: body.lead_time_days ?? null,
      notes: body.notes ?? null,
      full_total: full?.total ?? null,
    }
    if (estimateAnswerChanged({ ...before, full_total: fullBefore?.total ?? null }, after)) {
      const designId = String((inquiry as any).design_id)
      const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
      const designName = await query
        .graph({ entity: "design", fields: ["id", "name"], filters: { id: designId } })
        .then((r: any) => r?.data?.[0]?.name ?? "your design")
        .catch(() => "your design")
      await emailProducerEstimateAnswered(
        req.scope,
        String(producerId),
        { inquiry_id: inquiry.id, response_id: response.id, submitted_at: submittedAt },
        {
          design_id: designId,
          design_name: designName,
          maker_name: partner.name ?? null,
          verdict: body.verdict,
          changed: !!before.submitted_at && before.verdict !== "cannot_make",
          currency_code: updated?.currency_code,
          unit: estimate?.unit ?? null,
          unit_price: after.unit_price,
          quantity: after.quantity,
          setup_fee: after.setup_fee,
          total: Number(estimate?.indicative_price ?? 0),
          full_order: full,
          lead_time_days: after.lead_time_days,
          firm_until: estimate?.firm_until ?? null,
          note: after.notes,
        }
      )
    }
  }

  return res.json({
    response: updated ?? { ...response, verdict: body.verdict },
    answers,
    ...saved,
  })
}
