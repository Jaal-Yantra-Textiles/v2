import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { briefOfDraft, dropDraft, readDraft } from "../../../../../lib/quotes/brief-quote"
import { withDraftLock } from "../../../../../lib/quotes/locks"
import { gstProblems, madeToOrderProblems } from "../../../../../lib/quotes/line-problems"
import { quotesEndedBy } from "../../../../../lib/quotes/quote-cart"
import { depositOfDraft } from "../../../../../lib/quotes/request-deposit"
import { PARTNER_QUOTE_MODULE } from "../../../../../modules/partner-quote"

/**
 * One draft: read it, save a section's answers into it, or throw it away.
 */

/**
 * 🔴 Every handler here re-reads the row and refuses anything that is not a
 * draft.
 *
 * The id comes from the URL, and a URL naming a MINTED quote would otherwise
 * let this route rewrite a frozen price — the one thing a quote exists to make
 * unrewritable. Checking the status on the row we just read, rather than
 * trusting the caller to only send draft ids, is the difference between a
 * guard and a convention.
 */
const loadDraft = async (req: MedusaRequest) => {
  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  return { service, quote: await readDraft(req.scope, String(req.params.id || "")) }
}

/**
 * A draft line, from the body a section sent (#1806).
 *
 * ## The negotiated price is stored, not dropped
 *
 * The grid has rendered a **Discount %** and a **Unit price** column since
 * #1439 S7, this validator has accepted both since #1446, and this function's
 * predecessor wrote five columns and threw the rest away. An operator typed a
 * trade price, got *"Items saved."*, and the quote minted at retail — the
 * failure that most defeats the purpose of a manual quote, made invisible by a
 * toast that agreed with them.
 *
 * ## Why the existing columns and not new ones
 *
 * `override_kind` / `override_input_amount` are documented on the model as
 * "what the partner actually TYPED, before any conversion" — which is exactly
 * what a draft holds. Nothing on a draft is frozen: `quoted_unit_amount` and
 * every other frozen column stays null until a mint, and a draft row is
 * DELETED by the mint rather than promoted, so no row ever carries both
 * meanings at once. A parallel set of `draft_*` columns would be the same
 * three numbers under a second name, and two names for one fact is how they
 * drift apart.
 *
 * 🔑 `quoted_weight_source: "manual"` is written beside a typed weight so the
 * number can never be mistaken for one the catalogue answered — the same
 * distinction the mint freezes, made at the moment the operator types it.
 *
 * ⚠️ The two price forms are mutually exclusive and the validator refuses the
 * pair. The branch below still ranks them rather than trusting that, because
 * "which one wins" must not depend on which schema the caller came through.
 */
/**
 * The product each variant belongs to, for the lines that did not say.
 *
 * 🔴 `product_id` is not decoration on a draft line: the items modal rebuilds
 * its PRODUCT selection from it, and the quantities grid renders a row per
 * variant of the SELECTED products. Saved as null, a reopened draft showed an
 * empty grid over a full basket — the operator could see no line, so the trade
 * price could not be typed on one either.
 *
 * The browser cannot supply it reliably (the form holds a variant-keyed basket
 * and a separate product list), and the server can always derive it. One graph
 * call for the whole basket, and only when something is missing.
 */
const resolveProductIds = async (
  req: MedusaRequest,
  lines: any[]
): Promise<Map<string, string>> => {
  const wanted = [
    ...new Set(
      lines
        .filter((l) => !l.product_id && l.variant_id)
        .map((l) => String(l.variant_id))
    ),
  ]
  if (!wanted.length) return new Map()

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any
  const { data: variants = [] } = await query.graph({
    entity: "variant",
    fields: ["id", "product.id"],
    filters: { id: wanted },
  })

  return new Map(
    (variants ?? [])
      .filter((v: any) => v?.product?.id)
      .map((v: any) => [v.id as string, v.product.id as string])
  )
}

/** Kept in whole grams. */
const typedWeight = (grams: number | null | undefined) => ({
  quoted_unit_weight_grams: grams == null ? null : Math.max(1, Math.round(grams)),
  quoted_weight_source: grams == null ? null : "manual",
})

