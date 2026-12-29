/**
 * #343 — what the "Dedicated server" settings section shows, worked out on the
 * partner's own instance. Kept apart from the route so it is unit-testable.
 *
 * 🔴 The answer is booleans and labels ONLY. No key, salt, token, bucket
 * secret or env value is ever copied into it, not even masked: the screen
 * needs to say "yours" or "JYT's", never what the secret is. The PayU salt is
 * not even opened here (presence of the sealed field is enough).
 */
import { isSealedSecret } from "../../../../lib/secrets/secret-box"
import { normalizeS3Prefix } from "../../../../lib/file-storage-config"
import { isOwnedBy, pickDefaultAccount } from "../../../../modules/socials/lib/partner-providers"
import { pickPartnerShippingRow } from "../../../../modules/shipping-providers/partner-shipping-account"

export const PAYU_PROVIDER_ID = "pp_payu_payu"
/** The JYT link's fulfillment provider (open PR #3054). Status only, from env. */
export const JYT_LINK_PROVIDER_ID = "jyt-link_jyt-link"
/** The Delhivery fulfillment provider, on the partner's own account (#343). */
export const DELHIVERY_PROVIDER_ID = "delhivery_delhivery"

export type ProviderMode = "own" | "default" | "not_set"

export type DedicatedStatus =
  | { dedicated: false }
  | {
      dedicated: true
      plan: "dedicated"
      partner_id: string
      providers: {
        email: { mode: ProviderMode; label: string | null }
        payments: {
          provider: "payu"
          /** own: the partner's PayU account is saved; not_set: checkout refuses PayU. */
          mode: ProviderMode
          /** Is PayU registered as a payment provider on this instance? */
          registered: boolean
          /** Can this instance seal a salt (ENCRYPTION_KEY set)? */
          can_store_secrets: boolean
          payu_mode: "test" | "live" | null
        }
        files: { mode: ProviderMode; folder: string | null }
        couriers: {
          /** own: the partner's own Delhivery account; default: via JYT (link). */
          mode: ProviderMode
          linked: boolean
          provider_id: string | null
          /** "Your own Delhivery", "Via JYT", or "Not set". */
          label: string
        }
      }
    }

type Deps = {
  partnerId: string
  socials: { listSocialPlatforms: (filters: any, config?: any) => Promise<any[]> }
  paymentConfigs: { listPartnerPaymentConfigs: (filters: any) => Promise<any[]> }
  payments: { listPaymentProviders: (filters: any) => Promise<any[]> }
  env?: Record<string, string | undefined>
}

const has = (v: string | undefined) => typeof v === "string" && v.trim().length > 0

export async function dedicatedStatus(deps: Deps): Promise<DedicatedStatus> {
  const env = deps.env ?? process.env
  const { partnerId } = deps

  // Email: the partner's own Resend row on this instance, else JYT's default.
  const emailRows = await deps.socials
    .listSocialPlatforms({ category: "email", status: "active" })
    .catch(() => [])
  const ownEmail: any = pickDefaultAccount(
    (emailRows || []).filter((r: any) => isOwnedBy(r, partnerId)),
    "email"
  )
  const emailLabel = ownEmail
    ? [ownEmail.name || "Resend", ownEmail.api_config?.from_email]
        .filter((x) => typeof x === "string" && x)
        .join(" · ")
    : null

  // Payments: the partner's own PayU account (partner_payment_config, salt
  // sealed). There is no JYT default on an instance, by founder decision.
  const payuRows = await deps.paymentConfigs
    .listPartnerPaymentConfigs({ partner_id: partnerId, provider_id: PAYU_PROVIDER_ID, is_active: true })
    .catch(() => [])
  const creds = payuRows?.[0]?.credentials
  const payuReady =
    !!creds &&
    has(creds.merchant_key) &&
    (isSealedSecret(creds.merchant_salt_sealed) || has(creds.merchant_salt))
  const payuProviders = await deps.payments
    .listPaymentProviders({ id: [PAYU_PROVIDER_ID] })
    .catch(() => [])
  const registered = (payuProviders || []).some(
    (p: any) => p?.id === PAYU_PROVIDER_ID && p?.is_enabled !== false
  )

  // Files: JYT's bucket, inside this instance's own folder.
  let folder: string | null = null
  try {
    folder = normalizeS3Prefix(env.S3_PREFIX) || null
  } catch {
    folder = null
  }

  // Couriers: the partner's own Delhivery account when they saved one
  // (Settings → Providers → Shipping); else booked through JYT over the JYT
  // link when it is configured; else not set.
  const linked = has(env.JYT_LINK_PRIVATE_KEY) && has(env.JYT_LINK_PARTNER_ID) && has(env.JYT_LINK_URL)
  const shippingRows = await deps.socials
    .listSocialPlatforms({ category: "shipping", status: "active" })
    .catch(() => [])
  const ownDelhiveryRow = pickPartnerShippingRow(
    (shippingRows || []).filter((r: any) => isOwnedBy(r, partnerId)),
    "delhivery"
  )
  const ownDelhivery = !!ownDelhiveryRow?.api_config?.api_key_encrypted

  return {
    dedicated: true,
    plan: "dedicated",
    partner_id: partnerId,
    providers: {
      email: { mode: ownEmail ? "own" : "default", label: emailLabel || null },
      payments: {
        provider: "payu",
        mode: payuReady ? "own" : "not_set",
        registered,
        can_store_secrets: has(env.ENCRYPTION_KEY) || has(env.ENCRYPTION_KEY_V1),
        payu_mode: payuReady ? (creds.mode === "live" ? "live" : "test") : null,
      },
      files: { mode: "default", folder },
      couriers: ownDelhivery
        ? { mode: "own", linked, provider_id: DELHIVERY_PROVIDER_ID, label: "Your own Delhivery" }
        : {
            mode: linked ? "default" : "not_set",
            linked,
            provider_id: linked ? JYT_LINK_PROVIDER_ID : null,
            label: linked ? "Via JYT" : "Not set",
          },
    },
  }
}
