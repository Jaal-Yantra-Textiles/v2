import { PARTNER_QUOTE_MODULE } from ".."
import { depositClock, type ClockQuote } from "./buying-request"

/**
 * The quotes behind a request's deposit, read for its clock (#2984). Every
 * supplier's quotes count, whoever is looking: the buyer's money waits for
 * whichever quote runs out last.
 */
export async function clockQuotesOf(
  scope: any,
  enquiryIds: string[]
): Promise<Map<string, (ClockQuote & { id: string; accepted_at: Date | string | null })[]>> {
  const out = new Map<string, any[]>()
  if (!enquiryIds.length) return out
  const service: any = scope.resolve(PARTNER_QUOTE_MODULE)
  const quotes: any[] = await service.listPartnerQuotes(
    { enquiry_id: enquiryIds },
    { select: ["id", "enquiry_id", "status", "expires_at", "quoted_at", "created_at", "updated_at", "accepted_at"] }
  )
  const over = quotes.filter((q) => q.status === "revoked" || q.status === "superseded")
  // `updated_at` is no use for this: opening a dead link moves it.
  const events: any[] = over.length
    ? await service.listPartnerQuoteEvents({ quote_id: over.map((q) => q.id), type: ["revoked", "superseded"] })
    : []
  const endedAt = new Map<string, Date>()
  for (const e of events) {
    const at = new Date(e.created_at)
    const known = endedAt.get(e.quote_id)
    if (!known || known < at) endedAt.set(e.quote_id, at)
  }
  for (const q of quotes) {
    const list = out.get(q.enquiry_id) ?? []
    list.push({
      id: q.id,
      status: q.status,
      expires_at: q.expires_at,
      quoted_at: q.quoted_at,
      created_at: q.created_at,
      accepted_at: q.accepted_at,
      ended_at: endedAt.get(q.id) ?? q.updated_at,
    })
    out.set(q.enquiry_id, list)
  }
  return out
}

/**
 * Put the real date on each held deposit: `refund_due_at` in the table is only
 * the "nobody quoted" date, and a quote moves it.
 */
export async function withDepositDates<T extends { id: string; deposits?: any[] | null }>(scope: any, enquiries: T[]): Promise<T[]> {
  const waiting = enquiries.filter((e) => e.deposits?.[0]?.status === "held")
  const quotes = await clockQuotesOf(scope, waiting.map((e) => e.id))
  const ids = new Set(waiting.map((e) => e.id))
  return enquiries.map((e) => {
    if (!ids.has(e.id)) return e
    const deposit = e.deposits![0]
    const clock = depositClock(deposit, quotes.get(e.id) ?? [])
    return { ...e, deposits: [{ ...deposit, refund_due_at: clock.due_at, quoted: clock.quoted }] }
  })
}
