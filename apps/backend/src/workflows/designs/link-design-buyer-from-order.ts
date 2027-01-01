import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import designCustomerLink from "../../links/design-customer-link"
import designOrderLink from "../../links/design-order-link"
import { findWorkOrder } from "../../lib/work-orders/read-work-orders"
import { DESIGN_MODULE } from "../../modules/designs"

/**
 * The buyer of a design ORDER owns the design (founder 2026-12-05).
 *
 * Every customer email about a design — production started, materials
 * delivered, production complete — resolves its recipient through the
 * design ↔ customer link and returns SILENTLY when there is none. A design
 * order converted into a real order linked the design to the ORDER but never
 * to the BUYER, so Lars (order #5022) was sold two custom trousers and heard
 * nothing as they were made.
 *
 * Rules (decideDesignBuyerLinks, pure):
 *  - Only a SALE order with a customer: a partner's work order on the design
 *    is not a purchase and its "customer" is not the design's owner.
 *  - Only designs with NO customer yet. An existing owner is never replaced —
 *    the design may have been commissioned by someone else and resold.
 *  - Writes the link only; sends nothing. The order confirmation already went
 *    out; later production emails now find their recipient.
 */
export type DesignBuyerDecision = {
  link: string[]
  already_theirs: string[]
  owned_by_other: Array<{ design_id: string; customer_id: string }>
  skipped_reason: "no_customer" | "work_order" | "no_designs" | null
}

export const decideDesignBuyerLinks = (input: {
  customer_id: string | null | undefined
  is_work_order: boolean
  design_ids: string[]
  existing: Array<{ design_id: string; customer_id: string }>
}): DesignBuyerDecision => {
  const empty = { link: [], already_theirs: [], owned_by_other: [] }
  if (input.is_work_order) return { ...empty, skipped_reason: "work_order" }
  if (!input.customer_id) return { ...empty, skipped_reason: "no_customer" }
  const ids = [...new Set(input.design_ids.filter(Boolean))]
  if (!ids.length) return { ...empty, skipped_reason: "no_designs" }

  const owners = new Map<string, string[]>()
  for (const e of input.existing) {
    owners.set(e.design_id, [...(owners.get(e.design_id) ?? []), e.customer_id])
  }
  const out: DesignBuyerDecision = { ...empty, link: [], already_theirs: [], owned_by_other: [], skipped_reason: null }
  for (const id of ids) {
    const current = owners.get(id) ?? []
    if (!current.length) out.link.push(id)
    else if (current.includes(input.customer_id)) out.already_theirs.push(id)
    else out.owned_by_other.push({ design_id: id, customer_id: current[0] })
  }
  return out
}

export async function linkDesignBuyerFromOrder(
  container: MedusaContainer,
  orderId: string,
  opts?: { dryRun?: boolean }
): Promise<DesignBuyerDecision & { order_id: string; customer_id: string | null }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY) as any

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "items.metadata"],
    filters: { id: orderId },
  })
  const order = orders?.[0]
  const customerId: string | null = order?.customer_id ?? null

  // Designs on the order: the order-level link AND each item's design_id, so a
  // design order whose link step lagged is still covered.
  const { data: orderLinks } = await query.graph({
    entity: designOrderLink.entryPoint,
    fields: ["design_id"],
    filters: { order_id: orderId },
  })
  const designIds = [
    ...((orderLinks || []) as any[]).map((r) => r.design_id),
    ...((order?.items || []) as any[]).map((i) => i?.metadata?.design_id),
  ].filter((v): v is string => typeof v === "string" && !!v)

  const isWorkOrder = !!(await findWorkOrder(container, orderId).catch(() => null))

  const uniqueIds = [...new Set(designIds)]
  const { data: existing } = uniqueIds.length
    ? await query.graph({
        entity: designCustomerLink.entryPoint,
        fields: ["design_id", "customer_id"],
        filters: { design_id: uniqueIds },
      })
    : { data: [] }

  // Only designs that still exist — a stale metadata.design_id must not create
  // a dangling link that reads as a real owner.
  const { data: liveDesigns } = uniqueIds.length
    ? await query.graph({ entity: "design", fields: ["id"], filters: { id: uniqueIds } })
    : { data: [] }
  const live = new Set(((liveDesigns || []) as any[]).map((d) => String(d.id)))

  const decision = decideDesignBuyerLinks({
    customer_id: customerId,
    is_work_order: isWorkOrder,
    design_ids: uniqueIds.filter((id) => live.has(id)),
    existing: ((existing || []) as any[]).filter((e) => e?.customer_id),
  })

  if (!opts?.dryRun && decision.link.length && customerId) {
    const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as any
    await remoteLink.create(
      decision.link.map((designId) => ({
        [DESIGN_MODULE]: { design_id: designId },
        [Modules.CUSTOMER]: { customer_id: customerId },
      }))
    )
  }

  return { ...decision, order_id: orderId, customer_id: customerId }
}
