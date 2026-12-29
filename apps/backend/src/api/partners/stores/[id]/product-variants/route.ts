import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { partnerStoreLocationIds, validatePartnerStoreAccess } from "../../../helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  // Get products via sales channel, then get their variants
  if (!store.default_sales_channel_id) {
    return res.json({ variants: [], count: 0, offset: 0, limit: 20 })
  }

  const { data: scData } = await query.graph({
    entity: "sales_channel",
    fields: [
      "products_link.product.variants.*",
      "products_link.product.variants.prices.*",
      "products_link.product.variants.options.*",
      "products_link.product.id",
      "products_link.product.title",
      "products_link.product.thumbnail",
    ],
    filters: { id: store.default_sales_channel_id },
  })

  const sc = scData?.[0] as any
  const variants: any[] = []

  for (const link of (sc?.products_link || [])) {
    const product = link?.product
    if (product?.variants) {
      for (const v of product.variants) {
        variants.push({
          ...v,
          product_id: product.id,
          product: {
            id: product.id,
            title: product.title,
            thumbnail: product.thumbnail,
          },
        })
      }
    }
  }

  // Apply query filters if provided
  const qId = req.query.id
  let filtered = variants
  if (qId) {
    const ids = Array.isArray(qId) ? qId : [qId]
    filtered = variants.filter((v) => ids.includes(v.id))
  }

  const q = (req.query.q as string) || ""
  if (q) {
    const lower = q.toLowerCase()
    filtered = filtered.filter(
      (v) =>
        v.title?.toLowerCase().includes(lower) ||
        v.sku?.toLowerCase().includes(lower) ||
        v.product?.title?.toLowerCase().includes(lower)
    )
  }

  // The stock pickers on claims and exchanges ask where the pieces are held.
  if (String(req.query.fields ?? "").includes("inventory.location_levels") && filtered.length) {
    const own = await partnerStoreLocationIds(store, req.scope)
    const { data: stocked } = await query.graph({
      entity: "variant",
      fields: ["id", "inventory.id", "inventory.location_levels.*"],
      filters: { id: filtered.map((v) => v.id) },
    })
    const byId = new Map((stocked as any[]).map((v) => [v.id, v.inventory ?? []]))
    filtered = filtered.map((v) => ({
      ...v,
      inventory: (byId.get(v.id) ?? []).filter(Boolean).map((item: any) => ({
        ...item,
        location_levels: (item.location_levels ?? []).filter((l: any) => own.has(l.location_id)),
      })),
    }))
  }

  res.json({
    variants: filtered,
    count: filtered.length,
    offset: 0,
    limit: filtered.length,
  })
}
