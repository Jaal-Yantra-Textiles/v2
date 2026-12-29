import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { assertQuoteVisibleToCaller } from "../../modules/partner-quote/lib/quote-tenant-guard"
import { generateQuoteToken, hashQuoteToken, quoteUnusableReason } from "../../modules/partner-quote/lib/token"
import type { AskBasis } from "./figures"
import { tellStaffOfAsk } from "./notice"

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

export async function readAsk(req: any, token: string, askToken: unknown) {
  const quote = await quoteOfLink(req, token)
  const ask = await askByToken(req.scope, askToken, quote.id)
  return { can_ask: canAsk(quote), currency_code: quote.currency_code as string, ask: ask ? askForBuyer(ask) : null }
}

/** Rows kept per quote and day. Past this the newest is overwritten, and the answer does not change. */
const KEEP_PER_DAY = 10

export async function saveAsk(req: any, token: string, input: AskInput) {
  const quote = await quoteOfLink(req, token)
  if (!canAsk(quote)) {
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
  const { ask, tell } = await (req.scope.resolve(Modules.LOCKING) as any).execute(
    `price-ask:${quote.id}`,
    () => keepAsk(service(req.scope), quote, values),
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

/** `tell` is false once a day's rows are used up, so nobody can flood staff from a link. */
async function keepAsk(asks: any, quote: any, values: Record<string, unknown>): Promise<{ ask: any; tell: boolean }> {
  const recent: any[] = await asks.listPartnerQuotePriceAsks(
    { quote_id: quote.id, created_at: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
    { order: { created_at: "DESC" } }
  )
  if (recent.length >= KEEP_PER_DAY && recent[0].status === "open") {
    return { ask: await asks.updatePartnerQuotePriceAsks({ id: recent[0].id, ...values }), tell: false }
  }
  await replaceOpen(asks, { quote_id: quote.id })
  // What they had in mind when they sent the request is now out of date.
  if (quote.enquiry_id) await replaceOpen(asks, { enquiry_id: quote.enquiry_id, quote_id: null })
  const ask = await asks.createPartnerQuotePriceAsks({ ...values, quote_id: quote.id, enquiry_id: quote.enquiry_id ?? null, store_id: quote.store_id })
  return { ask, tell: true }
}

/** The latest one is the open one; the earlier ones stay as history. */
async function replaceOpen(asks: any, filters: Record<string, unknown>) {
  const open: any[] = await asks.listPartnerQuotePriceAsks({ ...filters, status: "open" }, { select: ["id"] })
  if (open.length) await asks.updatePartnerQuotePriceAsks(open.map((a) => ({ id: a.id, status: "replaced" })))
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
export async function askOfRequest(container: MedusaContainer, enquiryId: string) {
  const [ask] = await service(container).listPartnerQuotePriceAsks(
    { enquiry_id: enquiryId, quote_id: null },
    { take: 1, order: { created_at: "DESC" } }
  )
  return ask ? askForBuyer(ask) : null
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
