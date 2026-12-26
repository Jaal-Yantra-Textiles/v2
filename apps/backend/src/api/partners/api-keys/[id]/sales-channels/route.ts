import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { linkSalesChannelsToApiKeyWorkflow } from "@medusajs/medusa/core-flows"
import {
  assertOwnChannelChange,
  assertPartnerCanManageApiKey,
} from "../../../../../lib/partner-api-keys"
import { getPartnerFromAuthContext } from "../../../helpers"
import { PartnerBatchSalesChannelsReq } from "../../validators"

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

  const { id } = req.params
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const body = PartnerBatchSalesChannelsReq.parse(req.body)

  // The key must be the partner's to change, and so must every channel the
  // change names — on the way in and on the way out.
  const { ownChannelIds } = await assertPartnerCanManageApiKey(req.scope, partner.id, id)
  assertOwnChannelChange(body, ownChannelIds)

  await linkSalesChannelsToApiKeyWorkflow(req.scope).run({
    input: {
      id,
      add: body.add || [],
      remove: body.remove || [],
    },
  })

  // Re-fetch the updated key
  const { data: updatedKeys } = await query.graph({
    entity: "api_keys",
    fields: ["*", "sales_channels.*"],
    filters: { id },
  })

  res.json({ api_key: updatedKeys[0] })
}
