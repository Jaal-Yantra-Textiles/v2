/**
 * A partner's own courier account for their OWN shop's orders, on shared JYT.
 *
 * JYT's accounts carry everything else: JYT's orders, goods between makers,
 * inventory orders, work orders. An order goes on the partner's account only
 * when all of these hold:
 *  - it was sold in that partner's shop (the order's sales channel);
 *  - the partner has a Delhivery account under Settings → Providers;
 *  - the courier picked is Delhivery;
 *  - it is not cash on delivery and not sent from another maker's address
 *    (`mayUseOwnCourierAccount`).
 *
 * What is booked there is marked with the account (`PARTNER_ACCOUNT_REF`), and
 * label, pickup, tracking and cancelling follow the mark. JYT charges no
 * courier cost for it. When their account cannot be used the booking is
 * refused in plain words: it never moves to JYT's account by itself.
 *
 * On a dedicated server the resolver already uses the partner's account; the
 * mark still matters there once they have two. Cash on delivery is the
 * exception there as well: it is booked on JYT's Delhivery over the JYT link
 * (`jyt-link-courier.ts`), whatever courier was picked, and the parcel then
 * carries `via: "jyt-link"`.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { ENCRYPTION_MODULE } from "../modules/encryption"
import { bookedOverLink } from "../modules/shipping-providers/cod-carrier"
import { resolveRetailPartnerId } from "../modules/partner_billing/resolve-retail-partner"
import { DelhiveryProviderAdapter } from "../modules/shipping-providers/delhivery/adapter"
import { delhiveryWarehouseNameForLocation } from "../modules/shipping-providers/delhivery/warehouse-name"
import {
  delhiveryAccountById,
  delhiveryAccountFromRow,
  mayUseOwnCourierAccount,
  onStoreInstance,
  OWN_ACCOUNT_UNUSABLE,
  PARTNER_ACCOUNT_REF,
  partnerAccountIdOf,
  pickPartnerShippingRow,
  type DelhiveryAccount,
} from "../modules/shipping-providers/partner-shipping-account"
import type {
  RegisterPickupLocationInput,
  ShippingProviderClient,
} from "../modules/shipping-providers/provider-interface"
import { resolveShippingProvider } from "../modules/shipping-providers/resolver"
import { isCodOrder } from "../modules/shipping-providers/shiprocket/payment-mode"
import { SOCIALS_MODULE } from "../modules/socials"
import { platformOwnerPartnerId } from "../modules/socials/lib/partner-providers"
import { JytLinkCourier, linkCourierForCod } from "./jyt-link-courier"

type Container = MedusaContainer | { resolve: (key: string) => any }

const encryptionOf = (container: Container): any => {
  try {
    return (container as any).resolve(ENCRYPTION_MODULE)
  } catch {
    return undefined
  }
}

/** The partner account an order's parcel goes on, or null for JYT's. */
export async function ownCourierAccountForOrder(
  container: Container,
  input: {
    carrier: string
    order: { sales_channel_id?: string | null; metadata?: Record<string, any> | null }
    locationId?: string | null
  }
): Promise<any | null> {
  if (input.carrier !== "delhivery") return null
  // Cash always goes on JYT's account: never look for the partner's own.
  if (isCodOrder(input.order)) return null
  const socials: any = (container as any).resolve(SOCIALS_MODULE)
  const rows: any[] = (await socials.listSocialPlatforms({ category: "shipping", status: "active" })) ?? []
  if (onStoreInstance()) return pickPartnerShippingRow(rows, "delhivery")

  // Cheapest question first: most shops have no account of their own.
  if (!pickPartnerShippingRow(rows, "delhivery")) return null
  const partnerId = await resolveRetailPartnerId(container, input.order.sales_channel_id)
  if (!partnerId) return null
  const row = pickPartnerShippingRow(
    rows.filter((r) => platformOwnerPartnerId(r) === partnerId),
    "delhivery"
  )
  if (!row) return null

  let location: any = null
  if (input.locationId) {
    const query: any = (container as any).resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "stock_location",
      fields: ["id", "metadata"],
      filters: { id: input.locationId },
    })
    location = data?.[0] ?? null
  }
  return mayUseOwnCourierAccount({ order: input.order, location }) ? row : null
}

