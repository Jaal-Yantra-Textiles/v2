import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { deleteCustomersWorkflow } from "@medusajs/medusa/core-flows"
import storeCustomerLink from "../../../../links/store-customer-link"
import { validatePartnerEntityOwnership } from "../../helpers"
import { shouldDeletePlatformCustomer } from "./customer-delete-decision"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerEntityOwnership(
    req.auth_context,
    "customers",
    req.params.id,
    req.scope
  )

  const customerService = req.scope.resolve(Modules.CUSTOMER) as any
  const customer = await customerService.retrieveCustomer(req.params.id)

  res.json({ customer })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerEntityOwnership(
    req.auth_context,
    "customers",
    req.params.id,
    req.scope
  )

  const customerService = req.scope.resolve(Modules.CUSTOMER) as any
  const customer = await customerService.updateCustomers(req.params.id, req.body as any)

  res.json({ customer })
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
