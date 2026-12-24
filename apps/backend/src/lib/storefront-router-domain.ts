/**
 * Is a partner's custom domain served by our store router, and is its DNS
 * right? (#2636 follow-up)
 *
 * Partner stores moved off Vercel to the Cloudflare router (`jyt-sf-router`)
 * in Dec 2026, but their partner rows still say `hosting_provider: vercel`.
 * So the portal's custom-domain card asked Vercel, which no longer serves
 * them: it showed "DNS pending" and told the partner to point the domain back
 * at Vercel (A 76.76.21.21 / CNAME cname.vercel-dns.com). Worse, "Check
 * status" pushed Vercel's DNS into our Cloudflare zone.
 *
 * The live DNS says where a domain is served, so read it first:
 *   - a host CNAMEd to the router origin (mt.cicilabel.com), or a bare domain
 *     on the redirector box (161.33.87.30) → the router serves it;
 *   - a domain in a zone JYT runs (sila.you, cicilabel.com) → the router
 *     serves it and there is nothing for the partner to set.
 * Anything else (the stores still on Vercel, a domain not pointed yet) is left
 * to the hosting provider, as before.
 */
import { promises as dns } from "node:dns"

import type { DnsRecordInstruction } from "../modules/deployment/providers/types"
import { dnsHostLabel, isApexDomain } from "../modules/deployment/providers/types"

/** The router's origin hostname partner `www` records point at. */
export const routerCname = () =>
  (process.env.STOREFRONT_ROUTER_CNAME || "mt.cicilabel.com").toLowerCase().replace(/\.$/, "")

/** The bare-domain redirector (`jyt-apex`, a reserved IP that never changes). */
export const apexRedirectIp = () => process.env.STOREFRONT_APEX_IP || "161.33.87.30"

/** Zones whose DNS JYT itself runs: the partner has nothing to set. */
export const jytManagedZones = (): string[] =>
  (process.env.STOREFRONT_JYT_DNS_ZONES || "sila.you,cicilabel.com")
    .split(",")
    .map((z) => z.trim().toLowerCase())
    .filter(Boolean)

export type DnsLookup = {
  cname: (host: string) => Promise<string[]>
  a: (host: string) => Promise<string[]>
}

const quiet = async (p: Promise<string[]>) => {
  try {
    return await p
  } catch {
    return []
  }
}

export const liveDns: DnsLookup = {
  cname: (h) => quiet(dns.resolveCname(h)),
  a: (h) => quiet(dns.resolve4(h)),
}

export type RouterDomainStatus = {
  /** JYT's own zone: nothing for the partner to do. */
  managed_by_jyt: boolean
  misconfigured: boolean
  configuredBy: "CNAME" | "A" | null
  /** What each host should have; empty for a JYT-run zone. */
  dnsRecords: DnsRecordInstruction[]
}

const norm = (v: string) => v.toLowerCase().replace(/\.$/, "")

const inZone = (host: string, zone: string) => host === zone || host.endsWith(`.${zone}`)

/**
 * The router status of a domain and its www/bare twin, or null when the
 * router does not serve it (ask the hosting provider then).
 */
export async function describeRouterDomain(
  hosts: Array<string | null | undefined>,
  lookup: DnsLookup = liveDns
): Promise<RouterDomainStatus | null> {
  const list = hosts.filter((h): h is string => !!h).map(norm)
  if (!list.length) return null

  const origin = routerCname()
  const apexIp = apexRedirectIp()

  if (list.some((h) => jytManagedZones().some((z) => inZone(h, z)))) {
    const resolved = await Promise.all(list.map((h) => lookup.a(h)))
    const up = resolved.some((ips) => ips.length > 0)
    return { managed_by_jyt: true, misconfigured: !up, configuredBy: null, dnsRecords: [] }
  }

  const seen = await Promise.all(
    list.map(async (host) => {
      const apex = isApexDomain(host)
      if (apex) {
        const ips = await lookup.a(host)
        return { host, apex, ok: ips.includes(apexIp) }
      }
      const targets = (await lookup.cname(host)).map(norm)
      return { host, apex, ok: targets.includes(origin) }
    })
  )

  if (!seen.some((s) => s.ok)) return null

  return {
    managed_by_jyt: false,
    misconfigured: seen.some((s) => !s.ok),
    configuredBy: seen.find((s) => s.ok && !s.apex) ? "CNAME" : "A",
    dnsRecords: seen.map((s) =>
      s.apex
        ? { type: "A", host: "@", value: apexIp }
        : { type: "CNAME", host: dnsHostLabel(s.host), value: origin }
    ),
  }
}
