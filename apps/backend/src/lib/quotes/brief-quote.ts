import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { briefFingerprint, linesFromBrief } from "../../modules/partner-quote/lib/brief-quote-lines"
import { buildBriefView } from "../../modules/partner-quote/lib/brief-view"
import { resolveQuoteRegion } from "../../modules/partner-quote/lib/resolve-region"

/**
 * #2608: "Make a quote" on a brief the buyer sent. Fills a DRAFT quote for
 * staff to check. Nothing reaches the buyer until staff mint it.
 */
const service = (c: MedusaContainer): any => c.resolve(PARTNER_QUOTE_MODULE)

const READY = ["submitted", "sampling", "quoted"]

const readBrief = async (container: MedusaContainer, briefId: string) => {
  const view = await buildBriefView(container, briefId, { audience: "admin" })
  if (!view) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brief not found")
  const quote = linesFromBrief(view)
  return { view: view as any, quote, fingerprint: briefFingerprint(quote) }
}

const openDraft = async (container: MedusaContainer, briefId: string) =>
  (await service(container).listPartnerQuotes({ brief_id: briefId, status: "draft" }, { take: 1, relations: ["lines"] }))[0] ?? null

/** What staff type on a line and a brief does not know. Kept when the draft is filled again. */
const TYPED = ["hs_code", "handmade_shawl", "quoted_unit_weight_grams", "quoted_weight_source"] as const

const writeLines = async (container: MedusaContainer, draftId: string, lines: ReturnType<typeof linesFromBrief>["lines"], old: any[] = []) => {
  const before = new Map(old.map((l) => [l.title, l]))
  if (old.length) await service(container).deletePartnerQuoteLines(old.map((l) => l.id))
  if (!lines.length) return
  await service(container).createPartnerQuoteLines(
    lines.map((l, position) => ({
      ...l,
      quote_id: draftId,
      position,
      ...Object.fromEntries(TYPED.flatMap((k) => (before.get(l.title)?.[k] == null ? [] : [[k, before.get(l.title)[k]]]))),
    }))
  )
}

export const makeBriefQuoteDraft = async (
  container: MedusaContainer,
  input: { brief_id: string; actor: string | null; refill?: boolean }
): Promise<{ draft_id: string; created: boolean; to_check: string[] }> => {
  const { view, quote, fingerprint } = await readBrief(container, input.brief_id)
  if (!READY.includes(view.status)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      view.status === "closed" ? "This brief is closed." : "The buyer has not sent this brief yet."
    )
  }
  const existing = await openDraft(container, view.id)
  if (existing) {
    if (input.refill) {
      await writeLines(container, existing.id, quote.lines, existing.lines)
      await service(container).updatePartnerQuotes({ id: existing.id, brief_fingerprint: fingerprint })
    }
    return { draft_id: existing.id, created: false, to_check: quote.to_check }
  }

  const currency = String(view.fx.base_currency)
  const country = String(view.destination_country_code).toLowerCase()
  const region = await resolveQuoteRegion(container, { region_id: null, currency_code: currency, destination_country_code: country }, { strict: false }).catch(() => null)
  const [row] = await service(container).listPartnerQuoteBriefs({ id: view.id })
  let draft: any
  try {
    draft = await service(container).createPartnerQuotes({
      partner_id: view.partner_id,
      store_id: view.store_id,
      status: "draft",
      token_hash: null,
      brief_id: view.id,
      brief_fingerprint: fingerprint,
      destination_country_code: country,
      currency_code: currency,
      region_id: region?.region_id ?? null,
      email_sent_to: view.buyer_email,
      recipient_name: view.recipient_name,
      recipient_company: view.recipient_company,
      delivery_included: view.delivery_included,
      agreed_gst_rate: view.gst_rate ?? null,
      deposit_pct: row.deposit_pct,
      balance_trigger: row.balance_trigger,
      created_by: input.actor,
    })
  } catch (e) {
    // Somebody pressed the button at the same moment: theirs is the draft.
    const theirs = await openDraft(container, view.id)
    if (!theirs) throw e
    return { draft_id: theirs.id, created: false, to_check: quote.to_check }
  }
  await writeLines(container, draft.id, quote.lines)
  return { draft_id: draft.id, created: true, to_check: quote.to_check }
}

/** The brief behind a draft, as its page and its mint need it. */
export const briefOfDraft = async (container: MedusaContainer, draft: { brief_id: string; brief_fingerprint: string | null }) => {
  const { view, quote, fingerprint } = await readBrief(container, draft.brief_id)
  return {
    id: view.id as string,
    title: view.title as string,
    status: view.status as string,
    /** The buyer changed the pieces, colours or answers after the draft was filled. */
    changed: fingerprint !== draft.brief_fingerprint,
    to_check: quote.to_check,
    /** The buyer's answers about the whole order. For staff: it can hold a budget, so it is never copied onto the quote. */
    message: quote.message,
  }
}
