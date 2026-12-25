/**
 * #343 — a partner's own courier account on their dedicated instance.
 *
 * The partner saves it in the portal (Settings → Providers → Shipping, signed
 * into their instance). It is a `SocialPlatform` row of category `shipping`
 * with `metadata.partner_id` set and the token sealed in `api_key_encrypted`
 * (see socials/lib/partner-providers.ts).
 *
 *  - On a dedicated instance (profile `store`) that row is the ONLY source of
 *    Delhivery credentials: no env token, no JYT row. Without it, pricing and
 *    booking refuse with `DELHIVERY_NOT_SET_UP`.
 *  - On JYT (profile `full`) partner-owned rows are skipped by every courier
 *    reader, so a partner's token is never used for JYT's own bookings.
 *
 * Pure helpers, no module imports: the Delhivery fulfillment provider and the
 * resolver both use them.
 */
import { isPartnerOwnedPlatform } from "../socials/lib/partner-providers"

export const DELHIVERY_NOT_SET_UP =
  "Delhivery isn't set up on this store yet: add your account in Settings → Providers"

/** True on a partner's dedicated instance. Read on every call so tests can flip it. */
export function onStoreInstance(env: Record<string, string | undefined> = process.env): boolean {
  return env.JYT_INSTANCE_PROFILE === "store"
}

const providerOf = (row: any): string => {
  const cfg = (row?.api_config as Record<string, any>) || {}
  return String(cfg.provider_type || cfg.provider || row?.name || "").toLowerCase()
}

/** The partner's active shipping row for a carrier, newest first, or null. */
export function pickPartnerShippingRow(rows: any[] | null | undefined, carrier: string): any | null {
  const id = String(carrier || "").toLowerCase()
  const matches = (rows || []).filter(
    (r: any) =>
      r?.category === "shipping" &&
      (r?.status ?? "active") === "active" &&
      isPartnerOwnedPlatform(r) &&
      providerOf(r) === id
  )
  matches.sort((a: any, b: any) =>
    String(b?.updated_at ?? b?.created_at ?? "").localeCompare(String(a?.updated_at ?? a?.created_at ?? ""))
  )
  return matches[0] ?? null
}

export type DelhiveryAccount = { api_token: string; sandbox: boolean }

type Decrypt = (enc: any) => string | Promise<string>

/** The token and test/live choice saved on a partner's Delhivery row, or null. */
export async function delhiveryAccountFromRow(
  row: any,
  decrypt?: Decrypt
): Promise<DelhiveryAccount | null> {
  if (!row) return null
  const cfg = (row.api_config as Record<string, any>) || {}
  let token: string | undefined
  if (cfg.api_key_encrypted && decrypt) {
    try {
      const plain = await decrypt(cfg.api_key_encrypted)
      if (typeof plain === "string" && plain.length) token = plain
    } catch {
      token = undefined
    }
  }
  if (!token) return null
  return { api_token: token, sandbox: cfg.mode === "test" }
}

type Socials = { listSocialPlatforms: (filters: any, config?: any) => Promise<any[]> }

/** The partner's Delhivery account on this instance, read from the database. */
export async function findPartnerDelhiveryAccount(
  socials: Socials | undefined,
  decrypt: Decrypt | undefined
): Promise<DelhiveryAccount | null> {
  if (!socials) return null
  const rows = await socials.listSocialPlatforms({ category: "shipping", status: "active" })
  return delhiveryAccountFromRow(pickPartnerShippingRow(rows, "delhivery"), decrypt)
}
