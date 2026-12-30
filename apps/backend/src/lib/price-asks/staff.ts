import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { pickDefaultCurrency } from "../resolve-store-currency"
import { readQuoteExtras } from "../../modules/partner-quote/lib/quote-extras"
import { totalQuotedQuantity } from "../../modules/partner-quote/lib/quote-email"
import { effectiveQuoteStatus } from "../../modules/partner-quote/lib/token"
import { deliverQuoteEmail } from "../../workflows/partner-quote/deliver-quote-email"
import { mintQuoteWorkflow } from "../../workflows/partner-quote/mint-quote"
import { markEnquirySupplierQuotedWorkflow } from "../../workflows/partner-quote/quote-enquiry"
import { shopName } from "../buying-requests/notice"
import { fetchExchangeRate } from "../fx/exchange-rate"
import { retireOldQuoteProducts, reviveQuoteProducts } from "../quotes/quote-only-products"
import { askGap, isBuyersFigure, quotedFigures, type Figure } from "./figures"
import { askModule, askShopForBetterPrice, betterPriceText, tellBuyerAnswer } from "./notice"

/** What JYT staff do with a buyer's own price (#2984). Admin routes only. */

const graph = (c: MedusaContainer): any => c.resolve(ContainerRegistrationKeys.QUERY)
const refuse = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
}

async function quoteWithLines(container: MedusaContainer, id: string | null | undefined): Promise<any | null> {
  if (!id) return null
  const [quote] = await askModule(container).listPartnerQuotes({ id }, { take: 1, relations: ["lines"] })
  return quote ?? null
}

/** The quote an ask is about: its own, the one that replaced it, or the newest sent on its request. */
async function quoteOfAsk(container: MedusaContainer, ask: any): Promise<any | null> {
  const own = await quoteWithLines(container, ask.quote_id)
  if (own && own.status !== "superseded") return own
  const filters = own ? { customer_group_id: own.customer_group_id, partner_id: own.partner_id } : ask.enquiry_id ? { enquiry_id: ask.enquiry_id } : null
  if (!filters) return own
  const [newest] = await askModule(container).listPartnerQuotes(
    { ...filters, status: ["active", "revoked"] },
    { take: 1, relations: ["lines"], order: { created_at: "DESC" } }
  )
  return newest ?? own
}

export async function describeAsk(container: MedusaContainer, ask: any) {
  const quote = await quoteOfAsk(container, ask)
  const quoted = quote ? quotedFigures(quote, quote.lines ?? []) : null
  const figure = { amount: Number(ask.amount), basis: ask.basis as Figure["basis"], currency_code: ask.currency_code as string }
  // A newer quote was sent without anyone closing the ask: that is the answer.
  const replaced = ask.status === "open" && ask.quote_id && quote && quote.id !== ask.quote_id
  return {
    id: ask.id as string,
    ...figure,
    note: ask.note ?? null,
    /** There was an earlier ask and this one came without its token: maybe not the same person. */
    unproven: ask.is_unproven === true,
    status: (replaced ? "revised" : ask.status) as string,
    from: (ask.quote_id ? "quote" : "request") as "quote" | "request",
    quote_id: ask.quote_id ?? null,
    enquiry_id: ask.enquiry_id ?? null,
    created_at: ask.created_at,
    reply_note: ask.reply_note ?? null,
    revised_quote_id: ask.revised_quote_id ?? (replaced ? quote.id : null),
    answered_at: ask.answered_at ?? null,
    shop_asked_at: ask.shop_asked_at ?? null,
    shop_asked: ask.shop_asked_amount == null ? null : { amount: Number(ask.shop_asked_amount), basis: ask.shop_asked_basis },
    quote: quote
      ? {
          id: quote.id as string,
          partner_id: quote.partner_id ?? null,
          shop_name: quote.partner_id ? await shopName(container, quote.partner_id) : null,
          status: effectiveQuoteStatus(quote, new Date()),
          accepted: Boolean(quote.accepted_at),
          expires_at: quote.expires_at ?? null,
          ...quoted!,
          lines: await linesForStaff(container, quote),
        }
      : null,
    gap: askGap(figure, quoted),
  }
}

async function linesForStaff(container: MedusaContainer, quote: any) {
  const lines = [...((quote.lines ?? []) as any[])].sort((a, b) => a.position - b.position)
  const { data } = lines.length
    ? await graph(container).graph({
        entity: "product_variant",
        fields: ["id", "title", "product.title"],
        filters: { id: lines.map((l) => l.variant_id) },
      })
    : { data: [] }
  const names = new Map(((data ?? []) as any[]).map((v) => [v.id, [v.product?.title, v.title].filter(Boolean).join(", ")]))
  return lines.map((l) => ({
    variant_id: l.variant_id as string,
    title: names.get(l.variant_id) || "Item",
    quantity: Number(l.quantity),
    unit_amount: l.quoted_unit_amount == null ? null : Number(l.quoted_unit_amount),
  }))
}

