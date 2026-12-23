/**
 * Forgotten password: pure helpers.
 *
 * The network half is the server actions in lib/data/password-reset.ts; this
 * file is what the two forms use, kept pure so it can be tested.
 *
 * The flow: the buyer asks on /forgot-password, the backend emails a link to
 * this store's /reset-password?token=…&email=…, and that page sets the new
 * password. The link works once and for 15 minutes (Medusa's rule).
 */

export const MIN_PASSWORD_LENGTH = 8

/**
 * What the buyer reads after asking for a link. One answer for every email,
 * whether or not it has an account, so the form cannot be used to find out
 * who shops here.
 */
export const RESET_REQUEST_SENT_MESSAGE =
  "If that email has an account with a password, we have sent it a link to set a new one. It works once and for 15 minutes. Check your spam folder too."

export type ResetLink = { token: string; email: string }

type ParamValue = string | string[] | undefined

const first = (v: ParamValue): string =>
  (Array.isArray(v) ? v[0] : v ?? "").trim()

/**
 * The `token` and `email` from the emailed link, or null when either is
 * missing (a link cut short by a mail app, or the page opened by hand).
 */
export const readResetLink = (params: {
  token?: ParamValue
  email?: ParamValue
}): ResetLink | null => {
  const token = first(params.token)
  const email = first(params.email).toLowerCase()
  if (!token || !email) return null
  return { token, email }
}

export type ResetErrorCode =
  | "invalid_email"
  | "password_too_short"
  | "passwords_differ"
  | "link_missing"
  | "link_expired"
  | "rate_limited"
  | "send_failed"
  | "unknown"

/** Checks the two password boxes; null when they are fine. */
export const checkNewPassword = (
  password: string,
  confirm: string
): ResetErrorCode | null => {
  if ((password ?? "").length < MIN_PASSWORD_LENGTH) return "password_too_short"
  if (password !== confirm) return "passwords_differ"
  return null
}

/** Buyer-facing copy for an error code from the forms or the actions. */
export const describeResetError = (code: string | null | undefined): string => {
  switch (code) {
    case "invalid_email":
      return "That doesn't look like an email address."
    case "password_too_short":
      return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
    case "passwords_differ":
      return "The two passwords don't match."
    case "link_missing":
      return "This link is incomplete. Open the link from the email again, or ask for a new one."
    case "link_expired":
      return "This link has expired or was already used. Links work once and for 15 minutes. Ask for a new one."
    case "rate_limited":
      return "Too many tries. Wait a few minutes and try again."
    case "send_failed":
      return "We couldn't send the email just now. Try again in a moment."
    default:
      return "Something went wrong. Try again."
  }
}

/** Errors after which this link is dead and the buyer must ask for a new one. */
export const needsNewLink = (code: string | null | undefined): boolean =>
  code === "link_expired" || code === "link_missing"
