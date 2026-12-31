/** One way to move a bill's total after it was made: courier cost only. */
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { nextBillStatus } from "../modules/inventory_orders/lib/purchase-bill"

/** The lock every payment on this bill takes too. */
export const withBillLock = <T>(container: any, billId: string, fn: () => Promise<T>): Promise<T> =>
  container.resolve(Modules.LOCKING).execute(`purchase-bill:${billId}`, fn, { timeout: 30 })

/**
 * Move a bill's total by whole rupees and derive its status again, in the
 * caller's transaction with the bill row locked. A part-paid bill reads
 * `deposit_paid`, never "nothing paid yet".
 */
export async function moveBillTotal(trx: any, billId: string, rupees: number, courier: boolean) {
  const bill = (await trx.raw(`select * from inventory_purchase_bill where id = ? and deleted_at is null for update`, [billId])).rows[0]
  if (!bill || bill.status === "cancelled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill is cancelled.")
  const total = Math.max(0, Math.round(Number(bill.total)) + rupees)
  const [payments, adjustments] = await Promise.all([
    trx.raw(`select kind, amount, status from inventory_purchase_bill_payment where bill_id = ? and deleted_at is null`, [billId]),
    trx.raw(
      `select kind, reason, amount, status, purchase_bill_material_id, inventory_order_id
         from inventory_purchase_bill_adjustment where bill_id = ? and deleted_at is null`,
      [billId]
    ),
  ])
  const derived = nextBillStatus({ ...bill, total, status: undefined }, payments.rows, adjustments.rows)
  const status = derived === "awaiting_payment" && ["paid", "deposit_paid"].includes(bill.status) ? "deposit_paid" : derived
  await trx.raw(
    `update inventory_purchase_bill set total = ?, raw_total = ?::jsonb, status = ?,
            courier_rupees = case when ? then greatest(0, coalesce(courier_rupees, 0) + ?) else courier_rupees end, updated_at = now()
      where id = ?`,
    [total, JSON.stringify({ value: String(total), precision: 20 }), status, courier, rupees, billId]
  )
  return total
}
