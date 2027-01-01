import { Badge, Button, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { FormSkeleton } from "../../../../components/common/skeleton"
import { BillContents, isDesignBill } from "../../../../components/purchase-bill/bill-contents"
import { CardPayButton } from "../../../../components/purchase-bill/card-pay"
import {
  Purchase,
  PurchaseBill,
  useCreatePurchaseBill,
  usePayPurchaseBill,
  usePurchaseBill,
} from "../../../../hooks/api/partner-purchases"
import { formatMoney } from "../../common/purchase-format"

/**
 * #2732 S1b — pay for a purchase through JYT.
 *
 * Before a bill exists: choose full or a 50% deposit, which creates the bill
 * and opens PayU. After: what has been paid and what is due now. The order
 * goes to the supplier once PayU confirms the payment — not when the button is
 * pressed — so the panel says "we'll send it once your payment is confirmed".
 */
const openLink = (bill: PurchaseBill) => {
  if (bill.pay_link) {
    window.open(bill.pay_link, "_blank", "noopener,noreferrer")
    return true
  }
  toast.error(bill.pay_link_reason ?? "We could not create the payment link. Please try again.")
  return false
}

const stepLabel = (kind: string) => (kind === "deposit" ? "deposit" : kind === "balance" ? "balance" : "full amount")

export const PurchasePayPanel = ({ purchase }: { purchase: Purchase }) => {
  if (purchase.status === "Cancelled") return null
  return purchase.bill ? (
    <BillPanel billId={purchase.bill.id} sent={purchase.sent_to_supplier} />
  ) : purchase.status === "Pending" ? (
    <StartPayment purchase={purchase} />
  ) : null
}

const StartPayment = ({ purchase }: { purchase: Purchase }) => {
  const [mode, setMode] = useState<"full" | "deposit">("full")
  const { mutateAsync, isPending } = useCreatePurchaseBill()
  // What the bill will ask: the supplier's price with JYT's fee.
  const total = Math.round(purchase.buyer_total ?? purchase.total_price)
  const deposit = Math.max(1, Math.round(total / 2))
  const due = mode === "full" ? total : deposit

  const pay = async () => {
    await mutateAsync(
      { purchase_ids: [purchase.id], payment_mode: mode },
      // A store outside India chooses how to pay on the bill itself: no rupee page opened for it.
      { onSuccess: ({ bill }) => (bill.card_currency ? true : openLink(bill)), onError: (e) => toast.error(e.message) }
    )
  }

  return (
    <div className="flex flex-col gap-y-3 bg-ui-bg-subtle px-6 py-4">
      <div>
        <Text size="small" weight="plus">Pay through JYT</Text>
        <Text size="small" className="text-ui-fg-subtle">
          We hold your payment and pay the supplier after the materials arrive and pass our quality check. The order is
          sent to the supplier once your payment is confirmed.
        </Text>
      </div>
      <div className="flex flex-wrap gap-2">
        {(["full", "deposit"] as const).map((m) => (
          <Button
            key={m}
            size="small"
            variant={mode === m ? "primary" : "secondary"}
            onClick={() => setMode(m)}
            type="button"
          >
            {m === "full"
              ? `Pay in full · ${formatMoney(total, purchase.currency_code)}`
              : `50% deposit · ${formatMoney(deposit, purchase.currency_code)}`}
          </Button>
        ))}
      </div>
      <div>
        <Button size="small" isLoading={isPending} onClick={pay}>
          Pay {formatMoney(due, purchase.currency_code)}
        </Button>
      </div>
    </div>
  )
}

const BillPanel = ({ billId, sent }: { billId: string; sent: boolean }) => {
  const { t } = useTranslation()
  const { bill, isPending } = usePurchaseBill(billId)
  const { mutateAsync, isPending: isPaying } = usePayPurchaseBill(billId)
  if (isPending) return <FormSkeleton fields={1} className="px-6 py-4" />
  if (!bill) return null

  const live = bill.orders.filter((o) => o.status !== "Cancelled").length
  const pay = async () => {
    // An open link for the right amount is reused; otherwise /pay mints one.
    if (bill.pay_link && bill.due_now) {
      openLink(bill)
      return
    }
    await mutateAsync(undefined, { onSuccess: ({ bill: b }) => openLink(b), onError: (e) => toast.error(e.message) })
  }

  return (
    <div className="flex flex-col gap-y-3 bg-ui-bg-subtle px-6 py-4">
      <div className="flex items-center gap-x-2">
        <Text size="small" weight="plus">Payment</Text>
        {(bill.waived ?? 0) > 0 && bill.paid === 0 && bill.status !== "awaiting_payment" ? (
          <Badge color="blue" size="2xsmall">Waived by JYT</Badge>
        ) : bill.status === "paid" ? (
          <Badge color="green" size="2xsmall">Paid</Badge>
        ) : bill.status === "deposit_paid" ? (
          <Badge color="orange" size="2xsmall">Deposit paid</Badge>
        ) : (
          <Badge color="grey" size="2xsmall">Waiting for payment</Badge>
        )}
      </div>
      {isDesignBill(bill) ? (
        <>
          <Text size="small" className="text-ui-fg-subtle">
            {t(
              bill.status === "awaiting_payment"
                ? "partner.purchaseBill.clubbedWaiting"
                : "partner.purchaseBill.clubbed"
            )}
          </Text>
          <BillContents billId={billId} />
        </>
      ) : (
      <Text size="small" className="text-ui-fg-subtle">
        Paid {formatMoney(bill.paid, bill.currency_code)} of {formatMoney(bill.total, bill.currency_code)}
        {live > 1 ? ` · this bill covers ${live} purchases` : ""}.
        {bill.status === "awaiting_payment"
          ? " The order goes to the supplier once your payment is confirmed."
          : sent
            ? " The supplier has your order."
            : " We have your payment and are sending the order to the supplier."}
      </Text>
      )}
      {(bill.waived ?? 0) > 0 && (
        <Text size="small" className="text-ui-fg-subtle">
          JYT waived {formatMoney(bill.waived ?? 0, bill.currency_code)} of this bill. It stays on the bill as a record and you are not asked to pay it.
        </Text>
      )}
      {(bill.credits > 0 || bill.refunded > 0) && (
        <Text size="small" className="text-ui-fg-subtle">
          {bill.credits > 0 ? `${formatMoney(bill.credits, bill.currency_code)} came off this bill, so you owe ${formatMoney(bill.owed_total, bill.currency_code)} in all.` : ""}
          {bill.refunded > 0 ? ` JYT has sent ${formatMoney(bill.refunded, bill.currency_code)} back to you.` : ""}
        </Text>
      )}
      {bill.refund_due > 0 && (
        <Text size="small" weight="plus">
          JYT owes you {formatMoney(bill.refund_due, bill.currency_code)} and will send it back to you.
        </Text>
      )}
      {bill.due_now && bill.balance_on_hold && (
        <Text size="small" className="text-ui-fg-subtle">
          The balance of {formatMoney(bill.due_now.amount, bill.currency_code)} is due once you have checked the
          maker's work. Finish your "Maker job quality check" task first.
        </Text>
      )}
      {bill.due_now && !bill.balance_on_hold && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="small" variant={bill.card_currency ? "secondary" : "primary"} isLoading={isPaying} onClick={pay}>
            Pay {stepLabel(bill.due_now.kind)} · {formatMoney(bill.due_now.amount, bill.currency_code)}
          </Button>
          {bill.card_currency ? <CardPayButton bill={bill} /> : null}
        </div>
      )}
    </div>
  )
}
