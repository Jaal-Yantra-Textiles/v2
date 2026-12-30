import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../../modules/partner-quote"
import { resolveQuoteRegion } from "../../../modules/partner-quote/lib/resolve-region"
import { resolveQuoteDesignLines } from "../../../modules/partner-quote/lib/design-lines"
import { buildQuoteListQuery } from "../../../modules/partner-quote/lib/list-query"
import { quoteForPartner } from "../../../modules/partner-quote/lib/quote-delivery"
import { withEffectiveStatus } from "../../../modules/partner-quote/lib/token"
import { totalQuotedQuantity } from "../../../modules/partner-quote/lib/quote-email"
import { deliverQuoteEmail } from "../../../workflows/partner-quote/deliver-quote-email"
import { mintQuoteWorkflow } from "../../../workflows/partner-quote/mint-quote"
import { markEnquirySupplierQuotedWorkflow } from "../../../workflows/partner-quote/quote-enquiry"
import { resolveSupplierQuoteEnquiry } from "../../../modules/partner-quote/lib/enquiry-view"
import { enquiryQuoteAddressing } from "../../../modules/partner-quote/lib/enquiry"
import { createPartnerNotification } from "../../../lib/notifications/create-partner-notification"
import { getPartnerStore, tryGetPartnerStore } from "../helpers"
import {
  ensureDesignProductsInCatalogue,
  makeDesignVariantPort,
} from "../../../workflows/partner-quote/ensure-design-quote-variant"

