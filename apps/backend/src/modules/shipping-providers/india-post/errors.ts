/** Errors shared by the domestic and international India Post calls. */

export class IndiaPostApiError extends Error {
  readonly status: number | null
  readonly raw: unknown
  /** Certain that India Post was never asked (our relay said so). */
  readonly notSent: boolean
  constructor(message: string, status: number | null, raw?: unknown) {
    super(message)
    this.name = "IndiaPostApiError"
    this.notSent = (raw as any)?.relay === true && (raw as any)?.sent === false
    this.status = status
    this.raw = raw
  }
}

/**
 * One readable reason from any of the shapes CEPT uses: {message},
 * {error:{message}} (login), {error:"…"} (tariff 422), {errors:[{msg}]}
 * (booking 400), {message:"Bad Request", error:{message, field_errors[]}}
 * (international).
 */
export function describeFailure(raw: any): string | null {
  if (!raw || typeof raw !== "object") return null
  if (raw.success === true) return null
  const fieldErrors = Array.isArray(raw.errors)
    ? raw.errors
        .map((e: any) => (typeof e === "string" ? e : e?.msg))
        .filter(Boolean)
        .join("; ")
    : ""
  // Three shapes seen: {message}, {error:{message}} (login) and {error:"…"}
  // (422 "24 Speed Post Document booking not available at source pincode").
  const msg =
    raw.message ?? (typeof raw.error === "string" ? raw.error : raw.error?.message) ?? null
  const intlFieldErrors = Array.isArray(raw.error?.field_errors)
    ? raw.error.field_errors.map((e: any) => e?.message).filter(Boolean).join("; ")
    : ""
  // International APIs put a generic "Bad Request" in `message` and the real
  // reason in error.message — prefer the specific one.
  const specific =
    typeof raw.error === "object" && raw.error?.message && raw.message === "Bad Request"
      ? raw.error.message
      : msg
  return [specific, fieldErrors, intlFieldErrors].filter(Boolean).join(": ") || null
}
