import { sdk } from "./client"

/**
 * The SDK's own campaign client, sent to `/partners/campaigns`, for the same
 * reason and in the same way as `partner-promotion.ts`: the screens are the
 * admin's, and the admin API refuses a partner's sign-in.
 */
export const toPartnerCampaignPath = (path: string): string =>
  path.replace(/^\/admin\/campaigns(?=\/|\?|$)/, "/partners/campaigns")

type CampaignClient = typeof sdk.admin.campaign

const CampaignCtor = (sdk.admin.campaign as any).constructor as new (client: any) => CampaignClient

export const partnerCampaign: CampaignClient = new CampaignCtor({
  fetch: (path: string, init?: any) => sdk.client.fetch(toPartnerCampaignPath(path), init),
})

/** What becomes of a deleted campaign's coupons. The server asks for it when the campaign limited them. */
export type CouponsOnDelete = "keep" | "stop"

/** The SDK's delete has no such choice, so this one is sent by hand. */
export const deletePartnerCampaign = (id: string, coupons?: CouponsOnDelete) =>
  sdk.client.fetch<{ id: string; object: "campaign"; deleted: boolean }>(`/partners/campaigns/${id}`, {
    method: "DELETE",
    query: coupons ? { coupons } : undefined,
  })
