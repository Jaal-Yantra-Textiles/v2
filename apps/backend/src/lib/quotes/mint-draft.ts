import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { deliveryProblem } from "../../modules/partner-quote/lib/quote-delivery"
import { briefOfDraft, dropDraft, readDraft } from "./brief-quote"
import { withBriefLock, withDraftLock } from "./locks"
import { makeMadeToOrderLines } from "./made-to-order-lines"
import { mintQuoteForPartner } from "./mint-for-partner"
import { refuseQuoteWhilePaying } from "./quote-cart"
import { retireOldQuoteProducts } from "./quote-only-products"

type MintDraftOptions = {
  actor_id: string | null
  freight_override_amount?: number | null
  /** Staff saw that the buyer changed the brief since, and send the draft as it is. */
  brief_changed_ok?: boolean
  /** Nobody pressed a button: the brief's own switch sent it. */
  automatic?: boolean
}

/**
 * Freeze a draft into a real quote (#1446).
 *
 * The draft is consumed, not converted: the mint writes a new row, and the
 * draft is deleted once that has succeeded. A mint that throws leaves the
 * draft exactly as it was.
 *
 * 🔒 One thing at a time per draft: a save waits for the mint, and pressing the
 * button twice must not send the buyer two quotes. The new quote also names its
 * draft in a unique column, so a draft that could not be deleted stays used.
 */
export const mintQuoteDraft = async (container: MedusaContainer, id: string, opts: MintDraftOptions) => {
  if (!id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Draft not found")
  const out = await withDraftLock(container, id, async () => {
    const draft = await readDraft(container, id)
    if (!draft.brief_id) return mintOnce(container, draft, opts)
    // The buyer cannot change the brief between the check and the quote.
    return withBriefLock(container, draft.brief_id, () => mintOnce(container, draft, opts))
  })
  if (out.quote?.brief_id) await retireOldQuoteProducts(container, out.quote.brief_id)
  return out
}

const mintOnce = async (container: MedusaContainer, draft: any, opts: MintDraftOptions) => {
  const service: any = container.resolve(PARTNER_QUOTE_MODULE)
  const lines: any[] = (await service.listPartnerQuoteLines({ quote_id: draft.id }, { take: null })).sort(
    (a: any, b: any) => (a.position ?? 0) - (b.position ?? 0)
  )
  if (!lines.length) {
    // Refused here rather than in the pricer, where it reads as an arithmetic error.
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This draft has no items, so there is nothing to price.")
  }

  /**
   * The hand-typed freight rate, forwarded from the request (#1956).
   *
   * 🔴 Without this an unrateable lane cannot be minted through the draft door
   * AT ALL. `quote-readiness` refuses with `freight_needs_manual_rate` whenever
   * the carrier returns no rates and only a flat fallback exists, and the
   * message it prints names the remedy outright: "Look up the real rate (DHL and
   * the like) and type it in." `POST /admin/quotes` accepts exactly that field —
   * but this route builds its body purely from the stored draft, and the draft
   * has nowhere to keep a freight override (there is no freight field on the
   * draft PATCH validator). So the operator was told to type in a number that
   * this door had no way to receive.
   *
   * That is the same shape as #1806: a body assembled from a fixed list of
   * fields, where the missing name is invisible at every layer that "passes".
   * It is also why `admin-quote-draft-trade-price` has been red in CI for a
   * month while passing on every developer machine — a laptop with carrier
   * credentials gets real rates and never reaches the guard.
   *
   * Forwarded, not persisted: the ordinary mint validates and records it
   * (`quoted_freight_source` / `_basis`), so this adds no second contract. A
   * draft that should REMEMBER a typed rate is a separate slice.
   */
  const freightOverride = opts.freight_override_amount
  const problem = deliveryProblem({ delivery_included: draft.delivery_included, freight_override_amount: freightOverride })
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)

  const body = {
    ...(freightOverride != null
      ? { freight_override_amount: Number(freightOverride) }
      : {}),
    partner_id: draft.partner_id,
    buyer_email: draft.email_sent_to,
    recipient_name: draft.recipient_name,
    recipient_company: draft.recipient_company,
    buyer_tax_id: draft.buyer_tax_id,
    buyer_tax_id_type: draft.buyer_tax_id_type,
    partner_note: draft.partner_note,
    currency_code: draft.currency_code,
    region_id: draft.region_id,
    destination_country_code: draft.destination_country_code,
    destination_postal_code: draft.destination_postal_code,
    destination_city: draft.destination_city,
    // 🔑 `??`, never `||`: a stored 0% deposit is a real term.
    deposit_pct: draft.deposit_pct ?? null,
    balance_trigger: draft.balance_trigger ?? null,
    duties_prepaid: draft.duties_prepaid ?? false,
    ...(draft.duties_prepaid
      ? {
          duty_rate_percent: draft.duty_rate_percent ?? null,
          import_tax_rate_percent: draft.import_tax_rate_percent ?? null,
          ddp_fee_total: draft.ddp_fee_total ?? null,
          duty_basis: draft.duty_basis || null,
        }
      : {}),
    delivery_included: draft.delivery_included ?? false,
    courier_cost_estimate: draft.courier_cost_estimate == null ? null : Number(draft.courier_cost_estimate),
    lines: lines
      .map((l: any) => ({
        variant_id: l.variant_id,
        quantity: l.quantity,
        position: l.position ?? 0,
        ...(l.design_id ? { design_id: l.design_id } : {}),
        /**
         * The negotiated price the draft was saved with (#1806).
         *
         * 🔴 This is the layer the number died at last. The grid collected it,
         * the validator accepted it, the mint has always known how to freeze it
         * — and the body built here named five fields, so every draft minted at
         * catalogue price no matter what the operator had typed.
         *
         * 🔑 `!= null` BEFORE `Number(...)`: `override_input_amount` is a
         * bigNumber column and `Number(null)` is `0` — which would send a 0%
         * discount, or worse a `0` flat price, on every ordinary line.
         */
        ...(l.override_input_amount != null &&
        l.override_kind === "discount_percent"
          ? { discount_percent: Number(l.override_input_amount) }
          : {}),
        ...(l.override_input_amount != null &&
        l.override_kind === "override_unit_amount"
          ? { override_unit_amount: Number(l.override_input_amount) }
          : {}),
        /**
         * The operator-typed weight, for the lines the catalogue cannot weigh.
         * Without it `buildShippingEstimate` refuses the WHOLE basket on the
         * first weightless line — so a design-led draft that priced fine in the
         * grid could not be minted at all.
         */
        ...(l.quoted_unit_weight_grams != null
          ? { unit_weight_grams: Number(l.quoted_unit_weight_grams) }
          : {}),
      })),
  }

  const out = draft.brief_id
    ? await mintBriefDraft(container, draft, lines, body, opts)
    : await mintQuoteForPartner(container, body, { actor_id: opts.actor_id, draft_id: draft.id })

  // 🔴 The quote is sent. Whatever happens to the used draft, that is the answer.
  await dropDraft(container, draft.id).catch((e: any) =>
    (container.resolve(ContainerRegistrationKeys.LOGGER) as any).error(`[quote] draft ${draft.id} was sent but could not be removed: ${e?.message ?? e}`)
  )
  return { ...out, draft_id: draft.id }
}

