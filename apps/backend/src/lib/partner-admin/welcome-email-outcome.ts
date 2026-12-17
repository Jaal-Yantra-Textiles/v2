import { isRealSend } from "../partner-terms-notice"

/**
 * What really happened to a new partner admin's welcome email (#1856).
 *
 * - `sent`: the provider really sent it (`isRealSend`).
 * - `not_sent`: the send came back "success" but nothing went out — a
 *   suppressed or bot address, or no message id.
 * - `failed`: the send threw.
 */
export type WelcomeEmailOutcome = {
  status: "sent" | "not_sent" | "failed"
  error?: string
}

type NotificationRow = {
  status?: string | null
  external_id?: string | null
  provider_id?: string | null
}

export function welcomeEmailOutcome(
  notification: NotificationRow | null | undefined,
  error?: unknown
): WelcomeEmailOutcome {
  if (error) {
    const message = (error as any)?.message
      ? String((error as any).message)
      : String(error)
    return { status: "failed", error: message }
  }
  return isRealSend(notification) ? { status: "sent" } : { status: "not_sent" }
}

/**
 * The temporary password goes back to the screen only when the system made it
 * up AND the email carrying it did not go out. Otherwise the admin either typed
 * it themselves or the new admin already has it in their inbox.
 */
export function passwordToShow(
  outcome: WelcomeEmailOutcome,
  typedPassword: string | undefined,
  generatedPassword: string
): string | null {
  if (typedPassword) return null
  if (outcome.status === "sent") return null
  return generatedPassword
}
