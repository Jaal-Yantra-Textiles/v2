import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { deleteCustomerAddressesWorkflow } from "@medusajs/medusa/core-flows"
import { validatePartnerEntityOwnership } from "../../../../helpers"
import { assertAddressBelongsToCustomer } from "./address-belongs"

/**
 * Proves the partner owns the customer `:id` AND that `:addressId` is that
 * customer's address. Returns the address.
 */
const loadOwnedAddress = async (req: AuthenticatedMedusaRequest) => {
  await validatePartnerEntityOwnership(
    req.auth_context,
    "customers",
    req.params.id,
    req.scope
  )

  const customerService = req.scope.resolve(Modules.CUSTOMER) as any
  const [address] = await customerService.listCustomerAddresses(
    { id: req.params.addressId },
    { take: 1 }
  )
  assertAddressBelongsToCustomer(address, req.params.id)
  return { address, customerService }
}

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { address } = await loadOwnedAddress(req)

  res.json({ address })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { customerService } = await loadOwnedAddress(req)

  // A body `customer_id` would move the address onto another customer.
  const { customer_id: _customerId, id: _id, ...data } = (req.body ?? {}) as any
  const address = await customerService.updateCustomerAddresses(
    req.params.addressId,
    data
  )

  res.json({ address })
}

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await loadOwnedAddress(req)

  await deleteCustomerAddressesWorkflow(req.scope).run({ input: { ids: [req.params.addressId] } })

  res.json({ id: req.params.addressId, object: "customer_address", deleted: true })
}
