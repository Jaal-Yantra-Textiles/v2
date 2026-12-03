import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { DROPSHIP_PROFILE_TYPE } from "./dropship"

/**
 * #2745 — Medusa lists EVERY option at the cart channel's locations,
 * whatever the items' shipping profiles; only cart completion checks the
 * profiles ("The cart items require shipping profiles that are not satisfied
 * by the current shipping methods"). Once a store sells a drop-shipped item,
 * its buyer would see the store's own options next to the maker's and could
 * pick one that then fails at payment.
 *
 * PURE — when the list includes a drop-ship option, keep only options whose
 * profile a cart item uses. Without one the list is returned untouched, so
 * no other store's checkout changes.
 */
export function filterOptionsForDropship<T extends { shipping_profile_id?: string | null }>(
  options: T[],
  cartProfileIds: string[],
  dropshipProfileIds: Set<string>
): T[] {
  const involved = options.some((o) => o.shipping_profile_id && dropshipProfileIds.has(o.shipping_profile_id))
  if (!involved || !cartProfileIds.length) return options
  const wanted = new Set(cartProfileIds)
  return options.filter((o) => !!o.shipping_profile_id && wanted.has(o.shipping_profile_id))
}

/** GET /store/shipping-options middleware: rewrites the JSON body through the filter. */
export function dropshipShippingOptionsFilter() {
  return (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const cartId = (req.query as any)?.cart_id
    if (!cartId || typeof cartId !== "string") return next()
    const send = res.json.bind(res)
    ;(res as any).json = (body: any) => {
      const options = body?.shipping_options
      if (!Array.isArray(options) || !options.length) return send(body)
      narrow(req, cartId, options)
        .then((kept) => send({ ...body, shipping_options: kept }))
        .catch(() => send(body))
      return res
    }
    next()
  }
}

async function narrow(req: MedusaRequest, cartId: string, options: any[]) {
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const ids = options.map((o) => o.id).filter(Boolean)
  const [{ data: opts }, { data: carts }] = await Promise.all([
    query.graph({
      entity: "shipping_option",
      fields: ["id", "shipping_profile_id", "shipping_profile.type"],
      filters: { id: ids },
    }),
    query.graph({
      entity: "cart",
      fields: ["id", "items.variant.product.shipping_profile.id"],
      filters: { id: cartId },
    }),
  ])
  const profileOf = new Map<string, string>((opts || []).map((o: any) => [o.id, o.shipping_profile_id]))
  const dropship = new Set<string>(
    (opts || []).filter((o: any) => o.shipping_profile?.type === DROPSHIP_PROFILE_TYPE).map((o: any) => o.shipping_profile_id)
  )
  const cartProfiles = (carts?.[0]?.items || [])
    .map((i: any) => i?.variant?.product?.shipping_profile?.id)
    .filter(Boolean)
  const withProfile = options.map((o) => ({ o, shipping_profile_id: profileOf.get(o.id) ?? o.shipping_profile_id ?? null }))
  return filterOptionsForDropship(withProfile, cartProfiles, dropship).map((x) => x.o)
}
