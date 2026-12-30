/**
 * How much fabric to take (#2753): metres for one piece × pieces, next to the
 * smallest amount JYT hands out and what is left. Pure: the screens and their
 * tests read the same figures.
 */
const q = (v: number) => Math.round(v * 1000) / 1000

/** 2.3 × 80 = 184. 0 while either is missing. */
export const neededFor = (perPiece: unknown, pieces: unknown): number => {
  const a = Number(perPiece)
  const b = Number(pieces)
  return a > 0 && b > 0 ? q(a * b) : 0
}

export type TakeNow = {
  amount: number
  /** `minimum`: JYT's smallest amount is more than the design needs. `short`: less is left than it needs. */
  why: "needed" | "minimum" | "short"
}

/** What to fill in. Null while there is nothing to work it out from. */
export const takeNow = (needed: number, minimum: number | null | undefined, available: number): TakeNow | null => {
  if (!(needed > 0) || !(available > 0)) return null
  if (needed > available + 1e-9) return { amount: available, why: "short" }
  if (minimum != null && needed + 1e-9 < minimum) return { amount: Math.min(minimum, available), why: "minimum" }
  return { amount: needed, why: "needed" }
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase()

/** A fabric already named on the design: JYT has it to take, and none of it is set aside for this design now. */
export const canTakeFromJyt = (
  line: { inventory_item_id: string; inventory_item?: { title?: string | null } | null },
  offers: { id: string; title?: string | null }[],
  taken: { title: string | null; status: string }[]
): boolean => {
  const offer = offers.find((o) => o.id === line.inventory_item_id)
  if (!offer) return false
  const names = [norm(line.inventory_item?.title), norm(offer.title)].filter(Boolean)
  return !taken.some((l) => ["awaiting_payment", "active"].includes(l.status) && names.includes(norm(l.title)))
}
