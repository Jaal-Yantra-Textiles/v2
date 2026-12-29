import type { TFunction } from "i18next"

import type { PartnerProvider } from "../../../../hooks/api/partner-providers"

/** "Resend · hello@shop.com · …1234". Only the key's last four, as the server sends it. */
export const accountLine = (account: PartnerProvider, t: TFunction): string =>
  [
    account.name,
    account.from_email,
    account.mode === "test" ? t("partner.providers.shipping.modeTest", "Test") : null,
    account.mode === "live" ? t("partner.providers.shipping.modeLive", "Live") : null,
    account.api_key_hint,
  ]
    .filter(Boolean)
    .join(" · ")

/** What the shop runs on once this account is gone. */
export const afterRemoval = (
  account: PartnerProvider,
  { inUse, next, jytDefault }: { inUse: boolean; next?: PartnerProvider; jytDefault: boolean },
  t: TFunction
): string => {
  if (!inUse) return t("partner.providers.remove.notInUse", "It isn't in use, so nothing changes for your shop.")
  if (next) {
    return t("partner.providers.remove.next", "Your shop uses {{account}} from now on.", { account: accountLine(next, t) })
  }
  if (account.category === "email") {
    return t("partner.providers.remove.email", "Your shop's emails go out through JYT again.")
  }
  if (account.category === "shipping") {
    return jytDefault
      ? t("partner.providers.remove.shipping", "New Delhivery parcels are booked on JYT's account again.")
      : t("partner.providers.remove.shippingNone", "Your shop can't price or book Delhivery until you add an account.")
  }
  return t("partner.providers.remove.ai", "Your assistant keeps working without it.")
}
