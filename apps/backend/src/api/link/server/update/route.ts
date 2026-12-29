/**
 * The nightly update of a dedicated server.
 * GET  /link/server/update?commit= : may I take this version now?
 * POST /link/server/update         : how my last try ended.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { askMayTakeBuild, LinkServerUpdateQuerySchema, recordServerUpdate, type ServerUpdate } from "../../../../lib/dedicated-server-update"
import { linkCaller } from "../../../../lib/jyt-link"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = LinkServerUpdateQuerySchema.safeParse({ commit: req.query.commit })
  if (!q.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "commit must be a full commit id")
  res.json(await askMayTakeBuild(req.scope, q.data.commit))
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await recordServerUpdate(req.scope, linkCaller(req).partner_id, req.validatedBody as ServerUpdate))
}
