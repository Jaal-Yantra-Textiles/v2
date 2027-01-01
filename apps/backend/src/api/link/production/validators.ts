/**
 * #3062 slice 4 — bodies the instance sends to /link/production/*. The same
 * shapes as the partner routes, plus `reference_id` (the instance's own id for
 * the write) where a repeat must not write twice. Never a partner id: the
 * partner is the registry entry that signed the token.
 */
import { z } from "@medusajs/framework/zod"

import { PartnerCreateDesignReq } from "../../partners/designs/validators"
import {
  PartnerAcceptEstimateReq,
  PartnerCreateEstimateRequestReq,
} from "../../partners/designs/[designId]/estimate-requests/validators"
import { partnerEstimateJobCheckSchema } from "../../partners/estimate-jobs/validators"
import {
  PartnerCreateTaskTemplateReq,
  PartnerUpdateTaskTemplateReq,
} from "../../partners/task-templates/validators"

const Reference = z.string().trim().min(1).max(200)

export const LinkProductionDesignSchema = (PartnerCreateDesignReq as any).extend({ reference_id: Reference })
export type LinkProductionDesignBody = z.infer<typeof LinkProductionDesignSchema>

export const LinkProductionEstimateRequestSchema = (PartnerCreateEstimateRequestReq as any).extend({
  reference_id: Reference,
  design_id: z.string().min(1),
  // Samples are not on the link yet: a store there could not approve one. Refused, not dropped.
  purpose: z.literal("production").optional(),
  full_quantity: z.null().optional(),
  pick_one_fabric: z.literal(false).nullable().optional(),
  fabric_mode: z.literal("all").nullable().optional(),
  instead_of_response_id: z.null().optional(),
})
export type LinkProductionEstimateRequestBody = z.infer<typeof LinkProductionEstimateRequestSchema>

/** The work only: a dedicated store's fabric is on its own server, so none can go on JYT's bill. Refused, not dropped. */
export const LinkProductionAcceptSchema = PartnerAcceptEstimateReq.extend({
  jyt_material_line_ids: z.never().optional(),
  purchase_ids: z.never().optional(),
})
export type LinkProductionAcceptBody = z.infer<typeof LinkProductionAcceptSchema>

/** Withdraw and pay carry no fields; the signed body is `{}`. */
export const LinkProductionEmptySchema = z.object({}).strict()

export const LinkProductionCheckSchema = partnerEstimateJobCheckSchema
  // Samples are not asked for over the link, so nothing there is made in several fabrics.
  .omit({ failed_fabric_ids: true, failed_remedy: true })
  .extend({ reference_id: Reference })
export type LinkProductionCheckBody = z.infer<typeof LinkProductionCheckSchema>

export const LinkProductionSendToSchema = z.object({ location_id: z.string().min(1).nullable() })
export type LinkProductionSendToBody = z.infer<typeof LinkProductionSendToSchema>

export const LinkProductionReceiveSchema = z.object({
  received_quantity: z.number().min(0).optional(),
  notes: z.string().trim().max(1000).optional(),
})
export type LinkProductionReceiveBody = z.infer<typeof LinkProductionReceiveSchema>

/** Founder 2026-12-28 — a dedicated store's own task templates. */
export const LinkTaskTemplateCreateSchema = (PartnerCreateTaskTemplateReq as any).extend({ reference_id: Reference }).strict()
export type LinkTaskTemplateCreateBody = z.infer<typeof LinkTaskTemplateCreateSchema>

export const LinkTaskTemplateUpdateSchema = PartnerUpdateTaskTemplateReq
export type LinkTaskTemplateUpdateBody = z.infer<typeof LinkTaskTemplateUpdateSchema>
