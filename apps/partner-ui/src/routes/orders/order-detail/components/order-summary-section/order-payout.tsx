import { Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import type { OrderPayout as Payout } from "../../../../../hooks/api/partner-order-fee"
import { payoutNote, payoutRows } from "../../../../../lib/order-payout"
import { money } from "../../../../../lib/payment-submission-money"

/** What JYT pays for this order: the payout's own figures, line by line. */
export const OrderPayout = ({ payout: p }: { payout: Payout }) => {
  const { t } = useTranslation()
  const m = (n: number) => money(n, p.currency_code)
  const note = payoutNote(p)
  const day = p.releasable_at
    ? new Date(p.releasable_at).toLocaleDateString(undefined, { day: "numeric", month: "long" })
    : ""

  return (
    <div className="flex flex-col gap-y-2 px-6 py-4" data-testid="order-payout">
      {payoutRows(p).map((r) => (
        <div key={r.key} className="text-ui-fg-subtle flex items-center justify-between gap-x-4">
          <Text size="small" leading="compact">
            {t(`partner.orderPayout.rows.${r.key}`)}
          </Text>
          <Text size="small" leading="compact" className="whitespace-nowrap">
            {r.key === "goods" ? "" : "− "}
            {m(r.amount)}
          </Text>
        </div>
      ))}
      <div className="flex items-center justify-between gap-x-4 border-t border-dashed pt-2">
        <Text size="small" leading="compact" weight="plus">
          {t("partner.orderPayout.total")}
        </Text>
        <Text size="small" leading="compact" weight="plus" className="whitespace-nowrap">
          {m(p.amount)}
        </Text>
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        {t(`partner.orderPayout.note.${note}`, { date: day, paid: m(p.paid), recover: m(p.to_recover) })}
      </Text>
    </div>
  )
}
