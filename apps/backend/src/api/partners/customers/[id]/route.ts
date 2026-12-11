import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { deleteCustomersWorkflow } from "@medusajs/medusa/core-flows"
import storeCustomerLink from "../../../../links/store-customer-link"
import { validatePartnerEntityOwnership } from "../../helpers"
import { shouldDeletePlatformCustomer } from "./customer-delete-decision"
import {
  partnerCustomerUpdate,
  presentCustomerForPartner,
} from "./customer-update-fields"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner } = await validatePartnerEntityOwnership(
    req.auth_context,
    "customers",
    req.params.id,
    req.scope
  )

  const customerService = req.scope.resolve(Modules.CUSTOMER) as any
  const customer = await customerService.retrieveCustomer(req.params.id)

  // The row is shared by every store that adopted it: show only this
  // partner's metadata slice, never another store's notes.
  res.json({ customer: presentCustomerForPartner(customer, partner.id) })
}

/**
 * Edits the SHARED customer row, so only plain profile fields pass and
 * metadata goes into this partner's own namespace — see
 * `partnerCustomerUpdate` (2026-12-11 audit).
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner } = await validatePartnerEntityOwnership(
    req.auth_context,
    "customers",
    req.params.id,
    req.scope
  )

  const customerService = req.scope.resolve(Modules.CUSTOMER) as any
  const current = await customerService.retrieveCustomer(req.params.id)
  const update = partnerCustomerUpdate(
    req.body as Record<string, any>,
    current,
    partner.id
  )

  const customer = Object.keys(update).length
    ? await customerService.updateCustomers(req.params.id, update)
    : current

  res.json({ customer: presentCustomerForPartner(customer, partner.id) })
}

/**
 * Removes the customer from THIS partner's store. The platform customer row is
 * deleted only when nobody else relies on it — see
 * `shouldDeletePlatformCustomer` (2026-12-11 audit). The response shape is
 * unchanged; `customer_deleted` says whether the row itself went.
 */
export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const customerId = req.params.id
  const { store } = await validatePartnerEntityOwnership(
    req.auth_context,
    "customers",
    customerId,
    req.scope
  )

  // Remove this store's link first.
  const remoteLink = req.scope.resolve(ContainerRegistrationKeys.LINK) as any
  await remoteLink.dismiss({
    [Modules.STORE]: { store_id: store.id },
    [Modules.CUSTOMER]: { customer_id: customerId },
  })

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: storeCustomerLink.entryPoint,
    fields: ["store_id"],
    filters: { customer_id: customerId },
  })
  const otherStoreLinks = ((links ?? []) as any[]).filter(
    (l) => l?.store_id && l.store_id !== store.id
  ).length

  const { data: customers } = await query.graph({
    entity: "customer",
    fields: ["id", "has_account"],
    filters: { id: customerId },
  })
  const hasAccount = !!(customers?.[0] as any)?.has_account

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id"],
    filters: { customer_id: customerId },
    pagination: { take: 1 },
  })
  const hasOrders = (orders?.length ?? 0) > 0

  const customerDeleted = shouldDeletePlatformCustomer({
    otherStoreLinks,
    hasAccount,
    hasOrders,
  })
  if (customerDeleted) {
    await deleteCustomersWorkflow(req.scope).run({ input: { ids: [customerId] } })
  }

  res.json({
    id: customerId,
    object: "customer",
    deleted: true,
    customer_deleted: customerDeleted,
  })
}
