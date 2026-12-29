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
