type Limited = {
  starts_at?: string | null
  ends_at?: string | null
  budget?: { limit?: number | null } | null
}

/** Does this campaign hold its coupons back? The server asks the same question before a delete. */
export const campaignLimits = (campaign: Limited, now = new Date()): boolean =>
  !!campaign.ends_at ||
  (!!campaign.starts_at && new Date(campaign.starts_at) > now) ||
  (campaign.budget?.limit !== null && campaign.budget?.limit !== undefined)

/** Out of the campaign, its budget and dates no longer apply to the coupon. */
export const removeText = (campaign: Limited, count: number) => {
  const coupons = count === 1 ? "The coupon" : `The ${count} coupons`
  const works = count === 1 ? "keeps" : "keep"
  return campaignLimits(campaign)
    ? `${coupons} ${works} working, but without this campaign's budget and dates: buyers can use ${count === 1 ? "it" : "them"} with no limit. Switch ${count === 1 ? "it" : "them"} off first if you do not want that.`
    : `${coupons} ${works} working on your store as before.`
}
