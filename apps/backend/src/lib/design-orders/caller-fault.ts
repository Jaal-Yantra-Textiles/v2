/**
 * PURE: is this error the caller's to fix (a 400), not a server fault (a 500)?
 *
 * A `MedusaError` thrown inside a workflow step does not come back as the same
 * object: the engine keeps a plain copy of it, so `instanceof MedusaError` is
 * false on the far side of `.run()`. The copy keeps `type`, so that is what is
 * read. Both shapes are accepted.
 */
const CALLER_FAULT_TYPES = new Set(["invalid_data", "not_allowed", "duplicate_error"])

export function isCallerFault(e: unknown): e is { type: string; message: string } {
  if (!e || typeof e !== "object") return false
  const type = (e as { type?: unknown }).type
  const message = (e as { message?: unknown }).message
  return (
    typeof type === "string" &&
    CALLER_FAULT_TYPES.has(type) &&
    typeof message === "string" &&
    message.trim().length > 0
  )
}