export async function listAsks(
  container: MedusaContainer,
  filters: { quote_id?: string; enquiry_id?: string; status?: string },
  page: { take: number; skip: number }
) {
  const where: Record<string, unknown> = {}
  if (filters.status) where.status = filters.status
  if (filters.quote_id) {
    // Also what they had in mind on the request this quote answers.
    const [quote] = await askModule(container).listPartnerQuotes({ id: filters.quote_id }, { take: 1, select: ["id", "enquiry_id"] })
    where.$or = [{ quote_id: filters.quote_id }, ...(quote?.enquiry_id ? [{ enquiry_id: quote.enquiry_id }] : [])]
  } else if (filters.enquiry_id) where.enquiry_id = filters.enquiry_id
  const [rows, count] = await askModule(container).listAndCountPartnerQuotePriceAsks(where, { ...page, order: { created_at: "DESC" } })
  const asks: Awaited<ReturnType<typeof describeAsk>>[] = []
  for (const row of rows) asks.push(await describeAsk(container, row))
  return { price_asks: asks, count: count as number }
}

export async function retrieveAsk(container: MedusaContainer, id: string): Promise<any> {
  const [ask] = await askModule(container).listPartnerQuotePriceAsks({ id }, { take: 1 })
  if (!ask) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Price request not found")
  return ask
}

const requireOpen = (ask: any) => {
  if (ask.status !== "open") refuse("This price request was already answered or replaced by a newer one.")
}

async function requireQuote(container: MedusaContainer, ask: any): Promise<any> {
  const quote = await quoteOfAsk(container, ask)
  if (!quote) refuse("Nobody has quoted on this request yet.")
  if (quote.accepted_at) refuse("The buyer already accepted this quote.")
  return quote
}

async function closeAsk(
  container: MedusaContainer,
  ask: any,
  quote: any | null,
  answer: { status: "revised" | "declined"; reply_note: string | null; revised_quote_id?: string | null; actor: string | null },
  email = true
) {
  const values = {
    id: ask.id,
    status: answer.status,
    reply_note: answer.reply_note,
    revised_quote_id: answer.revised_quote_id ?? null,
    answered_at: new Date(),
    answered_by: answer.actor,
  }
  await askModule(container).updatePartnerQuotePriceAsks(values)
  if (answer.status === "revised" && ask.enquiry_id) {
    // The new price also answers what they had in mind on the request itself.
    const open: any[] = await askModule(container).listPartnerQuotePriceAsks({ enquiry_id: ask.enquiry_id, quote_id: null, status: "open" }, { select: ["id"] })
    const rest = open.filter((a) => a.id !== ask.id).map((a) => ({ ...values, id: a.id, reply_note: null }))
    if (rest.length) await askModule(container).updatePartnerQuotePriceAsks(rest)
  }
  if (!email) return false
  const [enquiry] = ask.enquiry_id ? await askModule(container).listPartnerQuoteEnquiries({ id: ask.enquiry_id }, { take: 1 }) : []
  const live = quote && effectiveQuoteStatus(quote, new Date()) === "active"
  return tellBuyerAnswer(
    container,
    { ...ask, ...values },
    {
      email: quote?.email_sent_to ?? enquiry?.for_customer_email,
      name: quote?.recipient_name ?? enquiry?.for_customer_name ?? null,
      partner_id: quote?.partner_id ?? null,
      until: live ? quote.expires_at : null,
    },
    answer.status
  )
}

/**
 * Close the ask with an answer: a no, or "we changed your quote" after staff
 * adjusted the freight or the date of the same quote.
 */
async function answerAskOnce(
  container: MedusaContainer,
  id: string,
  input: { outcome: "revised" | "declined"; note: string | null; actor: string | null }
) {
  const ask = await retrieveAsk(container, id)
  requireOpen(ask)
  const quote = await quoteOfAsk(container, ask)
  if (input.outcome === "revised" && !quote) refuse("Nobody has quoted on this request yet.")
  const emailed = await closeAsk(container, ask, quote, { status: input.outcome, reply_note: input.note, actor: input.actor })
  return { price_ask: await describeAsk(container, await retrieveAsk(container, id)), emailed }
}

/**
 * Ask the shop for a better price. The figure is JYT's own. Typing the buyer's
 * is allowed only when staff say so again: sending it would tell the shop.
 */
