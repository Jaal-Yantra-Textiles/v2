import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { briefFingerprint, linesFromBrief } from "../../modules/partner-quote/lib/brief-quote-lines"
import { buildBriefView } from "../../modules/partner-quote/lib/brief-view"
import { resolveQuoteRegion } from "../../modules/partner-quote/lib/resolve-region"
import { withBriefLock, withDraftLock } from "./locks"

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

/** The brief's lines, with what staff typed before on the same piece: same name, size and kind, and the first of two equal ones first. */
const withTyped = (lines: ReturnType<typeof linesFromBrief>["lines"], old: any[] = []) => {
  const key = (l: any) => JSON.stringify([l.title, l.size ?? null, !!l.charged_once])
  const left = [...old].sort((a, b) => a.position - b.position)
  return lines.map((l, position) => {
    const at = left.findIndex((o) => key(o) === key(l))
    const before = at < 0 ? {} : left.splice(at, 1)[0]
    // A weight from the brief was typed by staff too.
    const weight = l.quoted_unit_weight_grams == null ? {} : { quoted_weight_source: "manual" }
    return { ...l, ...weight, position, ...Object.fromEntries(TYPED.flatMap((k) => (before[k] == null ? [] : [[k, before[k]]]))) }
  })
}

/** A draft that is still a draft. A sent one that could not be deleted is not. */
export const readDraft = async (container: MedusaContainer, id: string): Promise<any> => {
  const draft = id ? await service(container).retrievePartnerQuote(id).catch(() => null) : null
  if (!draft) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Draft not found")
  if (draft.status !== "draft") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Quote ${id} is ${draft.status}, not a draft. A sent quote's prices are fixed; use /admin/quotes/:id/adjust.`
    )
  }
  if (await wasSent(container, id)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This draft was already sent as a quote.")
  return draft
}
const wasSent = async (container: MedusaContainer, id: string): Promise<boolean> =>
  (await service(container).listPartnerQuotes({ made_from_draft_id: id }, { take: 1, select: ["id"] })).length > 0

export const dropDraft = (container: MedusaContainer, id: string): Promise<void> => service(container).deleteQuoteWithLines(id)

/** Throws when the draft must not be made. Runs on the same reading of the brief that fills it. */
type OnlyIf = (read: { view: any; quote: ReturnType<typeof linesFromBrief> }) => Promise<void>

type MadeDraft = { draft_id: string; created: boolean; to_check: string[] }

export const makeBriefQuoteDraft = async (
  container: MedusaContainer,
  input: { brief_id: string; actor: string | null; refill?: boolean; only_if?: OnlyIf }
): Promise<MadeDraft> => {
  const open = await openDraft(container, input.brief_id)
  if (open) {
    const kept = await withDraftLock(container, open.id, () =>
      withBriefLock(container, input.brief_id, async (): Promise<MadeDraft | null> => {
        const draft = await openDraft(container, input.brief_id)
        // Sent or thrown away while we waited.
        if (draft?.id !== open.id) return null
        if (await wasSent(container, draft.id)) {
          await dropDraft(container, draft.id)
          return null
        }
        const { quote, fingerprint } = await readyBrief(container, input.brief_id)
        if (input.refill) {
          await service(container).saveQuoteWithLines({ id: draft.id, brief_fingerprint: fingerprint }, withTyped(quote.lines, draft.lines))
        }
        return { draft_id: draft.id, created: false, to_check: quote.to_check }
      })
    )
    if (kept) return kept
    if (input.refill) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This draft was just sent or discarded. Reload the page.")
  }
  return withBriefLock(container, input.brief_id, () => createDraft(container, input))
}

const readyBrief = async (container: MedusaContainer, briefId: string) => {
  const brief = await readBrief(container, briefId)
  if (!READY.includes(brief.view.status)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      brief.view.status === "closed" ? "This brief is closed." : "The buyer has not sent this brief yet."
    )
  }
  return brief
}

const createDraft = async (container: MedusaContainer, input: { brief_id: string; actor: string | null; only_if?: OnlyIf }): Promise<MadeDraft> => {
  const { view, quote, fingerprint } = await readyBrief(container, input.brief_id)
  // Somebody pressed the button at the same moment: theirs is the draft.
  const theirs = await openDraft(container, view.id)
  if (theirs) return { draft_id: theirs.id, created: false, to_check: quote.to_check }

  await input.only_if?.({ view, quote })

  const currency = String(view.fx.base_currency)
  const country = String(view.destination_country_code).toLowerCase()
  const region = await resolveQuoteRegion(container, { region_id: null, currency_code: currency, destination_country_code: country }, { strict: false }).catch(() => null)
  const [row] = await service(container).listPartnerQuoteBriefs({ id: view.id })
  const draft_id: string = await service(container).saveQuoteWithLines(
    {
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
      destination_postal_code: row.destination_postal_code,
      destination_city: row.destination_city,
      recipient_name: view.recipient_name,
      recipient_company: view.recipient_company,
      delivery_included: view.delivery_included,
      agreed_gst_rate: view.gst_rate ?? null,
      deposit_pct: row.deposit_pct,
      balance_trigger: row.balance_trigger,
      created_by: input.actor,
    },
    withTyped(quote.lines)
  )
  return { draft_id, created: true, to_check: quote.to_check }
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
