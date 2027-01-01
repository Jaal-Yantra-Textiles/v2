import { isInspectionReport } from "./inspection-fee"
import { type SampleJob, jobPattern } from "./sample-price"

/**
 * A sample made once in each fabric (founder, 2026-12-31): one job and one
 * maker price a piece, but a check says which fabrics passed. PURE.
 *
 * The good ones can go on while a failed one is made again, or its price comes
 * back. The pattern was made and used, so it is never part of what comes back.
 */
export type FabricPieces = {
  inventory_item_id: string
  name: string
  pieces: number
  /** The maker's 10% on this fabric, as agreed. The rest of their 10% is on the stitching. */
  fabric_extra: number
}

type Check = { result?: string | null; outcome?: string | null; fault_decision?: string | null; failed_fabrics?: string[] | null; created_at?: Date | string | null }
type Job = SampleJob & { fabric_pieces?: FabricPieces[] | null; jyt_fee_amount?: unknown; jyt_fee_gst_amount?: unknown }

const r2 = (n: number) => Math.round(n * 100) / 100

/** The fabrics that failed as it stands now. A pass clears them; each new failure says which. */
export function failedFabrics(checks: Check[] | null | undefined): string[] {
  let failed: string[] = []
  const at = (c: Check) => new Date(c.created_at ?? 0).getTime()
  // JYT's inspection report decides nothing: the producer's own check after it does.
  for (const c of (checks ?? []).filter((c) => !isInspectionReport(c)).sort((a, b) => at(a) - at(b))) {
    // JYT found nothing wrong with the maker's work, or it was kept as it is for some money back.
    const kept = c.fault_decision === "not_maker" || (c.outcome === "partial_credit" && !c.failed_fabrics?.length)
    if (c.result === "passed" || kept) failed = []
    else if (c.failed_fabrics?.length) failed = c.failed_fabrics
  }
  return failed
}

/** Some fabrics were looked at and are fine, though others failed: enough to go on with. */
export const someFabricPassed = (job: Pick<Job, "fabric_pieces">, checks: Check[] | null | undefined): boolean => {
  const failed = failedFabrics(checks)
  return failed.length > 0 && (job.fabric_pieces ?? []).some((f) => !failed.includes(f.inventory_item_id))
}

/** Why a report about these fabrics cannot be taken, or null. */
export function failedFabricsProblem(job: Pick<Job, "fabric_pieces">, failed: string[] | null | undefined, remedy: "redo" | "credit" | null | undefined): string | null {
  const made = job.fabric_pieces ?? []
  if (!made.length) return failed?.length || remedy ? "This sample was not made in several fabrics" : null
  if (!failed?.length) return `Say which fabrics are not right: ${made.map((f) => f.name).join(", ")}`
  if (failed.some((id) => !made.some((f) => f.inventory_item_id === id))) return "That fabric is not part of this sample"
  if (remedy === "credit" && new Set(failed).size === made.length) {
    return "Every fabric failed, so nothing is left to go on with. Ask for them to be made again"
  }
  return null
}

/**
 * What the pieces in these fabrics cost the producer beside the fabric itself:
 * their part of the stitching with both 10% halves on it, and the maker's 10%
 * on their fabric. `jyt` is what of it was JYT's own fee, with its GST.
 */
export function fabricPiecesCredit(job: Job, failed: string[]): { total: number; jyt: number } {
  const all = job.fabric_pieces ?? []
  const bad = all.filter((f) => failed.includes(f.inventory_item_id))
  const sum = (list: FabricPieces[], of: (f: FabricPieces) => number) => list.reduce((n, f) => n + of(f), 0)
  const share = sum(bad, (f) => f.pieces) / Math.max(1, sum(all, (f) => f.pieces))
  // The maker's pay without the pattern and without what follows the fabric: all of it is by the piece.
  const byPiece = Math.max(0, Number(job.maker_amount ?? 0) - jobPattern(job) - sum(all, (f) => f.fabric_extra))
  const jyt = r2((Number(job.jyt_fee_amount ?? 0) + Number(job.jyt_fee_gst_amount ?? 0)) * share)
  return { total: r2(byPiece * share + sum(bad, (f) => f.fabric_extra) + jyt), jyt }
}

/** Each fabric of the sample and how it stands, for every screen and tool. Null when it was not made in several. */
export function fabricsOnJob(job: any, checks: Check[] | null | undefined) {
  const made = (job?.fabric_pieces ?? []) as FabricPieces[]
  if (!made.length) return null
  const failed = failedFabrics(checks)
  return made.map((f) => ({
    inventory_item_id: f.inventory_item_id,
    name: f.name,
    pieces: f.pieces,
    /** `passed`: looked at and fine, though others may still be on their way. */
    state: failed.includes(f.inventory_item_id) ? ("failed" as const) : job.quality_checked_at || failed.length ? ("passed" as const) : ("not_checked" as const),
  }))
}

/** What the producer said, with the fabrics it is about, as the maker and staff read it. */
export function failureWords(job: Pick<Job, "fabric_pieces">, check: { notes?: string | null; failed_fabrics?: string[] | null; failed_remedy?: string | null }): string {
  const notes = check.notes ?? ""
  const names = fabricNames(job, check.failed_fabrics ?? [])
  if (!names) return notes
  return `Only the pieces in ${names}: ${notes}${check.failed_remedy === "credit" ? " (They do not want these made again. If it is your mistake, you are not paid for them.)" : ""}`
}

export const fabricNames = (job: Pick<Job, "fabric_pieces">, ids: string[]): string =>
  (job.fabric_pieces ?? []).filter((f) => ids.includes(f.inventory_item_id)).map((f) => f.name).join(", ")
