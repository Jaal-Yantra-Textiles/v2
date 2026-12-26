import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { revokeApiKeysWorkflow } from "@medusajs/medusa/core-flows"
import { assertPartnerCanManageApiKey } from "../../../../../lib/partner-api-keys"
import { getPartnerFromAuthContext } from "../../../helpers"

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
  await assertPartnerCanManageApiKey(req.scope, partner.id, id)

  const { result } = await revokeApiKeysWorkflow(req.scope).run({
    input: {
      selector: { id },
      revoke: { revoked_by: partner.id },
    },
  })

  res.json({ api_key: result[0] })
}
