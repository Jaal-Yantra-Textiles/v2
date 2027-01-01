import { z } from "@medusajs/framework/zod"

import { normalizePartnerRole, PARTNER_ROLES } from "../../../lib/partner-actor"

/**
 * A role as typed: case and surrounding spaces are forgiven ("Owner "), any
 * other word is refused. Never guessed into a role.
 */
const role = z.preprocess(
  (value) => (typeof value === "string" ? normalizePartnerRole(value) ?? value : value),
  z.enum(PARTNER_ROLES)
)

/** POST /partners/admins. Unknown fields are refused, not ignored. */
export const addTeamMemberSchema = z
  .object({
    email: z.string().trim().email().max(254),
    first_name: z.string().trim().max(100).optional(),
    last_name: z.string().trim().max(100).optional(),
    phone: z.string().trim().max(32).optional(),
    role: role.optional(),
    password: z.string().min(8).max(200).optional(),
  })
  .strict()

export type AddTeamMemberBody = z.infer<typeof addTeamMemberSchema>

/** PATCH /partners/admins/:adminId. Role and/or access, nothing else. */
export const changeTeamMemberSchema = z
  .object({
    role: role.optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((body) => body.role !== undefined || body.is_active !== undefined, {
    message: "Send role, is_active, or both",
  })

export type ChangeTeamMemberBody = z.infer<typeof changeTeamMemberSchema>
