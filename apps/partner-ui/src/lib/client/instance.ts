/**
 * The partner's dedicated instance, if they have one (JYT #343).
 *
 * After sign-in the portal asks JYT where the partner's shop lives
 * (`GET /partners/me/instance`). For almost every partner the answer is
 * "here" and nothing in the portal changes. For a partner on the dedicated
 * plan it names their instance and hands a one-minute pass, which the portal
 * swaps there (`POST /partners/sso/exchange`) for that instance's own token.
 * From then on shop calls go to the instance (see instance-routes.ts).
 *
 * The partner never signs in to the instance: a new pass is fetched whenever
 * its token is refused, and on every load of the portal.
 */
import { useSyncExternalStore } from "react"

export type InstanceState =
  | { status: "none" }
  | { status: "connected"; api_url: string }
  | { status: "unreachable"; api_url: string }

export const INSTANCE_TOKEN_KEY = "partner_ui_instance_token"

type JytFetch = <T>(input: string, init?: any) => Promise<T>

let state: InstanceState = { status: "none" }
const listeners = new Set<() => void>()

const setState = (next: InstanceState) => {
  state = next
  listeners.forEach((l) => l())
}

export const getInstanceState = (): InstanceState => state

export const useInstanceState = (): InstanceState =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getInstanceState,
    getInstanceState
  )

const writeToken = (token: string | null) => {
  try {
    if (token) window.localStorage.setItem(INSTANCE_TOKEN_KEY, token)
    else window.localStorage.removeItem(INSTANCE_TOKEN_KEY)
  } catch {
    // Storage blocked: the token then lives only as long as the SDK holds it.
  }
}

export const readInstanceToken = (): string | null => {
  try {
    return window.localStorage.getItem(INSTANCE_TOKEN_KEY)
  } catch {
    return null
  }
}

/** Sign-out: forget the instance and its token. */
export const clearInstance = () => {
  writeToken(null)
  setState({ status: "none" })
}

let inFlight: Promise<InstanceState> | null = null
let lastAttemptAt = 0

/** While the instance is unreachable, try it again at most this often. */
export const RETRY_UNREACHABLE_MS = 30 * 1000

export const shouldRetryUnreachable = (now = Date.now()) =>
  state.status === "unreachable" && now - lastAttemptAt >= RETRY_UNREACHABLE_MS

/**
 * Ask JYT where the shop lives and, when it is an instance, get a token there.
 * Concurrent callers share one attempt. Never throws.
 *
 * - JYT says "here" (or is too old to know the route): `none`.
 * - The instance took the pass: `connected`.
 * - The instance did not answer, or refused: `unreachable` (shop screens then
 *   say so; network screens keep working on JYT).
 * - JYT itself failed: the previous state is kept, so a blip on JYT does not
 *   send shop calls to the wrong place.
 */
export const connectInstance = (jytFetch: JytFetch): Promise<InstanceState> => {
  if (inFlight) return inFlight
  lastAttemptAt = Date.now()
  inFlight = (async () => {
    let answer: { instance: { api_url: string } | null; pass?: string } | null = null
    try {
      answer = await jytFetch<any>("/partners/me/instance", { method: "GET" })
    } catch (e: any) {
      // A JYT without the route yet answers 404: nobody has an instance.
      if (e?.status === 404) {
        setState({ status: "none" })
      }
      return state
    }

    const apiUrl = answer?.instance?.api_url?.replace(/\/+$/, "")
    if (!apiUrl || !answer?.pass) {
      writeToken(null)
      setState({ status: "none" })
      return state
    }

    try {
      const res = await fetch(`${apiUrl}/partners/sso/exchange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pass: answer.pass }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || typeof data?.token !== "string") {
        setState({ status: "unreachable", api_url: apiUrl })
        return state
      }
      writeToken(data.token)
      setState({ status: "connected", api_url: apiUrl })
    } catch {
      setState({ status: "unreachable", api_url: apiUrl })
    }
    return state
  })().finally(() => {
    inFlight = null
  })
  return inFlight
}

/** Tests only. */
export const __setInstanceState = (next: InstanceState) => setState(next)
