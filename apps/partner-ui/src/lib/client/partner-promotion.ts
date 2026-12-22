import { sdk } from "./client"

/**
 * The promotion screens were copied from the admin and called the admin API,
 * which refuses a partner's sign-in, so none of them worked. The server now
 * mirrors those routes under `/partners/promotions` (each scoped to the
 * partner's own coupons, each coupon limited to the partner's own store).
 *
 * This is the SDK's own promotion client with one change: where it sends the
 * request. Same methods, same shapes, so the screens need no other edit and
 * cannot drift from the SDK.
 */
export const toPartnerPromotionPath = (path: string): string =>
  path.replace(/^\/admin\/promotions(?=\/|\?|$)/, "/partners/promotions")

type PromotionClient = typeof sdk.admin.promotion

const PromotionCtor = (sdk.admin.promotion as any).constructor as new (client: any) => PromotionClient

export const partnerPromotion: PromotionClient = new PromotionCtor({
  fetch: (path: string, init?: any) => sdk.client.fetch(toPartnerPromotionPath(path), init),
})
