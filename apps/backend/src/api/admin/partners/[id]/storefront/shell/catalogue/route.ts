import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { ELEMENT_CATALOGUE, MAX_DETAILED_ELEMENTS, describeCatalogue } from "../../../../../../../lib/storefront-shell"
import { adminPartnerWebsite } from "../helpers"

/**
 * GET /admin/partners/:id/storefront/shell/catalogue[?elements=hero,site_header]
 * Staff twin of the partner catalogue: the same for every store.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  await adminPartnerWebsite(req.params.id, req.scope)
  const raw = req.query?.elements
  const asked = (Array.isArray(raw) ? raw.join(",") : typeof raw === "string" ? raw : "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  const unknown = asked.filter((t) => !Object.prototype.hasOwnProperty.call(ELEMENT_CATALOGUE, t))
  if (unknown.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Unknown element type(s): ${unknown.join(", ")}. Known: ${Object.keys(ELEMENT_CATALOGUE).join(", ")}.`
    )
  }
  const elements = Array.from(new Set(asked))
  if (elements.length > MAX_DETAILED_ELEMENTS) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Ask for at most ${MAX_DETAILED_ELEMENTS} element types at a time (got ${elements.length}).`
    )
  }
  res.json({ catalogue: describeCatalogue({ elements }) })
}
