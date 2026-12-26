import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { updateApiKeysWorkflow, deleteApiKeysWorkflow, revokeApiKeysWorkflow } from "@medusajs/medusa/core-flows"
import {
  assertPartnerCanManageApiKey,
  assertPartnerCanReadApiKey,
} from "../../../../lib/partner-api-keys"
import { getPartnerFromAuthContext } from "../../helpers"
import { PartnerUpdateApiKeyReq } from "../validators"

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

  const { id } = req.params
  const { apiKey } = await assertPartnerCanReadApiKey(req.scope, partner.id, id)

  res.json({ api_key: apiKey })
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

  const { id } = req.params
  await assertPartnerCanManageApiKey(req.scope, partner.id, id)

  const body = PartnerUpdateApiKeyReq.parse(req.body)

  const { result } = await updateApiKeysWorkflow(req.scope).run({
    input: {
      selector: { id },
      update: { title: body.title },
    },
  })

  res.json({ api_key: result[0] })
}

export const DELETE = async (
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
  const { apiKey } = await assertPartnerCanManageApiKey(req.scope, partner.id, id)

  // #1184 — Medusa's api-key module refuses to delete a publishable key that is
  // still live (NOT_ALLOWED → 400), so DELETE never actually deleted anything.
  // Revoke first when needed; an already-revoked key skips straight to delete.
  if (!apiKey.revoked_at) {
    await revokeApiKeysWorkflow(req.scope).run({
      input: {
        selector: { id },
        revoke: { revoked_by: partner.id },
      },
    })
  }

  await deleteApiKeysWorkflow(req.scope).run({
    input: { ids: [id] },
  })

  res.json({ id, object: "api_key", deleted: true })
}
