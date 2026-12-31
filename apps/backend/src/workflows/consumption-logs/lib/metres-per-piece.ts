/**
 * What ONE piece of a design used, from its committed consumption logs. PURE.
 *
 * A log says how much was used for a whole run (`total`) or for one piece
 * (`per_piece`). A design's cost is for one piece, so a run's total is divided
 * by the pieces of that run, and several runs give total used ÷ total pieces:
 * never a plain sum of logs.
 *
 * In doubt nothing changes: the figure moves only when every log says what it
 * measured, on a run whose pieces are known, and the result is not below the
 * plan. Otherwise it stays the plain sum of the logs, as it always was, and is
 * marked. The plan never replaces it: it is often just a 1 nobody measured.
 */
export type UsedLog = {
  id?: string
  inventory_item_id?: string | null
  production_run_id?: string | null
  quantity?: number | string | null
  quantity_basis?: "total" | "per_piece" | null
}

export type RunPieces = { status?: string | null; quantity?: number | null; produced_quantity?: number | null }

/** Why a person should look at a figure. */
export type PerPieceDoubt =
  /** A log does not say what it measures, or for how many pieces. */
  | "basis_unknown"
  /** A run's total, divided, is less than was planned for one piece: often one piece's figure logged as a total. */
  | "below_planned"
  /** A run's total was divided, and there is no planned amount to compare it with. */
  | "no_plan"

export type PerPiece = {
  quantity: number
  /** False: the cost built on it is never "exact". */
  exact: boolean
  doubt?: PerPieceDoubt
  /** `below_planned`: what one piece would come to if the total is right. Not used. */
  divided?: number
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}
const round = (n: number) => Math.round(n * 1e6) / 1e6
const sum = (list: number[]) => list.reduce((s, n) => s + n, 0)

/** The pieces a run's logs are for: what was made once completed, else what was ordered. 0 = cannot be told (also a cancelled run, stopped at some piece). */
export function piecesOfRun(run: RunPieces | null | undefined): number {
  if (!run || run.status === "cancelled") return 0
  return (run.status === "completed" && num(run.produced_quantity)) || num(run.quantity)
}

/** Per inventory item. An item no log says anything about is not in the result. */
export function usedPerPiece(
  logs: UsedLog[],
  runs: Map<string, RunPieces>,
  planned: Record<string, number> = {}
): Map<string, PerPiece> {
  const byItem = new Map<string, UsedLog[]>()
  for (const log of logs) {
    if (!log.inventory_item_id || !num(log.quantity)) continue
    byItem.set(log.inventory_item_id, [...(byItem.get(log.inventory_item_id) ?? []), log])
  }
  return new Map([...byItem].map(([itemId, rows]) => [itemId, onePiece(rows, runs, num(planned[itemId]))]))
}

function onePiece(rows: UsedLog[], runs: Map<string, RunPieces>, plan: number): PerPiece {
  const logged = round(sum(rows.map((r) => num(r.quantity))))
  // One figure for one piece needs no run to weigh it by.
  if (rows.length === 1 && rows[0].quantity_basis === "per_piece") return { quantity: logged, exact: true }

  const piecesOn = new Map<string, number>()
  let used = 0
  let divided = false
  for (const row of rows) {
    const pieces = row.production_run_id ? piecesOfRun(runs.get(row.production_run_id)) : 0
    // On a run of one piece the total IS the figure for a piece.
    if (!pieces || (pieces > 1 && !row.quantity_basis)) return { quantity: logged, exact: false, doubt: "basis_unknown" }
    piecesOn.set(row.production_run_id!, pieces)
    used += num(row.quantity) * (row.quantity_basis === "per_piece" ? pieces : 1)
    if (pieces > 1 && row.quantity_basis === "total") divided = true
  }
  const each = round(used / sum([...piecesOn.values()]))
  if (divided && plan > each) return { quantity: logged, exact: false, doubt: "below_planned", divided: each }
  return divided && !plan ? { quantity: each, exact: false, doubt: "no_plan" } : { quantity: each, exact: true }
}
