/**
 * A partner starts (confirms) an inventory order that was sent to them:
 * Pending -> Processing, the "received" task done, the waiting send-to-partner
 * workflow told to go on.
 *
 * ONE code path for two doors: the portal's Start button
 * (`POST /partners/inventory-orders/:id/start`) and the Confirm button of the
 * no-sign-in order link in the partner's email. The caller has already proved
 * the order is this partner's.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { TASKS_MODULE } from "../modules/tasks"
import { setInventoryOrderStepSuccessWorkflow } from "../workflows/inventory_orders/inventory-order-steps"
import { updateInventoryOrderWorkflow } from "../workflows/inventory_orders/update-inventory-order"

export type StartInventoryOrderResult =
  | { ok: true; order: any; workflowResult: any }
  | { ok: false; status: 400 | 404; body: Record<string, any> }

export async function startInventoryOrderAsPartner(container: any, orderId: string): Promise<StartInventoryOrderResult> {
  const inventoryOrderService: any = container.resolve(ORDER_INVENTORY_MODULE)

  // Get the order to validate it exists and get transaction ID
  const order = await inventoryOrderService.retrieveInventoryOrder(orderId)
  if (!order) {
    return { ok: false, status: 404, body: { error: "Inventory order not found" } }
  }
  // Check if order is in correct state (should be Pending when first assigned)
  if (order.status !== "Pending") {
    return {
      ok: false,
      status: 400,
      body: { error: "Order is not in a state that can be started", currentStatus: order.status, expectedStatus: "Pending" },
    }
  }

  // Get the workflow transaction ID from associated tasks instead of metadata
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const taskLinksResult = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "tasks.*"],
    filters: { id: orderId },
  })
  const taskLinks: any[] = taskLinksResult.data || []

  // Find a task with a transaction ID (should be one of the partner workflow tasks)
  let transactionId: string | null = null
  for (const row of taskLinks) {
    for (const task of Array.isArray(row.tasks) ? row.tasks : []) {
      if (task && task.transaction_id) {
        transactionId = task.transaction_id
        break
      }
    }
    if (transactionId) break
  }
  if (!transactionId) {
    return { ok: false, status: 400, body: { error: "Order is not assigned to a partner workflow" } }
  }

  // Update order status to Processing and indicate partner has started
  const { result, errors } = await updateInventoryOrderWorkflow(container).run({
    input: {
      id: orderId,
      // #780 H7 — atomic compare-and-set on the transition. The pre-read
      // above gives a friendly 400 on the common already-started path; this
      // closes the residual TOCTOU window if two start requests race (the
      // loser gets CONFLICT/409 instead of a second Processing write).
      expectedCurrentStatus: "Pending",
      update: {
        // #778 H3 — `status` is the single source of truth for partner
        // progress; no `metadata.partner_status` copy (that was drift).
        status: "Processing",
        metadata: {
          ...order.metadata,
          partner_started_at: new Date().toISOString(),
        },
      },
    },
  })
  if (errors && errors.length > 0) {
    // #778 H10 — surface the real error; MedusaError types map to 4xx.
    throw errors[0].error
  }

  // Mark the "received" task as completed to update partner status
  const taskService: any = container.resolve(TASKS_MODULE)
  const receivedTaskName = "partner-order-received"
  for (const row of taskLinks) {
    for (const task of Array.isArray(row.tasks) ? row.tasks : []) {
      if (task?.title !== receivedTaskName || task.status === "completed") continue
      await taskService.updateTasks({
        id: task.id,
        status: "completed",
        metadata: {
          ...task.metadata,
          completed_at: new Date().toISOString(),
          completed_by: "partner",
        },
      })
    }
  }

  // Signal the workflow that the order has been started
  const { result: stepResult, errors: stepErrors } = await setInventoryOrderStepSuccessWorkflow(container).run({
    input: {
      stepId: "await-order-start",
      updatedOrder: result,
    },
  })
  if (stepErrors && stepErrors.length > 0) {
    throw stepErrors[0].error
  }

  return { ok: true, order: result, workflowResult: stepResult }
}
