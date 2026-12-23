import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { findPartnersForHost } from "../../api/web/storefront/resolve-key"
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
 * link. It is only used to LOOK UP a store we already know. A host that is
 * nobody's store, or not a host at all, gets the main store.
 *
 * 🔴 The link is only ever built on an address WE control: the store's
 * provisioned subdomain (`<handle>.<ROOT_DOMAIN>`), NEVER its custom domain,
 * verified or not. Customer accounts are platform-wide, so a link on a
 * partner's own domain would let whoever holds that domain's DNS point it at
 * their own server, name their store for any customer's email, and collect
 * that customer's reset token: an account takeover. This is deliberately NOT
 * `partnerStorefrontOrigin` (which prefers the custom domain, right for a
 * cart or a feedback link, wrong for a credential).
 *
 * A store asked on its custom domain therefore gets a link on its
 * `<handle>.<ROOT_DOMAIN>` address. That address keeps serving the store: the
 * host lookup matches `storefront_domain` first, and nothing in the storefront
 * or the edge router redirects it to the custom domain (the only host
 * redirects are a custom domain's own www/apex pair).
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
  name?: string | null
} | null

/** The domain our provisioned partner shops live under. */
export const ownRootDomain = (): string =>
  (process.env.ROOT_DOMAIN || "cicilabel.com").trim().toLowerCase()

/**
 * PURE: the store's provisioned address as an https origin, but only when it
 * really is one of ours: exactly `<one label>.<rootDomain>`, the shape
 * provisioning writes. Anything else (a custom domain that found its way into
 * the column, a deeper name, a dev `localhost`, the bare root) is null, and
 * the caller uses the main store.
 */
export const ownStoreOrigin = (
  store: ResetLinkStore,
  rootDomain: string
): string | null => {
  const root = cleanStoreHost(rootDomain)
  const host = cleanStoreHost(store?.storefront_domain)
  if (!root || !host) return null
  const suffix = `.${root}`
  if (!host.endsWith(suffix)) return null
  const label = host.slice(0, -suffix.length)
  if (!label || label.includes(".")) return null
  return `https://${host}`
}

export type CustomerResetOrigin = {
  origin: string
  source: "partner" | "main"
  store_name: string | null
}

/**
 * PURE: the origin a customer's reset link is built on.
 *
 * `store` is the partner row our own lookup found for the requested host, or
 * null. The requested host itself is deliberately not a parameter, and
 * neither is a custom domain: the only addresses this can return are a known
 * store's subdomain of `rootDomain` and the main store's.
 */
export const customerResetOrigin = (input: {
  store: ResetLinkStore
  mainOrigin: string
  rootDomain: string
}): CustomerResetOrigin => {
  const partnerOrigin = ownStoreOrigin(input.store, input.rootDomain)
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
  const rootDomain = ownRootDomain()
  const host = cleanStoreHost(metadata?.[RESET_STORE_HOST_KEY])
  if (!host) return customerResetOrigin({ store: null, mainOrigin, rootDomain })

  let store: ResetLinkStore = null
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const partners = await findPartnersForHost(query, host, [
      "id",
      "name",
      // The column only. Not `custom_domain`, and not
      // `metadata.storefront_domain`, which a partner can write.
      "storefront_domain",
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
  return customerResetOrigin({ store, mainOrigin, rootDomain })
}
