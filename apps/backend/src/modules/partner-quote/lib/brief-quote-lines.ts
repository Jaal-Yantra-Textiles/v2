/**
 * #2608: a brief the buyer sent, as the lines of a quote. Pure.
 *
 * One line per part, one per cost that is charged once. The sum of the lines
 * is the sum the buyer saw on the brief page.
 *
 * 🔑 Where the brief has no single price (a step without a rate, or two makers
 * at different prices and none picked) the line has NO price and says why.
 * Staff fill it in; the mint refuses a line without one.
 */
import { createHash } from "crypto"

import { briefAnswerText } from "../../../lib/brief-answer-text"
import { askedQuestions, buildBriefOrder, readPart, type BriefPartLike, type OrderLine } from "./brief-parts"

export type BriefQuoteLine = {
  title: string
  size: string | null
  quantity: number
  /** Before GST, for one piece. Null = staff must fill it in. */
  agreed_unit_amount: number | null
  /** Charged once for the order (a setup, a dye lot): not a piece, so nobody makes or weighs it. */
  charged_once: boolean
  note: string | null
  /** Typed by staff on the part. */
  hs_code: string | null
  handmade_shawl: boolean
  quoted_unit_weight_grams: number | null
}

export type BriefQuote = {
  lines: BriefQuoteLine[]
  /** What staff must look at before sending, in words. */
  to_check: string[]
  /** What the buyer said about the whole order. */
  message: string | null
}

type StaffPart = BriefPartLike & { unit_weight_grams?: number | null; hs_code?: string | null; handmade_shawl?: boolean }

const round2 = (n: number) => Math.round(n * 100) / 100

const answered = (qs: any[]): string[] =>
  qs.flatMap((q) => {
    const text = q.kind === "file" ? fileNames(q.answer) : briefAnswerText(q)
    return text ? [`${String(q.label).replace(/[?:\s]+$/, "")}: ${text}`] : []
  })
const fileNames = (answer: unknown) => (Array.isArray(answer) ? answer.map((f: any) => f?.name).filter(Boolean).join(", ") : "")

