/**
 * PURE: what a partner sees of a customer they just ADOPTED (an existing
 * platform-wide row another store or our main store collected, #1515).
 *
 * The adopt response used to return the whole row — metadata, company,
 * created_by and whatever else another store had written. The partner needs
 * only enough to recognise who they added (2026-12-11 audit).
 */
export const minimalAdoptedCustomer = (customer: any) => ({
  id: customer?.id,
  email: customer?.email ?? null,
  first_name: customer?.first_name ?? null,
  last_name: customer?.last_name ?? null,
  phone: customer?.phone ?? null,
})
