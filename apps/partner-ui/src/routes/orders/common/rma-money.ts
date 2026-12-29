import type { AdminOrderPreview } from "@medusajs/types"

/**
 * What the goods coming back on a claim or exchange are worth: the amount
 * Medusa put on each staged return, not the whole line's total.
 */
export const returnedValue = (items: AdminOrderPreview["items"]): number =>
  items.reduce((sum, item) => {
    const action = item.actions?.find((a) => a.action === "RETURN_ITEM")
    return sum + Number((action as { amount?: number } | undefined)?.amount ?? 0)
  }, 0)

const TIE = 0.005

/**
 * The money line of a confirm step. `difference` is the order's: above zero
 * the buyer owes the shop, below zero the shop owes the buyer. Nothing here
 * ever charges or refunds by itself, and the partner is told so.
 */
export const moneyOutcome = (difference: number, format: (amount: number) => string): string => {
  if (difference > TIE) {
    return `The buyer will owe ${format(difference)}. Nothing is charged now: send them a payment link.`
  }
  if (difference < -TIE) {
    return `You will owe the buyer ${format(-difference)}. Nothing is refunded now: use Refund on the order when you are ready.`
  }
  return "No money is owed either way."
}
