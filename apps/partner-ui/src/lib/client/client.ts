import Medusa, { FetchError } from "@medusajs/js-sdk"
import type { FetchArgs, FetchInput } from "@medusajs/js-sdk"

import {
  connectInstance,
  getInstanceState,
  INSTANCE_TOKEN_KEY,
  shouldRetryUnreachable,
} from "./instance"
import { mergeOrderLists, routeFor } from "./instance-routes"
import {
  currentPage,
  isMissingRoute,
  isServerNeedsUpdate,
  noteMissingRoute,
  noteRouteAnswered,
  ServerNeedsUpdateError,
} from "./needs-update"

export const backendUrl = __BACKEND_URL__ ?? "/"
const authType = __AUTH_TYPE__ ?? "jwt"
export const jwtTokenStorageKey =
  __JWT_TOKEN_STORAGE_KEY__ || "partner_ui_auth_token"

export const sdk = new Medusa({
  baseUrl: backendUrl,
  auth: {
    type: authType,
    jwtTokenStorageKey,
  },
})

// useful when you want to call the BE from the console and try things out quickly
if (typeof window !== "undefined") {
  ;(window as any).__sdk = sdk
}

// ---------------------------------------------------------------------------
// Dedicated instance (JYT #343): shop calls go to the partner's own backend.
//
// Every hook, `sdk.admin.*` and the promotion client go through
// `sdk.client.fetch`, so this one wrapper decides for all of them. With no
// instance (every partner today) it is a straight pass-through to JYT.
// ---------------------------------------------------------------------------

/** JYT's own fetch, before the wrapper below. */
export const jytFetch = sdk.client.fetch.bind(sdk.client) as typeof sdk.client.fetch

const instanceClients = new Map<string, Medusa>()
const instanceClient = (apiUrl: string) => {
  let client = instanceClients.get(apiUrl)
  if (!client) {
    client = new Medusa({
      baseUrl: apiUrl,
      auth: { type: "jwt", jwtTokenStorageKey: INSTANCE_TOKEN_KEY },
    })
    instanceClients.set(apiUrl, client)
  }
  return client
}

/** What a shop screen gets while the instance is not answering. */
const shopUnavailable = () =>
  new FetchError(
    "Your shop's server isn't answering right now. Designs, runs and payouts still work.",
    "Service Unavailable",
    503
  )

/** Call the instance; a route it is too old to have is said as that, not as a missing record. */
const onInstance = async <T>(input: FetchInput, init?: FetchArgs): Promise<T> => {
  try {
    return await callInstance<T>(input, init)
  } catch (e) {
    throw isMissingRoute(input as string | URL, e) ? new ServerNeedsUpdateError() : e
  }
}

/**
 * Call the instance. A refused token (401) gets a fresh pass from JYT once and
 * one retry; a network failure marks the instance unreachable.
 */
const callInstance = async <T>(input: FetchInput, init?: FetchArgs): Promise<T> => {
  let current = getInstanceState()
  if (shouldRetryUnreachable()) current = await connectInstance(jytFetch as any)
  if (current.status !== "connected") throw shopUnavailable()
  const apiUrl = current.api_url
  try {
    return await instanceClient(apiUrl).client.fetch<T>(input, init)
  } catch (e: any) {
    if (e?.status === 401) {
      const next = await connectInstance(jytFetch as any)
      if (next.status !== "connected") throw shopUnavailable()
      return instanceClient(next.api_url).client.fetch<T>(input, init)
    }
    if (typeof e?.status !== "number") {
      // No HTTP answer at all: the server is down or unreachable.
      void connectInstance(jytFetch as any)
      throw shopUnavailable()
    }
    throw e
  }
}

sdk.client.fetch = (async <T>(input: FetchInput, init?: FetchArgs): Promise<T> => {
  if (getInstanceState().status === "none" || typeof input !== "string" && !(input instanceof URL)) {
    return jytFetch<T>(input, init)
  }
  const route = routeFor(input, (init as any)?.query)
  switch (route) {
    case "jyt":
      return jytFetch<T>(input, init)
    case "instance": {
      const page = currentPage()
      try {
        const answer = await onInstance<T>(input, init)
        noteRouteAnswered(input)
        return answer
      } catch (e) {
        if (isServerNeedsUpdate(e)) noteMissingRoute(input, page)
        throw e
      }
    }
    case "instance-then-jyt":
      try {
        return await onInstance<T>(input, init)
      } catch (e: any) {
        if (e?.status === 404) return jytFetch<T>(input, init)
        throw e
      }
    case "both": {
      const q = ((init as any)?.query ?? {}) as Record<string, unknown>
      const offset = Number(q.offset) || 0
      const limit = Number(q.limit) || 20
      const wide = { ...init, query: { ...q, offset: 0, limit: offset + limit } } as FetchArgs
      const [shop, network] = await Promise.allSettled([
        onInstance<any>(input, wide),
        jytFetch<any>(input, wide),
      ])
      if (network.status === "rejected" && shop.status === "rejected") throw network.reason
      return mergeOrderLists(
        shop.status === "fulfilled" ? shop.value : null,
        network.status === "fulfilled" ? network.value : null,
        offset,
        limit
      ) as T
    }
  }
}) as typeof sdk.client.fetch
