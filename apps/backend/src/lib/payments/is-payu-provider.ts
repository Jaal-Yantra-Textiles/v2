/**
 * Is this payment provider PayU, in any of its forms?
 *
 *   • `pp_payu_payu`                      PayU with JYT's or the partner's own keys
 *   • `pp_jyt-link-payu_jyt-link-payu`    PayU on a dedicated instance, done by JYT
 *                                         over the JYT link (#343): no PayU key on
 *                                         the instance
 *
 * 🔴 Matching only `pp_payu` left the JYT-link form out: the buyer paid on PayU,
 * came back to `/store/payu/complete`, and the cart was answered
 * "no PayU session", so the order was never placed.
 */
export const PAYU_PROVIDER_PREFIXES = ["pp_payu", "pp_jyt-link-payu"] as const

export function isPayuProviderId(providerId?: string | null): boolean {
  const id = String(providerId ?? "")
  return PAYU_PROVIDER_PREFIXES.some((p) => id.startsWith(p))
}
