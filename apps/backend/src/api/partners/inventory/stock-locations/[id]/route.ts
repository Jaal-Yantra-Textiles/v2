/**
 * @route GET  /partners/inventory/stock-locations/:id
 * @route POST /partners/inventory/stock-locations/:id — rename, change address
 * @scope partner — your locations only (404 otherwise).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { updateStockLocationsWorkflow } from "@medusajs/medusa/core-flows"

import { assertOwnsLocation, notFound, requireInventoryPartner } from "../../../../../lib/partner-inventory-scope"
import { PartnerStockLocationUpdate } from "../../validators"

async function own(req: AuthenticatedMedusaRequest) {
  const { scope } = await requireInventoryPartner(req)
  assertOwnsLocation(scope, req.params.id)
  const sl: any = req.scope.resolve(Modules.STOCK_LOCATION)
  const location = await sl.retrieveStockLocation(req.params.id, { relations: ["address"] }).catch(() => null)
  if (!location) throw notFound("Stock location")
  return location
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ stock_location: await own(req) })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = PartnerStockLocationUpdate.parse(req.validatedBody ?? req.body)
  const location = await own(req)
  await updateStockLocationsWorkflow(req.scope).run({ input: { selector: { id: location.id }, update: body as any } })
  const sl: any = req.scope.resolve(Modules.STOCK_LOCATION)
  res.json({ stock_location: await sl.retrieveStockLocation(location.id, { relations: ["address"] }) })
}
