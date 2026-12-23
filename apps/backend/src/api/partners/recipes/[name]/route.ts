/**
 * @route GET /partners/recipes/:name — one recipe in full: its steps in order.
 * @scope partner
 *
 * Each step names a partner MCP tool, why it is called, what must be known
 * first (`needs`) and, where the call messages someone, spends money or moves
 * stock, what to show the partner and get a yes for (`confirm_with_partner`).
 * 404 for a name that is not a recipe.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getPartnerRecipe } from "../../../../lib/partner-recipes"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { name } = req.params
  const recipe = getPartnerRecipe(name)
  if (!recipe) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No recipe named '${name}'. Call list_recipes for the names.`
    )
  }
  res.json({ recipe })
}
