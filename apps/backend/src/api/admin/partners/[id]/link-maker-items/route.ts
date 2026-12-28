/**
 * /admin/partners/:id/link-maker-items — #3062: the maker agreements of a
 * seller on a dedicated instance (GET; `?role=maker` reads them as the maker),
 * and making a new one (POST).
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { createMakerAgreement, listMakerAgreements } from "../../../../../lib/jyt-link-maker-items"
import { requirePartner } from "../../../../../lib/require-partner"
import type { AdminMakerAgreementCreateBody } from "./validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  await requirePartner(req.scope, String(req.params.id))
  const role = req.query.role === "maker" ? "maker" : "seller"
  const agreements = await listMakerAgreements(req.scope, String(req.params.id), role)
  res.json({ agreements, count: agreements.length, role })
}

export const POST = async (req: MedusaRequest<AdminMakerAgreementCreateBody>, res: MedusaResponse) => {
  const agreement = await createMakerAgreement(
    req.scope,
    String(req.params.id),
    req.validatedBody as AdminMakerAgreementCreateBody
  )
  res.status(201).json({ agreement })
}
