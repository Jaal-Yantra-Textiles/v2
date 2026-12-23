/**
 * "Last seen" in plain words for staff (partner page + partner list).
 * Kept out of `src/lib/partner-presence` so the admin bundle does not pull in
 * the server-side token code.
 */
type DateLike = Date | string | number | null | undefined

const toMs = (value: DateLike): number | null => {
  if (value === null || value === undefined || value === "") return null
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

/** Plain words for staff. `now` is passed in so this stays testable. */
export const describeLastSeen = (
  lastSeenAt: DateLike,
  client: string | null | undefined,
  now: Date = new Date(),
  trackingSince?: string | null
): string => {
  const ms = toMs(lastSeenAt)
  // Never "never": nothing was recorded before tracking began.
  if (ms === null) {
    return trackingSince
      ? `Not seen since tracking began (${trackingSince})`
      : "Not seen since tracking began"
  }
  const minutes = Math.max(0, Math.floor((now.getTime() - ms) / 60000))
  const ago =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${minutes} minute${minutes === 1 ? "" : "s"} ago`
        : minutes < 60 * 24
          ? `${Math.floor(minutes / 60)} hour${Math.floor(minutes / 60) === 1 ? "" : "s"} ago`
          : `${Math.floor(minutes / 1440)} day${Math.floor(minutes / 1440) === 1 ? "" : "s"} ago`
  const label = client === "android" ? "Android" : client === "ios" ? "iPhone" : client === "web" ? "Website" : null
  return label ? `${ago} (${label})` : ago
}

/** Will a phone notification reach anyone? `0` is an answer; missing is not. */
export const describePushDevices = (count: number | null | undefined): string => {
  if (count === null || count === undefined) return "—"
  if (count === 0) return "No phone registered: a push reaches nobody"
  return count === 1 ? "1 phone registered" : `${count} phones registered`
}
