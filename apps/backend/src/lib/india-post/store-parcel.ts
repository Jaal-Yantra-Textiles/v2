/**
 * India Post on a shopper's order. Shoppers see the public price, or no India
 * Post at all; and nothing is booked by a machine: JYT's team books each parcel
 * by hand, never on the contract wallet (founder, 2026-12-29).
 */
export const INDIA_POST_STORE_PROVIDER = "india-post_india-post"

type Env = Record<string, string | undefined>

/**
 * The provider's options, or null when it is not registered. Never on a
 * partner's dedicated server: the relay key is JYT's. Keep this file free of
 * imports: medusa-config loads it at boot.
 */
export const indiaPostStoreProviderOptions = (env: Env = process.env): Record<string, never> | null =>
  env.JYT_INSTANCE_PROFILE !== "store" && env.INDIA_POST_API_URL?.trim() && env.INDIA_POST_API_KEY?.trim() ? {} : null

/** Whether a NEW store gets the option by itself. Off until the founder says how these are booked. */
export const indiaPostOnNewStores = (env: Env = process.env) => env.INDIA_POST_STORE_ORDERS === "1"

/** Handed to JYT, and no article number yet. */
export const isBeingBooked = (fulfillment: { data?: any; canceled_at?: unknown } | null | undefined): boolean =>
  !!fulfillment &&
  !fulfillment.canceled_at &&
  fulfillment.data?.booked_by === "jyt_team" &&
  !fulfillment.data?.waybill

/** The checkout option for one location. The suffix keeps the type code unique. */
export const indiaPostStoreOption = (suffix: string) => ({
  name: `India Post · ${suffix}`,
  provider_id: INDIA_POST_STORE_PROVIDER,
  price_type: "calculated" as const,
  type: { label: "India Post", description: "India Post Speed Post, paid online", code: `india-post-${suffix}` },
  data: {},
  prices: [],
})
