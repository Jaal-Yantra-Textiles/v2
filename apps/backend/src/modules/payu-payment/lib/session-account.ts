import { payuProviderOptions } from "../../../lib/payu-provider-config"
import { findPartnerPayuAccountByKey } from "./find-partner-account"

export type PayuAccount = { key: string; salt: string; mode?: string }

/**
 * The PayU account a payment session was opened with, to ask PayU about it.
 *
 * Always from the server: a partner session's key only SELECTS that partner's
 * active row (the salt comes from the row, never from the session). Any other
 * session is JYT's, and on a dedicated instance there is no such account.
 */
export async function payuAccountOfSession(
  container: { resolve: (key: string) => any },
  data: Record<string, any> | null | undefined,
  env: Record<string, string | undefined> = process.env
): Promise<{ account: PayuAccount | null; reason?: string }> {
  if (data?.partner_merchant_key) {
    const found = await findPartnerPayuAccountByKey(container, data.partner_merchant_key).catch(
      () => ({ ok: false as const, reason: "missing" as const })
    )
    if (!found.ok) return { account: null, reason: found.reason }
    const { merchant_key, merchant_salt, mode } = found.account
    return { account: { key: merchant_key, salt: merchant_salt, mode } }
  }
  const jyt = payuProviderOptions(env)
  if (!jyt || jyt.partner_credentials_only || !jyt.merchant_key || !jyt.merchant_salt) return { account: null }
  return { account: { key: jyt.merchant_key, salt: jyt.merchant_salt, mode: jyt.mode } }
}
