import { z } from "@medusajs/framework/zod"

/**
 * #2990 — the maker's incoming check of JYT fabric: a count and a photo.
 *
 * `counted` is everything that arrived, in the material's own unit; 0 is an
 * answer ("the parcel came empty"). `damaged` is the part of it that cannot be
 * used. At least one photo: a short or damaged count lowers the producer's
 * bill, so it needs something to look at.
 */
export const partnerReceiveIncomingMaterialSchema = z
  .object({
    counted: z.number().nonnegative(),
    damaged: z.number().nonnegative().optional(),
    photos: z.array(z.string().url()).min(1).max(10),
    notes: z.string().max(2000).optional(),
  })
  .refine((b) => (b.damaged ?? 0) <= b.counted, { message: "Damaged cannot be more than what you counted." })

export type PartnerReceiveIncomingMaterialReq = z.infer<typeof partnerReceiveIncomingMaterialSchema>
