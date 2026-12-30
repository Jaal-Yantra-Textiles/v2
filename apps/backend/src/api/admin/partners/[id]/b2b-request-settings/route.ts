import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listRequestSettings, saveRequestSetting } from "../../../../../lib/buying-requests/settings"
import type { AdminB2bRequestSettingsReqType } from "./validators"

/** GET /admin/partners/:id/b2b-request-settings — each shop: may it take buying requests, and is it on. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ stores: await listRequestSettings(req.scope, req.params.id) })
}

/** POST — JYT allows a shop, and may switch it on or off for the partner. */
export const POST = async (req: AuthenticatedMedusaRequest<AdminB2bRequestSettingsReqType>, res: MedusaResponse) => {
  await saveRequestSetting(req.scope, req.params.id, req.validatedBody)
  res.json({ stores: await listRequestSettings(req.scope, req.params.id) })
}
