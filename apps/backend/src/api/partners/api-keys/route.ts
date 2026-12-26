import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { createApiKeysWorkflow, linkSalesChannelsToApiKeyWorkflow } from "@medusajs/medusa/core-flows"
import { listApiKeysForChannels, listPartnerSalesChannelIds } from "../../../lib/partner-api-keys"
import { getPartnerFromAuthContext } from "../helpers"
import { PartnerCreateApiKeyReq } from "./validators"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const salesChannelIds = await listPartnerSalesChannelIds(req.scope, partner.id)
  const apiKeys = await listApiKeysForChannels(req.scope, salesChannelIds)

  res.json({
    api_keys: apiKeys,
    count: apiKeys.length,
    offset: 0,
    limit: 20,
  })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const body = PartnerCreateApiKeyReq.parse(req.body)

  const salesChannelIds = await listPartnerSalesChannelIds(req.scope, partner.id)
  if (!salesChannelIds.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Partner has no store with a default sales channel"
    )
  }

  const { result } = await createApiKeysWorkflow(req.scope).run({
    input: {
      api_keys: [{
        title: body.title,
        type: "publishable",
        created_by: partner.id,
      }],
    },
  })

  const apiKey = result[0]

  await linkSalesChannelsToApiKeyWorkflow(req.scope).run({
    input: {
      id: apiKey.id,
      add: salesChannelIds,
    },
  })

  res.status(201).json({ api_key: apiKey })
}
