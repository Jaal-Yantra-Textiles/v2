import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PARTNER_QUOTE_MODULE } from "../../../modules/partner-quote"
import {
  buildEnquiryView,
  buildEnquiryViews,
  enquiryPaging,
  retrieveEnquiryRow,
} from "../../../modules/partner-quote/lib/enquiry-view"
import { notifySuppliersOfEnquiry } from "../../../lib/enquiry-supplier-notice"
import { createQuoteEnquiryWorkflow } from "../../../workflows/partner-quote/quote-enquiry"
import type { AdminCreateQuoteEnquiryReqType } from "./validators"

/**
 * Producer enquiries (#2856). An admin posts one FOR a producer partner and
 * picks the suppliers who may quote. Creating one sends nothing.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  const filters: Record<string, unknown> = {}
  if (typeof req.query.buyer_partner_id === "string" && req.query.buyer_partner_id) {
    filters.buyer_partner_id = req.query.buyer_partner_id
  }
  if (typeof req.query.status === "string" && req.query.status) {
    filters.status = req.query.status
  }
  const { take, skip } = enquiryPaging(req.query as any)
  const [rows, count] = await service.listAndCountPartnerQuoteEnquiries(filters, {
    take,
    skip,
    relations: ["suppliers"],
    order: { created_at: "DESC" },
  })
  const enquiries = await buildEnquiryViews(req.scope, rows ?? [], "admin")
  res.json({ enquiries, count, limit: take, offset: skip })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<AdminCreateQuoteEnquiryReqType>,
  res: MedusaResponse
) => {
  const body = req.validatedBody
  const { result } = await createQuoteEnquiryWorkflow(req.scope).run({
    input: {
      ...body,
      created_by_type: "admin",
      created_by_id: req.auth_context?.actor_id ?? null,
    },
  })
  // Email each invited supplier (#2856). Never fails the request.
  const notified = await notifySuppliersOfEnquiry(req.scope, {
    enquiryId: result.id,
    supplierPartnerIds: body.supplier_partner_ids,
  })
  const row = await retrieveEnquiryRow(req.scope, result.id)
  const enquiry = await buildEnquiryView(req.scope, row!, "admin")
  res.status(201).json({ enquiry, notified })
}
