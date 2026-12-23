import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getPartnerFromAuthContext } from "../../helpers"
import { NO_LOCATION, resolveOwnedProduct } from "../lib/partner-catalog"
import { retrievePartnerProductDetail } from "../lib/product-detail"

/**
 * GET /partners/products/:id — one product of the calling partner, whichever
 * of their stores sells it. Same shape as
 * `GET /partners/stores/:id/products/:productId`.
 *
 * Any other id (JYT's, another partner's, or one that does not exist) is 404.
 */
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

  const { locationId } = await resolveOwnedProduct(
    req.scope,
    partner.id,
    req.params.id
  )
  const product = await retrievePartnerProductDetail(
    req.scope,
    req.params.id,
    locationId ?? NO_LOCATION
  )

  res.json({ product })
}
