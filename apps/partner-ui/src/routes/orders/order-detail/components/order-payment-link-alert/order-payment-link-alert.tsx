import { AdminOrder } from "@medusajs/types"
import { Alert, Button, toast } from "@medusajs/ui"

import { useSendOrderPaymentLink } from "../../../../../hooks/api/orders"
import { getStylizedAmount } from "../../../../../lib/money-amount-helpers"
import { paymentLinkNotice } from "./payment-link-notice"

/** Shown only when an order edit left the buyer's payment link needing the partner. */
export const OrderPaymentLinkAlert = ({ order }: { order: AdminOrder }) => {
  const { mutateAsync, isPending } = useSendOrderPaymentLink(order.id)
  const notice = paymentLinkNotice(order)

  if (!notice) {
    return null
  }

  const money = (amount: number) =>
    getStylizedAmount(amount, order.currency_code)

  if (notice.kind === "late") {
    return (
      <Alert variant="warning">
        The buyer paid {money(notice.paid)} on an old payment link.{" "}
        {notice.owed > 0
          ? `${money(notice.owed)} is still owed.`
          : `That is ${money(-notice.owed)} more than the order comes to.`}
      </Alert>
    )
  }

  const handleSend = async () => {
    await mutateAsync(undefined, {
      onSuccess: ({ to }) => {
        toast.success(`Payment link sent to ${to}`)
      },
      onError: (error) => {
        toast.error(error.message)
      },
    }).catch(() => undefined)
  }

  return (
    <Alert variant="error">
      <div className="flex flex-col items-start gap-y-2">
        <span>
          The order changed and the old payment link was stopped, but the new
          one was not sent. The buyer owes {money(notice.owed)}.
        </span>
        <Button
          size="small"
          variant="secondary"
          onClick={handleSend}
          isLoading={isPending}
        >
          Send payment link
        </Button>
      </div>
    </Alert>
  )
}
