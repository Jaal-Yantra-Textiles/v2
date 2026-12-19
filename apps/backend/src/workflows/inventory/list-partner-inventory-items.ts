import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import RawMaterialInventoryLink from "../../links/raw-material-data-inventory"
import { classifyInventoryItem, InventoryItemKind, ProductFacts } from "./lib/inventory-item-kind"

// #843 — the partner inventory listing, lifted out of
// `GET /partners/inventory-items` into a workflow so the admin inspection
// mirror (`GET /admin/partners/:id/inventory-items`) runs the SAME logic
// rather than re-deriving it. The route keeps auth and resolving WHICH stock
// location is the partner's; everything after that lives here.

export type ListPartnerInventoryItemsWorkflowInput = {
  /** The partner's stock location — the whole scoping rule for this surface. */
  locationId: string
  q?: string
  offset: number
  limit: number
  /**
   * #2935 — include finished products (not fabric). Off by default: the page
   * is for what a partner makes things FROM.
   */
  include_products?: boolean
}

/**
 * Which rows are raw materials, and which products sit behind each row. Never
 * throws: a row whose facts cannot be read is treated as material, so a read
 * failure shows too much rather than hiding someone's stock.
 */
async function loadItemKinds(container: any, itemIds: string[]): Promise<Map<string, InventoryItemKind>> {
  const kinds = new Map<string, InventoryItemKind>()
  if (!itemIds.length) return kinds
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  try {
    const [{ data: rmLinks }, { data: variantLinks }] = await Promise.all([
      query.graph({
        entity: RawMaterialInventoryLink.entryPoint,
        fields: ["inventory_item_id"],
        filters: { inventory_item_id: itemIds },
      }),
      query.graph({
        entity: "product_variant_inventory_item",
        fields: ["inventory_item_id", "variant_id"],
        filters: { inventory_item_id: itemIds },
      }),
    ])
    const withRaw = new Set((rmLinks ?? []).map((l: any) => l.inventory_item_id))
    const variantIds = Array.from(new Set((variantLinks ?? []).map((l: any) => l.variant_id).filter(Boolean)))
    const productByVariant = new Map<string, ProductFacts>()
    if (variantIds.length) {
      const { data: variants } = await query.graph({
        entity: "product_variant",
        fields: ["id", "product.hs_code", "product.metadata", "product.type.value", "product.categories.name"],
        filters: { id: variantIds },
      })
      for (const v of (variants ?? []) as any[]) {
        const p = v.product
        if (!p) continue
        productByVariant.set(v.id, {
          hs_code: p.hs_code ?? null,
          metadata: p.metadata ?? null,
          type_value: p.type?.value ?? null,
          category_names: (p.categories ?? []).map((c: any) => c?.name).filter(Boolean),
        })
      }
    }
    for (const id of itemIds) {
      const products = (variantLinks ?? [])
        .filter((l: any) => l.inventory_item_id === id)
        .map((l: any) => productByVariant.get(l.variant_id))
        .filter(Boolean) as ProductFacts[]
      kinds.set(id, classifyInventoryItem({ has_raw_material: withRaw.has(id), products }))
    }
  } catch {
    for (const id of itemIds) kinds.set(id, "material")
  }
  return kinds
}

/**
 * Every inventory item that has a level at the partner's location, with its
 * levels scoped to that location and the per-location totals aggregated onto
 * the item.
 *
 * `listAndCountInventoryItems` does NOT populate the top-level
 * stocked/reserved/incoming quantities (they come back null) but the partner UI
 * list AND detail read them off the item directly — hence the aggregation.
 */
export const resolvePartnerInventoryItemsStep = createStep(
  "resolve-partner-inventory-items",
  async (input: { locationId: string }, { container }) => {
    const inventoryService = container.resolve(Modules.INVENTORY) as any

    // Levels at the partner's location give us their item ids.
    const [levels] = await inventoryService.listAndCountInventoryLevels(
      { location_id: input.locationId },
      { take: 1000 }
    )

    const itemIds = [
      ...new Set(
        (levels || []).map((l: any) => l.inventory_item_id).filter(Boolean)
      ),
    ] as string[]

    if (itemIds.length === 0) {
      return new StepResponse([] as any[])
    }

    const [items] = await inventoryService.listAndCountInventoryItems(
      { id: itemIds },
      { take: itemIds.length, relations: ["location_levels"] }
    )

    const kinds = await loadItemKinds(container, itemIds)

    const scoped = (items || []).map((item: any) => {
      const itemLevels = (item.location_levels || []).filter(
        (ll: any) => ll.location_id === input.locationId
      )
      const sum = (
        field: "stocked_quantity" | "reserved_quantity" | "incoming_quantity"
      ) =>
        itemLevels.reduce(
          (acc: number, lvl: any) => acc + (Number(lvl?.[field]) || 0),
          0
        )

      return {
        ...item,
        kind: kinds.get(item.id) ?? "material",
        location_levels: itemLevels,
        stocked_quantity: sum("stocked_quantity"),
        reserved_quantity: sum("reserved_quantity"),
        incoming_quantity: sum("incoming_quantity"),
      }
    })

    return new StepResponse(scoped as any[])
  }
)

export const listPartnerInventoryItemsWorkflow = createWorkflow(
  "list-partner-inventory-items",
  (input: ListPartnerInventoryItemsWorkflowInput) => {
    const items = resolvePartnerInventoryItemsStep({
      locationId: input.locationId,
    })

    const output = transform({ items, input }, ({ items, input }) => {
      // Free-text search over sku/title. The location-scoped fetch above can't
      // filter on these, so it is matched in-app (same approach as the
      // raw-materials route). Without it the partner UI search box silently
      // returns the full list (#484).
      const needle = input.q?.trim().toLowerCase()
      const shown = input.include_products
        ? (items as any[])
        : (items as any[]).filter((item: any) => item?.kind !== "product")
      const hidden_products = (items as any[]).length - shown.length
      const matched = needle
        ? shown.filter((item: any) =>
            [item?.sku, item?.title].some(
              (c) => typeof c === "string" && c.toLowerCase().includes(needle)
            )
          )
        : shown

      // Paginate AFTER filtering, so `count` is the total matched and the UI
      // pager is correct (#484).
      const safeOffset = input.offset > 0 ? input.offset : 0
      const safeLimit = input.limit > 0 ? input.limit : matched.length

      return {
        inventory_items: matched.slice(safeOffset, safeOffset + safeLimit),
        count: matched.length,
        offset: safeOffset,
        limit: safeLimit,
        /** #2935 — finished products left out (ask with include_products=true). */
        hidden_products,
      }
    })

    return new WorkflowResponse(output)
  }
)

export default listPartnerInventoryItemsWorkflow
