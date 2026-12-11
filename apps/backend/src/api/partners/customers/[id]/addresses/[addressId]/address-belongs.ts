import { MedusaError } from "@medusajs/framework/utils"

/**
 * PURE: the address in the URL must belong to the customer in the URL.
 *
 * 🔴 2026-12-11 audit: ownership was proven for `:id` (the customer) only, so
 * a partner could read, rewrite or delete ANY customer's address by pairing
 * one of their own customers with someone else's `:addressId`.
 */
export const assertAddressBelongsToCustomer = (
  address: { customer_id?: string | null } | null | undefined,
  customerId: string
): void => {
  if (!address || !address.customer_id || address.customer_id !== customerId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Address not found")
  }
}
