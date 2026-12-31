/**
 * What ONE piece of a design used, from its committed consumption logs. PURE.
 *
 * A log says how much was used for a whole run (`total`) or for one piece
 * (`per_piece`). A design's cost is for one piece, so a run's total is divided
 * by the pieces of that run, and several runs give total used ÷ total pieces:
 * never a plain sum of logs.
 *
 * What a log does not say is not guessed. Without a basis, or without a run,
 * the design's planned amount stands; only when there is none is the logged
 * figure used as it is. Either way it is not exact.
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
  /** The logs do not say what they measure. */
  | "basis_unknown"
  /** A run's total comes to less than was planned for one piece: often one piece's figure logged as a total. The plan is kept, so a price never drops because of it. */
  | "below_planned"
  /** A run's total was divided, and there is no planned amount to compare it with. */
  | "no_plan"

export type PerPiece = {
  quantity: number
  /** False: the cost built on it is never "exact". */
  exact: boolean
  doubt?: PerPieceDoubt
  /** What the logs came to, when that is not what is used. */
  logged?: number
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
  /** Run → used on it, and its pieces. */
  const onRun = new Map<string, { used: number; pieces: number }>()
  const perPiece: number[] = []
  let divided = false
  let unclear = false
  for (const row of rows) {
    const q = num(row.quantity)
    const runId = row.production_run_id
    const pieces = runId ? piecesOfRun(runs.get(runId)) : 0
    const add = (used: number) => onRun.set(runId!, { used: (onRun.get(runId!)?.used ?? 0) + used, pieces })
    if (row.quantity_basis === "per_piece") {
      if (pieces) add(q * pieces)
      else perPiece.push(q)
    } else if (pieces === 1 || (pieces && row.quantity_basis === "total")) {
      // On a run of one piece the total IS the figure for a piece.
      add(q)
      if (pieces > 1) divided = true
    } else {
      unclear = true
    }
  }

  if (onRun.size) {
    const all = [...onRun.values()]
    const each = round(sum(all.map((r) => r.used)) / sum(all.map((r) => r.pieces)))
    if (divided && plan > each) return { quantity: plan, exact: false, doubt: "below_planned", logged: each }
    if (unclear) return { quantity: each, exact: false, doubt: "basis_unknown" }
    return divided && !plan ? { quantity: each, exact: false, doubt: "no_plan" } : { quantity: each, exact: true }
  }
  // Figures for one piece with no run to weigh them by: their average.
  if (perPiece.length) return { quantity: round(sum(perPiece) / perPiece.length), exact: perPiece.length === 1 && !unclear }
  const logged = round(sum(rows.map((r) => num(r.quantity))))
  return plan ? { quantity: plan, exact: false, doubt: "basis_unknown", logged } : { quantity: logged, exact: false, doubt: "basis_unknown" }
}
