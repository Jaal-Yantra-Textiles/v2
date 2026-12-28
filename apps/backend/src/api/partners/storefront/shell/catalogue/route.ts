import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { ELEMENT_CATALOGUE, MAX_DETAILED_ELEMENTS, describeCatalogue } from "../../../../../lib/storefront-shell"
import { getPartnerWebsite } from "../../helpers"

/**
 * GET /partners/storefront/shell/catalogue[?elements=hero,site_header]
 *
 * Everything a store can be built from: the block types (descriptions,
 * variants, limits, setting names), the brand settings, the grid and the
 * operations. `elements` adds the exact settings schema of up to
 * MAX_DETAILED_ELEMENTS types, so no answer grows with the catalogue. The same
 * for every store; the partner check only keeps the route to partners with one.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await getPartnerWebsite(req.auth_context, req.scope)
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
