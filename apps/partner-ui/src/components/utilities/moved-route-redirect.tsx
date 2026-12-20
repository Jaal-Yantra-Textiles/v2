import { Navigate, useLocation } from "react-router-dom"

/**
 * #2944 — a page that moved keeps its old links working.
 *
 * Swaps the `from` prefix of the current path for `to` and keeps the rest of
 * the path, the query string and the hash, so `/payment-submissions/ps_1?x=1`
 * lands on `/settings/payment-submissions/ps_1?x=1`. Old links live in
 * WhatsApp messages, emails and bookmarks, so these redirects stay.
 */
export const movedPath = (
  pathname: string,
  from: string,
  to: string
): string => {
  if (pathname !== from && !pathname.startsWith(`${from}/`)) {
    return to
  }
  const rest = pathname.slice(from.length).replace(/\/$/, "")
  return `${to}${rest}`
}

export const MovedRouteRedirect = ({
  from,
  to,
}: {
  from: string
  to: string
}) => {
  const { pathname, search, hash } = useLocation()
  return <Navigate to={`${movedPath(pathname, from, to)}${search}${hash}`} replace />
}
