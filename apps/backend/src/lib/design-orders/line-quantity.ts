import { z } from "zod"

/**
 * How many pieces one DESIGN line of a design order stands for.
 *
 * Every design line used to be written with `quantity: 1`, so a batch of six
 * pieces read "1 × (the whole batch price)" on the order, the invoice and the
 * maker's run. The cart line has always had a quantity; nothing let staff set it.
 *
 * The rules are the same wherever a quantity comes in (create, amend, reprice):
 * a whole number of pieces, at least 1, at most `MAX_DESIGN_LINE_QUANTITY`.
 * A string is refused, not coerced: `Number("")` is 0 and `Number("6 ")` is 6,
 * and a count that decides what the buyer pays must not be guessed.
 */
export const MAX_DESIGN_LINE_QUANTITY = 10_000

export type QuantityCheck =
  | { ok: true; quantity: number }
  | { ok: false; message: string }

const RULE = `a whole number from 1 to ${MAX_DESIGN_LINE_QUANTITY}`

/** PURE: one quantity, as it arrived on a request body. */
export function checkLineQuantity(raw: unknown, label = "quantity"): QuantityCheck {
  if (
    typeof raw !== "number" ||
    !Number.isInteger(raw) ||
    raw < 1 ||
    raw > MAX_DESIGN_LINE_QUANTITY
  ) {
    return {
      ok: false,
      message: `${label} must be ${RULE} — received ${JSON.stringify(raw) ?? String(raw)}.`,
    }
  }
  return { ok: true, quantity: raw }
}

export type QuantitiesCheck =
  | { ok: true; quantities: Record<string, number> }
  | { ok: false; message: string }

/**
 * PURE: `quantities: { design_id: pieces }` for the designs being ADDED.
 *
 * A key that is not one of the added designs is refused: it is a typo or a
 * design already on the order (whose quantity is changed by repricing that
 * line), and dropping it silently would leave a batch of six as one piece.
 */
export function checkDesignQuantities(
  raw: unknown,
  addedDesignIds: string[]
): QuantitiesCheck {
  if (raw === undefined || raw === null) return { ok: true, quantities: {} }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      message: "quantities must be an object of { design_id: pieces }.",
    }
  }
  const added = new Set(addedDesignIds)
  const out: Record<string, number> = {}
  for (const [designId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!added.has(designId)) {
      return {
        ok: false,
        message:
          `quantities[${designId}] is not one of the designs being added. ` +
          "To change the quantity of a line already on the order, reprice that line with a quantity.",
      }
    }
    const one = checkLineQuantity(value, `quantities[${designId}]`)
    if (!one.ok) return one
    out[designId] = one.quantity
  }
  return { ok: true, quantities: out }
}

/** PURE: the quantity a new design line is written with. Default 1. */
export function designLineQuantity(
  quantities: Record<string, number> | null | undefined,
  designId: string
): number {
  const q = quantities?.[designId]
  return checkLineQuantity(q).ok ? (q as number) : 1
}

/** The zod shape of `quantities`, for routes that validate at the door. */
export const DesignQuantitiesSchema = z.record(
  z.string(),
  z.number().int().min(1).max(MAX_DESIGN_LINE_QUANTITY)
)
