/**
 * What a finished design costs its producer (founder, 2026-12-29): the fabric
 * chosen for it plus each maker's firm price, as one number, with the price per
 * piece and what is due now. Read only. Accepting an estimate with the same
 * fabric asks for exactly these amounts (`clubbedPrice` works both out).
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  clubbedPrice,
  type DesignFabric,
  fabricRefusal,
  pricePerPiece,
} from "../modules/inventory_orders/lib/clubbed-bill"
import { DEFAULT_DEPOSIT_PCT } from "../modules/inventory_orders/lib/purchase-bill"
import { readDesignFabric } from "./design-fabric"
import { listEstimateRequests } from "./producer-estimate-requests"

export type FinishedQuote = {
  response_id: string
  request_id: string
  maker: { id: string; name: string | null }
  quantity: number | null
  making: number
  /** A later stage has its own bill for the work only. */
  first_stage: boolean
  /** The fabric that can go on this maker's bill, and why the rest cannot. */
  fabric: Array<{ key: string; can_add: boolean; reason: string | null }>
  /** Unpaid fabric counted here: what is for this design and can go on the bill. */
  fabric_total: number
  /** This design's fabric paid for (or to be paid) on its own: in the price, not on this bill. */
  fabric_elsewhere: number
  /** Making and all of this design's fabric. */
  finished_total: number
  per_piece: number | null
  /** What the one bill asks for. */
  to_pay: number
  deposit: { pct: number; due_now: number; balance: number }
}

/** PURE — one firm estimate and the design's fabric → the finished price. */
export function quoteFinishedDesign(
  estimate: { response_id: string; request_id: string; maker: { id: string; name: string | null }; quantity: number | null; total: number | string },
  fabric: DesignFabric[],
  firstStage: boolean
): FinishedQuote {
  const rows = firstStage
    ? fabric.map((f) => {
        const reason = fabricRefusal(f, estimate.maker.id)
        return { f, key: f.key, can_add: !reason, reason }
      })
    : []
  const mine = rows.filter((r) => r.f.for_this_design)
  const price = clubbedPrice({ making: estimate.total, fabric: mine.filter((r) => r.can_add).map((r) => r.f.amount) })
  const elsewhere = mine.filter((r) => !r.can_add).reduce((s, r) => s + r.f.amount, 0)
  const finished = price.total + elsewhere
  return {
    response_id: estimate.response_id,
    request_id: estimate.request_id,
    maker: estimate.maker,
    quantity: estimate.quantity,
    making: price.making,
    first_stage: firstStage,
    fabric: rows.map(({ key, can_add, reason }) => ({ key, can_add, reason })),
    fabric_total: price.fabric,
    fabric_elsewhere: elsewhere,
    finished_total: finished,
    per_piece: pricePerPiece(finished, estimate.quantity),
    to_pay: price.total,
    deposit: { pct: price.deposit_pct ?? DEFAULT_DEPOSIT_PCT, due_now: price.due_now, balance: price.balance },
  }
}

export async function readFinishedDesignPrice(container: any, input: { producer_partner_id: string; design_id: string }) {
  const requests: any[] = await listEstimateRequests(container, input.design_id, input.producer_partner_id)
  const firm = requests
    // A sample's price is not the finished design's price per piece.
    .filter((r) => !r.cancelled_at && r.purpose !== "sample" && !r.estimates.some((e: any) => e.accepted_at))
    .flatMap((r) => r.estimates.map((e: any) => ({ r, e })))
    .filter(({ e }) => e.state === "firm" && Number(e.total) > 0 && String(e.currency_code).toLowerCase() === "inr")
  const fabric = await readDesignFabric(container, input).catch((e: any) => {
    // The makers' prices still show without it; accepting with fabric reads it again and refuses in words.
    container.resolve(ContainerRegistrationKeys.LOGGER)?.error?.(`[finished-price] design=${input.design_id}: fabric could not be read: ${e?.message ?? e}`)
    return null
  })
  return {
    currency_code: "inr",
    /** False: the fabric could not be read just now, so the prices below are the making alone. */
    fabric_read: fabric !== null,
    fabric: fabric ?? [],
    quotes: firm.map(({ r, e }) =>
      quoteFinishedDesign(
        { response_id: e.response_id, request_id: r.id, maker: e.maker, quantity: e.quantity ?? r.facets?.quantity ?? null, total: e.total },
        fabric ?? [],
        !r.after_request_id
      )
    ),
  }
}
