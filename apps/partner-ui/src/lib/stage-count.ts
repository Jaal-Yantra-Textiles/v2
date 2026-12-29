/**
 * Counting in a delivery at a workshop. Pure, so the rule is tested without
 * React. The server records exactly the number sent to it, so a count above
 * what was sent is stopped here: it would invent stock nobody sent.
 */

/** Null when the count can be recorded. */
export const countProblem = (value: string, sent: number, whole: boolean): "empty" | "range" | "whole" | null => {
  if (value.trim() === "") return "empty"
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > sent) return "range"
  return whole && !Number.isInteger(n) ? "whole" : null
}

/** How much of it did not arrive, without float dust (0.30000000000000004). */
export const shortBy = (counted: number, sent: number): number => Math.max(0, Math.round((sent - counted) * 1000) / 1000)

/** What the workshop wrote when it counted a delivery in: the server keeps it after "Receipt:". */
export const receiptNote = (notes: string | null | undefined): string | null => {
  const at = (notes ?? "").lastIndexOf("Receipt:")
  return at < 0 ? null : (notes ?? "").slice(at + "Receipt:".length).trim() || null
}
