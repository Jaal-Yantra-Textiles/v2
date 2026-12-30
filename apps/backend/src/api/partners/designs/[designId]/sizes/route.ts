/**
 * @route POST /partners/designs/:designId/sizes — add ONE size, or give the
 *   measurements (cm) of a size that has none. Unlike `size_sets` on the
 *   design update, it never replaces what is there.
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { addDesignSize } from "../../../../../lib/design-sizes"
import { assertPartnerOwnsDesign } from "../../helpers"
import type { PartnerAddDesignSizeReq } from "../estimate-requests/validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerAddDesignSizeReq> & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const sizes = await addDesignSize(req.scope, {
    design_id: design.id,
    label: req.validatedBody.size_label,
    measurements: req.validatedBody.measurements,
  })
  res.status(201).json({ sizes })
}