/** `view` is the staff view of the brief (`buildBriefView`, audience "admin"). */
export const linesFromBrief = (view: any): BriefQuote => {
  const shown = (view.options ?? []).filter((o: any) => !o.hidden)
  const picked = shown.filter((o: any) => o.buyer_selected)
  const styles = picked.length ? picked : shown.length === 1 ? shown : []
  const to_check: string[] = []
  if (!styles.length) to_check.push("The buyer picked no style, so there are no lines yet.")

  const parts: StaffPart[] = shown.flatMap((o: any) => (o.parts ?? []).map((p: any) => ({ ...p, option_id: o.id })))
  const asked = askedQuestions(view.questions ?? [], parts, styles.map((o: any) => o.id)) as any[]
  const howMany = Number((view.questions ?? []).find((q: any) => q.key === "quantity")?.answer)

  const lines: BriefQuoteLine[] = []
  for (const style of styles) {
    const own = parts.filter((p) => p.option_id === style.id && !p.hidden)
    const pieces: StaffPart[] = own.length
      ? own
      : [readPart({ id: style.id, option_id: style.id, title: style.title, quantity: Number.isInteger(howMany) && howMany > 0 ? howMany : 0 })]
    if (!own.length && !pieces[0].quantity) to_check.push(`${style.title}: the buyer gave no number of pieces.`)

    const live = new Set(own.map((p) => p.id))
    const steps = (style.steps ?? []).filter((s: any) => !s.hidden && (!s.part_id || live.has(s.part_id)))
    const order = buildBriefOrder(steps, pieces, { currency: view.fx?.base_currency ?? view.currency_code })
    for (const s of steps) {
      if (s.optional && !s.included) continue
      for (const c of s.choices ?? []) {
        if (s.selected_choice_id && c.id !== s.selected_choice_id) continue
        if (!c.estimate) {
          if (s.choices.length > 1) to_check.push(`${s.label}: ${c.partner.name} has given no price.`)
          continue
        }
        if (!c.estimate.rate_confirmed) to_check.push(`${s.label}: ${c.partner.name} has not confirmed this price.`)
        else if (c.estimate.stale) to_check.push(`${s.label}: the price of ${c.partner.name} is old.`)
      }
    }
    const named = (label: string) => (styles.length > 1 ? `${style.title}: ${label}` : label)

    const once: BriefQuoteLine[] = []
    /** The one price of a step, or null with the reason noted. */
    const price = (l: OrderLine, low: number | null, high: number | null, where: string): number | null => {
      if (l.state === "included") return 0
      if (low !== null && low === high) return low
      to_check.push(
        low === null ? `${where}${l.label}: no price yet.` : `${where}${l.label}: the price depends on the maker, and none is picked.`
      )
      return null
    }
    /** Makers with the same price per piece can still ask another setup. */
    const setupDiffers = (l: OrderLine): boolean => {
      const s = steps.find((x: any) => x.id === l.step_id)
      if (s.selected_choice_id) return false
      return new Set(s.choices.flatMap((c: any) => (c.estimate ? [Number(c.estimate.setup_fee ?? 0)] : []))).size > 1
    }
    const chargeOnce = (l: OrderLine, where: string) => {
      const amount = l.charge === "once" && !setupDiffers(l) ? price(l, l.total_low, l.total_high, where) : setupDiffers(l) ? null : l.setup
      if (setupDiffers(l)) to_check.push(`${where}${l.label}: the setup depends on the maker, and none is picked.`)
      if (amount === 0) return
      once.push({
        title: named(l.charge === "once" ? `${where}${l.label}` : `${where}${l.label}, setup`),
        size: null,
        quantity: 1,
        agreed_unit_amount: amount,
        charged_once: true,
        note: "Charged once for the order",
        hs_code: null,
        handmade_shawl: false,
        quoted_unit_weight_grams: null,
      })
    }

    const forAll = order.lines.filter((l) => l.state !== "left_out")
    const perPiece = (ls: OrderLine[], where: string) =>
      ls.filter((l) => l.charge === "piece").map((l) => price(l, l.unit_low, l.unit_high, where))
    const allPieces = perPiece(forAll, own.length > 1 ? "Every piece, " : "")

    pieces.forEach((part, i) => {
      const where = own.length ? `${part.title}, ` : ""
      const mine = order.parts[i].lines.filter((l) => l.state !== "left_out")
      const amounts = [...perPiece(mine, where), ...allPieces]
      const total = amounts.length && amounts.every((a) => a !== null) ? round2(amounts.reduce<number>((n, a) => n + a!, 0)) : null
      if (total === 0 || !amounts.length) to_check.push(`${part.title}: no price yet.`)
      const makers = steps
        .filter((s: any) => (!s.part_id || s.part_id === part.id) && !s.per_order && (!s.optional || s.included))
        .flatMap((s: any) => {
          const c = s.selected_choice_id ? s.choices.find((x: any) => x.id === s.selected_choice_id) : s.choices.length === 1 ? s.choices[0] : null
          return c ? [`${s.label}: ${c.partner.name}`] : [s.label]
        })
      lines.push({
        title: named(part.title),
        size: part.size ?? null,
        quantity: part.quantity,
        agreed_unit_amount: total || null,
        charged_once: false,
        note: [...answered(asked.filter((q) => own.length && q.part_id === part.id)), ...makers].join("\n") || null,
        hs_code: part.hs_code ?? null,
        handmade_shawl: !!part.handmade_shawl,
        quoted_unit_weight_grams: part.unit_weight_grams ?? null,
      })
      mine.forEach((l) => chargeOnce(l, where))
    })
    forAll.forEach((l) => chargeOnce(l, ""))
    lines.push(...once)
  }

  const general = asked.filter((q) => !q.part_id && q.key !== "quantity")
  return { lines, to_check: [...new Set(to_check)], message: answered(general).join("\n") || null }
}

/** Changes when the buyer changes what they asked for; not when a price moves. */
export const briefFingerprint = (quote: BriefQuote): string =>
  createHash("sha256")
    .update(JSON.stringify([quote.lines.map((l) => [l.title, l.size, l.quantity, l.note]), quote.message]))
    .digest("hex")
