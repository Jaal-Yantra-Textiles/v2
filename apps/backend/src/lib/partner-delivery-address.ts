/**
 * JYT side: the address makers send a dedicated partner's finished pieces to.
 *
 * It is the partner's own warehouse on JYT (`partnerOwnLocations`), which their
 * portal cannot reach any other way: `/partners/warehouses` goes to their own
 * server. A partner on JYT manages it there and is refused here.
 *
 * An address holds still while anything depends on it: pieces on the way to it,
 * pieces recorded to leave from it, or a job already with a maker that is set
 * to go to it. Transfers and jobs keep only the location's id, so changing the
 * address under them would change where those pieces are said to go.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { updateStockLocationsWorkflow } from "@medusajs/medusa/core-flows"
import { z } from "@medusajs/framework/zod"

import { dedicatedInstanceFor } from "./instance-pass"
import { isStoreInstance } from "./instance-profile"
import { partnerOwnLocationIds } from "./producer-run-access"
import { indianMobile } from "./shipment-preflight"
import partnerStockLocationLink from "../links/partner-stock-location"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { SHIPROCKET_PICKUP_METADATA_KEY } from "../modules/shipping-providers/pickup-locations"
import {
  DELHIVERY_WAREHOUSE_METADATA_KEY,
  PICKUP_REVISION_METADATA_KEY,
} from "../modules/shipping-providers/delhivery/warehouse-name"
import { createPartnerWarehouseWorkflow } from "../workflows/partners/create-partner-warehouse"

const text = (min: number, max: number, message: string) => z.string().trim().min(min, message).max(max)

/** What a courier in India needs to deliver. Strict: nothing else can be sent. */
export const DeliveryAddressSchema = z
  .object({
    address_1: text(3, 200, "Enter the street address."),
    address_2: z.string().trim().max(200).nullish(),
    city: text(2, 80, "Enter the city."),
    province: text(2, 80, "Enter the state."),
    postal_code: z
      .string()
      .transform((v) => v.replace(/\s/g, ""))
      .refine((v) => /^[1-9]\d{5}$/.test(v), "Enter a 6-digit PIN code."),
    phone: z
      .string()
      .max(30)
      .refine((v) => indianMobile(v) !== null, "Enter a 10-digit Indian mobile number.")
      .transform((v) => indianMobile(v)!),
  })
  .strict()
export type DeliveryAddressInput = z.infer<typeof DeliveryAddressSchema>

export type DeliveryLock = "pieces_on_the_way" | "job_with_maker"
export type DeliveryAddress = {
  id: string
  name: string | null
  address: { [K in keyof DeliveryAddressInput]: string | null }
  complete: boolean
  /** Why it can't be changed now, or null. */
  locked: DeliveryLock | null
}

const LOCK_MESSAGE: Record<DeliveryLock, string> = {
  pieces_on_the_way: "Pieces are on the way to or from this address. You can change it once they arrive.",
  job_with_maker: "A maker already has a job that goes to this address. You can change it once that job is done.",
}

const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "Delivery address not found")

function assertDedicated(partnerId: string) {
  if (isStoreInstance() || !dedicatedInstanceFor(partnerId)) throw notFound()
}

/** PURE: can a courier deliver here? */
export const isDeliverable = (a: any): boolean =>
  DeliveryAddressSchema.safeParse({
    address_1: a?.address_1 ?? "",
    city: a?.city ?? "",
    province: a?.province ?? "",
    postal_code: a?.postal_code ?? "",
    phone: a?.phone ?? "",
  }).success && ["", "in"].includes(String(a?.country_code ?? "").toLowerCase())

/** Their own places on JYT, minus any another partner is linked to as well. */
async function ownIds(container: MedusaContainer, partnerId: string): Promise<string[]> {
  const ids = await partnerOwnLocationIds(container, partnerId)
  if (!ids.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: partnerStockLocationLink.entryPoint,
    fields: ["partner_id", "stock_location_id"],
    filters: { stock_location_id: ids },
  })
  const shared = new Set((data ?? []).filter((l: any) => l.partner_id !== partnerId).map((l: any) => l.stock_location_id))
  return ids.filter((id) => !shared.has(id))
}

