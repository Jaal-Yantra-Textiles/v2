/**
 * A session opened with Google or Facebook works only in the store it was
 * opened in (see identity.ts). Sessions by emailed code or password carry no
 * store and pass through unchanged.
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export type SessionStoreScope = { store_id: string; sales_channel_ids: string[] }

/** The store a token is bound to. Read before the signature is checked: a changed claim fails that check later. */
export function storeOfToken(authorization: unknown): string | null {
  const token = typeof authorization === "string" ? authorization.match(/^Bearer\s+(\S+)$/i)?.[1] : null
  if (!token) return null
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf-8"))
    const id = claims?.app_metadata?.jyt_store_id
    return typeof id === "string" && id ? id : null
  } catch {
    return null
  }
}

export const sessionStoreScope = (req: any): SessionStoreScope | null => req?.social_store_scope ?? null

export async function keepSocialSessionInItsStore(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  // Either one can be what the route signs the shopper in with, so both count.
  const bound = [
    ...new Set([(req as any).session?.auth_context?.app_metadata?.jyt_store_id, storeOfToken(req.headers.authorization)].filter(Boolean)),
  ] as string[]
  if (!bound.length) return next()

  try {
    const channels: string[] = (req as any).publishable_key_context?.sales_channel_ids ?? []
    const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: stores } = channels.length
      ? await query.graph({ entity: "stores", fields: ["id"], filters: { default_sales_channel_id: channels } })
      : { data: [] }
    if (bound.length > 1 || !(stores ?? []).some((s: any) => s?.id === bound[0])) {
      return res.status(401).json({ type: "unauthorized", message: "You are signed in at another store. Please sign in here." })
    }
    const scope: SessionStoreScope = { store_id: bound[0], sales_channel_ids: channels }
    ;(req as any).social_store_scope = scope
    if (/\/store\/customers\/me\/?$/.test(req.path || "") || /^\/store\/customers\/me\/?(\?|$)/.test(req.originalUrl)) {
      onlyThisStoresOrders(req, res, scope)
    }
    next()
  } catch (e) {
    next(e as any)
  }
}

/** `GET /store/customers/me?fields=*orders` carries orders of every store. */
function onlyThisStoresOrders(req: MedusaRequest, res: MedusaResponse, scope: SessionStoreScope) {
  const send = res.json.bind(res)
  ;(res as any).json = (body: any) => {
    const orders: any[] | undefined = Array.isArray(body?.customer?.orders) ? body.customer.orders : undefined
    if (!orders?.length) return send(body)
    const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    query
      .graph({
        entity: "order",
        fields: ["id"],
        filters: { id: orders.map((o) => o?.id).filter(Boolean), sales_channel_id: scope.sales_channel_ids },
      })
      .then(({ data }: any) => new Set<string>((data ?? []).map((o: any) => o.id)))
      .catch(() => new Set<string>())
      .then((mine: Set<string>) =>
        send({ ...body, customer: { ...body.customer, orders: orders.filter((o) => mine.has(o?.id)) } })
      )
    return res
  }
}
