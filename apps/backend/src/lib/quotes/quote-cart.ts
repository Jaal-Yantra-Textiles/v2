import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { QUOTE_FREIGHT_OPTION_TYPE_CODE } from "../../modules/partner-quote/lib/quote-freight-option"
import { isAcceptingAQuote } from "./quote-only-products"

/**
 * #2608: the cart of an accepted quote.
 *
 * 🔑 Known by the quote's own `accepted_cart_id`. A buyer can write the cart's
 * metadata, so `metadata.quote_id` decides nothing here.
 */
const quotes = (container: MedusaContainer): any => container.resolve(PARTNER_QUOTE_MODULE, { allowUnregistered: true })
const graph = (container: MedusaContainer): any => container.resolve(ContainerRegistrationKeys.QUERY)
const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

export const quoteOfCart = async (container: MedusaContainer, cartId: unknown): Promise<any | null> => {
  const service = quotes(container)
  if (!service || typeof cartId !== "string" || !cartId) return null
  return (await service.listPartnerQuotes({ accepted_cart_id: cartId }, { take: 1 }))[0] ?? null
}

/** The pieces and their number were agreed: nothing is added, changed or taken out. */
export const refuseQuoteCartEdit = async (container: MedusaContainer, cartId: unknown) => {
  if (isAcceptingAQuote() || !(await quoteOfCart(container, cartId))) return
  throw refuse("The pieces of this order were agreed in your quote. Reply to us to change them and we will send a new quote.")
}

/** For the one line route whose core workflow has no hook. */
export const refuseQuoteCartEditOnRoute = async (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
  await refuseQuoteCartEdit(req.scope, req.params.id)
  next()
}

/** Of these delivery options, the ones this cart may use: on a quote's cart only the one it was quoted with. */
export const deliveryForCart = async <T extends { id: string }>(container: MedusaContainer, cartId: unknown, options: T[]): Promise<T[]> => {
  if (!options.length || !(await quoteOfCart(container, cartId))) return options
  const { data } = await graph(container).graph({
    entity: "shipping_option",
    fields: ["id", "type.code"],
    filters: { id: options.map((o) => o.id) },
  })
  // Another quote's option never gets this far: its rule hides it from this cart.
  const quoted = new Set(data.filter((o: any) => o.type?.code === QUOTE_FREIGHT_OPTION_TYPE_CODE).map((o: any) => o.id))
  return options.filter((o) => quoted.has(o.id))
}

export const refuseOtherDelivery = async (container: MedusaContainer, cartId: unknown, options: { id: string }[]) => {
  if ((await deliveryForCart(container, cartId, options)).length === options.length) return
  throw refuse("Delivery was agreed in your quote and cannot be changed here.")
}

/** GET /store/shipping-options: what the shop shows is what the cart accepts. */
export const listOnlyQuotedDelivery = async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  const cartId = (req.query as any)?.cart_id
  if (!(await quoteOfCart(req.scope, cartId))) return next()
  const send = res.json.bind(res)
  ;(res as any).json = (body: any) => {
    if (!Array.isArray(body?.shipping_options)) return send(body)
    deliveryForCart(req.scope, cartId, body.shipping_options)
      .then((shipping_options) => send({ ...body, shipping_options }))
      .catch(next)
    return res
  }
  next()
}