const stubTransport = () =>
  process.env.DELHIVERY_STUB === "1"
    ? require("../modules/shipping-providers/delhivery/stub-fetch").createDelhiveryStubFetch()
    : undefined

function adapterFor(account: DelhiveryAccount): DelhiveryProviderAdapter {
  return new DelhiveryProviderAdapter({
    api_token: account.api_token,
    sandbox: account.sandbox,
    fetchImpl: stubTransport(),
  })
}

/** The client of a partner's account. What it books carries the mark. */
export async function courierProviderForAccount(container: Container, row: any): Promise<ShippingProviderClient> {
  const encryption = encryptionOf(container)
  const account = await delhiveryAccountFromRow(row, encryption ? (enc) => encryption.decrypt(enc) : undefined)
  if (!account) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, OWN_ACCOUNT_UNUSABLE)
  const adapter = adapterFor(account)
  const book = adapter.createShipment.bind(adapter)
  adapter.createShipment = async (input) => {
    const result = await book(input)
    return { ...result, provider_refs: { ...(result.provider_refs || {}), [PARTNER_ACCOUNT_REF]: row.id } }
  }
  return adapter
}

/** The client to price or book an order's parcel with. */
export async function resolveShippingProviderForOrder(
  container: MedusaContainer,
  input: Parameters<typeof ownCourierAccountForOrder>[1]
): Promise<{
  provider: ShippingProviderClient
  account: any | null
  /** Booked by JYT over the link (cash on delivery on a dedicated server): the courier is then `COD_CARRIER`. */
  link: boolean
}> {
  if (onStoreInstance() && isCodOrder(input.order)) {
    return { account: null, provider: linkCourierForCod(), link: true }
  }
  const account = await ownCourierAccountForOrder(container, input)
  return {
    link: false,
    account,
    provider: account
      ? await courierProviderForAccount(container, account)
      : await resolveShippingProvider(container, input.carrier),
  }
}

/** The client for a parcel already booked: the account that booked it, or JYT when it did. */
export async function resolveShippingProviderForShipment(
  container: MedusaContainer,
  carrier: string,
  data: Record<string, any> | null | undefined
): Promise<ShippingProviderClient> {
  if (bookedOverLink(data)) return new JytLinkCourier()
  const id = partnerAccountIdOf(data)
  if (!id) return resolveShippingProvider(container, carrier)
  return adapterFor(await delhiveryAccountById(container.resolve(SOCIALS_MODULE) as any, encryptionOf(container), id))
}

/**
 * Make the ship-from address a pickup point in the partner's account and give
 * its name. Each Delhivery account has its own list, so what JYT registered
 * does not count. Asked on every booking: a name that exists is a yes.
 */
export async function ensureOwnAccountPickup(
  provider: { registerPickupLocation?: (input: RegisterPickupLocationInput) => Promise<unknown> },
  query: any,
  locationId: string,
  email?: string
): Promise<string> {
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "metadata", "address.*"],
    filters: { id: locationId },
  })
  const location = data?.[0]
  const address = location?.address ?? {}
  const missing = [
    !address.phone && "phone",
    !address.postal_code && "PIN code",
    !address.address_1 && "address",
    !address.city && "city",
  ].filter(Boolean)
  if (missing.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Add the ${missing.join(", ")} of "${location?.name ?? "your location"}" under Settings → Locations first: Delhivery collects the parcel there.`
    )
  }
  const name = delhiveryWarehouseNameForLocation(locationId, location?.metadata)!
  try {
    await provider.registerPickupLocation?.({
      name,
      phone: address.phone,
      email,
      address_1: address.address_1,
      address_2: address.address_2 || "",
      city: address.city,
      state: address.province || "",
      pincode: address.postal_code,
      country: "India",
    })
  } catch (e: any) {
    if (!/already|exist|duplicate/i.test(String(e?.message || ""))) throw e
  }
  return name
}
