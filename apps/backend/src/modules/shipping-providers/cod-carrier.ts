/**
 * Founder's rule: a cash-on-delivery parcel always goes on JYT's Delhivery
 * account, so the cash always comes to JYT, which sends the partner their
 * money. True on a dedicated server too: there it is booked over the JYT link,
 * never on the partner's own Delhivery account.
 *
 * No imports: the link schema, the courier code and the providers all read it.
 */
export const COD_CARRIER = "delhivery"

/** Marks a parcel (`fulfillment.data`) that JYT booked for this server over the link. */
export const LINK_VIA = "jyt-link"

type Data = Record<string, any> | null | undefined

/** Was this parcel booked by JYT over the link? Then only JYT can track, print or cancel it. */
export const bookedOverLink = (data: Data): boolean =>
  data?.via === LINK_VIA || data?.provider_refs?.via === LINK_VIA
