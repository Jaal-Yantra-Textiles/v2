import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { assertQuoteVisibleToCaller } from "../../modules/partner-quote/lib/quote-tenant-guard"
import { generateQuoteToken, hashQuoteToken, quoteUnusableReason } from "../../modules/partner-quote/lib/token"
import type { AskBasis } from "./figures"
import { tellStaffOfAsk } from "./notice"
import { PRICE_CONTACT, shopIsAllowed, shopPrivacy, WRITE_TO_JYT } from "./private-shop"

/**
 * The buyer's side of "Ask for a different price" (#2984).
 *
 * 🔴 The shop holds the quote link too: it is in the answer when they make the
 * quote. So nothing here may tell someone who only has that link that the
 * buyer asked: not an answer, not a refusal, not a limit that is reached
 * sooner. Reading an ask back takes the token its own browser was given.
 */

const service = (c: MedusaContainer): any => c.resolve(PARTNER_QUOTE_MODULE)

export type AskInput = { amount: number; basis: AskBasis; note?: string | null }

/** The live quote behind a link, for the shop it belongs to. */
async function quoteOfLink(req: any, token: string): Promise<any> {
  const quote = token ? await service(req.scope).findByTokenHash(hashQuoteToken(token)) : null
  if (!quote) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Quote not found")
  await assertQuoteVisibleToCaller(req, quote)
  return quote
}

const canAsk = (quote: any, now = new Date()) => !quote.accepted_at && !quoteUnusableReason(quote, now)

/** What the browser that asked may see. */
export const askForBuyer = (ask: any) => ({
  amount: Number(ask.amount),
  basis: ask.basis as AskBasis,
  currency_code: ask.currency_code as string,
  note: ask.note ?? null,
  status: ask.status as "open" | "replaced" | "revised" | "declined",
  reply_note: ask.reply_note ?? null,
  created_at: ask.created_at,
})

const askByToken = async (container: MedusaContainer, askToken: unknown, quoteId: string): Promise<any | null> => {
  if (typeof askToken !== "string" || !askToken) return null
  const [ask] = await service(container).listPartnerQuotePriceAsks({ token_hash: hashQuoteToken(askToken) }, { take: 1 })
  return ask && ask.quote_id === quoteId ? ask : null
}

type Offer = "ask" | "write" | "none"

/** What this quote offers its buyer: the box, JYT's address, or nothing at all. */
async function offerOn(container: MedusaContainer, quote: any): Promise<{ offer: Offer; hiddenBefore: Date | null; readable: boolean }> {
  const none = { offer: "none" as const, hiddenBefore: null, readable: false }
  // A shop JYT has not opened for this shows nothing new on its quotes.
  if (!(await shopIsAllowed(container, quote.store_id, quote.partner_id))) return none
  const shop = await shopPrivacy(container, quote.partner_id)
  return { offer: !canAsk(quote) ? "none" : shop.open ? "ask" : "write", hiddenBefore: shop.hiddenBefore, readable: shop.open }
}

const isReadable = (ask: any, shop: { readable: boolean; hiddenBefore: Date | null }) =>
  shop.readable && (!shop.hiddenBefore || new Date(ask.created_at) > shop.hiddenBefore)

export async function readAsk(req: any, token: string, askToken: unknown) {
  const quote = await quoteOfLink(req, token)
  const shop = await offerOn(req.scope, quote)
  const ask = await askByToken(req.scope, askToken, quote.id)
  return {
    can_ask: shop.offer === "ask",
    currency_code: quote.currency_code as string,
    ask: ask && isReadable(ask, shop) ? askForBuyer(ask) : null,
    // Said for the shop as a whole, never because of an ask.
    ...(shop.offer === "write" ? { write_to: PRICE_CONTACT } : {}),
  }
}

/** Rows kept per quote and day. Past this the newest is overwritten, and the answer does not change. */
const KEEP_PER_DAY = 10

