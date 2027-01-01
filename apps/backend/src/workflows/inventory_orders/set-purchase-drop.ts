import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { linkPurchaseToDesign } from "../../lib/design-fabric"
import {
  applyDrop,
  notifyDropChosen,
  resolveDropDestination,
  restoreDrop,
  type DropChoice,
  type DropDestination,
  type DropSnapshot,
} from "../../lib/purchase-drop"

/**
 * Choose or change where a producer's purchase is dropped.
 *
 * A workflow because it needs undo: the order's columns, its destination
 * warehouse and its design link move together on an order that may already be
 * paid for, and a failure after the first of them must put the order back
 * where it was (else a paid order points at nothing, or at the old place with
 * the new maker's name on it).
 */
export type SetPurchaseDropInput = {
  order_id: string
  producer_id: string
  to: DropChoice
  warehouse_id?: string | null
  maker_partner_id?: string | null
  run_id?: string | null
  design_id?: string | null
}

const applyDropStep = createStep(
  "set-purchase-drop-apply",
  async (input: SetPurchaseDropInput, { container }) => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const order = await pg("inventory_orders")
      .where({ id: input.order_id, buyer_partner_id: input.producer_id })
      .whereNull("deleted_at")
      .first("id", "drop_design_id")
    // Another partner's purchase reads exactly like one that does not exist.
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Purchase not found.")

    let designId: string | null = order.drop_design_id ?? null
    if (input.design_id && input.design_id !== designId) {
      if (designId) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This fabric was bought for another design.")
      }
      // Theirs, or it does not exist for them.
      const { data } = await (container.resolve(ContainerRegistrationKeys.QUERY) as any).graph({
        entity: "design",
        fields: ["id", "owner_partner_id"],
        filters: { id: input.design_id },
      })
      if (data?.[0]?.owner_partner_id !== input.producer_id) {
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "Design not found.")
      }
      designId = input.design_id
    }

    const dest: DropDestination = await resolveDropDestination(container, {
      producerId: input.producer_id,
      designId,
      choice: input.to,
      warehouse_id: input.warehouse_id,
      maker_partner_id: input.maker_partner_id,
      run_id: input.run_id,
    })
    const { before, changed } = await applyDrop(container, { orderId: input.order_id, producerId: input.producer_id, dest })
    const setDesign = !!designId && designId !== order.drop_design_id
    if (setDesign) {
      await pg("inventory_orders").where({ id: input.order_id }).update({ drop_design_id: designId })
    }
    return new StepResponse(
      { dest, changed, design_id: designId },
      { order_id: input.order_id, before, design_was: (order.drop_design_id ?? null) as string | null, setDesign }
    )
  },
  async (undo: { order_id: string; before: DropSnapshot; design_was: string | null; setDesign: boolean } | undefined, { container }) => {
    if (!undo) return
    await restoreDrop(container, undo.order_id, undo.before)
    if (undo.setDesign) {
      const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await pg("inventory_orders").where({ id: undo.order_id }).update({ drop_design_id: undo.design_was })
    }
  }
)

const linkAndTellStep = createStep(
  "set-purchase-drop-link-and-tell",
  async (
    input: { order_id: string; dest: DropDestination; changed: boolean; design_id: string | null },
    { container }
  ) => {
    // A failure here undoes the step above: the design link is part of the move.
    if (input.design_id) await linkPurchaseToDesign(container, input.design_id, input.order_id)
    // Messages never throw, and a repeat of the same choice tells nobody twice.
    if (input.changed) await notifyDropChosen(container, input.order_id, input.dest)
    return new StepResponse({ ok: true })
  }
)

export const setPurchaseDropWorkflow = createWorkflow("set-purchase-drop", (input: SetPurchaseDropInput) => {
  const applied = applyDropStep(input)
  linkAndTellStep({
    order_id: input.order_id,
    dest: applied.dest,
    changed: applied.changed,
    design_id: applied.design_id,
  })
  return new WorkflowResponse(applied)
})
