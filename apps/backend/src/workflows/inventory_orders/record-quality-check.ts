import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { orderPayableCeiling } from "../../modules/inventory_orders/lib/order-charges"
import { assertOrderCheckable, bookCreditForCheck, undoCreditForCheck } from "./producer-purchase-remedy"
import {
  type StockMoves,
  openRemoval,
  putFailedGoodsBack,
  stockActionForCheck,
  takeBackOutAgain,
  takeFailedGoodsOut,
} from "./lib/failed-goods-stock"
import { notifyProducerOfQualityCheckStep } from "./notify-producer-purchase"

/**
 * #2732 S1c — we record our quality check on goods a producer bought.
 *
 * The row is what unlocks (or reduces, or blocks) the supplier's billing —
 * see `lib/quality-check.ts`. A decision is never edited: a second check is a
 * second row and the latest one counts.
 */
export type RecordQualityCheckInput = {
  inventory_order_id: string
  result: "passed" | "failed"
  outcome?: "replace" | "partial_credit" | null
  credit_amount?: number | null
  notes?: string | null
  photos?: string[] | null
  decided_by?: string | null
}

/** PURE — exported for unit tests. Throws the first reason a check is refused. */
export function assertQualityCheck(
  order: { id: string; buyer_partner_id?: string | null; status?: string | null } | null,
  ceiling: number,
  input: RecordQualityCheckInput
): void {
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Inventory order ${input.inventory_order_id} not found`)
  }
  if (!order.buyer_partner_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Quality checks are for a producer partner's purchases. This order is ours, so it has none."
    )
  }
  if (order.status === "Cancelled") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order is cancelled.")
  }
  if (order.status === "Pending") {
    // A producer's purchase stays Pending until their bill is paid and it goes
    // to the supplier. Nothing has been made or sent, so there is nothing to check
    // — and a "replace" here would re-buy with money nobody paid (found 2026-12-03).
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This purchase has not gone to the supplier yet (the producer has not paid), so there is nothing to check."
    )
  }
  if (input.result === "passed") {
    if (input.outcome || input.credit_amount) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "A passed check has no outcome or credit. To pass with a deduction, fail it with a partial credit."
      )
    }
    return
  }
  if (input.outcome !== "replace" && input.outcome !== "partial_credit") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "A failed check needs an outcome: replace (goods go back to the weaver) or partial_credit."
    )
  }
  if (input.outcome === "partial_credit") {
    const credit = Number(input.credit_amount)
    if (!Number.isFinite(credit) || credit <= 0) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A partial credit needs an amount above 0.")
    }
    if (credit >= ceiling) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `A credit of ${credit} is the whole order (${ceiling}) or more. Fail it with "replace" instead.`
      )
    }
  } else if (input.credit_amount) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Only a partial credit carries an amount.")
  }
  if (!input.notes?.trim()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say what failed — the producer and supplier will read it.")
  }
}

export const recordQualityCheckStep = createStep(
  "record-quality-check-step",
  async (input: RecordQualityCheckInput, { container }) => {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    const { data } = await query.graph({
      entity: "inventory_orders",
      fields: ["id", "status", "buyer_partner_id", "supplier_partner_id", "total_price", "jyt_fee_bps", "bill.id", "charges.type", "charges.amount"],
      filters: { id: input.inventory_order_id },
    })
    const order = data?.[0] ?? null
    const ceiling = order ? orderPayableCeiling(order, order.charges ?? []) : 0
    assertQualityCheck(order, ceiling, input)
    // #2732 S1c-b — once a replacement was bought or money returned, a new
    // check would leave that with nothing behind it.
    await assertOrderCheckable(container, order)
    // Read BEFORE the new row exists: is an earlier "replace" still holding goods out?
    const prior = await svc.listQualityChecks({ inventory_orders_id: input.inventory_order_id }, { order: { created_at: "DESC" } })
    const goodsOut = openRemoval(prior)

    const check = await svc.createQualityChecks({
      inventory_orders_id: input.inventory_order_id,
      result: input.result,
      outcome: input.result === "failed" ? input.outcome : null,
      credit_amount: input.outcome === "partial_credit" ? Number(input.credit_amount) : null,
      notes: input.notes?.trim() || null,
      photos: input.photos?.length ? input.photos : null,
      decided_by: input.decided_by ?? null,
    })

    const summary =
      input.result === "passed"
        ? "Quality check passed — the supplier can now be paid"
        : input.outcome === "partial_credit"
          ? `Quality check failed — partial credit of ${Number(input.credit_amount)}`
          : "Quality check failed — goods go back to the weaver"
    await svc
      .createInventoryOrderActivities({
        inventory_order_id: input.inventory_order_id,
        activity_type: "lifecycle_event",
        kind: "quality_check",
        actor_type: "admin",
        actor_id: input.decided_by ?? null,
        partner_id: order.supplier_partner_id ?? null,
        summary,
        payload: { check_id: check.id, result: input.result, outcome: input.outcome ?? null },
        occurred_at: new Date(),
      })
      .catch(() => null) // the timeline line must never cost the decision

    // #2732 S1c-b — a partial credit, or a third failure in a row, comes off
    // the producer's bill. Inside the step so a failure undoes the check too.
    let money: Awaited<ReturnType<typeof bookCreditForCheck>> = { cancelled: [], created: null, bill_id: null }
    try {
      money = await bookCreditForCheck(container, { order, check: input, decided_by: input.decided_by ?? null })
    } catch (e) {
      await svc.deleteQualityChecks(check.id).catch(() => null)
      throw e
    }

    // Failed goods go back to the weaver, so they leave the producer's
    // warehouse; a changed decision brings them back. Exactly what moved is
    // recorded on the check that moved it.
    const stock: StockUndo = { taken: null, restored: null }
    try {
      const action = stockActionForCheck(input, !!goodsOut)
      if (action === "take_out") {
        const moves = await takeFailedGoodsOut(container, input.inventory_order_id)
        if (moves) {
          stock.taken = moves
          await svc.updateQualityChecks({ id: check.id, stock_moves: moves })
        }
      } else if (action === "put_back" && goodsOut) {
        await putFailedGoodsBack(container, goodsOut.moves)
        stock.restored = goodsOut
        await svc.updateQualityChecks({ id: goodsOut.check_id, stock_moves: { ...goodsOut.moves, restored_at: new Date().toISOString() } })
      }
    } catch (e) {
      await undoStock(container, stock)
      await undoCreditForCheck(container, money).catch(() => null)
      await svc.deleteQualityChecks(check.id).catch(() => null)
      throw e
    }
    const movedQty = (m: StockMoves) => m.removed.reduce((sum, r) => sum + r.quantity, 0)
    if (stock.taken || stock.restored) {
      await svc
        .createInventoryOrderActivities({
          inventory_order_id: input.inventory_order_id,
          activity_type: "lifecycle_event",
          kind: "quality_check",
          actor_type: "admin",
          actor_id: input.decided_by ?? null,
          partner_id: order.buyer_partner_id ?? null,
          summary: stock.taken
            ? `${movedQty(stock.taken)} taken out of the producer's stock — the goods go back to the weaver`
            : `${movedQty(stock.restored!.moves)} put back into the producer's stock — the decision changed`,
          payload: { check_id: check.id, stock_moves: stock.taken ?? stock.restored!.moves },
          occurred_at: new Date(),
        })
        .catch(() => null)
    }

    return new StepResponse(
      { check_id: check.id as string, credit_id: money.created, stock_moves: stock.taken },
      { check_id: check.id as string, money, stock }
    )
  },
  async (comp, { container }) => {
    if (!comp) return
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    await undoStock(container, comp.stock).catch(() => null)
    await undoCreditForCheck(container, comp.money).catch(() => null)
    await svc.deleteQualityChecks(comp.check_id).catch(() => null)
  }
)

