/**
 * What Settings → Providers says about payments. Read from where payment
 * accounts really live (`partner_payment_config`, managed on the Payment
 * settings screen); nothing about payments is stored in the providers list.
 */
import type { ProviderStatus } from "../modules/socials/lib/partner-providers"
import { isStoreInstance } from "./instance-profile"

const PAYU = "pp_payu_payu"
const STRIPE_PREFIX = "pp_stripe"

export type PaymentAccount = { provider: string; name: string; ready: boolean; mode: "test" | "live" | null }

export async function paymentAccountSummary(
  configs: { listPartnerPaymentConfigs: (filters: any) => Promise<any[]> },
  partnerId: string,
  env: Record<string, string | undefined> = process.env
): Promise<{ mode: "own" | "default"; status: ProviderStatus; accounts: PaymentAccount[] }> {
  const rows = (await configs.listPartnerPaymentConfigs({ partner_id: partnerId, is_active: true })) ?? []
  const accounts: PaymentAccount[] = []
  for (const r of rows) {
    const c = r.credentials ?? {}
    if (r.provider_id === PAYU) {
      accounts.push({
        provider: "payu",
        name: "PayU",
        ready: Boolean(c.merchant_key && (c.merchant_salt_sealed || c.merchant_salt)),
        mode: c.mode === "live" ? "live" : "test",
      })
    } else if (String(r.provider_id).startsWith(STRIPE_PREFIX) && r.connect_account_id) {
      accounts.push({ provider: "stripe", name: "Stripe", ready: r.connect_charges_enabled === true, mode: null })
    }
  }
  if (accounts.length) {
    const mode = accounts.some((a) => a.ready) ? ("own" as const) : ("default" as const)
    return { mode, status: accounts.every((a) => a.ready) ? "own" : "needs_attention", accounts }
  }
  const jytTakesPayments = !isStoreInstance() || Boolean(env.JYT_LINK_PRIVATE_KEY)
  return { mode: "default", status: jytTakesPayments ? "default" : "not_set_up", accounts }
}
