/**
 * PURE — the part of a producer's job one maker run covers (founder
 * 2026-12-28, maker swap). Normally the whole job (1). After a swap the
 * stalled maker's run covers the pieces they made and the new maker's run the
 * rest, so each run's share is its quantity over the job's. Read from typed
 * columns only (run.quantity, job.quantity); never above 1, 1 when unknown.
 */
export function runJobShare(
  run: { quantity?: number | string | null } | null | undefined,
  job: { quantity?: number | string | null } | null | undefined
): number {
  const r = Number(run?.quantity)
  const j = Number(job?.quantity)
  if (!Number.isFinite(r) || !Number.isFinite(j) || r <= 0 || j <= 0) return 1
  return Math.min(1, r / j)
}
