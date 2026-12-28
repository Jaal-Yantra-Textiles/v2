import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { publishShell } from "../../../../../../../lib/storefront-shell-store"
import { triggerStorefrontRevalidate } from "../../../../../../partners/storefront/helpers"
import { sendShellFailure } from "../../../../../../partners/storefront/shell/respond"
import { adminPartnerWebsite } from "../helpers"
import type { AdminPublishShellBody } from "../validators"

/**
 * POST /admin/partners/:id/storefront/shell/publish
 *
 * Staff make the newest version of a partner's store the live shop. Same rule
 * as the partner's publish (only the newest version, 409 otherwise) plus a
 * required `reason`, logged with who and which version.
 */
export const POST = async (req: MedusaRequest<AdminPublishShellBody>, res: MedusaResponse) => {
  const { partner, website } = await adminPartnerWebsite(req.params.id, req.scope)
  const { version, reason } = req.validatedBody
  const result = await publishShell(req.scope, website, { version })
  if (!result.ok) return sendShellFailure(res, result)

  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const actor = (req as any).auth_context?.actor_id ?? "unknown"
  logger.info(
    `[storefront-shell] admin ${actor} published version ${result.version} of partner ${partner.id} (website ${website.id}): ${reason}`
  )

  const revalidation = result.changed
    ? await triggerStorefrontRevalidate(website, { paths: ["/"] })
    : null

  res.json({
    published_version: result.version,
    changed: result.changed,
    not_drawn_yet: result.not_drawn_yet,
    revalidation,
  })
}
