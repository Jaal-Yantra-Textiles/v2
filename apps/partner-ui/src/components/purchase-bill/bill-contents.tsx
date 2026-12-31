import { Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { ListSkeleton } from "../common/skeleton"
import { usePurchaseBill, type PurchaseBill } from "../../hooks/api/partner-purchases"
import { money } from "../../lib/payment-submission-money"

/** Fabric and a maker's work on one bill, as against purchases alone. */
export const isDesignBill = (bill: PurchaseBill) => !!bill.jobs?.length

/** What a bill is for, line by line, then what is paid, due now and due later. */
export const BillContents = ({ billId }: { billId: string }) => {
  const { t } = useTranslation()
  const { bill, isPending } = usePurchaseBill(billId)
  if (isPending) return <ListSkeleton rows={3} />
  if (!bill) return null

  const cur = bill.currency_code
  const from = (name?: string | null) => (name ? t("partner.purchaseBill.from", { name }) : null)
  const to = (name?: string | null) => (name ? t("partner.purchaseBill.sentTo", { name }) : null)
  const lines = [
    ...(bill.jobs ?? []).flatMap((j) => [
      { key: j.id, title: t("partner.purchaseBill.making", { count: j.quantity }), about: [j.maker.name, j.own_fabric ? t("partner.purchaseBill.ownFabric", { name: j.own_fabric.name, metres: j.own_fabric.metres }) : null].filter(Boolean).join(", "), amount: j.amount },
      // A free remake is inspected again for nothing more.
      ...(j.inspection && j.inspection.price.amount > 0
        ? [
            {
              key: `${j.id}-inspection`,
              title: t("partner.designs.inspection.line"),
              about: t("partner.designs.inspection.withGst"),
              amount: j.inspection.price.amount,
            },
          ]
        : []),
    ]),
    ...(bill.materials ?? []).map((m) => ({
      key: m.id,
      title: m.title ?? t("partner.purchaseBill.fabric"),
      about: ["cancelled", "lapsed"].includes(m.status)
        ? t("partner.purchaseBill.cancelled")
        : // Its maker is written on it when the job goes; until then it is this bill's maker.
          [from(t("partner.purchaseBill.jyt")), to(m.maker?.name ?? bill.jobs?.[0]?.maker.name)].filter(Boolean).join(", "),
      amount: m.amount + Math.floor(Number(m.freight_amount ?? 0)),
    })),
    ...bill.orders.map((o) => ({
      key: o.id,
      title: o.title ?? t("partner.purchaseBill.fabric"),
      about:
        o.status === "Cancelled"
          ? t("partner.purchaseBill.cancelled")
          : [from(o.supplier?.name), to(o.deliver_to?.name)].filter(Boolean).join(", "),
      amount: Math.round(o.total_price),
    })),
    // One line for all of it: added when a parcel is booked, at what it cost.
    ...(Number(bill.courier_total) > 0
      ? [{ key: "courier", title: t("partner.purchaseBill.courier"), about: t("partner.purchaseBill.courierAbout"), amount: bill.courier_total! }]
      : []),
  ]
  const later = bill.due_now?.kind === "deposit" ? bill.owed_total - bill.paid - (bill.waived ?? 0) - bill.due_now.amount : 0
  const sums: Array<[string, number]> = [
    ...(bill.credits > 0 ? [[t("partner.purchaseBill.offBill"), -bill.credits] as [string, number]] : []),
    [t("partner.purchaseBill.total"), bill.owed_total],
    ...(bill.paid > 0 ? [[t("partner.purchaseBill.paid"), bill.paid] as [string, number]] : []),
    ...(bill.due_now
      ? [
          [t(bill.balance_on_hold ? "partner.purchaseBill.later" : "partner.purchaseBill.due"), bill.due_now.amount] as [
            string,
            number,
          ],
        ]
      : []),
    ...(later > 0 ? [[t("partner.purchaseBill.later"), later] as [string, number]] : []),
  ]

  return (
    <div className="shadow-borders-base bg-ui-bg-base divide-y rounded-lg" data-testid="bill-contents">
      {lines.map((l) => (
        <div key={l.key} className="flex items-start justify-between gap-x-4 px-4 py-3">
          <div className="min-w-0">
            <Text size="small" leading="compact" weight="plus" className="break-words">
              {l.title}
            </Text>
            {l.about ? (
              <Text size="small" className="text-ui-fg-subtle break-words">
                {l.about}
              </Text>
            ) : null}
          </div>
          <Text size="small" leading="compact" className="shrink-0">
            {money(l.amount, cur)}
          </Text>
        </div>
      ))}
      <div className="flex flex-col gap-y-2 px-4 py-3">
        {sums.map(([label, amount]) => (
          <div key={label} className="flex items-center justify-between gap-x-4">
            <Text size="small" leading="compact" className="text-ui-fg-subtle">
              {label}
            </Text>
            <Text size="small" leading="compact" weight="plus">
              {money(amount, cur)}
            </Text>
          </div>
        ))}
      </div>
    </div>
  )
}
