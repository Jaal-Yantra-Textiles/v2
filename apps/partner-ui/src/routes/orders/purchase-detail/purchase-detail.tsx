import { Container, Heading, Text } from "@medusajs/ui"
import { useParams } from "react-router-dom"

import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import { usePartnerPurchase } from "../../../hooks/api/partner-purchases"
import { formatMoney, formatQty, purchaseStatusBadge } from "../common/purchase-format"

/**
 * One purchase (#2732): what was ordered, at what price, and how much has
 * arrived. Paying for it (which sends it to the supplier) arrives with S1b.
 */
export const PurchaseDetail = () => {
  const { getWidgets } = useExtension()
  const { purchaseId = "" } = useParams()
  const { purchase, isPending, isError, error } = usePartnerPurchase(purchaseId)

  if (isError) throw error

  return (
    <SingleColumnPage
      widgets={{
        before: getWidgets("purchase.details.before" as any),
        after: getWidgets("purchase.details.after" as any),
      }}
    >
      <Container className="divide-y p-0">
        {isPending || !purchase ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">Loading…</Text>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between px-6 py-4">
              <div className="flex flex-col gap-y-1">
                <div className="flex items-center gap-x-2">
                  <Heading>{purchase.supplier?.name ?? "Purchase"}</Heading>
                  {purchaseStatusBadge(purchase)}
                </div>
                <Text size="small" className="text-ui-fg-subtle">
                  Ordered {purchase.order_date ? new Date(purchase.order_date).toLocaleDateString() : "—"}
                  {purchase.expected_delivery_date
                    ? ` · Expected ${new Date(purchase.expected_delivery_date).toLocaleDateString()}`
                    : ""}
                </Text>
              </div>
              <Text size="large" weight="plus">{formatMoney(purchase.total_price, purchase.currency_code)}</Text>
            </div>

            {purchase.status === "Pending" && (
              <div className="bg-ui-bg-subtle px-6 py-4">
                <Text size="small" weight="plus">Waiting for payment</Text>
                <Text size="small" className="text-ui-fg-subtle">
                  This order has not been sent to the supplier yet. Once you pay through JYT, it goes to them.
                </Text>
              </div>
            )}

            <div className="px-6 py-4">
              <div className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-x-6 gap-y-1">
                <Text size="xsmall" className="text-ui-fg-muted">Material</Text>
                <Text size="xsmall" className="text-ui-fg-muted text-right">Ordered</Text>
                <Text size="xsmall" className="text-ui-fg-muted text-right">Price</Text>
                <Text size="xsmall" className="text-ui-fg-muted text-right">Amount</Text>
                <Text size="xsmall" className="text-ui-fg-muted text-right">Received</Text>
                {purchase.lines.map((l) => (
                  <div key={l.id} className="contents">
                    <Text size="small">{l.title ?? l.id}</Text>
                    <Text size="small" className="text-right">
                      {formatQty(l.quantity)} {l.unit_of_measure ?? ""}
                    </Text>
                    <Text size="small" className="text-right">{formatMoney(l.price, purchase.currency_code)}</Text>
                    <Text size="small" className="text-right">
                      {formatMoney(l.price * l.quantity, purchase.currency_code)}
                    </Text>
                    <Text size="small" className="text-right">{formatQty(l.received)}</Text>
                  </div>
                ))}
              </div>
            </div>

            {purchase.notes && (
              <div className="px-6 py-4">
                <Text size="xsmall" className="text-ui-fg-muted">Notes for the supplier</Text>
                <Text size="small">{purchase.notes}</Text>
              </div>
            )}
          </>
        )}
      </Container>
    </SingleColumnPage>
  )
}
