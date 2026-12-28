import { z } from "@medusajs/framework/zod"

export {
  applyShellOpsSchema as adminApplyShellOpsSchema,
  restoreShellSchema as adminRestoreShellSchema,
  type ApplyShellOpsBody as AdminApplyShellOpsBody,
  type RestoreShellBody as AdminRestoreShellBody,
} from "../../../../../partners/storefront/shell/validators"

/**
 * Staff publishing a partner's store live: the same check as the partner's own
 * publish (the newest version only) plus WHY, because it changes a shop that
 * is not ours for every visitor at once.
 */
export const adminPublishShellSchema = z.object({
  version: z.number().int().min(1),
  reason: z.string().trim().min(3).max(500),
})
export type AdminPublishShellBody = z.infer<typeof adminPublishShellSchema>
