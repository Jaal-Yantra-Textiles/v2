import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { markSessionRefreshed } from "../../lib/client/session-refresh"
import { queryClient } from "../../lib/query-client"
import type { TwoStepMethod } from "../../lib/two-step"

/**
 * Two-step sign-in (authenticator-app codes) for the person signed in.
 *
 * Status comes from our own `GET /partners/me/two-step`; starting, codes and
 * turning off go to Medusa's `/auth/mfa/*`; the last step of turning it on goes
 * to `POST /partners/me/two-step/confirm`, which also hands back a sign-in
 * token that records the step (otherwise this very session would be refused
 * the moment two-step went on).
 *
 * Plain `sdk.client.fetch` throughout: this app's JS SDK predates `sdk.auth.mfa`.
 */

export type TwoStepStatus = {
  /** False when the server has no key to store authenticator secrets with. */
  available: boolean
  status: "on" | "setting_up" | "off"
  enabled_factor_id: string | null
  pending_factor_id: string | null
}

export type TwoStepSetup = {
  mfa_factor: { id: string; status: string }
  /** The key to type by hand when the QR code cannot be scanned. */
  secret: string
  /** What the QR code encodes. */
  otpauth_url: string
}

const TWO_STEP_QUERY_KEY = ["partner-two-step"] as const

export const useTwoStepStatus = () =>
  useQuery({
    queryKey: TWO_STEP_QUERY_KEY,
    queryFn: async () => {
      const res = await sdk.client.fetch<{ two_step: TwoStepStatus }>("/partners/me/two-step", {
        method: "GET",
      })
      return res.two_step
    },
    // Security state: always ask again when the screen opens.
    staleTime: 0,
  })

const refreshStatus = () => queryClient.invalidateQueries({ queryKey: TWO_STEP_QUERY_KEY })

/**
 * Begin set-up: the server makes a secret and returns it with the QR address.
 * A half-finished earlier attempt is cleared first (the server allows only one
 * at a time, and its secret was never shown again anyway).
 */
export const useStartTwoStep = () =>
  useMutation({
    mutationFn: async ({ label, pendingFactorId }: { label: string; pendingFactorId?: string | null }) => {
      if (pendingFactorId) {
        await sdk.client.fetch(`/auth/mfa/factors/${encodeURIComponent(pendingFactorId)}`, {
          method: "DELETE",
          body: {},
        })
      }
      return sdk.client.fetch<TwoStepSetup>("/auth/mfa/factors", {
        method: "POST",
        // `issuer` and `label` are what the authenticator app shows beside the code.
        body: { provider: "totp", issuer: "JYT Partner", label },
      })
    },
    onSettled: refreshStatus,
  })

/**
 * Finish set-up with the first code from the app. Stores the new sign-in token
 * BEFORE resolving, so nothing can run on the old one in between.
 */
export const useConfirmTwoStep = () =>
  useMutation({
    mutationFn: async ({ factorId, code }: { factorId: string; code: string }) => {
      const res = await sdk.client.fetch<{ recovery_codes: string[]; token: string }>(
        "/partners/me/two-step/confirm",
        { method: "POST", body: { factor_id: factorId, code } }
      )
      if (typeof res?.token !== "string" || !res.token) {
        throw new Error("Two-step sign-in was turned on but no new session came back")
      }
      await sdk.client.setToken(res.token)
      markSessionRefreshed()
      return res.recovery_codes ?? []
    },
    onSettled: refreshStatus,
  })

/**
 * Fresh recovery codes. The old ones stop working.
 *
 * Since Medusa 2.24 the server asks for a current code (authenticator or
 * recovery) before it replaces them, so a stolen session alone cannot mint
 * codes that get past two-step sign-in.
 */
export const useNewRecoveryCodes = () =>
  useMutation({
    mutationFn: async ({ method, code }: { method: TwoStepMethod; code: string }) => {
      const res = await sdk.client.fetch<{ recovery_codes: string[] }>("/auth/mfa/recovery-codes", {
        method: "POST",
        body: { method, code: code.trim() },
      })
      return res.recovery_codes ?? []
    },
  })

/** Turn it off. The server asks for a current code (authenticator or recovery). */
export const useTurnOffTwoStep = () =>
  useMutation({
    mutationFn: ({ factorId, method, code }: { factorId: string; method: TwoStepMethod; code: string }) =>
      sdk.client.fetch(`/auth/mfa/factors/${encodeURIComponent(factorId)}`, {
        method: "DELETE",
        body: { method, code: code.trim() },
      }),
    onSettled: refreshStatus,
  })

/**
 * The second step of signing in: check the code against the challenge the
 * password step returned, and only then store a session.
 *
 * `interimToken` is the token that came back with the challenge. It is sent
 * as this one request's Authorization header and never stored.
 */
export const useVerifyTwoStepChallenge = () =>
  useMutation({
    mutationFn: async ({
      challengeId,
      interimToken,
      method,
      code,
    }: {
      challengeId: string
      interimToken: string
      method: TwoStepMethod
      code: string
    }) => {
      const res = await sdk.client.fetch<{ token?: string }>(
        `/auth/mfa/challenges/${encodeURIComponent(challengeId)}/verify`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${interimToken}` },
          body: { method, code: code.trim() },
        }
      )
      if (typeof res?.token !== "string" || !res.token) {
        throw new Error("The code was accepted but no session came back")
      }
      await sdk.client.setToken(res.token)
      markSessionRefreshed()
    },
  })
