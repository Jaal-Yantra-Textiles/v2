import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../../modules/partner-quote"
import { buildEnquiryViews, ENQUIRY_RELATIONS, enquiryPaging } from "../../../modules/partner-quote/lib/enquiry-view"
import { getPartnerFromAuthContext } from "../helpers"

/**
 * The partner's enquiries (#2856).
 *
 * role=buyer (default): enquiries FOR me, with every supplier and quote.
 * role=supplier: enquiries I'm invited to — my own row and my own quote only.
 *
 * 🔑 Both are scoped at the QUERY by the caller's partner id, never by a
 * filter on a list that already holds other partners' rows.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")

  const role = req.query.role === "supplier" ? "supplier" : "buyer"
  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  const { take, skip } = enquiryPaging(req.query as any)

  const filters: Record<string, unknown> = {}
  if (typeof req.query.status === "string" && req.query.status) {
    filters.status = req.query.status
  }

  if (role === "buyer") {
    filters.buyer_partner_id = partner.id
  } else {
    const mine: any[] = await service.listPartnerQuoteEnquirySuppliers(
      { supplier_partner_id: partner.id },
      { select: ["id", "enquiry_id"] }
    )
    const ids = [...new Set((mine ?? []).map((r) => r.enquiry_id).filter(Boolean))]
    if (!ids.length) {
      return res.json({ enquiries: [], count: 0, limit: take, offset: skip })
    }
    filters.id = ids
  }

  const [rows, count] = await service.listAndCountPartnerQuoteEnquiries(filters, {
    take,
    skip,
    relations: ENQUIRY_RELATIONS,
    order: { created_at: "DESC" },
  })
  const enquiries = await buildEnquiryViews(req.scope, rows ?? [], role, partner.id)
  res.json({ enquiries, count, limit: take, offset: skip })
}
