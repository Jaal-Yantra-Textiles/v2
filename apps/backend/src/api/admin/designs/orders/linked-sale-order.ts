import { Modules } from "@medusajs/framework/utils"

import designOrderLink from "../../../../links/design-order-link"
import designLineItemLink from "../../../../links/design-line-item-link"
import { isProductLine } from "../../../../workflows/designs/lib/product-lines"

/**
 * Does this design have a linked order that is a SALE — the thing that makes a
 * design order "converted" (see `isConverted`)?
 *
 * 🔴 The design↔order link is also written for WORK ORDERS. Since #2306 a design
 * can be put into production before its buyer pays: the partner's work order
 * (e.g. #5012, Devdaru stitching the Chupa shirt) links to the design, and every
 * design-order mutation then refused with "already converted" — the customer's
 * real order could never be raised, because the guard mistook the partner's
 * job for the customer's purchase.
 *
 * A work order is identified by its typed `work_order` row (same `order_` id),
 * never by metadata. Links to those are ignored; any other linked order still
 * counts, so a genuinely converted design order is refused exactly as before.
 *
 * A lookup failure answers "linked" — the guard's safe direction.
 */
/**
 * Which of these order ids are WORK ORDERS (have a typed `work_order` row).
 * A partner's job, not a customer's purchase — never the order a design order
 * "is", so never displayed as one (its currency and ₹0 lines are the partner's).
 */
export async function workOrderIdSet(query: any, orderIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(orderIds.filter(Boolean).map(String)))
  if (!ids.length) return new Set()
  const { data: workOrders = [] } = await query.graph({
    entity: "work_order",
    filters: { id: ids },
    fields: ["id"],
  })
  return new Set((workOrders as any[]).map((w) => String(w.id)))
}

export async function hasLinkedSaleOrder(query: any, designId: string): Promise<boolean> {
  try {
    const { data: links = [] } = await query.graph({
      entity: designOrderLink.entryPoint,
      filters: { design_id: designId },
      fields: ["order_id"],
    })
    const orderIds = Array.from(
      new Set((links as any[]).map((l) => l?.order_id).filter(Boolean).map(String))
    )
    if (!orderIds.length) return false

    const workOrderIds = await workOrderIdSet(query, orderIds)
    return orderIds.some((id) => !workOrderIds.has(id))
  } catch {
    return true
  }
}

/**
 * #2595 — PURE: which design answers "is this design order already a sale?".
 *
 * The routes asked it of the ANCHOR line's design. A product line's design is
 * the design behind a shop product, and it may have sold to someone else
 * before (the Lion shirt's design was on Rohan's completed order #5013), which
 * would make every guard read a brand-new order as converted. So a product
 * line never answers: the anchor's design if it is a design line, else the
 * order's first design line, else nobody (the cart's own stamps,
 * `completed_at` / `converted_order_id`, still decide).
 */
export function saleOrderCheckDesignId(
  anchor: { line_item_id: string; design_id: string | null; metadata?: unknown },
  lines: Array<{ line_item_id: string; design_id: string | null; metadata?: unknown }>
): string | null {
  if (!isProductLine(anchor.metadata) && anchor.design_id) return anchor.design_id
  const designLine = lines.find((l) => !isProductLine(l.metadata) && l.design_id)
  return designLine?.design_id ?? null
}

/**
 * `hasLinkedSaleOrder` for a design order named by any of its lines, with
 * product lines left out of the question (see `saleOrderCheckDesignId`).
 */
export async function hasLinkedSaleOrderForDesignOrder(
  scope: any,
  query: any,
  anchorLineItemId: string,
  anchorDesignId: string
): Promise<boolean> {
  try {
    const cartService: any = scope.resolve(Modules.CART)
    const [anchor] = await cartService.listLineItems(
      { id: anchorLineItemId },
      { select: ["id", "cart_id", "metadata"] }
    )
    if (!anchor || !isProductLine(anchor.metadata)) {
      return await hasLinkedSaleOrder(query, anchorDesignId)
    }
    const items: any[] = await cartService.listLineItems(
      { cart_id: anchor.cart_id },
      { select: ["id", "metadata"] }
    )
    const ids = items.map((i) => i.id)
    const { data: links = [] } = ids.length
      ? await query.graph({
          entity: designLineItemLink.entryPoint,
          filters: { line_item_id: ids },
          fields: ["design_id", "line_item_id"],
        })
      : { data: [] }
    const designByLine: Record<string, string> = {}
    for (const l of links as any[]) designByLine[l.line_item_id] = l.design_id
    const lines = items.map((i) => ({
      line_item_id: i.id,
      design_id: designByLine[i.id] ?? i.metadata?.design_id ?? null,
      metadata: i.metadata,
    }))
    const designId = saleOrderCheckDesignId(
      { line_item_id: anchor.id, design_id: anchorDesignId, metadata: anchor.metadata },
      lines
    )
    return designId ? await hasLinkedSaleOrder(query, designId) : false
  } catch {
    // Same stance as hasLinkedSaleOrder: unsure reads as "a sale may exist".
    return true
  }
}
