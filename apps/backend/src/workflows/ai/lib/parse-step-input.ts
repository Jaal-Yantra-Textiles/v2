/**
 * Step-input validation carried over from the Mastra workflows (#2781).
 *
 * Mastra validated every step's input against that step's `inputSchema`
 * before running it (`validateInputs` defaults to true), and handed the step
 * the PARSED value — so zod defaults were applied and unknown keys stripped.
 * Several of the ported workflows lean on that: `.default([])` on hints,
 * `.default("unisex")` on gender, `.max(40)` on SEO titles. Medusa workflows
 * do no such thing, so each ported step calls this instead.
 *
 * Mirrors Mastra's `validateStepInput`: on success returns the parsed data,
 * except that an EMPTY parsed object falls back to the raw value (Mastra did
 * the same); on failure throws with one line per issue.
 *
 * A plain `Error`, not a `MedusaError`: the Mastra failure surfaced to callers
 * as a failed run, which the routes reported as a 500. An INVALID_DATA
 * MedusaError would turn some of those into 400s.
 */
type ParseableSchema = {
  parse: (value: unknown) => unknown
  safeParse: (value: unknown) => {
    success: boolean
    data?: unknown
    error?: { issues?: Array<{ path?: PropertyKey[]; message: string }> }
  }
}

export function parseStepInput<S extends ParseableSchema>(
  schema: S,
  value: unknown,
  stepId: string
): ReturnType<S["parse"]> {
  type Out = ReturnType<S["parse"]>
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    const lines = (parsed.error?.issues ?? [])
      .map((e) => `- ${(e.path ?? []).map(String).join(".")}: ${e.message}`)
      .join("\n")
    throw new Error(`Step input validation failed (${stepId}): \n${lines}`)
  }
  const data = parsed.data
  if (
    data !== null &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.keys(data as object).length === 0
  ) {
    return value as Out
  }
  return data as Out
}
