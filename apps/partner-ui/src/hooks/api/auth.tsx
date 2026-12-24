import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import { UseMutationOptions, useMutation } from "@tanstack/react-query"
import { sdk } from "../../lib/client"
import { markSessionRefreshed } from "../../lib/client/session-refresh"
import { resendPartnerVerification } from "../../lib/partner-verification"
import { signInOutcome, type TwoStepChallenge } from "../../lib/two-step"
import { clearInstance } from "../../lib/client/instance"

/**
 * The first step passed and a code is owed. `interimToken` only lets the code
 * be checked; it is held in memory by the login screen and never stored.
 */
export type TwoStepPending = {
  challenge: TwoStepChallenge
  interimToken: string
}

export type SignInResult = {
  /** True when the partner's email isn't verified — login is gated (2.16+). */
  verificationRequired: boolean
  /** Set when two-step sign-in is on: NOT signed in until the code is checked. */
  twoStep: TwoStepPending | null
  /** Echoed back so the UI can show "we emailed <email>" / resend. */
  email: string
}

export const useSignInWithEmailPass = (
  options?: UseMutationOptions<
    SignInResult,
    FetchError,
    HttpTypes.AdminSignUpWithEmailPassword
  >
) => {
  return useMutation({
    // Raw login fetch (not sdk.auth.login) so we can see `verification_required`
    // — the SDK swallows it, sets the actorless token, and returns it, which
    // would let an unverified partner "log in" then break. We only persist the
    // token when the email IS verified.
    mutationFn: async (payload) => {
      const res = await sdk.client.fetch<any>("/auth/partner/emailpass", {
        method: "POST",
        body: payload,
      })
      const email = (payload as any).email
      const outcome = signInOutcome(res)
      if (outcome.kind === "verify-email") {
        return { verificationRequired: true, twoStep: null, email }
      }
      // 🔴 A two-step answer carries a token too. It is not a session: it goes
      // to the code screen and is never stored.
      if (outcome.kind === "two-step") {
        return {
          verificationRequired: false,
          twoStep: { challenge: outcome.challenge, interimToken: outcome.token },
          email,
        }
      }
      if (outcome.kind !== "signed-in") {
        throw new Error("Sign-in did not return a session")
      }
      await sdk.client.setToken(outcome.token)
      markSessionRefreshed()
      return { verificationRequired: false, twoStep: null, email }
    },
    onSuccess: (...args) => {
      options?.onSuccess?.(...args)
    },
    ...options,
  })
}

/**
 * Phone login (#2320): phone number + 6-digit PIN for a partner session. The
 * backend refuses numbers with no PIN set and locks a number after 5 wrong PINs.
 */
export const useSignInWithPhonePin = (
  options?: UseMutationOptions<
    { twoStep: TwoStepPending | null },
    FetchError,
    { phone: string; pin: string }
  >
) => {
  return useMutation({
    mutationFn: async (payload) => {
      const res = await sdk.client.fetch<any>("/auth/partner/phone-pin", {
        method: "POST",
        body: payload,
      })
      const outcome = signInOutcome(res)
      // 🔴 Phone + PIN is the same person as email + password, so two-step
      // sign-in applies here too. The token in that answer is not a session.
      if (outcome.kind === "two-step") {
        return { twoStep: { challenge: outcome.challenge, interimToken: outcome.token } }
      }
      if (outcome.kind !== "signed-in") {
        throw new Error("Phone login did not return a session")
      }
      await sdk.client.setToken(outcome.token)
      markSessionRefreshed()
      return { twoStep: null }
    },
    ...options,
  })
}

/**
 * Resend the verification email for an unverified partner. Re-logs-in to mint a
 * fresh actorless token, then requests a new code (see `resendPartnerVerification`).
 * Returns false when the identity is already verified (the user can just sign in).
 */
export const useResendPartnerVerification = (
  options?: UseMutationOptions<
    boolean,
    FetchError,
    { email: string; password: string }
  >
) => {
  return useMutation({
    mutationFn: ({ email, password }) =>
      resendPartnerVerification(email, password),
    ...options,
  })
}

export const useSignUpWithEmailPass = (
  options?: UseMutationOptions<
    string,
    FetchError,
    HttpTypes.AdminSignInWithEmailPassword
  >
) => {
  return useMutation({
    mutationFn: (payload) => sdk.auth.register("partner", "emailpass", payload),
    onSuccess: (...args) => {
      options?.onSuccess?.(...args)
    },
    ...options,
  })
}

export const useResetPasswordForEmailPass = (
  options?: UseMutationOptions<void, FetchError, { email: string }>
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.auth.resetPassword("partner", "emailpass", {
        identifier: payload.email,
      }),
    onSuccess: (...args) => {
      options?.onSuccess?.(...args)
    },
    ...options,
  })
}

export const useLogout = (options?: UseMutationOptions<void, FetchError>) => {
  return useMutation({
    mutationFn: async () => {
      try {
        await sdk.auth.logout()
      } finally {
        // The shop's own server (#343) is signed out with JYT.
        clearInstance()
      }
    },
    ...options,
  })
}

export const useUpdateProviderForEmailPass = (
  token: string,
  options?: UseMutationOptions<void, FetchError, HttpTypes.AdminUpdateProvider>
) => {
  return useMutation({
    mutationFn: (payload) =>
      sdk.auth.updateProvider("partner", "emailpass", payload, token),
    onSuccess: (...args) => {
      options?.onSuccess?.(...args)
    },
    ...options,
  })
}
