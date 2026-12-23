import { z } from "@medusajs/framework/zod"

/**
 * Bodies of the store shell routes (#3033).
 *
 * `ops` is deliberately loose here: each operation is checked by the shell
 * core, which answers with the exact operation and field that is wrong. A
 * strict schema at this door would turn that into one flat "invalid body".
 */
export const applyShellOpsSchema = z.object({
  /** The version the caller read before making this change. */
  based_on: z.number().int().min(1),
  ops: z.array(z.record(z.string(), z.any())).min(1).max(200),
  note: z.string().trim().min(1).max(280).optional(),
  /** true = check the change and return the result; nothing is saved. */
  preview: z.boolean().optional(),
})
export type ApplyShellOpsBody = z.infer<typeof applyShellOpsSchema>

export const publishShellSchema = z.object({
  /** Must be the newest version: what goes live is what the caller looked at. */
  version: z.number().int().min(1),
})
export type PublishShellBody = z.infer<typeof publishShellSchema>

export const restoreShellSchema = z.object({
  based_on: z.number().int().min(1),
})
export type RestoreShellBody = z.infer<typeof restoreShellSchema>
