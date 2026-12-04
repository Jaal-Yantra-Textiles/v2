import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import partnerProductLink from "../links/partner-product"
import { createPartnerNotification } from "./notifications/create-partner-notification"

/**
 * #2732 — a MAKER (the supplier partner who makes a product) may edit the
 * production details of that product even when it is listed on someone else's
 * store: people, maker story, spec and production photos. Never price, stock,
 * title or the seller's photos; edits go live and the seller is notified.
 *
 * Who is the maker: the product records it, either as the drop-ship supplier
 * (`metadata.dropship.supplier_partner_id`, set when drop-ship is switched on)
 * or as the supplier it was bought from (`metadata.supplier_partner_id`, set
 * when JYT lists a supplier's product for a seller).
 */

/** PURE — is this partner the recorded maker of a product with this metadata? */
export function isMakerOf(metadata: any, partnerId: string | null | undefined): boolean {
  if (!partnerId || !metadata || typeof metadata !== "object") return false
  return metadata.supplier_partner_id === partnerId || metadata?.dropship?.supplier_partner_id === partnerId
}

/** The maker-story fields a maker may set; made-to-order and MOQ stay the seller's. */
export const MAKER_ARTISAN_FIELDS = ["maker_story", "lead_time_days", "lead_time_label", "production_photos"] as const

/**
 * The spec fields a maker may set: how it is made. Custom-order switches and
 * the buyer-facing option groups decide what can be ordered, so they stay the
 * seller's.
 */
export const MAKER_SPEC_FIELDS = [
  "weave_technique",
  "weave_label",
  "params",
  "finished_length_cm",
  "finished_width_cm",
  "size_label",
  "finishes",
  "notes",
  "colors",
  "fields",
] as const

const pick = <T extends Record<string, any>>(body: T, keys: readonly string[]): Partial<T> => {
  const out: Record<string, any> = {}
  for (const k of keys) if (body && k in body) out[k] = body[k]
  return out as Partial<T>
}

/** PURE — keep only the maker-story fields a maker may write. */
export const pickMakerArtisanFields = <T extends Record<string, any>>(body: T) => pick(body, MAKER_ARTISAN_FIELDS)

/** PURE — keep only the spec fields a maker may write. */
export const pickMakerSpecFields = <T extends Record<string, any>>(body: T) => pick(body, MAKER_SPEC_FIELDS)

export type MakerProduct = {
  id: string
  title: string
  handle: string | null
  thumbnail: string | null
  status: string
  seller_name: string | null
}

/** Products this partner makes that are listed on OTHER stores. */
export async function listMakerProducts(
  container: any,
  partnerId: string,
  ownChannelId: string | null
): Promise<MakerProduct[]> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const rows = await pg("product")
    .select("id")
    .whereNull("deleted_at")
    .andWhere((q: any) =>
      q
        .whereRaw(`metadata->>'supplier_partner_id' = ?`, [partnerId])
        .orWhereRaw(`metadata->'dropship'->>'supplier_partner_id' = ?`, [partnerId])
    )
    .limit(500)
  const ids = (rows || []).map((r: any) => r.id)
  if (!ids.length) return []

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id", "title", "handle", "thumbnail", "status", "metadata", "sales_channels.id"],
    filters: { id: ids },
  })
  const theirs = (products || []).filter(
    (p: any) =>
      isMakerOf(p.metadata, partnerId) &&
      !(ownChannelId && (p.sales_channels || []).some((c: any) => c?.id === ownChannelId))
  )
  const channelIds = Array.from(
    new Set(theirs.flatMap((p: any) => (p.sales_channels || []).map((c: any) => c?.id)).filter(Boolean))
  )
  const storeByChannel = new Map<string, string>()
  if (channelIds.length) {
    const { data: stores } = await query
      .graph({ entity: "store", fields: ["name", "default_sales_channel_id"], filters: { default_sales_channel_id: channelIds } })
      .catch(() => ({ data: [] }))
    for (const s of stores || []) if (s?.default_sales_channel_id) storeByChannel.set(s.default_sales_channel_id, s.name)
  }
  return theirs
    .map((p: any) => ({
      id: p.id,
      title: p.title,
      handle: p.handle ?? null,
      thumbnail: p.thumbnail ?? null,
      status: p.status,
      seller_name:
        (p.sales_channels || []).map((c: any) => storeByChannel.get(c?.id)).find(Boolean) ?? null,
    }))
    .sort((a: MakerProduct, b: MakerProduct) => a.title.localeCompare(b.title))
}

/**
 * Tell the selling partner a maker changed their product's production details.
 * Never throws — the edit is already saved.
 */
export async function notifySellerOfMakerEdit(
  container: any,
  /** `what` reads after "updated" / "changed": "the maker story", "who made it". */
  input: { product_id: string; maker_partner_id: string; what: string }
): Promise<void> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const [{ data: links }, { data: products }, { data: makers }] = await Promise.all([
      query.graph({ entity: partnerProductLink.entryPoint, fields: ["partner_id"], filters: { product_id: input.product_id } }),
      query.graph({ entity: "product", fields: ["id", "title"], filters: { id: input.product_id } }),
      query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: input.maker_partner_id } }),
    ])
    const sellers = Array.from(
      new Set((links || []).map((l: any) => l.partner_id).filter((id: string) => id && id !== input.maker_partner_id))
    ) as string[]
    const title = products?.[0]?.title ?? "your product"
    const maker = makers?.[0]?.name ?? "The maker"
    for (const partner_id of sellers) {
      await createPartnerNotification(container, {
        partner_id,
        title: `${maker} updated ${input.what}`,
        description: `${maker} changed the ${input.what} on "${title}". It is live on your store.`,
        url: `/products/${input.product_id}`,
        resource_type: "product",
        resource_id: input.product_id,
        trigger_type: "product.maker_edit",
      })
    }
  } catch (e: any) {
    logger.warn(`[maker-products] could not notify the seller of ${input.product_id}: ${e?.message ?? e}`)
  }
}
