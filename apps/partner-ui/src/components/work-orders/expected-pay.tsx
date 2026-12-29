import { Text } from "@medusajs/ui"
import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { payView, type PayView } from "../../lib/expected-pay"

const LABEL = {
  agreed: "partner.expectedPay.agreed",
  estimate: "partner.expectedPay.estimate",
  unset: "partner.expectedPay.unset",
} as const

/** `narrow`: one figure, for a table cell. */
const amountOf = (t: TFunction, pay: PayView, narrow = false) => {
  if (pay.upTo) return t("partner.expectedPay.upTo", { amount: pay.amount })
  if (!pay.high) return pay.amount
  return narrow
    ? t("partner.expectedPay.from", { amount: pay.amount })
    : t("partner.expectedPay.range", { low: pay.amount, high: pay.high })
}

/** On the job: the figure, and one small line on where it comes from. */
export const ExpectedPayLine = ({ row }: { row: Parameters<typeof payView>[0] }) => {
  const { t } = useTranslation()
  const pay = payView(row)
  if (!pay) return null
  return (
    <div className="mt-2">
      <Text size="small" weight="plus">
        {pay.kind === "unset" ? t(LABEL.unset) : `${t(LABEL[pay.kind])}: ${amountOf(t, pay)}`}
      </Text>
      {pay.basis ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {pay.kind === "estimate" ? t("partner.expectedPay.basis", { basis: pay.basis }) : pay.basis}
        </Text>
      ) : null}
    </div>
  )
}

/** In the orders list, in the money column. */
export const ExpectedPayCell = ({ pay }: { pay: PayView }) => {
  const { t } = useTranslation()
  return (
    <div className="flex h-full w-full flex-col items-end justify-center overflow-hidden text-right">
      {pay.kind === "unset" ? (
        <span className="text-ui-fg-muted truncate">{t(LABEL.unset)}</span>
      ) : (
        <>
          <span className="truncate">{amountOf(t, pay, true)}</span>
          <span className="txt-compact-xsmall text-ui-fg-subtle truncate">{t(LABEL[pay.kind])}</span>
        </>
      )}
    </div>
  )
}