/**
 * The partner's own quotes. Scoped by `partner_id`, never listed globally.
 *
 * 🔑 `partner_id` is passed as a PINNED filter, which `buildQuoteListQuery`
 * refuses to let a query string override. The list previously ignored
 * `limit`/`offset` entirely while `usePartnerQuotes` sent them, so the table's
 * pager moved a window over a set that was never windowed and `count` was the
 * length of everything.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await tryGetPartnerStore(req.auth_context, req.scope)
  if (!store) {
    return res.json({ quotes: [], count: 0 })
  }

  // A draft is JYT staff still working out the offer. The partner sees what was sent.
  if (req.query.status === "draft") {
    return res.json({ quotes: [], count: 0 })
  }

  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  // 🔑 ONE `now` for the filter and the stamp (#1510). Two calls to `new Date()`
  // could straddle an `expires_at`, and a row would be selected as active and
  // then labelled expired in the same response.
  const now = new Date()
  const { filters, config } = buildQuoteListQuery(
    req.query as any,
    { partner_id: partner.id },
    now
  )

  const [quotes, count] = await service.listAndCountPartnerQuotes(
    filters,
    config
  )

  res.json({
    quotes: (quotes ?? []).map((q: any) => quoteForPartner(withEffectiveStatus(q, now))),
    count,
    limit: config.take,
    offset: config.skip,
  })
}

/**
 * Mint a quote (#1389 S3).
 *
 * 🔑 The raw token is returned HERE and nowhere else — only its sha256 is
 * persisted, so a database read cannot reconstruct a working link. If the
 * caller loses this response, the quote must be re-minted.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await getPartnerStore(req.auth_context, req.scope)
  const body = req.validatedBody as any

  /**
   * #2856 — quoting FROM a producer enquiry. Checked first, before anything is
   * resolved or minted, so a refusal costs nothing: the caller must be an
   * invited (or already quoted) supplier on an OPEN enquiry, else 404 / 400.
   * The buyer's email and name default from the producer partner. Absent
   * `enquiry_id`, nothing below changes.
   */
  const fromEnquiry = body.enquiry_id
    ? await resolveSupplierQuoteEnquiry(req.scope, body.enquiry_id, partner.id)
    : null
  /**
   * Who an enquiry quote is addressed to. When the request names the
   * producer's customer by email, the quote goes to HER (she buys from the
   * supplier directly) and carries no `buyer_partner_id`; otherwise to the
   * producer as before. The rule is `enquiryQuoteAddressing`.
   */
  const address = fromEnquiry
    ? enquiryQuoteAddressing(fromEnquiry.enquiry, fromEnquiry.buyer, body)
    : null
  const buyerEmail: string | undefined = address
    ? address.buyer_email ?? undefined
    : body.buyer_email ?? undefined
  if (!buyerEmail) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The producer on this enquiry has no admin email to send the quote to — enter a buyer email."
    )
  }

  /**
   * #1486 — a line may name a design instead of a variant. Resolved HERE, not
   * in the workflow, because the two surfaces scope it differently: a partner
   * may only quote designs they own or are assigned to, while an admin quotes
   * across the platform. Resolution throws before anything is created, so a
   * design that cannot be priced costs nothing — the same contract as a variant
   * that does not exist.
   */
  const lines = await resolveQuoteDesignLines(req.scope, {
    lines: body.lines,
    partner_id: partner.id,
    /**
     * A design with no product behind it is minted a made-to-order variant
     * here rather than refused. The currency is the quote's, because that is
     * what the variant has to be listed in — the estimate behind it is
     * denominated in the design's own cost currency and converted on the way
     * through.
     */
    variant_port: makeDesignVariantPort(req.scope, {
      currency_code: body.currency_code,
      partner_id: partner.id,
      // The partner's own catalogue. Same fix as the admin route: without it
      // the minted product went to whichever store `listStores({})` returned
      // first, which was never this one.
      catalogue_sales_channel_id: (store as any).default_sales_channel_id,
    }),
  })

  /**
   * And for a design that already had a product, which the port returns
   * without touching. There is no `assertVariantsInStore` on this surface —
   * a partner picks from their own catalogue — but `assertProductOwnership`
   * and the readiness check both read the same sales-channel membership, and
   * a made-to-order design product minted before this fix is in none of them.
   */
  await ensureDesignProductsInCatalogue(req.scope, {
    lines: lines as any,
    sales_channel_id: (store as any).default_sales_channel_id,
  })

  // #1787 — resolve the region BEFORE anything is frozen. Strict here: a
  // quote is a commercial commitment, and one minted against the wrong
  // region checks out through the wrong country's gateway. Refusing while
  // the partner is present beats discovering it when the buyer is.
  const mintRegion = await resolveQuoteRegion(
    req.scope,
    {
      region_id: body.region_id ?? null,
      currency_code: body.currency_code,
      destination_country_code: body.destination_country_code,
    },
    { strict: true }
  )

  const { result } = await mintQuoteWorkflow(req.scope).run({
    input: {
      partner_id: partner.id,
      store: { id: store.id, default_location_id: store.default_location_id },
      buyer_email: buyerEmail,
      recipient_name: address ? address.recipient_name : body.recipient_name ?? null,
      recipient_company: address ? address.recipient_company : body.recipient_company ?? null,
      // The buyer's own registration, for the document header. It changes no
      // number on the quote — tax follows the seller's jurisdiction (#1447).
      buyer_tax_id: body.buyer_tax_id ?? null,
      buyer_tax_id_type: body.buyer_tax_id_type ?? null,
      partner_note: body.partner_note ?? null,
      lines: lines as any,
      destination_country_code: body.destination_country_code,
      destination_postal_code: address ? address.destination_postal_code : body.destination_postal_code ?? null,
      destination_city: address ? address.destination_city : body.destination_city ?? null,
      currency_code: body.currency_code,
      // #1787 — derived when the caller did not name one, and REFUSED when
      // currency and destination name no region (or two). The region decides
      // which payment providers the buyer is offered; a quote frozen without
      // one reached an Australian buyer as PayU-only and she could not pay.
      region_id: mintRegion.region_id,
      carrier: body.carrier,
      duties_prepaid: body.duties_prepaid ?? false,
      // The number behind the promise (#1447). The validator has already
      // refused one without the other, so these two travel together or not at all.
      duty_total: body.duty_total ?? null,
      duty_basis: body.duty_basis ?? null,
      // The rate form is the normal one; the AMOUNTS are computed by the view
      // against the basket it actually priced, never taken from the client.
      duty_rate_percent: body.duty_rate_percent ?? null,
      import_tax_rate_percent: body.import_tax_rate_percent ?? null,
      import_tax_total: body.import_tax_total ?? null,
      ddp_fee_total: body.ddp_fee_total ?? null,
      // #1439 S12 — freight the partner named, and why. Replaces the
      // picked option's amount; the lane and the consignment weight are
      // still computed, because they are what make the number checkable.
      freight_override_amount: body.freight_override_amount ?? null,
      freight_basis: body.freight_basis ?? null,
      ttl_days: body.ttl_days,
      // The agreed deposit share (#1439 S11). `?? null` and never `?? 30`:
      // the fallback chain lives in one place (`resolveDepositPct`), and a
      // default applied here would freeze 30 onto the quote as though the
      // partner had chosen it.
      deposit_pct: body.deposit_pct ?? null,
      // What makes the balance due. Null means `dispatch`.
      balance_trigger: body.balance_trigger ?? null,
      // Optional extras the buyer can pick at accept. Frozen with ids on the
      // quote; they do not change the quoted totals.
      extras: body.extras ?? null,
      created_by: req.auth_context?.actor_id ?? null,
      enquiry_id: fromEnquiry?.enquiry.id ?? null,
      // Null on a customer-addressed quote: the producer's accept route checks
      // this column, so the producer cannot accept or pay her quote as theirs.
      buyer_partner_id: address?.buyer_partner_id ?? null,
    },
  })

  // #2856 — the supplier's row on the enquiry now points at this quote. The
  // quote already carries `enquiry_id`, so the producer sees it even if this
  // bookkeeping write were to fail.
  if (fromEnquiry && (result as any)?.quote?.id) {
    await markEnquirySupplierQuotedWorkflow(req.scope).run({
      input: {
        enquiry_id: fromEnquiry.enquiry.id,
        partner_id: partner.id,
        quote_id: (result as any).quote.id,
      },
    })
  }

  // A customer-addressed quote is emailed to the customer, not the producer,
  // so the producer would otherwise hear nothing. Bell + push; never fails
  // the mint.
  const producerId = fromEnquiry?.enquiry.buyer_partner_id
  if (fromEnquiry && producerId && address?.addressed_to === "customer" && (result as any)?.quote?.id) {
    await createPartnerNotification(req.scope, {
      partner_id: producerId,
      title: `${partner?.name || "A supplier"} sent a quote to ${address.recipient_name || "your customer"}`,
      description: `"${fromEnquiry.enquiry.title}": the quote went to ${address.buyer_email}. They accept and pay it from that email.`,
      url: `/orders/enquiries/${fromEnquiry.enquiry.id}`,
      resource_type: "quote_enquiry",
      resource_id: fromEnquiry.enquiry.id,
      trigger_type: "enquiry.quote_sent_to_customer",
      idempotency_key: `enquiry-customer-quote:${(result as any).quote.id}`,
    })
  }

  // Best-effort: activity logging must never turn a successful mint into a 500.
  // A lost log line is recoverable; a failed mint that already created a live
  // price list is not.
  const quoteService: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  await quoteService
    .recordEvent({
      quote_id: (result as any)?.quote?.id,
      type: "minted",
      actor_type: "partner",
      actor_id: partner.id,
      message: `Quote minted with ${body.lines.length} line(s).`,
      data: { line_count: body.lines.length, ttl_days: body.ttl_days ?? null },
    })
    .catch(() => {})

  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info(
    `[quote] partner=${partner.id} minted quote=${(result as any)?.quote?.id} lines=${body.lines.length}`
  )

  // #1420 — send the link rather than making the partner copy it out. Awaited,
  // not queued: the response has to be able to say whether it went, because if
  // it did not, the token in this body is the only copy left.
  const email = await deliverQuoteEmail(req.scope, {
    quote: (result as any)?.quote,
    token: (result as any)?.token,
    partnerName: partner?.name ?? null,
    lineCount: body.lines.length,
    totalQuantity: totalQuotedQuantity(body.lines),
    actorType: "partner",
    actorId: partner.id,
  })

  res.status(201).json({
    quote: quoteForPartner((result as any)?.quote),
    /** Once. Never retrievable again. */
    token: (result as any)?.token,
    /**
     * Composed server-side (#1420). Both UIs used to assemble this themselves
     * and disagreed; the admin one read fields the quote does not have and so
     * never produced a link at all.
     */
    buyer_url: email.buyer_url,
    /** Whether the buyer actually has it. `sent: false` is a call to action. */
    email,
  })
}
