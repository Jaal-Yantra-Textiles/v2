import { randomUUID } from "node:crypto"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { portalCaller } from "../../../lib/jyt-balance"
import {
  containerMakerOrderDeps,
  listMakerItems,
  listStockOrders,
  STOCK_REFERENCE_PREFIX,
} from "../../../lib/jyt-link-maker-orders"
import { placeMakerOrderWorkflow } from "../../../workflows/jyt-link/maker-orders"
import { getPartnerFromAuthContext } from "../helpers"
import { partnerNames } from "../production-runs/[id]/stage/helpers"
import type { PartnerStockOrderBody } from "./validators"

const signedIn = async (req: AuthenticatedMedusaRequest) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner
}

/**
 * GET /partners/maker-stock-orders — #3062: the pieces this seller bought
 * from makers for themselves, and the agreements they can buy from. Served by
 * JYT (like the balance), so it needs no dedicated server.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await signedIn(req)
  const deps = containerMakerOrderDeps(req.scope)
  const { items } = await listMakerItems(deps, portalCaller(partner.id))
  const stockOrders = await listStockOrders(deps, partner.id)
  const names = await partnerNames(req.scope, [...items, ...stockOrders].map((r) => r.maker_partner_id))
  const named = <T extends { maker_partner_id: string }>(r: T) => ({ ...r, maker_name: names.get(r.maker_partner_id) ?? null })
  res.json({ stock_orders: stockOrders.map(named), items: items.filter((i) => i.status === "active").map(named) })
}

/**
 * POST /partners/maker-stock-orders — buy `quantity` pieces of an agreement
 * item, sent to the seller's own address. It is a maker order like any other
 * (the balance must cover the courier, and the maker's pay when JYT pays the
 * maker; the maker ships once paid), with no buyer on it.
 */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerStockOrderBody>, res: MedusaResponse) => {
  const partner = await signedIn(req)
  const body = req.validatedBody as PartnerStockOrderBody
  const { result } = await placeMakerOrderWorkflow(req.scope).run({
    input: {
      caller: portalCaller(partner.id),
      order: {
        reference_id: `${STOCK_REFERENCE_PREFIX}${body.reference || randomUUID().replace(/-/g, "").slice(0, 20)}`,
        display_ref: "Stock",
        purpose: "stock",
        to: body.to,
        lines: [{ item_id: body.item_id, quantity: body.quantity }],
      },
    },
  })
  res.status(201).json({ stock_order: result.orders[0], balance: result.deposit })
}
