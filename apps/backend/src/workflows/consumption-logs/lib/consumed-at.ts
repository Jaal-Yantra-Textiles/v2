// When material was actually used — as opposed to when the log was typed in.
//
// #1620: every log was stamped `new Date()`. Recording, today, cloth that was
// cut in July made July's price the NEWEST fact about that material, and the
// commit step then wrote it over the current unit cost.

/** Clock skew allowed between a caller and the server. */
export const CONSUMED_AT_SKEW_MS = 5 * 60 * 1000

export type ConsumedAtVerdict =
  | { ok: true; consumed_at: Date }
  | { ok: false; error: string }

/**
 * PURE. Absent ⇒ now (live capture, unchanged). A date in the future is
 * REFUSED: "latest wins" would let it beat every real log until that day.
 */
export function resolveConsumedAt(
  value: Date | string | null | undefined,
  now: Date = new Date()
): ConsumedAtVerdict {
  if (value == null || value === "") return { ok: true, consumed_at: now }
  const at = value instanceof Date ? value : new Date(value)
  if (!Number.isFinite(at.getTime())) {
    return { ok: false, error: "consumedAt is not a date we can read." }
  }
  if (at.getTime() > now.getTime() + CONSUMED_AT_SKEW_MS) {
    return {
      ok: false,
      error: "consumedAt is in the future. Give the date the material was used, today or earlier.",
    }
  }
  return { ok: true, consumed_at: at }
}

type CostLog = {
  id?: string
  inventory_item_id?: string | null
  unit_cost?: number | string | null
  consumed_at?: Date | string | null
}

const t = (v: unknown): number => {
  const n = new Date(v as any).getTime()
  return Number.isFinite(n) ? n : 0
}
const hasCost = (l: CostLog) => Number(l.unit_cost) > 0

/**
 * PURE. Which of the logs being committed may set their material's unit cost.
 *
 * Per material: the latest-used log in the batch — unless an ALREADY-COMMITTED
 * log for that material was used later still, in which case nothing in this
 * batch is the newest fact and the current cost is left alone.
 */
export function pickCostSetters(
  batch: CostLog[],
  alreadyCommitted: CostLog[]
): Map<string, CostLog> {
  const newestCommitted = new Map<string, number>()
  for (const log of alreadyCommitted || []) {
    if (!log.inventory_item_id || !hasCost(log)) continue
    const at = t(log.consumed_at)
    if (at > (newestCommitted.get(log.inventory_item_id) ?? -Infinity)) {
      newestCommitted.set(log.inventory_item_id, at)
    }
  }
  const out = new Map<string, CostLog>()
  for (const log of batch || []) {
    if (!log.inventory_item_id || !hasCost(log)) continue
    const held = out.get(log.inventory_item_id)
    if (!held || t(log.consumed_at) > t(held.consumed_at)) {
      out.set(log.inventory_item_id, log)
    }
  }
  for (const [item, log] of [...out]) {
    const newest = newestCommitted.get(item)
    if (newest !== undefined && newest > t(log.consumed_at)) out.delete(item)
  }
  return out
}
