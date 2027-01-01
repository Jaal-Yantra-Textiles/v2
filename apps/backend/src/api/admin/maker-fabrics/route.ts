/**
 * @route GET /admin/maker-fabrics — fabrics makers offer from their own stock, newest first
 * @scope admin
 *
 * `status=pending` is what waits for us: the producer sees none of these until
 * one is verified.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listMakerFabrics } from "../../../lib/maker-fabric-offer"
import type { AdminListMakerFabricsQuery } from "./validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = req.validatedQuery as unknown as AdminListMakerFabricsQuery
  const { fabric_offers, count } = await listMakerFabrics(req.scope, { status: q.status ? [q.status] : undefined, limit: q.limit, offset: q.offset })
  res.json({ fabric_offers, count, limit: q.limit, offset: q.offset })
}
