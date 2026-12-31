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

/**
 * Staff copying a picture into a partner's store media from an address.
 * https only; the fetch itself refuses private and internal hosts.
 */
export const adminImportShellMediaSchema = z.strictObject({
  url: z
    .string()
    .trim()
    .url()
    .max(2000)
    .refine((u) => /^https:\/\//i.test(u), { message: "an https:// address" }),
  name: z.string().trim().min(1).max(80).optional(),
})
export type AdminImportShellMediaBody = z.infer<typeof adminImportShellMediaSchema>

/** Staff sending the picture itself, as base64 inside the request. */
export const adminUploadShellMediaBytesSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  content_base64: z.string().min(16).max(7_500_000),
})
export type AdminUploadShellMediaBytesBody = z.infer<typeof adminUploadShellMediaBytesSchema>
