import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { LinkDefinition } from "@medusajs/framework/types"
import { validatePartnerStoreAccess } from "../../../../../../helpers"
import partnerProductLink from "../../../../../../../../links/partner-product"
import { unownedSalesChannelBatchIds } from "./ownership"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { id: storeId, channelId } = req.params
  const { partner, store } = await validatePartnerStoreAccess(
    req.auth_context,
    storeId,
    req.scope
  )

  if (store.default_sales_channel_id !== channelId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Sales channel ${channelId} not found for this store`
    )
  }

  const { add, remove } = req.body as {
    add?: string[]
    remove?: string[]
  }

  // Validate both ends: owning the channel in the URL says nothing about
  // owning the product ids in the body. One NOT_FOUND for the whole request,
  // naming nothing, so a probe cannot tell "not yours" from "no such id".
  const addIds = Array.isArray(add) ? add : []
  const removeIds = Array.isArray(remove) ? remove : []
  const allIds = [...new Set([...addIds, ...removeIds].filter(Boolean))]
  if (allIds.length) {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: products } = await query.graph({
      entity: "products",
      fields: ["id", "sales_channels.id"],
      filters: { id: allIds },
    })
    const productChannels: Record<string, string[]> = {}
    for (const p of (products || []) as any[]) {
      productChannels[p.id] = ((p.sales_channels || []) as any[]).map((c) => c?.id)
    }
    let linkedProductIds: string[] = []
    if (addIds.length) {
      const { data: links } = await query.graph({
        entity: partnerProductLink.entryPoint,
        fields: ["partner_id", "product_id"],
        filters: { partner_id: partner.id, product_id: addIds } as any,
      })
      linkedProductIds = ((links || []) as any[])
        .filter((l) => l?.partner_id === partner.id)
        .map((l) => l.product_id)
    }
    const unowned = unownedSalesChannelBatchIds({
      add: addIds,
      remove: removeIds,
      productChannels,
      linkedProductIds,
      channelId,
    })
    if (unowned.length) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
    }
  }

  const remoteLink = req.scope.resolve("remoteLink")

  // Operand order is part of the link's identity: the product <-> sales_channel
  // link is defined product-first, and remoteLink looks it up by (from, to).
  // Passing sales_channel first threw "Module to type sales_channel and product
  // ... was not found", a 500 on every add and every remove, so this endpoint
  // has never attached or detached a single product. Matches core-flows'
  // associateProductsWithSalesChannelsStep.
  const linkFor = (productId: string): LinkDefinition => ({
    [Modules.PRODUCT]: { product_id: productId },
    [Modules.SALES_CHANNEL]: { sales_channel_id: channelId },
  })

  if (add?.length) {
    await remoteLink.create(add.map(linkFor))
  }

  if (remove?.length) {
    await remoteLink.dismiss(remove.map(linkFor))
  }

  res.json({ sales_channel: { id: channelId } })
}
