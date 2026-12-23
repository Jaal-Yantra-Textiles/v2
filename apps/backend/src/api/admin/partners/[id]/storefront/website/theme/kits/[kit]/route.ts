import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { findThemeKit, themeKitPatch } from "../../../../../../../../../lib/storefront/theme-kits"
import { resolvePartnerWebsiteWorkflow } from "../../../../../../../../../workflows/partners/resolve-partner-website"
import { updateWebsiteWorkflow } from "../../../../../../../../../workflows/website/update-website"
import { triggerStorefrontRevalidate } from "../../../../../../../../partners/storefront/helpers"
import { deepMergeTheme } from "../../../../../../../../partners/storefront/website/theme/merge-theme"
import { getPartnerInspectionRecord } from "../../../../../lib/partner-inspection"

/**
 * POST /admin/partners/:id/storefront/website/theme/kits/:kit — an operator
 * applies a style kit to a partner's shop (same merge as the partner's own).
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const kit = findThemeKit(req.params.kit)
  if (!kit) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `No style kit '${req.params.kit}'`)
  }

  const partner = await getPartnerInspectionRecord(req.params.id, req.scope)
  const { result: resolution } = await resolvePartnerWebsiteWorkflow(req.scope).run({
    input: { partner },
  })
  if (!resolution.website) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      resolution.message || `Partner ${req.params.id} has no storefront website`
    )
  }

  const website = resolution.website
  const existing = website.theme || website.metadata?.theme || {}
  const merged = deepMergeTheme(existing, themeKitPatch(kit))

  const { errors } = await updateWebsiteWorkflow(req.scope).run({
    input: { id: website.id, theme: merged, theme_author: "admin" },
  })
  if (errors.length > 0) throw errors[0]

  const revalidation = await triggerStorefrontRevalidate(website, { paths: ["/"] })
  res.json({ kit: kit.id, theme: merged, revalidation })
}
