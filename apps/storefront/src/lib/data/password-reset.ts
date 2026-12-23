"use server"

import { updateTag } from "next/cache"

import { transferCart } from "@lib/data/customer"
import { getCacheTag, setAuthToken } from "@lib/data/cookies"
import { backendJson } from "@lib/util/design-auth-backend"
import { checkNewPassword, type ResetErrorCode } from "@lib/util/password-reset"
import {
  isValidEmail,
  normalizeEmailInput,
} from "@modules/products/components/design-chat/lib/email-otp"

/**
 * Forgotten password, for a buyer who set one.
 *
 *   1. `POST /auth/customer/emailpass/reset-password { identifier }` emails a
 *      link to this store's `/reset-password?token=…&email=…`. It answers 201
 *      for known and unknown emails alike. (Partner stores also send the
 *      address they are on, so their link goes back to them; with none sent
 *      the backend uses the main store, which is this one.)
 *   2. `POST /auth/customer/emailpass/update { email, password }` with the
 *      link's token as the bearer sets the new password. The token works once
 *      and for 15 minutes; a dead one answers 401.
 *   3. A normal password sign-in, so the buyer lands in their account.
 */

export type ResetRequestResult = { ok: true } | { ok: false; code: ResetErrorCode }

export type ResetPasswordResult =
  | { ok: true; signedIn: boolean }
  | { ok: false; code: ResetErrorCode }

export async function requestPasswordReset(rawEmail: string): Promise<ResetRequestResult> {
  const email = normalizeEmailInput(rawEmail)
  if (!isValidEmail(email)) return { ok: false, code: "invalid_email" }

  try {
    const res = await backendJson("/auth/customer/emailpass/reset-password", {
      body: { identifier: email },
    })
    if (res.status === 429) return { ok: false, code: "rate_limited" }
    // 2xx for every email, with or without an account. Anything else is the
    // backend being unwell, which says nothing about the email either.
    if (res.status >= 200 && res.status < 300) return { ok: true }
    return { ok: false, code: "send_failed" }
  } catch {
    return { ok: false, code: "send_failed" }
  }
}

export async function resetPassword(
  rawToken: string,
  rawEmail: string,
  password: string,
  confirm: string
): Promise<ResetPasswordResult> {
  const token = typeof rawToken === "string" ? rawToken.trim() : ""
  const email = normalizeEmailInput(rawEmail)
  if (!token || !email) return { ok: false, code: "link_missing" }
  const bad = checkNewPassword(password, confirm)
  if (bad) return { ok: false, code: bad }

  try {
    const res = await backendJson("/auth/customer/emailpass/update", {
      body: { email, password },
      headers: { authorization: `Bearer ${token}` },
    })
    if (res.status === 401 || res.status === 403) return { ok: false, code: "link_expired" }
    if (res.status === 429) return { ok: false, code: "rate_limited" }
    if (res.status !== 200 || res.data?.success !== true) return { ok: false, code: "unknown" }
  } catch {
    return { ok: false, code: "unknown" }
  }

  // The password is changed. Sign in with it; if that does not work the buyer
  // is sent to the sign-in form instead, the new password still stands.
  try {
    const login = await backendJson("/auth/customer/emailpass", {
      body: { email, password },
    })
    const sessionToken = login.data?.token as string | undefined
    if (login.status !== 200 || !sessionToken) return { ok: true, signedIn: false }
    await setAuthToken(sessionToken)
    updateTag(await getCacheTag("customers"))
  } catch {
    return { ok: true, signedIn: false }
  }

  // Move the guest cart over, as every other sign-in does; a cart that cannot
  // move must not undo a good sign-in.
  try {
    await transferCart()
  } catch (e) {
    console.error("Cart transfer error:", e)
  }
  return { ok: true, signedIn: true }
}
