/**
 * @route GET /partners/recipes — the recipes a partner's assistant can follow.
 * @scope partner
 *
 * A recipe is a short, ordered chain of partner MCP tool calls for one whole
 * job (see lib/partner-recipes). This lists them by name, title and when to
 * use each; GET /partners/recipes/:name returns one in full. Static: the same
 * list for every partner, nothing is read from the database.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listPartnerRecipes } from "../../../lib/partner-recipes"

export const GET = async (_req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const recipes = listPartnerRecipes()
  res.json({ recipes, count: recipes.length })
}
