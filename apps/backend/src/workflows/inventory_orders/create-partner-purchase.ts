import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { resolvePartnerHomeLocationById } from "../../api/partners/lib/partner-home-location"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../lib/partner-plan-features"
import { purchaseFeeBps } from "../../modules/inventory_orders/lib/buyer-fee"
import { createInventoryOrderWorkflow } from "./create-inventory-orders"
import { buyableItemIds } from "../../lib/partner-trade"

/**
 * #2732 S1 — a producer partner buys materials from a supplier partner.
 *
 * It is an ordinary inventory order with one difference: the buyer is a
 * partner (`buyer_partner_id`), not us. Goods go FROM the supplier's warehouse
 * TO the producer's, so the producer's existing "Incoming deliveries" screen
 * finds it and their receipt count is what posts stock — nothing new there.
 *
 * Deliberately NOT done here:
 * - the supplier is not linked or messaged. The order stays Pending until the
 *   producer has paid us (S1b); only then is it sent. An unpaid order must
 *   never reach a supplier's screen.
 * - no payment terms other than the default `on_receipt`: the supplier is
 *   credited after receipt AND our quality check (S1c), never in advance.
 */

export type PartnerPurchaseLine = {
  inventory_item_id: string
  quantity: number
  /** Agreed per-unit price, in the order currency. */
  price: number
}

export type CreatePartnerPurchaseInput = {
  buyer_partner_id: string
  /** The producer's own warehouse, resolved by the route the same way incoming deliveries are. */
  buyer_location_id: string | null
  supplier_partner_id: string
  order_lines: PartnerPurchaseLine[]
  currency_code?: string
  expected_delivery_date?: Date
  notes?: string
  /** #3062 slice 3 — delivered straight to this maker, for this run (route-resolved). */
  deliver_to_partner_id?: string | null
  for_production_run_id?: string | null
  /** Where it is dropped (route-resolved). `later` = no destination yet; the buyer needs no warehouse. */
  drop_choice?: "own_warehouse" | "maker" | "later" | null
  drop_design_id?: string | null
}

type ValidatedPurchase = {
  to_location_id: string
  from_location_id: string
}

/** PURE — exported for unit tests. Throws the first reason a purchase is refused. */
export function assertPurchaseAllowed(args: {
  is_producer: boolean
  buyer_partner_id: string
  buyer_location_id: string | null
  supplier: { id: string; status?: string | null } | null
  supplier_location_id: string | null
  lines: PartnerPurchaseLine[]
  stocked_item_ids: Set<string>
  /** The buyer decides the place later: no delivery warehouse is needed yet. */
  drop_later?: boolean
}): ValidatedPurchase {
  if (!args.is_producer) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Buying materials from other partners is part of the producer plan. Upgrade to Growth to use it."
    )
  }
  if (!args.supplier) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Supplier not found.")
  }
  if (args.supplier.id === args.buyer_partner_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "You cannot buy from yourself.")
  }
  if (args.supplier.status !== "active") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This supplier is not taking orders right now.")
  }
  if (!args.buyer_location_id && !args.drop_later) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Set up your warehouse first — we need to know where the materials should be delivered."
    )
  }
  if (!args.supplier_location_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This supplier has no warehouse set up yet, so we cannot ship from them."
    )
  }
  if (!args.drop_later && args.supplier_location_id === args.buyer_location_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Supplier and delivery warehouse are the same.")
  }
  if (!args.lines.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Add at least one material.")
  }
  const seen = new Set<string>()
  for (const line of args.lines) {
    if (seen.has(line.inventory_item_id)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Material ${line.inventory_item_id} is listed twice — combine the quantities.`
      )
    }
    seen.add(line.inventory_item_id)
    if (!args.stocked_item_ids.has(line.inventory_item_id)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Material ${line.inventory_item_id} is not stocked by this supplier.`
      )
    }
  }
  // Undecided: there is no destination; the supplier's end stands in only where a location id is required.
  return {
    to_location_id: args.drop_later ? args.supplier_location_id : (args.buyer_location_id as string),
    from_location_id: args.supplier_location_id,
  }
}