/** A job not sent yet does not hold it: it goes out with the address as it is then. */
async function lockOf(container: MedusaContainer, id: string): Promise<DeliveryLock | null> {
  const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const one = { take: 1, select: ["id"] }
  const [coming, leaving, jobs] = await Promise.all([
    transfers.listGoodsTransfers({ to_location_id: id, status: ["draft", "in_transit"] }, one),
    transfers.listGoodsTransfers({ from_location_id: id, status: "draft" }, one),
    (container.resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns(
      { send_to_kind: "location", send_to_location_id: id, status: ["sent_to_partner", "in_progress"] },
      one
    ),
  ])
  if (coming.length || leaving.length) return "pieces_on_the_way"
  return jobs.length ? "job_with_maker" : null
}

export async function listDeliveryAddresses(container: MedusaContainer, partnerId: string): Promise<DeliveryAddress[]> {
  assertDedicated(partnerId)
  const ids = await ownIds(container, partnerId)
  if (!ids.length) return []
  const rows: any[] = await (container.resolve(Modules.STOCK_LOCATION) as any).listStockLocations(
    { id: ids },
    { relations: ["address"], order: { created_at: "ASC" }, take: null }
  )
  return Promise.all(
    rows.map(async (l) => ({
      id: l.id,
      name: l.name ?? null,
      address: {
        address_1: l.address?.address_1 ?? null,
        address_2: l.address?.address_2 ?? null,
        city: l.address?.city ?? null,
        province: l.address?.province ?? null,
        postal_code: l.address?.postal_code ?? null,
        phone: l.address?.phone ?? null,
      },
      complete: isDeliverable(l.address),
      locked: await lockOf(container, l.id),
    }))
  )
}

/** One write at a time per partner: two quick saves must not add two warehouses. */
const oneAtATime = <T>(container: MedusaContainer, partnerId: string, run: () => Promise<T>): Promise<T> =>
  (container.resolve(Modules.LOCKING) as any).execute(`partner-delivery-address:${partnerId}`, run, { timeout: 10 })

/** Add the first one. A second home warehouse is refused: finished goods would not know where to go. */
export async function addDeliveryAddress(container: MedusaContainer, partnerId: string, input: DeliveryAddressInput) {
  assertDedicated(partnerId)
  return oneAtATime(container, partnerId, async () => {
    if ((await partnerOwnLocationIds(container, partnerId)).length) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You already have a delivery address. Change that one.")
    }
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerId } })
    await createPartnerWarehouseWorkflow(container).run({
      input: {
        partner_id: partnerId,
        name: data?.[0]?.name || "Delivery address",
        address: { ...input, address_2: input.address_2 || null, country_code: "in" },
      },
    })
    return listDeliveryAddresses(container, partnerId)
  })
}

export async function changeDeliveryAddress(
  container: MedusaContainer,
  partnerId: string,
  id: string,
  input: DeliveryAddressInput
) {
  assertDedicated(partnerId)
  return oneAtATime(container, partnerId, async () => {
    if (!(await ownIds(container, partnerId)).includes(id)) throw notFound()
    const locked = await lockOf(container, id)
    if (locked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, LOCK_MESSAGE[locked])
    const location = await (container.resolve(Modules.STOCK_LOCATION) as any).retrieveStockLocation(id, { relations: ["address"] })
    const country = String(location.address?.country_code ?? "in").toLowerCase()
    if (country !== "in") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This address is outside India. Ask JYT to change it.")
    }
    const next = { ...input, address_2: input.address_2 || null }
    const same = Object.entries(next).every(([k, v]) => (location.address?.[k] ?? null) === v)
    if (!same) {
      const revision = Number(location.metadata?.[PICKUP_REVISION_METADATA_KEY]) || 1
      await updateStockLocationsWorkflow(container).run({
        input: {
          selector: { id },
          update: {
            address: { ...next, country_code: "in" } as any,
            // Couriers know this place by a name tied to the OLD address. The
            // next booking registers the new one under a new name.
            metadata: {
              ...(location.metadata ?? {}),
              [SHIPROCKET_PICKUP_METADATA_KEY]: "",
              [DELHIVERY_WAREHOUSE_METADATA_KEY]: "",
              [PICKUP_REVISION_METADATA_KEY]: revision + 1,
            },
          },
        },
      })
    }
    return listDeliveryAddresses(container, partnerId)
  })
}
