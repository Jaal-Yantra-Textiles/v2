import { z } from "@medusajs/framework/zod"

/**
 * #2753 QC — the producer's verdict on a maker's finished work. Passing is
 * also done by finishing the "Maker job quality check" task; failing needs a
 * note, because the maker reads it to rework the pieces.
 */
export const partnerEstimateJobCheckSchema = z.object({
  result: z.enum(["passed", "failed"]),
  notes: z.string().trim().max(2000).optional(),
  photos: z.array(z.string().url()).max(20).optional(),
  /** A sample made in several fabrics that failed: the stock items whose pieces are not right. The others count as good. */
  failed_fabric_ids: z.array(z.string().min(1)).max(20).optional(),
  /** ... and what you want for those: made again (default), or their price back. The maker is asked first whether it is their mistake. */
  failed_remedy: z.enum(["redo", "credit"]).optional(),
})

/** The maker's answer about a sample the producer failed. */
export const partnerSampleFaultReplySchema = z
  .object({ my_mistake: z.boolean(), note: z.string().trim().max(2000).optional() })
  .strict()

export type PartnerSampleFaultReplyReq = z.infer<typeof partnerSampleFaultReplySchema>

export type PartnerEstimateJobCheckReq = z.infer<typeof partnerEstimateJobCheckSchema>
