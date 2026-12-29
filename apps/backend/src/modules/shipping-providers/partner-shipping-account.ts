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
 *  - On JYT (profile `full`) partner-owned rows are skipped by every reader
 *    that looks for JYT's account, so a partner's token is never used for JYT's
 *    own bookings. The partner's own shop orders reach it through
 *    `src/lib/partner-courier-account.ts` only.
 *
 * Small helpers without a container: the Delhivery fulfillment provider and
 * the resolver both use them.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { isPartnerOwnedPlatform, isRetiredAccount, orderAccounts } from "../socials/lib/partner-providers"
import { isCodOrder } from "./shiprocket/payment-mode"

/** Marks a drop-ship point; the same key as `lib/dropship.ts` (a test holds them equal). */
export const DROPSHIP_POINT_KEY = "dropship_supplier_partner_id"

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

/** The partner's shipping account in use for a carrier (their default one), or null. */
export function pickPartnerShippingRow(rows: any[] | null | undefined, carrier: string): any | null {
  const id = String(carrier || "").toLowerCase()
  return (
    orderAccounts(
      (rows || []).filter(
        (r: any) =>
          r?.category === "shipping" &&
          (r?.status ?? "active") === "active" &&
          !isRetiredAccount(r) &&
          isPartnerOwnedPlatform(r) &&
          providerOf(r) === id
      )
    )[0] ?? null
  )
}

/**
 * The mark a parcel booked on a partner's own account carries, inside
 * `fulfillment.data.provider_refs`: the id of that account's row. Label,
 * pickup, tracking and cancelling all follow it, so a parcel is always handled
 * on the account that booked it, also after the partner switches accounts.
 * No mark = booked on JYT's account.
 */
export const PARTNER_ACCOUNT_REF = "partner_account_id"

/** The account a parcel was booked on, or null for JYT's. */
export function partnerAccountIdOf(data?: Record<string, any> | null): string | null {
  const id = data?.provider_refs?.[PARTNER_ACCOUNT_REF] ?? data?.[PARTNER_ACCOUNT_REF]
  return typeof id === "string" && id ? id : null
}

export const OWN_ACCOUNT_UNUSABLE =
  "Your Delhivery account can't be used: its key is missing or can't be read. Open Settings → Providers and replace the key. Nothing was booked."

export const BOOKING_ACCOUNT_GONE =
  "This parcel was booked on a Delhivery account that is no longer saved here. Track or cancel it in that Delhivery account."

type Encryption = { decrypt: (enc: any) => string | Promise<string> }

/**
 * The token of the account a parcel was booked on. Never another account's:
 * a missing or unreadable one is an error, not a reason to try JYT's.
 */
export async function delhiveryAccountById(
  socials: Socials | undefined,
  encryption: Encryption | undefined,
  id: string
): Promise<DelhiveryAccount> {
  const [row] = (await socials?.listSocialPlatforms({ id })) ?? []
  const ok =
    row && row.id === id && row.category === "shipping" && isPartnerOwnedPlatform(row) && providerOf(row) === "delhivery"
  const account = ok
    ? await delhiveryAccountFromRow(row, encryption ? (enc) => encryption.decrypt(enc) : undefined)
    : null
  if (!account) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, BOOKING_ACCOUNT_GONE)
  return account
}

/**
 * PURE. May this shop order go on the partner's own courier account?
 *  - Cash on delivery: no. The courier pays the cash to the account that
 *    booked the parcel, and JYT's books expect it on JYT's.
 *  - Sent from another maker's address (drop-ship): no. That maker books it.
 */
export function mayUseOwnCourierAccount(input: {
  order?: { metadata?: Record<string, any> | null } | null
  location?: { metadata?: Record<string, any> | null } | null
}): boolean {
  if (isCodOrder(input.order)) return false
  if (input.location?.metadata?.[DROPSHIP_POINT_KEY]) return false
  return true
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
