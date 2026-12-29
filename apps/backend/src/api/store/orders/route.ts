import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getOrdersListWorkflow } from "@medusajs/medusa/core-flows"

import { sessionStoreScope } from "../../../lib/social-sign-in/session-scope"

/**
 * GET /store/orders: Medusa's own route, with one rule added. A shopper signed
 * in with Google or Facebook sees the orders of the store they signed in at,
 * not those of every JYT store. Everybody else: exactly as before. Medusa's
 * middlewares for this route (sign-in, query) still run.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const scope = sessionStoreScope(req)
  const { result } = await getOrdersListWorkflow(req.scope).run({
    input: {
      fields: req.queryConfig.fields,
      variables: {
        filters: {
          ...req.filterableFields,
          is_draft_order: false,
          customer_id: req.auth_context.actor_id,
          ...(scope ? { sales_channel_id: scope.sales_channel_ids } : {}),
        },
        ...req.queryConfig.pagination,
      },
    },
  })
  const { rows, metadata } = result as any
  res.json({ orders: rows, count: metadata.count, offset: metadata.skip, limit: metadata.take })
}
