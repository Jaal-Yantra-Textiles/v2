import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, OrderStatus } from "@medusajs/framework/utils"
import { createOrderWorkflow } from "@medusajs/medusa/core-flows"

import { getPartnerStore, tryGetPartnerStore } from "../helpers"
import {
  DRAFT_ORDER_FIELDS,
  draftBuyerMetadata,
  ensureStoreCustomer,
  loadPartnerDraft,
  resolveDraftLines,
  resolveDraftStoreContext,
  validateDraftItems,
} from "../../../lib/partner-draft-orders"

/**
 * GET /partners/draft-orders — this store's drafts, newest first.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { store } = await tryGetPartnerStore(req.auth_context, req.scope)
  const q = (req.query ?? {}) as Record<string, unknown>
  const limit = Math.min(Math.max(Number(q.limit) || 20, 1), 100)
  const offset = Math.max(Number(q.offset) || 0, 0)
  if (!store?.default_sales_channel_id) {
    return res.json({ draft_orders: [], count: 0, offset, limit })
  }
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "order",
    fields: DRAFT_ORDER_FIELDS.filter((f) => !f.startsWith("items.")),
    filters: { is_draft_order: true, sales_channel_id: store.default_sales_channel_id },
    pagination: { skip: offset, take: limit, order: { created_at: "DESC" } },
  })
  res.json({ draft_orders: data ?? [], count: metadata?.count ?? (data ?? []).length, offset, limit })
}

/**
 * POST /partners/draft-orders — build a draft for a buyer.
 *
 * The buyer is picked (`customer.id`) or added (Individual, or Business with
 * company name and optional GSTIN). Lines come from the store's catalogue or
 * are made on the way (`new_product`, published in the store). A price typed
 * on a line overrides the catalogue price for this order only.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, store } = await getPartnerStore(req.auth_context, req.scope)
  const body = req.validatedBody as any
  const items = validateDraftItems(body.items)
  const ctx = await resolveDraftStoreContext(req.scope, store)

  const { customer, normalised } = await ensureStoreCustomer(req.scope, store.id, body.customer)
  const { lines } = await resolveDraftLines(req.scope, ctx, partner.id, items)

  const name = {
    first_name: normalised.first_name ?? customer?.first_name ?? undefined,
    last_name: normalised.last_name ?? customer?.last_name ?? undefined,
  }
  const address = body.shipping_address
    ? {
        ...name,
        company: normalised.company_name,
        phone: normalised.phone ?? customer?.phone ?? undefined,
        ...body.shipping_address,
        country_code: (body.shipping_address.country_code ?? ctx.country_code ?? undefined)?.toLowerCase(),
      }
    : undefined

  const email = normalised.email ?? customer?.email
  if (!email) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The customer has no email address.")
  }

  const { result } = await createOrderWorkflow(req.scope).run({
    input: {
      status: OrderStatus.DRAFT,
      is_draft_order: true,
      no_notification: true,
      region_id: ctx.region_id,
      sales_channel_id: ctx.sales_channel_id,
      currency_code: ctx.currency_code,
      customer_id: customer.id,
      email,
      ...(address ? { shipping_address: address, billing_address: address } : {}),
      items: lines,
      metadata: {
        ...draftBuyerMetadata(normalised),
        ...(body.note ? { note: body.note } : {}),
        created_by_partner_id: partner.id,
      },
    } as any,
  })

  const draft = await loadPartnerDraft(req.scope, ctx.sales_channel_id, (result as any).id)
  res.status(201).json({ draft_order: draft })
}