const toLineRow =
  (quoteId: string, products: Map<string, string> = new Map()) =>
  (l: any, index: number) => {
    const given = (v: unknown) => v !== null && v !== undefined
    const hasOverride = given(l.override_unit_amount)
    const hasDiscount = given(l.discount_percent)

    return {
      quote_id: quoteId,
      variant_id: l.variant_id,
      product_id: l.product_id ?? products.get(l.variant_id) ?? null,
      design_id: l.design_id ?? null,
      quantity: l.quantity,
      position: l.position ?? index,

      override_kind: hasOverride
        ? "override_unit_amount"
        : hasDiscount
          ? "discount_percent"
          : null,
      override_input_amount: hasOverride
        ? l.override_unit_amount
        : hasDiscount
          ? l.discount_percent
          : null,

      ...typedWeight(l.unit_weight_grams),
    }
  }

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { service, quote } = await loadDraft(req)
  res.json({ draft: await draftView(req, service, quote.id) })
}

/** A draft of a brief also says what is still open, and whether the buyer changed the brief since. */
const draftView = async (req: MedusaRequest, service: any, id: string) => {
  const quote = await service.retrievePartnerQuote(id)
  const lines = await service.listPartnerQuoteLines({ quote_id: id }, { take: null, order: { position: "ASC" } })
  if (!quote.brief_id) return { ...quote, lines }
  return {
    ...quote,
    lines,
    brief: await briefOfDraft(req.scope, quote),
    problems: madeToOrderProblems(lines),
    gst_problems: gstProblems(lines, quote.agreed_gst_rate),
    ends_quotes: await quotesEndedBy(req.scope, quote),
    already_paid: await depositOfDraft(req.scope, quote, lines),
  }
}

/**
 * A section saves its own answers.
 *
 * Only the keys a section actually sent are written. The buyer section must be
 * able to save a company name without restating the destination, and spreading
 * a partial body over the row would write `undefined` across every field it
 * omitted.
 */
export const PATCH = async (req: MedusaRequest, res: MedusaResponse) => {
  // The mint's lock: a save never lands in the middle of a quote being sent.
  const draft = await withDraftLock(req.scope, String(req.params.id || ""), () => saveDraft(req))
  res.json({ draft })
}

const saveDraft = async (req: MedusaRequest) => {
  const { service, quote } = await loadDraft(req)
  const body = req.validatedBody as any

  const FIELDS = [
    "region_id",
    "currency_code",
    "destination_country_code",
    "destination_postal_code",
    "destination_city",
    "recipient_name",
    "recipient_company",
    "buyer_tax_id",
    "buyer_tax_id_type",
    "partner_note",
    "deposit_pct",
    "balance_trigger",
    "duties_prepaid",
    "duty_rate_percent",
    "import_tax_rate_percent",
    "ddp_fee_total",
    "duty_basis",
    "quoted_shipping_option_id",
    "delivery_included",
    "courier_cost_estimate",
    "agreed_gst_rate",
  ] as const

  if (quote.brief_id ? "lines" in body : "made_to_order_lines" in body || "agreed_gst_rate" in body) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      quote.brief_id
        ? "The pieces of this draft come from a brief. Send them as made_to_order_lines."
        : "Only a draft made from a brief takes an agreed price per piece and a GST rate."
    )
  }

  if (quote.brief_id && body.currency_code != null && body.currency_code.toLowerCase() !== quote.currency_code.toLowerCase()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The prices of this draft were agreed in the brief's currency, so it cannot change here.")
  }

  const patch: Record<string, unknown> = {}
  for (const key of FIELDS) {
    // `in`, not truthiness: `null` clears a field and `0` is a real deposit.
    if (key in body) patch[key] = body[key]
  }
  if ("buyer_email" in body) patch.email_sent_to = body.buyer_email

  /**
   * The basket is replaced wholesale when the items section sends one.
   *
   * 🔑 Absent `lines` means "this section did not speak", NOT "empty the
   * basket" — which is why this is guarded on presence rather than on length.
   * A buyer section saving a company name would otherwise silently delete
   * every item.
   */
  let lines: any[] | null = null
  if (Array.isArray(body.lines)) {
    lines = body.lines.map(toLineRow(quote.id, await resolveProductIds(req, body.lines)))
  } else if (body.made_to_order_lines) {
    lines = body.made_to_order_lines.map(({ unit_weight_grams, ...l }: any, position: number) => ({ ...l, position, ...typedWeight(unit_weight_grams) }))
  }

  if (lines || Object.keys(patch).length) await service.saveQuoteWithLines({ id: quote.id, ...patch }, lines)
  return draftView(req, service, quote.id)
}

export const DELETE = async (req: MedusaRequest, res: MedusaResponse) => {
  const id = String(req.params.id || "")
  await withDraftLock(req.scope, id, async () => {
    await readDraft(req.scope, id)
    await dropDraft(req.scope, id)
  })
  res.json({ id, object: "quote_draft", deleted: true })
}
