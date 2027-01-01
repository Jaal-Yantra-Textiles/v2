/**
 * #2608: may the quote of a brief be sent with nobody looking at it? Pure.
 *
 * 🔑 Every rule fails closed: what is unknown is a reason to wait for staff.
 * The reasons are plain sentences, shown to staff as they are and never to the
 * buyer.
 */
import { createHash } from "crypto"

import { parseColourPreset } from "../../../lib/brief-answer-text"
import { gstProblems, madeToOrderProblems, type MadeToOrderLine } from "../../../lib/quotes/line-problems"
import { missingRequired, questionApplies } from "./brief-answers"
import type { BriefQuote } from "./brief-quote-lines"
import { askedQuestions, colourProblems, type BriefPartLike } from "./brief-parts"

/** The columns of the brief this reads, all of them set by staff. */
export type AutoQuoteSettings = {
  auto_quote_with_notes: boolean
  auto_quote_max_total: unknown
  buyer_email: string | null
  destination_postal_code: string | null
  /** What the buyer's page showed when the brief was sent: the prices, then the currency. */
  seen_price_version: string | null
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1)

/**
 * Changes when a price or a number of pieces that staff set changes. Built only
 * from what the buyer's page shows; the buyer's own picks are not in it.
 * `parts` are the stored rows.
 */
export const priceVersion = (view: {
  currency_code: string
  gst_rate?: number | null
  delivery_included?: boolean
  options: Array<{ id: string; parts: any[]; steps: any[] }>
}): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        view.currency_code,
        view.gst_rate ?? null,
        !!view.delivery_included,
        [...view.options].sort(byId).map((o) => [
          o.id,
          [...o.parts].sort(byId).map((p) => [p.id, p.title, p.size ?? null, Number(p.quantity), p.min_quantity ?? null]),
          [...o.steps].sort(byId).map((s) => [
            s.id,
            s.part_id ?? null,
            s.label,
            !!s.per_order,
            !!s.optional,
            [...s.choices].sort(byId).map((c: any) => [
              c.id,
              c.estimate && [c.estimate.low, c.estimate.high, c.estimate.setup_fee, c.estimate.currency_code],
            ]),
          ]),
        ]),
      ])
    )
    .digest("hex")

/** A colour from the picker is a pick; a name typed beside it is the buyer's own words. */
const namedByBuyer = (q: any, c: any): boolean =>
  typeof c !== "object" ||
  c === null ||
  (!!c.name && !(q.options ?? []).some((o: string) => parseColourPreset(o).name?.toLowerCase() === String(c.name).toLowerCase()))

/** Did the buyer write something of their own here? It may ask for what the price does not hold. */
export const hasOwnWords = (q: any): boolean => {
  const a = q.answer
  if (a === null || a === undefined || a === "" || (Array.isArray(a) && !a.length)) return false
  if (["text", "long_text", "link"].includes(q.kind)) return true
  const entries = Array.isArray(a) ? a : [a]
  if (["choice", "multi_choice"].includes(q.kind)) return entries.some((e) => typeof e !== "string")
  if (q.kind === "colours") return entries.some((e) => namedByBuyer(q, e))
  return false
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Why this brief waits for staff. Empty = the quote may go. `view` is the staff view. */
export const autoQuoteProblems = (view: any, quote: BriefQuote, settings: AutoQuoteSettings): string[] => {
  const why: string[] = [...quote.to_check]
  const say = (s: string) => why.push(s)
  const base = String(view.fx?.base_currency ?? view.currency_code).toLowerCase()

  if (!settings.buyer_email) say("The brief has no email address for the buyer.")
  if (!settings.destination_postal_code?.trim()) say("The brief has no delivery postcode.")
  if (!(Number(view.gst_rate) > 0)) say("The brief has no GST rate.")
  if (!view.delivery_included) say("Delivery is not in the prices, so the buyer has not seen what it costs.")

  const [seen, seenIn] = (settings.seen_price_version ?? "").split(":")
  if (!seen || !seenIn) say("The buyer's page did not say which prices it showed.")
  else {
    if (seen !== String(view.price_version).split(":")[0]) say("A price changed after the buyer opened the page.")
    if (seenIn !== base) say(`The buyer saw prices in ${seenIn.toUpperCase()}, and the quote is in ${base.toUpperCase()}.`)
  }

  const shown = (view.options ?? []).filter((o: any) => !o.hidden)
  const picked = shown.filter((o: any) => o.buyer_selected)
  if (picked.length > 1) say("The buyer picked more than one style.")

  const parts: BriefPartLike[] = shown.flatMap((o: any) => (o.parts ?? []).map((p: any) => ({ ...p, option_id: o.id })))
  const pickedIds = picked.map((o: any) => o.id)
  const asked = (askedQuestions(view.questions ?? [], parts, shown.map((o: any) => o.id)) as any[]).filter((q) => questionApplies(q, pickedIds))
  for (const label of missingRequired(asked, pickedIds)) say(`Not answered: ${label}`)
  why.push(...colourProblems(asked, parts))
  for (const q of asked) {
    if (q.must_add_up && !(Array.isArray(q.answer) && q.answer.length)) say(`Not answered: ${q.label}`)
    if (!settings.auto_quote_with_notes && hasOwnWords(q)) say(`The buyer wrote their own words: ${q.label}`)
  }

  for (const style of picked) {
    const live = new Map(parts.filter((p) => p.option_id === style.id && !p.hidden).map((p) => [p.id, p]))
    const all = [...live.values()].reduce((n, p) => n + p.quantity, 0)
    if (!live.size) say(`${style.title}: it has no parts, so the weight and HSN are not known.`)
    for (const s of style.steps ?? []) {
      if (s.hidden || (s.part_id && !live.has(s.part_id)) || (s.optional && !s.included)) continue
      const pieces = s.part_id ? live.get(s.part_id)!.quantity : all
      for (const c of s.choices ?? []) {
        if (s.selected_choice_id && c.id !== s.selected_choice_id) continue
        const at = `${s.label}, ${c.partner.name}:`
        if (!c.estimate || !c.rate) {
          say(`${at} no price.`)
          continue
        }
        // A maker can change a rate that is not marked, and must not set what our buyer pays.
        if (c.rate.kind !== "sell") say(`${at} the rate is not marked as what we sell at.`)
        if (String(c.estimate.currency_code).toLowerCase() !== base) say(`${at} the price is in ${String(c.estimate.currency_code).toUpperCase()}.`)
        if (c.rate.tax_basis !== "gst_exclusive") say(`${at} the rate is not marked as a price before GST.`)
        if (!s.per_order && ((c.rate.min_qty != null && pieces < c.rate.min_qty) || (c.rate.max_qty != null && pieces > c.rate.max_qty))) {
          say(`${at} the rate is not for ${pieces} pieces.`)
        }
      }
    }
  }

  why.push(...madeToOrderProblems(quote.lines as MadeToOrderLine[]))
  why.push(...gstProblems(quote.lines as MadeToOrderLine[], view.gst_rate ?? null))

  const limit = Number(settings.auto_quote_max_total)
  if (settings.auto_quote_max_total == null || !(limit > 0)) say("The brief has no highest total for sending by itself.")
  else if (quote.lines.every((l) => l.agreed_unit_amount !== null)) {
    const total = round2(quote.lines.reduce((n, l) => n + l.agreed_unit_amount! * l.quantity, 0) * (1 + Number(view.gst_rate ?? 0) / 100))
    if (total > limit) say(`The total is ${total} ${base.toUpperCase()}, above the highest total of ${limit}.`)
  }
  return [...new Set(why)]
}