async function askShopOnce(
  container: MedusaContainer,
  id: string,
  input: { amount: number | null; basis: Figure["basis"]; preview: boolean; same_as_buyer_ok: boolean }
) {
  const ask = await retrieveAsk(container, id)
  requireOpen(ask)
  const quote = await requireQuote(container, ask)
  if (!quote.partner_id) refuse("This quote has no shop behind it, so there is nobody to ask.")
  if (effectiveQuoteStatus(quote, new Date()) === "revoked") refuse("This quote was taken back.")
  const figure = input.amount === null ? null : { amount: input.amount, basis: input.basis }
  const pieces = quotedFigures(quote, quote.lines ?? []).pieces
  const same =
    !!figure &&
    String(ask.currency_code).toLowerCase() === String(quote.currency_code).toLowerCase() &&
    isBuyersFigure(figure, { amount: Number(ask.amount), basis: ask.basis }, pieces)
  const text = betterPriceText(quote, figure)
  const about = { to: await shopName(container, quote.partner_id), text, same_as_buyer: same }
  if (input.preview) return { ...about, sent: false }
  if (same && !input.same_as_buyer_ok) {
    refuse("That is the buyer's own figure, so the shop would learn it. Type another one, or none.")
  }
  if (ask.shop_asked_at && Date.now() - +new Date(ask.shop_asked_at) < 60_000) refuse("The shop was asked a moment ago.")
  await askModule(container).updatePartnerQuotePriceAsks({
    id: ask.id,
    shop_asked_at: new Date(),
    shop_asked_amount: figure?.amount ?? null,
    shop_asked_basis: figure?.basis ?? null,
  })
  const delivery = await askShopForBetterPrice(container, quote, figure)
  return { ...about, sent: true, delivery }
}

export type RevisedLine = { variant_id: string; unit_amount: number }

/**
 * Send the buyer a new quote like the one they have, at staff's prices. It
 * goes through the ordinary mint, so the old one is replaced, the buyer is
 * emailed, and the shop sees it the way it sees any quote JYT makes for it.
 */
