import { isStoreInstance } from "../instance-profile"

/** This server's own public address, for pages it serves and the ways back to them. */
export const backendOrigin = (): string =>
  (process.env.MEDUSA_BACKEND_URL || "https://v3.jaalyantra.com").replace(/\/+$/, "")

/**
 * Where a buyer opens a payment link. JYT's storefront has the page; a
 * dedicated server's storefront does not, and JYT's knows nothing of its
 * orders, so there the server's own hosted page is used.
 */
export function paymentLinkOrigin(): { origin: string; hosted: boolean } {
  const storefront = process.env.MEDUSA_STOREFRONT_URL
  if (!storefront && isStoreInstance()) return { origin: backendOrigin(), hosted: true }
  return { origin: storefront || "https://cicilabel.com", hosted: false }
}