export async function saveAsk(req: any, token: string, input: AskInput, earlierToken?: unknown) {
  const quote = await quoteOfLink(req, token)
  const { offer } = await offerOn(req.scope, quote)
  if (offer === "write") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, WRITE_TO_JYT)
  if (offer !== "ask") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This quote is no longer open, so its price cannot be changed.")
  }
  const { raw, hash } = generateQuoteToken()
  const values = {
    amount: input.amount,
    basis: input.basis,
    note: input.note ?? null,
    currency_code: quote.currency_code,
    token_hash: hash,
  }
  const earlier = await askByToken(req.scope, earlierToken, quote.id)
  const { ask, tell } = await (req.scope.resolve(Modules.LOCKING) as any).execute(
    `price-ask:${quote.id}`,
    () => keepAsk(service(req.scope), quote, values, earlier?.id ?? null),
    { timeout: 10 }
  )
  if (tell) {
    await tellStaffOfAsk(req.scope, ask, {
      where: "quote",
      who: quote.recipient_company || quote.recipient_name || "A buyer",
      path: `/quotes/${quote.id}`,
    })
  }
  return { can_ask: true, currency_code: quote.currency_code as string, ask: askForBuyer(ask), ask_token: raw }
}

/**
 * An ask takes the place of the one its token belongs to, and of no other:
 * whoever holds the link could otherwise wipe out what the buyer wrote. Asks
 * without that token stand beside the open ones, marked for staff. The answer
 * to the browser is the same either way.
 *
 * `tell` is false once a day's rows are used up, so nobody can flood staff from a link.
 */
async function keepAsk(
  asks: any,
  quote: any,
  values: Record<string, unknown>,
  earlierId: string | null
): Promise<{ ask: any; tell: boolean }> {
  const all: any[] = await asks.listPartnerQuotePriceAsks(
    // What they had in mind when they sent the request counts as an earlier one.
    { $or: [{ quote_id: quote.id }, ...(quote.enquiry_id ? [{ enquiry_id: quote.enquiry_id, quote_id: null }] : [])] },
    { order: { created_at: "DESC" } }
  )
  const own = all.find((a) => a.id === earlierId)
  const today = all.filter((a) => a.quote_id && Date.now() - +new Date(a.created_at) < 24 * 60 * 60 * 1000)
  if (today.length >= KEEP_PER_DAY) {
    // Written over: the sender's own open one, else one that was not proven either.
    const spare = own ? (own.status === "open" ? own : null) : today.find((a) => a.is_unproven && a.status === "open")
    if (spare) return { ask: await asks.updatePartnerQuotePriceAsks({ id: spare.id, ...values }), tell: false }
  }
  if (own?.status === "open") await asks.updatePartnerQuotePriceAsks({ id: own.id, status: "replaced" })
  const ask = await asks.createPartnerQuotePriceAsks({
    ...values,
    quote_id: quote.id,
    enquiry_id: quote.enquiry_id ?? null,
    store_id: quote.store_id,
    is_unproven: own ? own.is_unproven === true : all.length > 0,
  })
  return { ask, tell: true }
}

/** "Price you have in mind", sent with a buying request. The request's own token reads it back. */
export async function saveAskOfRequest(
  container: MedusaContainer,
  request: { enquiry_id: string; store_id: string; currency_code: string },
  input: AskInput
): Promise<void> {
  await service(container).createPartnerQuotePriceAsks({
    enquiry_id: request.enquiry_id,
    store_id: request.store_id,
    currency_code: request.currency_code,
    amount: input.amount,
    basis: input.basis,
    note: input.note ?? null,
  })
}

/** For the buyer's own request page only: it is behind a token the shop never has. */
export async function askOfRequest(container: MedusaContainer, enquiryId: string, partnerId: string) {
  const shop = await shopPrivacy(container, partnerId)
  const [ask] = await service(container).listPartnerQuotePriceAsks(
    { enquiry_id: enquiryId, quote_id: null },
    { take: 1, order: { created_at: "DESC" } }
  )
  return ask && isReadable(ask, { readable: shop.open, hiddenBefore: shop.hiddenBefore }) ? askForBuyer(ask) : null
}

/** The request was paid for and sent: staff hear the price they had in mind, if any. Safe to repeat. */
export async function tellStaffOfRequestAsk(container: MedusaContainer, enquiry: any): Promise<void> {
  const [ask] = await service(container).listPartnerQuotePriceAsks({ enquiry_id: enquiry.id, quote_id: null, status: "open" }, { take: 1 })
  if (!ask) return
  await tellStaffOfAsk(container, ask, {
    where: "request",
    who: enquiry.for_customer_company || enquiry.for_customer_name || "A buyer",
    path: `/quote-enquiries/${enquiry.id}`,
  })
}
