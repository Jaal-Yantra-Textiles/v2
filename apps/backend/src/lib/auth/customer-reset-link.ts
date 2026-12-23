import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { findPartnersForHost } from "../../api/web/storefront/resolve-key"
import { partnerStorefrontOrigin } from "../carts/recovery-link"
import { platformFallbackOrigin } from "../carts/resolve-cart-link"

/**
 * Where a customer's "reset your password" link goes.
 *
 * Until now every customer link went to `cicilabel.com/reset-password`, even
 * for a customer of a partner's store. The storefront that asked now says
 * which address it was asked on (`metadata.store_host` on Medusa's
 * `POST /auth/customer/emailpass/reset-password`), and the link goes back to
 * that store.
 *
 * 🔴 The host in the request is public input: anyone can call that route with
 * any `store_host` and any customer's email. So it is NEVER written into the
 * link. It is only used to LOOK UP a store we already know, and the link is
 * built from that store's own saved address (`partnerStorefrontOrigin`: the
 * verified custom domain, else the provisioned subdomain). A host that is
 * nobody's store, or not a host at all, gets the main store.
 */

/** The request field the storefronts send. */
export const RESET_STORE_HOST_KEY = "store_host"

/**
 * A bare hostname, or null. Lowercased, port dropped. Anything that is not
 * only a hostname (a scheme, a path, `user@`, spaces, a query) is refused
 * outright rather than cleaned up: a value that needed cleaning did not come
 * from our storefront.
 */
export const cleanStoreHost = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null
  const value = raw.trim().toLowerCase()
  if (!value || value.length > 260) return null
  const host = value.replace(/:\d{1,5}$/, "")
  if (host.length > 253) return null
  // Labels of letters, digits and hyphens, joined by dots; at least two labels.
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) {
    return null
  }
  return host
}

export type ResetLinkStore = {
  storefront_domain?: string | null
  custom_domain?: string | null
  custom_domain_verified?: boolean | null
  name?: string | null
} | null

export type CustomerResetOrigin = {
  origin: string
  source: "partner" | "main"
  store_name: string | null
}

/**
 * PURE: the origin a customer's reset link is built on.
 *
 * `store` is the partner row our own lookup found for the requested host, or
 * null. The requested host itself is deliberately not a parameter: the only
 * addresses this can return are a known store's saved address and the main
 * store's.
 */
export const customerResetOrigin = (input: {
  store: ResetLinkStore
  mainOrigin: string
}): CustomerResetOrigin => {
  const partnerOrigin = input.store ? partnerStorefrontOrigin(input.store) : null
  if (partnerOrigin) {
    return {
      origin: partnerOrigin,
      source: "partner",
      store_name: input.store?.name?.trim() || null,
    }
  }
  return {
    origin: input.mainOrigin.trim().replace(/\/+$/, ""),
    source: "main",
    store_name: null,
  }
}

/** PURE: the link itself. Token and email are encoded (`a+b@x.com` survives). */
export const buildResetUrl = (origin: string, token: string, email: string): string =>
  `${origin.replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`

/**
 * Look up the store for the host the storefront named, and answer with the
 * origin to use. Never throws: a failed lookup is the main store, because a
 * customer with a link to the main store can still reset (accounts are shared
 * across stores), and one with no email cannot.
 */
export const resolveCustomerResetOrigin = async (
  container: { resolve: (key: string) => any },
  metadata: Record<string, unknown> | null | undefined
): Promise<CustomerResetOrigin> => {
  const mainOrigin = platformFallbackOrigin()
  const host = cleanStoreHost(metadata?.[RESET_STORE_HOST_KEY])
  if (!host) return customerResetOrigin({ store: null, mainOrigin })

  let store: ResetLinkStore = null
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const partners = await findPartnersForHost(query, host, [
      "id",
      "name",
      "storefront_domain",
      "custom_domain",
      "custom_domain_verified",
    ])
    // One host, one store. Two partners answering to the same host is a data
    // problem, and picking `[0]` would send the link to whichever sorted first.
    store = partners.length === 1 ? partners[0] : null
  } catch (e: any) {
    try {
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        ?.warn?.(`[password-reset] store lookup failed for host ${host}: ${e?.message ?? e}`)
    } catch {}
  }
  return customerResetOrigin({ store, mainOrigin })
}
