import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { loadShellState } from "../../../../../../lib/storefront-shell-store"
import { versionView } from "../../../../../partners/storefront/shell/respond"
import { adminPartnerWebsite } from "./helpers"

/**
 * GET /admin/partners/:id/storefront/shell
 *
 * Staff twin of GET /partners/storefront/shell: the partner's store as a
 * shell, its live version, any draft on top, and the number a change must be
 * based on. Reads only.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { partner, website } = await adminPartnerWebsite(req.params.id, req.scope)
  const state = await loadShellState(req.scope, website)
  const live = state.published.version
  const hasDraft = state.latest.version !== live

  res.json({
    partner: { id: partner.id, name: partner.name },
    website: { id: website.id, domain: website.domain },
    latest_version: state.latest.version,
    published_version: live,
    /** Styles are drawn only when this is `shell`; a `classic` store keeps them saved but unseen. */
    drawing: state.published.doc.styles?.drawing ?? "classic",
    published: versionView(state.published, live),
    draft: hasDraft ? versionView(state.latest, live) : null,
    stored: state.stored,
    conversion_notes: state.conversion_notes,
    theme_changed_outside: state.theme_changed_outside,
  })
}
