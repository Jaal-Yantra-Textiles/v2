import { type PerPiece, type RunPieces, usedPerPiece } from "./metres-per-piece"

/**
 * What one piece of a design used, per inventory item, from its committed
 * logs. Services are resolved by name: the cost estimate reads this, and its
 * pure part is tested without the modules.
 */
export async function readUsedPerPiece(
  container: any,
  designId: string,
  planned: Record<string, number> = {}
): Promise<Map<string, PerPiece>> {
  const logs: any[] = await container
    .resolve("consumption_log")
    .listConsumptionLogs({ design_id: designId, is_committed: true }, { take: null })
  const runIds = Array.from(new Set(logs.map((l) => l.production_run_id).filter(Boolean)))
  const runs: any[] = runIds.length
    ? await container.resolve("production_runs").listProductionRuns({ id: runIds }, { take: null })
    : []
  return usedPerPiece(logs, new Map<string, RunPieces>(runs.map((r) => [r.id, r])), planned)
}