type StockUndo = { taken: StockMoves | null; restored: { check_id: string; moves: StockMoves } | null }

/** Reverse whatever stock this check moved, and re-open a restored removal. */
async function undoStock(container: any, stock: StockUndo | undefined) {
  if (!stock) return
  if (stock.taken) await putFailedGoodsBack(container, stock.taken).catch(() => null)
  if (stock.restored) {
    await takeBackOutAgain(container, stock.restored.moves)
    const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
    await svc.updateQualityChecks({ id: stock.restored.check_id, stock_moves: { ...stock.restored.moves, restored_at: null } }).catch(() => null)
  }
}

export const recordQualityCheckWorkflow = createWorkflow(
  "record-quality-check-workflow",
  function (input: RecordQualityCheckInput) {
    const res = recordQualityCheckStep(input)
    // #2732 — the producer hears the outcome (app + WhatsApp). Best-effort:
    // a failed send never undoes the check.
    const noticeInput = transform({ input, res }, ({ input, res }) => ({
      inventory_order_id: input.inventory_order_id,
      check_id: res.check_id,
      credit_id: res.credit_id ?? null,
      result: input.result,
      outcome: input.outcome ?? null,
      notes: input.notes ?? null,
      credit_amount: input.credit_amount ?? null,
    }))
    notifyProducerOfQualityCheckStep(noticeInput)
    return new WorkflowResponse(res)
  }
)
