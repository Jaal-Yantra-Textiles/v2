/**
 * A page of this portal that the shop's own server is too old to answer
 * (JYT #343). The portal is updated more often than a partner's server, so a
 * new page can ask for a route the server does not have. The server then says
 * something misleading: `/partners/email-templates` lands on `/partners/:id`
 * and answers "Partner not found". This tells such an answer from an ordinary
 * "record not found" and remembers which page it happened on.
 */
import { FetchError } from "@medusajs/js-sdk"
import { useSyncExternalStore } from "react"

import { pathOf } from "./instance-routes"

export const NEEDS_UPDATE_MESSAGE = "Your server needs an update for this page"

export class ServerNeedsUpdateError extends FetchError {
  constructor() {
    super(NEEDS_UPDATE_MESSAGE, "Not Found", 404)
    this.name = "ServerNeedsUpdateError"
  }
}

/** By name too: an error can come from another copy of this file (a lazy page). */
export const isServerNeedsUpdate = (e: unknown): boolean =>
  e instanceof ServerNeedsUpdateError || (e as any)?.name === "ServerNeedsUpdateError"

/**
 * PURE: does this answer mean the server has no such route? Three ways it says so:
 *  - `/partners/<page>` taken as a partner id: "Partner not found", or on a
 *    newer server the words of backend `assert-own-partner.ts`;
 *  - any deeper path: the web server's own 404, which has no message of ours
 *    (the SDK then gives the bare status text).
 * A missing record says what is missing, and never counts.
 */
export const isMissingRoute = (input: string | URL, e: any): boolean => {
  if (e?.status !== 404) return false
  const message = String(e.message ?? "").trim()
  if (message.startsWith("This server has no partner page")) return true
  if (message === "" || message === "Not Found") return true
  return message === "Partner not found" && pathOf(input).path.split("/").length === 3
}

/** Missing route -> the portal page that asked for it. Gone once that route answers. */
const missing = new Map<string, string>()
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())

/** Where the portal is now; taken before a call, so a slow answer is not pinned on the next page. */
export const currentPage = () => (typeof window === "undefined" ? "" : (window.location?.pathname ?? ""))

export const noteMissingRoute = (input: string | URL, page: string) => {
  missing.set(pathOf(input).path, page)
  changed()
}
export const noteRouteAnswered = (input: string | URL) => {
  if (missing.size && missing.delete(pathOf(input).path)) changed()
}

export const pageNeedsUpdate = (page: string) => [...missing.values()].includes(page)

/** Re-read on every move too: the caller renders on a location change. */
export const useThisPageNeedsUpdate = (): boolean =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => pageNeedsUpdate(currentPage()),
    () => pageNeedsUpdate(currentPage())
  )
