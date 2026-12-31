import { z } from "@medusajs/framework/zod"

export const adminListMakerFabricsQuerySchema = z.object({
  status: z.enum(["pending", "verified", "rejected", "withdrawn"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().nonnegative().default(0),
})
export type AdminListMakerFabricsQuery = z.infer<typeof adminListMakerFabricsQuerySchema>

export const adminDecideMakerFabricSchema = z
  .object({
    decision: z.enum(["verify", "reject"]),
    /** Needed to say no; the maker reads it. */
    reason: z.string().trim().min(3).max(1000).optional().nullable(),
  })
  .strict()
  .refine((b) => b.decision === "verify" || !!b.reason, { message: "Say why: the maker reads it", path: ["reason"] })
export type AdminDecideMakerFabricReq = z.infer<typeof adminDecideMakerFabricSchema>
