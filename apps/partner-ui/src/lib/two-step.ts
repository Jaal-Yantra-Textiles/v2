/**
 * Two-step sign-in (authenticator-app codes): the rules the screens share.
 * Pure, so they can be tested without a browser or a server.
 */

/** The ways a second step can be done. */
export type TwoStepMethod = "totp" | "recovery_code"

export type TwoStepChallenge = {
  id: string
  methods: TwoStepMethod[]
}

/**
 * What a sign-in answer from the server actually means.
 *
 * 🔴 The trap: for an account with two-step sign-in on, a correct password is
 * answered with HTTP 200 AND a token. That token belongs to nobody yet; it only
 * lets the code be checked. Treating "there is a token" as "signed in" stores a
 * session that every screen then refuses. So the second step is looked for
 * BEFORE the token, and that token is never stored.
 */
export type SignInOutcome =
  /** Fully signed in: store this token. */
  | { kind: "signed-in"; token: string }
  /** The email is not verified yet (sign-in is gated on it). */
  | { kind: "verify-email" }
  /** First step passed. `token` is only good for checking the code. */
  | { kind: "two-step"; challenge: TwoStepChallenge; token: string }
  /** Nothing usable came back. */
  | { kind: "error" }

export const signInOutcome = (data: unknown): SignInOutcome => {
  if (typeof data === "string" && data) {
    return { kind: "signed-in", token: data }
  }
  if (!data || typeof data !== "object") {
    return { kind: "error" }
  }
  const body = data as Record<string, any>
  const token = typeof body.token === "string" && body.token ? body.token : null

  if (body.verification_required === true) {
    return { kind: "verify-email" }
  }
  if (body.mfa_required === true) {
    const challenge = body.mfa_challenge
    const methods = (Array.isArray(challenge?.methods) ? challenge.methods : []).filter(
      (m: unknown): m is TwoStepMethod => m === "totp" || m === "recovery_code"
    )
    if (!token || typeof challenge?.id !== "string" || !challenge.id || !methods.length) {
      // Never fall through to "signed in" on a half answer.
      return { kind: "error" }
    }
    return { kind: "two-step", challenge: { id: challenge.id, methods }, token }
  }
  return token ? { kind: "signed-in", token } : { kind: "error" }
}

/** Is this code complete enough to send? Six digits, or any recovery code. */
export const isCodeReady = (method: TwoStepMethod, code: string): boolean =>
  method === "totp" ? /^\d{6}$/.test(code.trim()) : code.trim().length >= 8

/**
 * The secret in groups of four, the way authenticator apps show it, so it can
 * be typed by hand without losing your place.
 */
export const groupSecret = (secret: string): string =>
  (secret.replace(/\s+/g, "").match(/.{1,4}/g) ?? []).join(" ")

/** True when the server refused because two-step sign-in is owed. */
export const isTwoStepRequired = (body: unknown): boolean =>
  !!body && typeof body === "object" && (body as any).code === "two_step_required"

/**
 * What a refused code check means for the sign-in screen. The twin of the
 * apps' `TwoStep.verifyFailure` (keep the three in step):
 * - `locked`: too many wrong codes for this person. The server locks the
 *   second step for a while ("Too many failed MFA attempts. Try again
 *   later.", Medusa 2.24). Its words are shown as they are; signing in again
 *   would not help until the wait is over. Checked before "too many".
 * - `start-again`: the challenge is spent (five minutes, five tries).
 * - `wrong`: a wrong code. A code from the app is accepted once, so a reused
 *   one lands here too; a recovery code "invalid or already used" as well.
 * - `failed`: anything else.
 */
export type VerifyFailure = "locked" | "start-again" | "wrong" | "failed"

export const verifyFailure = (status: number | null, message: string): VerifyFailure => {
  if (status === 429 || /try again later/i.test(message)) return "locked"
  if (status === 401 || /expired|too many|not found|already been completed/i.test(message)) return "start-again"
  if (status !== null && /invalid|not allowed|already used/i.test(message)) return "wrong"
  return "failed"
}
