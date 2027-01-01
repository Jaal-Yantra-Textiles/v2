import type { MedusaContainer } from "@medusajs/framework/types"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { depositToTakeOff } from "../buying-requests/deposit"

/**
 * The open shop request (#2984) that a new quote answers because it replaces
 * these quotes, or null. The mint links it, and a draft shows its deposit.
 */
export const requestOfReplaced = async (service: any, replaced: any[], partnerId: string): Promise<string | null> => {
  const ids = replaced.filter((q) => q.enquiry_id && q.partner_id === partnerId).map((q) => q.enquiry_id)
  if (!ids.length) return null
  const [request] = await service.listPartnerQuoteEnquiries({ id: ids, buyer_partner_id: null, status: "open" }, { take: 1, order: { created_at: "DESC" } })
  return request?.id ?? null
}

const round2 = (n: number) => Math.round(n * 100) / 100
const email = (v: unknown) => String(v ?? "").trim().toLowerCase()

/** What the buyer of a brief's draft already paid with a request, and will not pay again on this quote. Reads only. */
export const depositOfDraft = async (container: MedusaContainer, draft: any, lines: any[]): Promise<number> => {
  const service: any = container.resolve(PARTNER_QUOTE_MODULE)
  const active: any[] = await service.listPartnerQuotes({ partner_id: draft.partner_id, status: "active" }, { take: null })
  const replaced = active.filter((q) => q.brief_id === draft.brief_id || (email(q.email_sent_to) && email(q.email_sent_to) === email(draft.email_sent_to)))
  const enquiry_id = draft.enquiry_id ?? (await requestOfReplaced(service, replaced, draft.partner_id))
  const goods = round2(lines.reduce((n, l) => n + Number(l.agreed_unit_amount ?? 0) * Number(l.quantity), 0))
  const total = round2(goods + round2((goods * Number(draft.agreed_gst_rate ?? 0)) / 100))
  return depositToTakeOff(container, { quote: { enquiry_id, currency_code: draft.currency_code }, total })
}
