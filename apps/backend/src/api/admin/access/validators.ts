import { z } from "@medusajs/framework/zod"

import { ACCESS_LEVELS } from "../../../lib/access/areas"

const level = z.enum(ACCESS_LEVELS)

export const AccessRoleBodySchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(240).nullish(),
  /** area id → level. An area left out is "none". */
  grid: z.record(z.string(), level),
})
export type AccessRoleBody = z.infer<typeof AccessRoleBodySchema>

export const AccessAssignmentBodySchema = z
  .object({
    subject_type: z.enum(["user", "api_key"]).default("user"),
    subject_id: z.string().trim().min(1),
    /** The role that counts. null = no role. Left out = unchanged. */
    role_id: z.string().trim().min(1).nullish(),
    /** The role to try out during the watch period. null = stop the trial. */
    trial_role_id: z.string().trim().min(1).nullish(),
  })
  .refine((b) => b.role_id !== undefined || b.trial_role_id !== undefined, {
    message: "Send role_id, trial_role_id, or both.",
  })
export type AccessAssignmentBody = z.infer<typeof AccessAssignmentBodySchema>
