import { readPayuSalt } from "../../partner-payment-config/lib/credentials"
import { PAYU_CONFIG_PROVIDER_ID } from "./resolve-partner-creds"

/**
 * Find the partner's own PayU account a PayU payload belongs to, by the
 * merchant `key` PayU puts in every payload.
 *
 * The key is a public identifier (PayU's checkout form carries it to the
 * buyer's browser), so it only SELECTS the account. It proves nothing: the
 * caller must still check the payload hash with the salt this returns, and
 * ask PayU's verify_payment before acting.
 *
 * Refuses rather than guesses:
 *  - no active row with that key           → "missing"
 *  - the key on more than one partner's row → "duplicate" (we cannot tell
 *    which partner's salt to check with, or whose order it is)
 *  - a row with no usable salt              → "no_salt"
 *
 * Must run in a request/job scope (needs the partner_payment_config module):
 * never inside the PayU provider's isolated container.
 */
export type PartnerPayuAccount = {
  partner_id: string
  config_id: string
  merchant_key: string
  merchant_salt: string
  mode?: "test" | "live"
}

export type FindPartnerPayuAccountResult =
  | { ok: true; account: PartnerPayuAccount }
  | { ok: false; reason: "no_key" | "missing" | "duplicate" | "no_salt" }

export async function findPartnerPayuAccountByKey(
  scope: { resolve: (key: string) => any },
  merchantKey: unknown
): Promise<FindPartnerPayuAccountResult> {
  const key = typeof merchantKey === "string" ? merchantKey.trim() : ""
  if (!key) return { ok: false, reason: "no_key" }

  const service = scope.resolve("partner_payment_config")
  const rows: any[] =
    (await service.listPartnerPaymentConfigs({
      provider_id: PAYU_CONFIG_PROVIDER_ID,
      is_active: true,
    })) ?? []

  // The key sits inside the `credentials` json, so match it here. The
  // is_active check is repeated on purpose: an inactive row never counts.
  const matches = rows.filter(
    (r) =>
      r?.is_active !== false &&
      r?.provider_id === PAYU_CONFIG_PROVIDER_ID &&
      String(r?.credentials?.merchant_key ?? "").trim() === key
  )
  if (!matches.length) return { ok: false, reason: "missing" }

  const partners = new Set(matches.map((r) => r.partner_id))
  if (partners.size > 1) return { ok: false, reason: "duplicate" }

  // One partner, possibly more than one active row (a re-save): every row
  // must agree on the salt, else we cannot say which one signs.
  const salts = new Set(matches.map((r) => safeSalt(r.credentials)))
  if (salts.size > 1) return { ok: false, reason: "duplicate" }
  const row = matches[0]
  const salt = safeSalt(row.credentials)
  if (!salt) return { ok: false, reason: "no_salt" }

  return {
    ok: true,
    account: {
      partner_id: row.partner_id,
      config_id: row.id,
      merchant_key: key,
      merchant_salt: salt,
      mode: row.credentials?.mode,
    },
  }
}

/** The plain salt, or "" when none is stored or the sealed one won't open. */
function safeSalt(credentials: any): string {
  try {
    return readPayuSalt(credentials) || ""
  } catch {
    return ""
  }
}
