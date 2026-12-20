import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { validatePartnerOrderOwnership } from "../../../helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  // The order timeline asks for specific items (`item_id`, optionally at a
  // `version`), including items an edit REMOVED, which are no longer on the
  // order. It reads the admin shape: order items with the line item under
  // `item`. Returning plain line items here crashed the whole order page
  // ("undefined is not an object (evaluating 'z.item.id')").
  const q = (req.query ?? {}) as Record<string, unknown>
  if (q.item_id !== undefined || q.version !== undefined) {
    return res.json({ order_items: await listOrderItemsAtVersion(query, req.params.id, q) })
  }
  const { data } = await query.graph({
    entity: "order",
    // `relation.*` not `*relation` — the asterisk-prefix form has tripped
    // MikroORM on several entities. Admin uses the suffix form.
    fields: [
      "items.*",
      "items.variant.*",
      "items.variant.product.*",
      "items.variant.product.images.url",
      "items.variant.product.images.rank",
    ],
    filters: { id: req.params.id },
  })

  const items = (data?.[0] as any)?.items || []

  // Backfill the order-time snapshot `thumbnail` when it's missing so
  // `item.thumbnail` is always populated for the UI. Medusa only ever copies the
  // product ROOT thumbnail onto the line item at cart time, so a product with
  // only `images` (no root thumbnail) leaves the snapshot null — fall back to the
  // first image. The product is already fetched, so no extra query.
  for (const it of items) {
    if (!it?.thumbnail) {
      const product = it?.variant?.product
      const firstImage = (product?.images ?? [])
        .slice()
        .sort((a: any, b: any) => (a?.rank ?? 0) - (b?.rank ?? 0))[0]?.url
      const fallback = product?.thumbnail || firstImage
      if (fallback) {
        it.thumbnail = fallback
      }
    }
  }

  res.json({ order_items: items })
}

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v])
    .map(String)
    .filter(Boolean)

/**
 * Order items (one per line item per version), newest version per item, the
 * same rows `GET /admin/orders/:id/line-items` returns.
 */
const listOrderItemsAtVersion = async (
  query: any,
  orderId: string,
  q: Record<string, unknown>
) => {
  const itemIds = asList(q.item_id)
  const version = q.version !== undefined && q.version !== "" ? Number(q.version) : undefined
  if (q.item_id !== undefined && !itemIds.length) return []

  const { data } = await query.graph({
    entity: "order_items",
    filters: {
      order_id: orderId,
      ...(itemIds.length ? { item_id: itemIds } : {}),
      ...(version !== undefined && Number.isFinite(version) ? { version } : {}),
    },
    fields: ["id", "order_id", "item_id", "version", "quantity", "item.*"],
  })

  const newest: Record<string, any> = {}
  for (const row of (data ?? []) as any[]) {
    const prev = newest[row.item_id]
    if (!prev || row.version > prev.version) newest[row.item_id] = row
  }
  return Object.values(newest)
}
