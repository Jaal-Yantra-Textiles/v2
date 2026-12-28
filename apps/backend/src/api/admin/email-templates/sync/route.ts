import { MedusaError } from "@medusajs/framework/utils"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { isStoreInstance } from "../../../../lib/instance-profile"
import { installStoreEmailTemplates } from "../../../../lib/store-email-templates/install"

// Read from the raw body: `/admin/email-templates/:id`'s update validator also
// matches this path and would strip the flag from `validatedBody`.
const SyncBody = z
  .object({ update_untouched: z.boolean().optional() })
  .passthrough()

/**
 * POST /admin/email-templates/sync — dedicated store only (#343).
 *
 * Installs the store's default emails that are missing. A row that exists is
 * never replaced: not one the shop edited, not one it made itself. With
 * `update_untouched: true`, rows installed from an older version of the set
 * and never edited are refreshed too.
 *
 * An email the shop deleted is never reinstalled; `?restore=<key>` brings it
 * back on purpose.
 *
 * Answers which keys were created, refreshed, and skipped (and why).
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  if (!isStoreInstance()) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Only a dedicated store installs the store email set. JYT keeps its own templates."
    )
  }
  const parsed = SyncBody.safeParse(req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "update_untouched must be true or false")
  }
  // `?restore=<key>` (repeatable) brings back an email the shop deleted.
  const raw = (req.query as any)?.restore
  const restore = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(String).flatMap((k) => k.split(",")).map((k) => k.trim()).filter(Boolean)
  const result = await installStoreEmailTemplates(req.scope, {
    updateUntouched: parsed.data.update_untouched === true,
    restore,
  })
  res.json(result)
}
