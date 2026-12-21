import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import RawMaterialInventoryLink from "../links/raw-material-data-inventory"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PARTNER_MODULE } from "../modules/partner"
import { classifyInventoryItem, InventoryItemKind, isBuyableByPartners } from "../workflows/inventory/lib/inventory-item-kind"

/**
 * #2935 — classify stock rows held by ONE partner (the owner of the
 * warehouse they sit in): material / open_to_partners / product.
 *
 * Four queries whatever the number of rows. Never throws: when the facts
 * cannot be read every row is `product` for buying (fail closed: never offer
 * something the owner did not open) — callers that SHOW stock pass
 * `onError: "material"` to fail open instead.
 */
export async function classifyPartnerStock(
  container: any,
  ownerPartnerId: string,
  itemIds: string[],
  opts: {
    onError?: InventoryItemKind
    /**
     * Filled with a readable name per row that has a product behind it:
     * "Product · Variant". Medusa titles a variant's stock row with the
     * variant alone ("1 m"), which says nothing in a list.
     */
    labels?: Map<string, string>
  } = {}
): Promise<Map<string, InventoryItemKind>> {
  const kinds = new Map<string, InventoryItemKind>()
  const ids = Array.from(new Set(itemIds.filter(Boolean)))
  if (!ids.length) return kinds
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  try {
    const [{ data: rmLinks }, { data: variantLinks }] = await Promise.all([
      query.graph({
        entity: RawMaterialInventoryLink.entryPoint,
        fields: ["inventory_item_id"],
        filters: { inventory_item_id: ids },
      }),
      query.graph({
        entity: "product_variant_inventory_item",
        fields: ["inventory_item_id", "variant_id"],
        filters: { inventory_item_id: ids },
      }),
    ])
    const withRaw = new Set((rmLinks ?? []).map((l: any) => l.inventory_item_id))
    const variantIds = Array.from(new Set((variantLinks ?? []).map((l: any) => l.variant_id).filter(Boolean)))
    const productOfVariant = new Map<string, string>()
    if (variantIds.length) {
      const { data: variants } = await query.graph({
        entity: "product_variant",
        fields: ["id", "title", "product_id", "product.title"],
        filters: { id: variantIds },
      })
      for (const v of (variants ?? []) as any[]) {
        if (v.product_id) productOfVariant.set(v.id, v.product_id)
        if (opts.labels && v.product?.title) {
          const label = productStockLabel(v.product.title, v.title)
          for (const l of (variantLinks ?? []) as any[]) {
            if (l.variant_id === v.id && !opts.labels.has(l.inventory_item_id)) opts.labels.set(l.inventory_item_id, label)
          }
        }
      }
    }
    const productIds = Array.from(new Set(productOfVariant.values()))
    const open = await openProductIds(container, ownerPartnerId, productIds)
    for (const id of ids) {
      const product_ids = Array.from(
        new Set(
          (variantLinks ?? [])
            .filter((l: any) => l.inventory_item_id === id)
            .map((l: any) => productOfVariant.get(l.variant_id))
            .filter(Boolean) as string[]
        )
      )
      kinds.set(id, classifyInventoryItem({ has_raw_material: withRaw.has(id), product_ids, open_product_ids: open }))
    }
  } catch {
    for (const id of ids) kinds.set(id, opts.onError ?? "product")
  }
  return kinds
}

/** PURE: "Handloom sheet · Queen"; the product alone when the variant adds nothing. */
export function productStockLabel(productTitle: string, variantTitle?: string | null): string {
  const v = String(variantTitle ?? "").trim()
  if (!v || v.toLowerCase() === "default" || v.toLowerCase() === "default variant" || v === productTitle) return productTitle
  return `${productTitle} · ${v}`
}

/** The products among `productIds` that `partnerId` opened to other partners. */
export async function openProductIds(container: any, partnerId: string, productIds: string[]): Promise<Set<string>> {
  if (!productIds.length) return new Set()
  const svc: any = container.resolve(PARTNER_MODULE)
  const rows = await svc.listPartnerTradeListings(
    { partner_id: partnerId, product_id: productIds, enabled: true },
    { select: ["product_id"], take: productIds.length }
  )
  return new Set((rows ?? []).map((r: any) => r.product_id))
}

/** Is this product open to other partners (for its owner)? */
export async function isProductOpenToPartners(container: any, partnerId: string, productId: string) {
  return (await openProductIds(container, partnerId, [productId])).has(productId)
}

/** Open or close one product to other partners. Upserts the single row. */
export async function setProductOpenToPartners(
  container: any,
  partnerId: string,
  productId: string,
  enabled: boolean
) {
  const svc: any = container.resolve(PARTNER_MODULE)
  const [row] = await svc.listPartnerTradeListings({ partner_id: partnerId, product_id: productId }, { take: 1 })
  if (row) {
    if (row.enabled !== enabled) await svc.updatePartnerTradeListings({ id: row.id, enabled })
  } else {
    await svc.createPartnerTradeListings({ partner_id: partnerId, product_id: productId, enabled })
  }
  return { product_id: productId, open_to_partners: enabled }
}

/**
 * #2935 — of the items at a supplier's warehouse, the ones other partners may
 * buy: raw materials, stock rows with no product behind them, and products the
 * supplier opened to partners. Fails CLOSED (a read error offers nothing):
 * never sell something the owner did not open.
 */
export async function buyableItemIds(
  scope: any,
  supplierId: string,
  itemIds: string[],
  labels?: Map<string, string>
): Promise<Set<string>> {
  const kinds = await classifyPartnerStock(scope, supplierId, itemIds, { labels })
  const jyts = await jytEarmarkedItemIds(scope, supplierId, itemIds)
  return new Set(itemIds.filter((id) => !jyts.has(id) && isBuyableByPartners(kinds.get(id) ?? "product")))
}

/**
 * #2990 — of the items in a partner's warehouse, the ones where JYT's stock
 * stands for a producer: an active earmark there, or a live JYT material line
 * sent to this partner as the maker. It is not the partner's to sell, so the
 * item never appears in their "Sell to other partners" (even when they also
 * hold some of their own: fail closed). When the read fails, every item counts
 * as held.
 */
export async function jytEarmarkedItemIds(scope: any, holderPartnerId: string, itemIds: string[]): Promise<Set<string>> {
  if (!itemIds.length) return new Set()
  try {
    const svc: any = scope.resolve(ORDER_INVENTORY_MODULE)
    const [earmarks, lines] = await Promise.all([
      svc.listMaterialEarmarks(
        { holder_partner_id: holderPartnerId, inventory_item_id: itemIds, status: "active" },
        { select: ["inventory_item_id"], take: null }
      ),
      svc.listPurchaseBillMaterials(
        { maker_partner_id: holderPartnerId, inventory_item_id: itemIds, status: ["awaiting_payment", "active"] },
        { select: ["inventory_item_id"], take: null }
      ),
    ])
    return new Set([...(earmarks ?? []), ...(lines ?? [])].map((r: any) => r.inventory_item_id))
  } catch {
    return new Set(itemIds)
  }
}