async function reviseQuoteOnce(
  container: MedusaContainer,
  id: string,
  input: { lines: RevisedLine[]; ttl_days: number | null; note: string | null; preview: boolean; actor: string | null }
) {
  const ask = await retrieveAsk(container, id)
  requireOpen(ask)
  const quote = await requireQuote(container, ask)
  const lines = [...((quote.lines ?? []) as any[])].sort((a, b) => a.position - b.position)
  const price = new Map(input.lines.map((l) => [l.variant_id, l.unit_amount]))
  const unknown = input.lines.find((l) => !lines.some((q) => q.variant_id === l.variant_id))
  if (unknown) refuse("One of the prices is for a piece that is not on this quote.")

  const next = lines.map((l) => ({
    variant_id: l.variant_id as string,
    quantity: Number(l.quantity),
    was: Number(l.quoted_unit_amount),
    unit_amount: price.get(l.variant_id) ?? Number(l.quoted_unit_amount),
    charged_once: !!l.charged_once,
  }))
  if (next.some((l) => !Number.isFinite(l.unit_amount) || l.unit_amount <= 0)) {
    refuse("A piece on this quote has no price. Make the new quote from the quote form instead.")
  }
  if (next.every((l) => Math.abs(l.unit_amount - l.was) < 0.005)) refuse("These are the prices the buyer already has.")
  const goods = (key: "was" | "unit_amount") => Math.round(next.reduce((n, l) => n + l[key] * l.quantity, 0) * 100) / 100
  const summary = { currency_code: quote.currency_code as string, goods_before: goods("was"), goods_after: goods("unit_amount"), lines: next }
  if (input.preview) return { ...summary, sent: false }

  const { data } = await graph(container).graph({
    entity: "store",
    fields: ["id", "default_location_id", "supported_currencies.*"],
    filters: { id: quote.store_id },
  })
  const store = data?.[0]
  if (!store) refuse("The shop of this quote no longer exists.")
  // The mint reads a typed price in the shop's own currency.
  const own = pickDefaultCurrency(store, "").toLowerCase()
  const rate = own && own !== String(quote.currency_code).toLowerCase() ? await fetchExchangeRate(own, quote.currency_code) : 1

  // An offer that ran out has its pieces taken off sale. This one sells them again.
  if (quote.brief_id) await reviveQuoteProducts(container, quote)
  const { result } = await mintQuoteWorkflow(container).run({
    input: {
      partner_id: quote.partner_id,
      store: { id: store.id, default_location_id: store.default_location_id },
      buyer_email: quote.email_sent_to,
      recipient_name: quote.recipient_name,
      recipient_company: quote.recipient_company,
      buyer_tax_id: quote.buyer_tax_id,
      buyer_tax_id_type: quote.buyer_tax_id_type,
      partner_note: quote.partner_note,
      lines: lines.map((l, i) => ({
        variant_id: l.variant_id,
        design_id: l.design_id ?? null,
        quantity: next[i].quantity,
        position: l.position,
        note: l.note ?? null,
        charged_once: next[i].charged_once,
        unit_weight_grams: l.quoted_weight_source === "manual" ? l.quoted_unit_weight_grams : null,
        override_unit_amount: next[i].unit_amount / rate,
      })),
      destination_country_code: quote.destination_country_code,
      destination_postal_code: quote.destination_postal_code,
      destination_city: quote.destination_city,
      currency_code: quote.currency_code,
      region_id: quote.region_id,
      duties_prepaid: quote.duties_prepaid ?? false,
      duty_total: quote.quoted_duty_rate == null && quote.quoted_duty_total != null ? Number(quote.quoted_duty_total) : null,
      duty_basis: quote.quoted_duty_basis,
      duty_rate_percent: quote.quoted_duty_rate,
      import_tax_rate_percent: quote.quoted_import_tax_rate,
      import_tax_total:
        quote.quoted_import_tax_rate == null && quote.quoted_import_tax_total != null ? Number(quote.quoted_import_tax_total) : null,
      ddp_fee_total: quote.quoted_ddp_fee_total == null ? null : Number(quote.quoted_ddp_fee_total),
      // The freight the buyer has already seen. Only the price moves.
      freight_override_amount: Number(quote.quoted_freight) > 0 ? Number(quote.quoted_freight) : null,
      delivery_included: quote.delivery_included ?? false,
      courier_cost_estimate: quote.courier_cost_estimate == null ? null : Number(quote.courier_cost_estimate),
      freight_basis: Number(quote.quoted_freight) > 0 ? quote.quoted_freight_basis ?? "Same as on the earlier quote" : null,
      ttl_days: input.ttl_days ?? undefined,
      deposit_pct: quote.deposit_pct,
      balance_trigger: quote.balance_trigger,
      extras: readQuoteExtras(quote.extras).offered.map(({ id: _id, ...x }) => x) as any,
      created_by: input.actor,
      enquiry_id: quote.enquiry_id,
      buyer_partner_id: quote.buyer_partner_id,
      brief_id: quote.brief_id,
      agreed: quote.brief_id ? { gst_rate: quote.agreed_gst_rate ?? null, goods_total: null } : null,
    },
  })
  const made = (result as any).quote
  if (quote.brief_id) await retireOldQuoteProducts(container, quote.brief_id)
  if (quote.enquiry_id) {
    await markEnquirySupplierQuotedWorkflow(container).run({
      input: { enquiry_id: quote.enquiry_id, partner_id: quote.partner_id, quote_id: made.id },
    })
  }
  const name = await shopName(container, quote.partner_id)
  await askModule(container)
    .recordEvent({
      quote_id: made.id,
      type: "minted",
      actor_type: "admin",
      actor_id: input.actor,
      // The same words as any quote JYT makes: the shop reads this timeline.
      message: `Minted by an admin on behalf of ${name}.`,
      data: { line_count: lines.length, partner_id: quote.partner_id },
    })
    .catch(() => {})
  // The quote email is the answer; a second one would only repeat it.
  await closeAsk(container, ask, quote, { status: "revised", reply_note: input.note, revised_quote_id: made.id, actor: input.actor }, false)
  const email = await deliverQuoteEmail(container, {
    quote: made,
    token: (result as any).token,
    partnerName: name,
    lineCount: lines.length,
    totalQuantity: totalQuotedQuantity(next.filter((l) => !l.charged_once)),
    actorType: "admin",
    actorId: input.actor,
  })
  return { ...summary, sent: true, quote_id: made.id as string, token: (result as any).token as string, buyer_url: email.buyer_url, email }
}

/** One staff action at a time per ask: two clicks must not make two quotes or two messages. */
const oneAtATime =
  <I, O>(run: (container: MedusaContainer, id: string, input: I) => Promise<O>) =>
  (container: MedusaContainer, id: string, input: I): Promise<O> =>
    (container.resolve(Modules.LOCKING) as any).execute(`price-ask-staff:${id}`, () => run(container, id, input), { timeout: 20 })

export const answerAsk = oneAtATime(answerAskOnce)
export const askShop = oneAtATime(askShopOnce)
export const reviseQuote = oneAtATime(reviseQuoteOnce)
