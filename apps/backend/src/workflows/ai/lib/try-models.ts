/**
 * Try one model after another until one gives a usable answer.
 *
 * The free OpenRouter pool fails in two everyday ways, both seen live on
 * 2026-12-06: a model is rate-limited upstream (429), or it answers in prose
 * instead of JSON. Either way the right move is the NEXT model, not an error to
 * the admin. `attempt` returns the value, or throws/returns null to move on.
 */
export async function tryModels<T>(
  modelIds: string[],
  attempt: (modelId: string) => Promise<T | null | undefined>,
  label: string
): Promise<{ value: T; modelId: string; failures: string[] }> {
  const failures: string[] = []
  for (const modelId of modelIds) {
    try {
      const value = await attempt(modelId)
      if (value != null) return { value, modelId, failures }
      failures.push(`${modelId}: no usable answer`)
    } catch (e: any) {
      failures.push(`${modelId}: ${String(e?.message ?? e).slice(0, 160)}`)
    }
  }
  throw new Error(
    `${label}: no model gave a usable answer (${modelIds.length} tried)` +
      (failures.length ? ` — ${failures.join(" | ")}` : "")
  )
}
