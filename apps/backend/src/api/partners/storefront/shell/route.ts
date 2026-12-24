import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { loadShellState } from "../../../../lib/storefront-shell-store"
import { getPartnerWebsite } from "../helpers"
import { versionView } from "./respond"

/**
 * GET /partners/storefront/shell
 *
 * The calling partner's store as a shell: the live version, the draft on top
 * of it (if any), and the number a change must be based on. Reads only: a
 * store that has never used the shell is converted in memory, not saved.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { website } = await getPartnerWebsite(req.auth_context, req.scope)
  const state = await loadShellState(req.scope, website)
  const live = state.published.version
  const hasDraft = state.latest.version !== live

  res.json({
    website: { id: website.id, domain: website.domain },
    /** Pass this as `based_on` with the next change. */
    latest_version: state.latest.version,
    published_version: live,
    published: versionView(state.published, live),
    draft: hasDraft ? versionView(state.latest, live) : null,
    /** false = nothing is stored yet: this is the store's old theme, converted for reading. */
    stored: state.stored,
    /** What the one-time conversion dropped or rewrote (only before the first save). */
    conversion_notes: state.conversion_notes,
    /** true = the theme was edited outside the shell after the live version was written. */
    theme_changed_outside: state.theme_changed_outside,
  })
}
