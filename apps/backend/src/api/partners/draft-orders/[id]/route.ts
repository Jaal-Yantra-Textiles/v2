import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deleteDraftOrdersWorkflow, updateDraftOrderWorkflow } from "@medusajs/medusa/core-flows"

import { getPartnerStore } from "../../helpers"
import { loadPartnerDraft, normaliseDraftCustomer } from "../../../../lib/partner-draft-orders"

/** GET /partners/draft-orders/:id */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { store } = await getPartnerStore(req.auth_context, req.scope)
  const draft = await loadPartnerDraft(req.scope, store.default_sales_channel_id, req.params.id)
  res.json({ draft_order: draft })
}

/**
 * POST /partners/draft-orders/:id — the buyer's email, ship-to, note, and
 * whether they are a business (company + GSTIN, recorded on the order for the
 * invoice). Lines change through /items.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { store } = await getPartnerStore(req.auth_context, req.scope)
  const draft = await loadPartnerDraft(req.scope, store.default_sales_channel_id, req.params.id)
  const body = req.validatedBody as any

  const metadata: Record<string, unknown> = { ...(draft.metadata ?? {}) }
  if (body.note !== undefined) metadata.note = body.note
  if (body.customer_type !== undefined || body.company_name !== undefined || body.gstin !== undefined) {
    const type = body.customer_type ?? metadata.customer_type ?? "individual"
    const buyer = normaliseDraftCustomer({
      type,
      company_name: body.company_name ?? (metadata.company_name as string | undefined),
      gstin: body.gstin ?? (metadata.gstin as string | undefined),
    })
    metadata.customer_type = buyer.type
    if (buyer.company_name) metadata.company_name = buyer.company_name
    else delete metadata.company_name
    if (buyer.gstin) metadata.gstin = buyer.gstin
    else delete metadata.gstin
  }

  await updateDraftOrderWorkflow(req.scope).run({
    input: {
      order_id: draft.id,
      user_id: req.auth_context.actor_id,
      ...(body.email ? { email: body.email } : {}),
      ...(body.shipping_address
        ? {
            shipping_address: {
              ...body.shipping_address,
              country_code: body.shipping_address.country_code?.toLowerCase(),
            },
          }
        : {}),
      metadata,
    } as any,
  })

  const fresh = await loadPartnerDraft(req.scope, store.default_sales_channel_id, draft.id)
  res.json({ draft_order: fresh })
}

/** DELETE /partners/draft-orders/:id — throw a draft away (never an order). */
export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { store } = await getPartnerStore(req.auth_context, req.scope)
  const draft = await loadPartnerDraft(req.scope, store.default_sales_channel_id, req.params.id, ["id", "sales_channel_id"])
  await deleteDraftOrdersWorkflow(req.scope).run({ input: { order_ids: [draft.id] } })
  res.json({ id: draft.id, object: "draft-order", deleted: true })
}
