/**
 * @route GET  /partners/purchases — this partner's material purchases (they are the BUYER)
 * @route POST /partners/purchases — order materials from another partner (#2732 S1)
 * @scope partner
 *
 * Only partners on a plan with the `producer` feature may create one.
 * `deliver_to` (#3062 slice 3) sends it straight to a maker working one of the
 * caller's jobs on their design: the maker's warehouse is the destination,
 * the caller is still the buyer, and a double tap returns the first order. The
 * order is created Pending and is NOT sent to the supplier: that happens once
 * the producer has paid (S1b).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { createPartnerPurchaseWorkflow } from "../../../workflows/inventory_orders/create-partner-purchase"
import { linkPurchaseToDesign } from "../../../lib/design-fabric"
import { resolveDropDestination } from "../../../lib/purchase-drop"
import {
  findRecentDuplicatePurchase,
  resolveMakerJobDestination,
  withSupplierToMakerCreateLock,
} from "../../../lib/supplier-to-maker"
import { assertPartnerOwnsDesign } from "../designs/helpers"
import { getPartnerFromAuthContext } from "../helpers"
import { resolvePartnerHomeLocation } from "../lib/partner-home-location"
import { getPartnerPurchase, listPartnerPurchases } from "./lib/read-purchases"
import { PartnerCreatePurchaseReq, PartnerListPurchasesQuery } from "./validators"

export const GET = async (
  req: AuthenticatedMedusaRequest<unknown, PartnerListPurchasesQuery>,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const q = (req.validatedQuery ?? {}) as PartnerListPurchasesQuery
  const { purchases, count } = await listPartnerPurchases(req.scope, partner.id, {
    limit: q.limit ?? 20,
    offset: q.offset ?? 0,
  })
  res.json({ purchases, count, limit: q.limit ?? 20, offset: q.offset ?? 0 })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCreatePurchaseReq>,
  res: MedusaResponse
) => {
  const body = req.validatedBody

  if (body.drop && body.deliver_to) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Send either drop or deliver_to, not both.")
  }
  // A maker named in `drop` with an open job: the same door as `deliver_to`.
  if (body.drop?.to === "maker") {
    if (!body.design_id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say which design this fabric is for (design_id).")
    }
    const { partner, design } = await assertPartnerOwnsDesign(req as any, body.design_id)
    const dest = await resolveDropDestination(req.scope, {
      producerId: partner.id,
      designId: design.id,
      choice: "maker",
      maker_partner_id: body.drop.maker_partner_id,
      run_id: body.drop.run_id,
    })
    if (dest.run_id) {
      body.deliver_to = { maker_partner_id: dest.maker_partner_id!, design_id: design.id, run_id: dest.run_id }
    } else {
      // Their job has not started: the fabric waits at the maker for it.
      const { result } = await createPartnerPurchaseWorkflow(req.scope).run({
        input: {
          buyer_partner_id: partner.id,
          buyer_location_id: dest.location_id,
          supplier_partner_id: body.supplier_partner_id,
          order_lines: body.order_lines,
          currency_code: body.currency_code,
          expected_delivery_date: body.expected_delivery_date,
          notes: body.notes,
          deliver_to_partner_id: dest.maker_partner_id,
          drop_choice: "maker",
          drop_design_id: design.id,
        },
      })
      await linkPurchaseToDesign(req.scope, design.id, result.inventory_order_id)
      const purchase = await getPartnerPurchase(req.scope, partner.id, result.inventory_order_id)
      if (!purchase) {
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Purchase was created but could not be read back.")
      }
      return res.status(201).json({ purchase })
    }
  }

  // #3062 slice 3 — straight to a maker working one of the caller's jobs.
  if (body.deliver_to) {
    const { partner, design } = await assertPartnerOwnsDesign(req as any, body.deliver_to.design_id)
    const dest = await resolveMakerJobDestination(req.scope, {
      producerId: partner.id,
      designId: design.id,
      makerId: body.deliver_to.maker_partner_id,
      runId: body.deliver_to.run_id ?? null,
    })
    const lines = body.order_lines.map((l) => ({
      inventory_item_id: l.inventory_item_id,
      quantity: Number(l.quantity),
      price: Number(l.price),
    }))
    const { orderId, created } = await withSupplierToMakerCreateLock(req.scope, partner.id, dest.run_id, async () => {
      const existing = await findRecentDuplicatePurchase(req.scope, {
        producerId: partner.id,
        supplierId: body.supplier_partner_id,
        runId: dest.run_id,
        lines,
      })
      if (existing) return { orderId: existing, created: false }
      const { result } = await createPartnerPurchaseWorkflow(req.scope).run({
        input: {
          buyer_partner_id: partner.id,
          buyer_location_id: dest.location_id,
          supplier_partner_id: body.supplier_partner_id,
          order_lines: lines,
          currency_code: body.currency_code,
          expected_delivery_date: body.expected_delivery_date,
          notes: body.notes,
          deliver_to_partner_id: dest.maker_partner_id,
          for_production_run_id: dest.run_id,
          drop_choice: "maker",
          drop_design_id: design.id,
        },
      })
      return { orderId: result.inventory_order_id, created: true }
    })
    const purchase = await getPartnerPurchase(req.scope, partner.id, orderId)
    if (!purchase) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Purchase was created but could not be read back.")
    }
    return res.status(created ? 201 : 200).json({ purchase, duplicate: !created })
  }

  // Not the caller's design: refused before anything is ordered.
  if (body.design_id) await assertPartnerOwnsDesign(req as any, body.design_id)
  const home = await resolvePartnerHomeLocation(req.auth_context, req.scope)
  const partner = home.partner
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  // Own warehouse (the default), one named warehouse of theirs, or decided later.
  const drop = body.drop
    ? await resolveDropDestination(req.scope, {
        producerId: partner.id,
        designId: body.design_id ?? null,
        choice: body.drop.to,
        warehouse_id: body.drop.warehouse_id,
      })
    : null
  const location_id = drop ? drop.location_id : home.location_id

  const { result } = await createPartnerPurchaseWorkflow(req.scope).run({
    input: {
      buyer_partner_id: partner.id,
      buyer_location_id: location_id,
      drop_choice: drop?.choice ?? "own_warehouse",
      drop_design_id: body.design_id ?? null,
      supplier_partner_id: body.supplier_partner_id,
      order_lines: body.order_lines,
      currency_code: body.currency_code,
      expected_delivery_date: body.expected_delivery_date,
      notes: body.notes,
    },
  })
  if (body.design_id) await linkPurchaseToDesign(req.scope, body.design_id, result.inventory_order_id)

  const purchase = await getPartnerPurchase(req.scope, partner.id, result.inventory_order_id)
  if (!purchase) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Purchase was created but could not be read back.")
  }
  res.status(201).json({ purchase })
}
