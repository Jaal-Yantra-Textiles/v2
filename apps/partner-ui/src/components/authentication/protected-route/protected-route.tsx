import { Spinner } from "@medusajs/icons"
import { useEffect, useState } from "react"
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom"
import { backendUrl } from "../../../lib/client/client"
import { useMe } from "../../../hooks/api/users"
import { endPartnerSession, queryClient } from "../../../lib/query-client"
import {
  isRefreshDue,
  markSessionRefreshed,
  refreshPartnerSession,
} from "../../../lib/client/session-refresh"
import { isTwoStepRequired } from "../../../lib/two-step"
import { SearchProvider } from "../../../providers/search-provider/search-provider"
import { SidebarProvider } from "../../../providers/sidebar-provider"
import { jytFetch } from "../../../lib/client/client"
import { connectInstance } from "../../../lib/client/instance"

// Must match the SDK's jwtTokenStorageKey in lib/client/client.ts. The
// Medusa SDK reads its bearer token from this localStorage key on every
// request, so writing it here gives us an authenticated session as soon
// as we strip the wa_token from the URL.
const JWT_TOKEN_STORAGE_KEY =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (typeof __JWT_TOKEN_STORAGE_KEY__ !== "undefined" && __JWT_TOKEN_STORAGE_KEY__) ||
  "partner_ui_auth_token"

type WaAuthResponse = {
  token: string
  partner_id: string
  partner_name?: string
  redirect: string
  type: string
  run_id: string | null
}

type WaExchange =
  /** Signed in: go to `redirect`. */
  | { kind: "signed-in"; redirect: string }
  /**
   * The account has two-step sign-in on, so the link alone signs nobody in.
   * `redirect` is where the link pointed: the login page sends them on there.
   */
  | { kind: "two-step"; redirect: string | null }
  | { kind: "failed" }

/**
 * Exchange a WhatsApp deep-link token for a Medusa partner session bearer.
 * Stores the bearer in localStorage (same key the SDK reads from) so
 * subsequent useMe() / useQuery() calls are authenticated.
 *
 * On failure the caller falls through to the normal /login redirect.
 */
async function exchangeWaToken(waToken: string): Promise<WaExchange> {
  try {
    const url = new URL(`${backendUrl.replace(/\/$/, "")}/partners/wa-auth`)
    url.searchParams.set("wa_token", waToken)
    const resp = await fetch(url.toString(), { credentials: "include" })
    if (!resp.ok) {
      const refusal = await resp.json().catch(() => null)
      if (isTwoStepRequired(refusal)) {
        return {
          kind: "two-step",
          redirect: typeof refusal?.redirect === "string" ? refusal.redirect : null,
        }
      }
      return { kind: "failed" }
    }
    const data = (await resp.json()) as WaAuthResponse
    if (!data?.token) return { kind: "failed" }
    window.localStorage.setItem(JWT_TOKEN_STORAGE_KEY, data.token)
    markSessionRefreshed()
    return { kind: "signed-in", redirect: data.redirect || "/" }
  } catch {
    return { kind: "failed" }
  }
}

export const ProtectedRoute = () => {
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  const waToken = params.get("wa_token")

  // While exchanging a wa_token we hold the auth check open so the
  // ProtectedRoute doesn't flicker through the /login redirect on the
  // first paint. State is null when there's nothing to exchange.
  const [waExchangeState, setWaExchangeState] = useState<
    "pending" | "done" | "failed" | "two-step" | null
  >(waToken ? "pending" : null)
  // Where a WhatsApp link pointed, for an account that must sign in first.
  const [twoStepDestination, setTwoStepDestination] = useState<string | null>(null)

  useEffect(() => {
    if (!waToken) return
    let cancelled = false
    ;(async () => {
      const outcome = await exchangeWaToken(waToken)
      if (cancelled) return
      if (outcome.kind === "two-step") {
        const destination = outcome.redirect || location.pathname
        // Already signed in on this browser (with their code)? Then the link
        // is just a link: go where it points and let `me` vouch for the session.
        if (window.localStorage.getItem(JWT_TOKEN_STORAGE_KEY)) {
          setWaExchangeState("done")
          navigate(destination, { replace: true })
          return
        }
        // Otherwise say why they are on the login page, and remember where
        // they were going. Rendered below as ONE redirect: asking `me` first
        // would 401 and send them to a login page that explains nothing.
        setTwoStepDestination(destination)
        setWaExchangeState("two-step")
        return
      }
      const redirect = outcome.kind === "signed-in" ? outcome.redirect : null
      if (redirect) {
        // Strip the wa_token from the URL so it doesn't leak via shares
        // and so a refresh doesn't re-run the exchange. Use replace so
        // the back button doesn't return to the token URL.
        // useMe() is invalidated to pick up the new bearer.
        queryClient.invalidateQueries({ queryKey: ["users", "me"] })
        setWaExchangeState("done")
        navigate(redirect, { replace: true })
      } else {
        setWaExchangeState("failed")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [waToken, navigate])

  // Renew the bearer before the first `me` call when it is more than 6 h old,
  // so a partner returning after a day (or up to 30) isn't sent to /login by an
  // expired token. Only a refused renewal ends the session; a network error
  // keeps it and lets `me` decide.
  const [refreshing, setRefreshing] = useState(() => !waToken && isRefreshDue())

  useEffect(() => {
    if (!refreshing) return
    let cancelled = false
    refreshPartnerSession().then((outcome) => {
      if (cancelled) return
      if (outcome === "rejected") {
        endPartnerSession()
        return
      }
      setRefreshing(false)
    })
    return () => {
      cancelled = true
    }
  }, [refreshing])

  // Renew again when the partner comes back to a tab left open for hours.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !isRefreshDue()) return
      refreshPartnerSession().then((outcome) => {
        if (outcome === "rejected") {
          endPartnerSession()
        }
      })
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [])

  // #343: where does this partner's shop live? Asked once per load, after the
  // bearer is fresh and before any screen fetches, so shop screens never
  // flash JYT's data for a store that lives on its own server.
  const [connecting, setConnecting] = useState(true)
  const sessionReady =
    waExchangeState !== "pending" && waExchangeState !== "two-step" && !refreshing
  useEffect(() => {
    if (!sessionReady) return
    let cancelled = false
    connectInstance(jytFetch as any).finally(() => {
      if (!cancelled) setConnecting(false)
    })
    return () => {
      cancelled = true
    }
  }, [sessionReady])

  const { user, isLoading } = useMe({
    // Skip the `me` query while we're still exchanging the wa_token or
    // renewing the bearer — it would 401 on the first paint and trigger the
    // login redirect.
    enabled: sessionReady && !connecting,
  })

  if (waExchangeState === "two-step") {
    // The wa_token is dropped from the address on the way.
    return (
      <Navigate
        to="/login?two_step=1"
        state={{ from: { pathname: twoStepDestination || "/" } }}
        replace
      />
    )
  }

  if (waExchangeState === "pending" || refreshing || connecting || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="text-ui-fg-interactive animate-spin" />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return (
    <SidebarProvider>
      <SearchProvider>
        <Outlet />
      </SearchProvider>
    </SidebarProvider>
  )
}

