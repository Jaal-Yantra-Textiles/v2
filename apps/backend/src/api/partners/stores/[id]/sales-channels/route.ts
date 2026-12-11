import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { validatePartnerStoreAccess } from "../../../helpers"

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

  if (!store.default_location_id) {
    // Fallback: return just the default sales channel if no location is set
    if (!store.default_sales_channel_id) {
      return res.json({ sales_channels: [], count: 0, offset: 0, limit: 20 })
    }
    const { data: channels } = await query.graph({
      entity: "sales_channels",
      fields: ["*"],
      filters: { id: store.default_sales_channel_id },
    })
    return res.json({
      sales_channels: channels || [],
      count: channels?.length || 0,
      offset: 0,
      limit: 20,
    })
  }

  // Get all sales channels linked to this partner's stock location(s)
  // This uses the sales_channel_stock_location link table for partner scoping
  const { data: locations } = await query.graph({
    entity: "stock_locations",
    fields: ["sales_channels.*"],
    filters: { id: store.default_location_id },
  })

  const channels = locations?.[0]?.sales_channels || []

  // Also include the default sales channel if it's not already in the list
  if (store.default_sales_channel_id) {
    const hasDefault = channels.some((c: any) => c.id === store.default_sales_channel_id)
    if (!hasDefault) {
      const { data: defaultChannels } = await query.graph({
        entity: "sales_channels",
        fields: ["*"],
        filters: { id: store.default_sales_channel_id },
      })
      if (defaultChannels?.[0]) {
        channels.unshift(defaultChannels[0])
      }
    }
  }

  res.json({
    sales_channels: channels,
    count: channels.length,
    offset: 0,
    limit: 20,
  })
}

/**
 * 🔴 Refused. This used to create a sales channel straight from the raw body,
 * linked to nothing: an orphan the partner couldn't see or manage (the
 * `[channelId]` routes only accept the store's default channel), and any
 * partner could mint platform-wide channels. A partner store has exactly one
 * sales channel, created at store setup (create-store-with-defaults).
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    "Your store has one sales channel, set up with the store. Extra sales channels can't be added from your account; contact JYT support if you need one."
  )
}
