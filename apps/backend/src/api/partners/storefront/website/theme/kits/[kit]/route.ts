import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { findThemeKit, themeKitPatch } from "../../../../../../../lib/storefront/theme-kits"
import { updateWebsiteWorkflow } from "../../../../../../../workflows/website/update-website"
import { getPartnerWebsite, triggerStorefrontRevalidate } from "../../../../helpers"
import { deepMergeTheme } from "../../merge-theme"

/**
 * POST /partners/storefront/website/theme/kits/:kit — apply a style kit to
 * the partner's own shop. Only the kit's style keys change; words, photos,
 * links and sections stay (same merge patch as the theme PUT).
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const kit = findThemeKit(req.params.kit)
  if (!kit) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `No style kit '${req.params.kit}'`)
  }

  const { website } = await getPartnerWebsite(req.auth_context, req.scope)
  const existing = website.theme || website.metadata?.theme || {}
  const merged = deepMergeTheme(existing, themeKitPatch(kit))

  const { errors } = await updateWebsiteWorkflow(req.scope).run({
    input: { id: website.id, theme: merged },
  })
  if (errors.length > 0) throw errors[0]

  const revalidation = await triggerStorefrontRevalidate(website, { paths: ["/"] })
  res.json({ kit: kit.id, theme: merged, revalidation })
}
