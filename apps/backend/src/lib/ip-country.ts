/**
 * Country of an IP address, from a small country-only database file.
 *
 * Replaces `geoip-lite`, which kept a city-level database in memory: 139 MB
 * per process (measured on the prod image, 2026-12-26) for one field we read.
 * This file is about 8 MB in memory and is read on the first lookup only.
 *
 * It is the LAST tier for an analytics event's country: a country the
 * storefront sent comes first, then the visitor's timezone
 * (`modules/analytics/country-from-timezone.ts`). It needs no outside
 * service, so it works the same on JYT, on a dedicated instance and on any
 * host. `ANALYTICS_GEOIP=off` skips it.
 *
 * Data: `@ip-location-db/geo-whois-asn-country-mmdb` (CC0, built from the
 * regional internet registries' records; IPv4 and IPv6 in one file). Bump the
 * package to refresh it.
 */
import { readFileSync } from "node:fs"
import { Reader, type Response } from "mmdb-lib"

// `Reader` only accepts MaxMind's own record shapes; this database's records
// carry a flat `country_code`, so it is added on top of the library's type.
type CountryRecord = Response & { country_code?: string }

const DATA_FILE = "@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb"

let reader: Reader<CountryRecord> | null = null

function countryReader(): Reader<CountryRecord> {
  if (!reader) {
    reader = new Reader<CountryRecord>(readFileSync(require.resolve(DATA_FILE)))
  }
  return reader
}

const PRIVATE_V4 = /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/

/** First address of an `X-Forwarded-For` value, without an IPv4 port or IPv6 brackets. */
export function firstForwardedIp(value: string | null | undefined): string | null {
  if (!value) return null
  let ip = String(value).split(",")[0].trim()
  if (!ip) return null
  if (ip.startsWith("[")) ip = ip.slice(1, ip.indexOf("]") > 0 ? ip.indexOf("]") : undefined)
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(":"))
  if (ip.toLowerCase().startsWith("::ffff:")) ip = ip.slice(7)
  return ip || null
}

/** Two-letter country code for an IP (or an `X-Forwarded-For` value), or null. */
export function countryFromIp(ipAddress: string | null | undefined): string | null {
  if (process.env.ANALYTICS_GEOIP === "off") return null
  const ip = firstForwardedIp(ipAddress)
  if (!ip || ip === "::1" || PRIVATE_V4.test(ip)) return null
  try {
    return countryReader().get(ip)?.country_code || null
  } catch {
    return null // not an IP address, or the data file could not be read
  }
}

export function __resetIpCountryReader() {
  reader = null
}