/** #2608: the pieces of a brief become products first, and go again when the mint fails. */
const mintBriefDraft = async (container: MedusaContainer, draft: any, lines: any[], body: any, opts: MintDraftOptions) => {
  if (!draft.email_sent_to) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Fill in the buyer's email first.")
  const service: any = container.resolve(PARTNER_QUOTE_MODULE)
  const brief = await service.retrievePartnerQuoteBrief(draft.brief_id).catch(() => null)
  if (!brief || brief.status === "closed") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The brief of this quote is closed.")
  if (!opts.brief_changed_ok && (await briefOfDraft(container, draft)).changed) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The buyer changed the brief after this draft was filled in. Take the new answers first, or confirm that you send it as it is."
    )
  }

  await refuseQuoteWhilePaying(container, draft.brief_id)

  const made = await makeMadeToOrderLines(container, {
    lines,
    store_id: draft.store_id,
    currency_code: draft.currency_code,
    destination_country_code: draft.destination_country_code,
    agreed_gst_rate: draft.agreed_gst_rate,
    actor: opts.actor_id,
  })
  try {
    return await mintQuoteForPartner(
      container,
      { ...body, lines: made.lines },
      { actor_id: opts.actor_id, brief_id: draft.brief_id, draft_id: draft.id, agreed: made.agreed, automatic: opts.automatic }
    )
  } catch (e) {
    // The quote may exist and only a step after it failed. Its products must stay.
    const used = await service.listPartnerQuoteLines({ variant_id: made.lines.map((l) => l.variant_id) }, { take: 1 })
    if (!used.length) await made.undo()
    throw e
  }
}
