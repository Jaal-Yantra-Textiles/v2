/**
 * Domains under these zones are ours and never served by the bare-domain box.
 */
const OWN_ZONES = ["cicilabel.com", "jaalyantra.com"]

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * The stored forms to look up for a bare domain the apex box was asked about:
 * the domain itself and its www twin. Null when it is not a plausible
 * partner bare domain (blank, has a port or path, starts with www., one of
 * our own zones, or not a valid hostname).
 */
export function apexAllowCandidates(raw: string): string[] | null {
  const domain = (raw || "").trim().toLowerCase().replace(/\.$/, "")
  if (!domain || domain.length > 253) return null
  if (domain.startsWith("www.")) return null
  const labels = domain.split(".")
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null
  if (OWN_ZONES.some((z) => domain === z || domain.endsWith(`.${z}`))) return null
  return [domain, `www.${domain}`]
}
