/**
 * #2990 — a JYT material line in the producer's words: is it paid, where is
 * the fabric, can it still be taken back. Pure, so it is tested without React.
 */
export type JytLineLike = {
  status: "awaiting_payment" | "active" | "lapsed" | "cancelled" | "closed" | string
  terms: "prepaid" | "on_account" | string
  quantity: number
  accepted_quantity?: number | null
  held_quantity?: number
  leftover_quantity?: number | null
  where?: "at_jyt" | "on_the_way" | "at_maker" | string
  expires_at?: string | null
  maker?: { id: string; name: string | null } | null
  shortfall_quantity?: number | null
  replaces_line_id?: string | null
  unit?: string | null
  freight_amount?: number | null
  /** The work was cancelled after some fabric was cut: only the cut metres are paid for. */
  cut_settlement?: JytCutSettlement | null
}

export type JytCutSettlement = {
  cut_quantity: number
  released_quantity: number
  old_amount: number
  new_amount: number
  credit: number
  payment_case: "unpaid" | "paid" | "on_account" | string
}

const rupees = (v: number) => `₹${Math.round(Number(v) || 0).toLocaleString("en-IN")}`
const UNIT: Record<string, string> = { Meter: "m", Yard: "yd", Kilogram: "kg", Gram: "g", Piece: "pc", Roll: "roll" }
const amountOf = (n: number, unit?: string | null) =>
  `${Math.round((Number(n) || 0) * 1000) / 1000} ${unit ? UNIT[unit] ?? unit.toLowerCase() : ""}`.trim()

/**
 * Cancelled work, said plainly: what was cut, what is paid for it, and what
 * went back to JYT or came off the bill. The server's figures, never re-worked here.
 */
export const describeCutSettlement = (s: JytCutSettlement, l: Pick<JytLineLike, "unit" | "freight_amount">): string => {
  const money =
    s.credit <= 0
      ? ""
      : s.payment_case === "paid"
      ? ` ${rupees(s.credit)} is now a credit on your bill, not money back.`
      : s.payment_case === "on_account"
      ? ` ${rupees(s.credit)} came off what you owe JYT.`
      : ` Your bill for it dropped from ${rupees(s.old_amount)} to ${rupees(s.new_amount)}.`
  const freight = Number(l.freight_amount ?? 0) > 0 ? " Freight already spent stays billed." : ""
  if (!(s.cut_quantity > 0)) {
    return `The work was cancelled before any of it was cut. All ${amountOf(s.released_quantity, l.unit)} went back to JYT.${money}${freight}`
  }
  return `The work was cancelled after ${amountOf(s.cut_quantity, l.unit)} was cut. You pay for the ${amountOf(s.cut_quantity, l.unit)} that was cut: ${rupees(s.new_amount)}. The other ${amountOf(s.released_quantity, l.unit)} went back to JYT.${money}${freight}`
}

export type JytLineDescription = {
  status: string
  color: "green" | "orange" | "grey" | "blue"
  where: string | null
  note: string | null
  canTakeBack: boolean
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" })

export const describeJytLine = (l: JytLineLike): JytLineDescription => {
  const live = l.status === "awaiting_payment" || l.status === "active"
  const base = l.accepted_quantity ?? l.quantity
  // `held_quantity` is what is left of the accepted fabric: less than that means some was cut.
  const cut = live && l.held_quantity !== undefined && l.held_quantity + 1e-9 < Number(base)
  const where = !live
    ? null
    : l.where === "at_maker"
    ? `At ${l.maker?.name ?? "your maker"}`
    : l.where === "on_the_way"
    ? `On the way to ${l.maker?.name ?? "your maker"}`
    : "At JYT"

  // Cancelled work: settled to the cut metres (closed) or, with nothing cut, taken back whole.
  if (l.cut_settlement && !live) {
    return {
      status: "Work cancelled",
      color: "grey",
      where: null,
      note: describeCutSettlement(l.cut_settlement, l),
      canTakeBack: false,
    }
  }

  if (l.status === "awaiting_payment") {
    return {
      status: "Waiting for payment",
      color: "orange",
      where,
      note: l.expires_at
        ? `Set aside until ${day(l.expires_at)}. Unpaid by then, it goes back to JYT. Your maker starts once it is paid.`
        : "Your maker starts once it is paid.",
      canTakeBack: true,
    }
  }
  if (l.status === "active") {
    const short = Number(l.shortfall_quantity ?? 0)
    return {
      status: l.replaces_line_id ? "Free replacement" : l.terms === "on_account" ? "On account" : "Paid",
      color: "green",
      where,
      note:
        short > 0
          ? `${short} arrived short or damaged. It came off your bill.`
          : cut
          ? "Some of it has been cut, so it can no longer be taken back."
          : null,
      // A replacement was free: there is nothing to take back or credit.
      canTakeBack: !cut && !l.replaces_line_id,
    }
  }
  if (l.status === "closed") {
    const left = Number(l.leftover_quantity ?? 0)
    return {
      status: "Run finished",
      color: "grey",
      where: null,
      note: left > 0 ? `${left} was not cut and went back to JYT. There is no credit for unused fabric.` : "All of it was used.",
      canTakeBack: false,
    }
  }
  return {
    status: l.status === "lapsed" ? "Not paid in time" : "Taken back",
    color: "grey",
    where: null,
    note: l.status === "lapsed" ? "The hold ended and the fabric went back to JYT. Attach it again if you still need it." : null,
    canTakeBack: false,
  }
}

/** The producer's on-account standing as the offers list sends it; null = pays before. */
export type JytOnAccount = { enabled: true; unlimited?: boolean; limit: number | null; outstanding: number } | null

/**
 * How this attach will be paid, said before the producer confirms.
 *
 * On account only when JYT switched it on AND the total fits (no limit chosen
 * by JYT, or a limit with room). Otherwise it is paid now: the attach is sent
 * as `prepaid`, because the server refuses an on-account attach that does not
 * fit instead of quietly asking for money.
 */
export type JytAttachPayment =
  | { terms: "on_account"; owed_after: number; limit: number | null }
  | { terms: "prepaid"; why: "not_on_account" | "limit_not_set" | "over_limit"; room: number | null }

export const howJytAttachIsPaid = (onAccount: JytOnAccount, total: number): JytAttachPayment => {
  if (!onAccount?.enabled) return { terms: "prepaid", why: "not_on_account", room: null }
  const owedAfter = Math.round((Number(onAccount.outstanding || 0) + total) * 100) / 100
  if (onAccount.unlimited === true) return { terms: "on_account", owed_after: owedAfter, limit: null }
  if (onAccount.limit === null || onAccount.limit === undefined) return { terms: "prepaid", why: "limit_not_set", room: null }
  if (owedAfter > Number(onAccount.limit)) {
    return { terms: "prepaid", why: "over_limit", room: Math.max(0, Math.round((Number(onAccount.limit) - Number(onAccount.outstanding || 0)) * 100) / 100) }
  }
  return { terms: "on_account", owed_after: owedAfter, limit: Number(onAccount.limit) }
}

/**
 * What the maker's count means, the way the server works it out (the server's
 * figure is the one kept): good = counted minus damaged; accepted is never
 * more than was sent; short = sent minus accepted.
 */
export const previewIncomingCount = (sent: number, counted: number, damaged: number) => {
  const q = (v: number) => Math.round(v * 1e6) / 1e6
  const good = Math.max(0, counted - Math.max(0, damaged))
  const accepted = q(Math.min(sent, good))
  return { accepted, short: q(Math.max(0, sent - accepted)), extra: q(Math.max(0, good - sent)) }
}
