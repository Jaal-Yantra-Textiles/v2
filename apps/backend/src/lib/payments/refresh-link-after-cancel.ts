import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { refreshPaymentLinkAfterCancel } from "./order-link-refresh"

const ENTITY = { returns: "return", claims: "order_claim", exchanges: "order_exchange" } as const

/**
 * Cancelling a claim, exchange or return changes what the buyer owes, but
 * Medusa raises no event for it and leaves the open payment at the old amount.
 * So the payment link is put right once the cancel has been answered.
 */
const afterCancel =
  (kind: keyof typeof ENTITY) => (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const id = req.params.id
    res.on("finish", () => {
      if (res.statusCode >= 400) return
      const refresh = async () => {
        const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({ entity: ENTITY[kind], fields: ["id", "order_id"], filters: { id } })
        if (data?.[0]?.order_id) await refreshPaymentLinkAfterCancel(req.scope, data[0].order_id)
      }
      refresh().catch((e: any) => {
        const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
        logger.error(`[payment-link] ${kind} ${id} cancelled, but its payment link could not be replaced: ${e?.message ?? e}`)
      })
    })
    next()
  }

export const refreshLinkAfterCancelRoutes = (["/admin", "/partners"] as const).flatMap((base) =>
  (["returns", "claims", "exchanges"] as const).map((kind) => ({
    matcher: `${base}/${kind}/:id/cancel`,
    method: "POST" as const,
    middlewares: [afterCancel(kind)],
  }))
)