export const validatePartnerPurchaseStep = createStep(
  "validate-partner-purchase-step",
  async (input: CreatePartnerPurchaseInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    const [isProducer, supplierRes, supplierLoc] = await Promise.all([
      partnerHasPlanFeature(container, input.buyer_partner_id, PLAN_FEATURE_PRODUCER),
      query.graph({
        entity: "partners",
        fields: ["id", "status"],
        filters: { id: input.supplier_partner_id },
      }),
      resolvePartnerHomeLocationById(container as any, input.supplier_partner_id),
    ])

    const itemIds = Array.from(new Set((input.order_lines ?? []).map((l) => l.inventory_item_id)))
    let stocked = new Set<string>()
    if (supplierLoc.location_id && itemIds.length) {
      const { data: levels } = await query.graph({
        entity: "inventory_level",
        fields: ["inventory_item_id", "location_id"],
        filters: { inventory_item_id: itemIds, location_id: supplierLoc.location_id },
      })
      // #2935 — and only what the supplier lets other partners buy (raw
      // materials, own stock, products they opened): never a finished product
      // they did not open, even when its id is posted directly.
      const atSupplier = Array.from(new Set((levels ?? []).map((l: any) => l.inventory_item_id))) as string[]
      const buyable = await buyableItemIds(container, input.supplier_partner_id, atSupplier)
      stocked = new Set(atSupplier.filter((id) => buyable.has(id)))
    }

    const validated = assertPurchaseAllowed({
      is_producer: isProducer,
      buyer_partner_id: input.buyer_partner_id,
      buyer_location_id: input.buyer_location_id,
      supplier: supplierRes?.data?.[0] ?? null,
      supplier_location_id: supplierLoc.location_id,
      lines: input.order_lines ?? [],
      stocked_item_ids: stocked,
      drop_later: input.drop_choice === "later",
    })
    return new StepResponse(validated)
  }
)

export const createPartnerPurchaseWorkflow = createWorkflow(
  "create-partner-purchase-workflow",
  function (input: CreatePartnerPurchaseInput) {
    const validated = validatePartnerPurchaseStep(input)

    const orderInput = transform({ input, validated }, ({ input, validated }) => {
      const lines = input.order_lines.map((l) => ({
        inventory_item_id: l.inventory_item_id,
        quantity: Number(l.quantity),
        price: Number(l.price),
      }))
      return {
        quantity: lines.reduce((s, l) => s + l.quantity, 0),
        total_price: lines.reduce((s, l) => s + l.quantity * l.price, 0),
        currency_code: (input.currency_code || "inr").toLowerCase(),
        status: "Pending" as const,
        expected_delivery_date: input.expected_delivery_date,
        order_date: new Date(),
        shipping_address: {},
        stock_location_id: validated.to_location_id,
        from_stock_location_id: validated.from_location_id,
        order_lines: lines,
        is_sample: false,
        payment_terms: "on_receipt" as const,
        buyer_partner_id: input.buyer_partner_id,
        supplier_partner_id: input.supplier_partner_id,
        deliver_to_partner_id: input.deliver_to_partner_id ?? null,
        for_production_run_id: input.for_production_run_id ?? null,
        drop_choice: input.drop_choice ?? (input.deliver_to_partner_id ? "maker" : "own_warehouse"),
        drop_decided_at: input.drop_choice === "later" ? null : new Date(),
        drop_design_id: input.drop_design_id ?? null,
        // JYT's margin: from the server's setting, never from the request.
        jyt_fee_bps: purchaseFeeBps() || null,
        no_destination: input.drop_choice === "later",
        metadata: input.notes ? { buyer_notes: input.notes } : undefined,
      }
    })

    const created = createInventoryOrderWorkflow.runAsStep({ input: orderInput as any })

    const result = transform({ created }, ({ created }) => ({
      inventory_order_id: (created as any)?.order?.id as string,
    }))
    return new WorkflowResponse(result)
  }
)
