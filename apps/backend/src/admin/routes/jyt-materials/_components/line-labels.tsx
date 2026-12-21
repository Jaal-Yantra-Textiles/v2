import { StatusBadge } from "@medusajs/ui"

import type { AdminJytMaterialLine } from "../../../hooks/api/jyt-materials"

/** Amounts are stored as rupees (660 = ₹660), never paise. */
export const inr = (n: number | null | undefined) =>
  n == null ? "—" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

export const qty = (n: number | null | undefined, unit?: string | null) =>
  n == null ? "—" : `${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${unitWord(unit)}`.trim()

const UNIT: Record<string, string> = { Meter: "m", Yard: "yd", Kilogram: "kg", Gram: "g", Piece: "pc", Roll: "roll" }
export const unitWord = (unit?: string | null) => (unit ? UNIT[unit] ?? unit.toLowerCase() : "")

export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"

/** One badge for where the line stands, in the words the founder uses. */
export const LineStatusBadge = ({ line }: { line: Pick<AdminJytMaterialLine, "status" | "terms" | "replaces_line_id" | "cut_settlement"> }) => {
  // Cancelled work settled to the cut metres (or released whole when nothing was cut).
  if (line.cut_settlement && (line.status === "closed" || line.status === "cancelled")) {
    return <StatusBadge color="grey">Work cancelled</StatusBadge>
  }
  switch (line.status) {
    case "awaiting_payment":
      return <StatusBadge color="orange">Waiting for payment</StatusBadge>
    case "active":
      if (line.replaces_line_id) return <StatusBadge color="blue">Free replacement</StatusBadge>
      return <StatusBadge color="green">{line.terms === "on_account" ? "On account" : "Paid"}</StatusBadge>
    case "closed":
      return <StatusBadge color="grey">Run finished</StatusBadge>
    case "lapsed":
      return <StatusBadge color="grey">Not paid in time</StatusBadge>
    case "cancelled":
      return <StatusBadge color="grey">Taken back</StatusBadge>
    default:
      return <StatusBadge color="grey">{String(line.status).replace(/_/g, " ")}</StatusBadge>
  }
}

export const whereLabel = (line: Pick<AdminJytMaterialLine, "status" | "where" | "maker">) => {
  if (line.status !== "active" && line.status !== "awaiting_payment") return "—"
  const maker = line.maker?.name ?? (line.maker ? "the maker" : "no maker yet")
  if (line.where === "at_maker") return `At ${maker}`
  if (line.where === "on_the_way") return `On the way to ${maker}`
  return line.maker ? `At JYT, for ${maker}` : "At JYT"
}

/** Why a person has to look at this line, in one sentence. */
export const needsLookText = (line: AdminJytMaterialLine): string => {
  if (line.needs_look === "leftover") {
    return `The run finished but ${line.leftover_review?.reason ?? "nothing was logged as used"}. Nothing went back to JYT. Check what is left at the maker, then close it.`
  }
  if (line.needs_look === "cancel") {
    const notAuto = line.cancel_review?.settle_reason ? ` It was not settled by itself because ${line.cancel_review.settle_reason}.` : ""
    return `${line.cancel_review?.why ?? "The work was called off"}, but ${line.cancel_review?.reason ?? "some fabric was cut"}.${notAuto} The hold and the bill were left as they are. Ask the maker how much was cut, then settle it: the producer pays for the cut metres only and the rest goes back to JYT.`
  }
  if (line.needs_look === "shortfall") {
    return `${qty(line.shortfall_quantity, line.unit)} arrived short or damaged. It already came off the producer's bill. Settle it with the supplier or the courier, then mark it settled.`
  }
  return ""
}

/** Cut fabric on cancelled work is settled once, on a line still flagged for it. */
export const canSettleCut = (line: AdminJytMaterialLine) =>
  (line.status === "active" || line.status === "awaiting_payment") && !!line.cancel_review && !line.cut_settlement

/** Bad fabric can be claimed once, on an original line the maker has counted in. */
export const canClaimBadFabric = (line: AdminJytMaterialLine) =>
  line.status === "active" && !!line.received_at && !line.quality_failure && !line.replaces_line_id
