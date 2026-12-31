import { Alert, Text } from "@medusajs/ui"

import type { ApprovalCheck, PaymentSubmissionItem } from "../../../hooks/api/payment-submissions"
import { RefLink } from "../../../components/payments/payment-line-links"

const Figure = ({ label, value }: { label: string; value: string }) => (
  <div>
    <Text size="xsmall" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" weight="plus">
      {value}
    </Text>
  </div>
)

/**
 * Claimed, allowed now and already paid, for each inventory order a claim bills
 * (#1712). Every figure and warning comes from the server; nothing is worked
 * out here.
 */
export const ApprovalCheckPanel = ({
  check,
  items,
  money,
}: {
  check: ApprovalCheck
  /** The claim's lines, for the orders' names. */
  items: PaymentSubmissionItem[]
  money: (amount: number) => string
}) => {
  const listed = new Set(check.orders.flatMap((o) => o.warnings.map((w) => w.code)))

  return (
    <div className="flex flex-col gap-y-4" data-testid="approval-check">
      {check.orders.map((order) => (
        <div key={order.inventory_order_id} className="flex flex-col gap-y-2">
          <Text size="small">
            <RefLink
              kind="inventory_order"
              refOrId={
                items.find((i) => i.inventory_order_id === order.inventory_order_id)
                  ?.inventory_order ?? order.inventory_order_id
              }
            />
          </Text>
          <div className="grid grid-cols-3 gap-4">
            <Figure label="This claim" value={money(order.claimed)} />
            <Figure
              label="Allowed now"
              value={order.allowed == null ? "No price on the order" : money(order.allowed)}
            />
            <Figure label="Already paid" value={money(order.recorded_paid)} />
          </div>
          {order.recorded_for_other_claims > 0 && (
            <Text size="xsmall" className="text-ui-fg-subtle">
              {money(order.recorded_for_other_claims)} of what is paid belongs to other claims.
            </Text>
          )}
          {order.warnings.map((warning) => (
            <Alert key={warning.code} variant="warning">
              {warning.message}
            </Alert>
          ))}
        </div>
      ))}
      {check.warnings
        .filter((w) => !listed.has(w.code))
        .map((warning) => (
          <Alert key={warning.code} variant="warning">
            {warning.message}
          </Alert>
        ))}
    </div>
  )
}
