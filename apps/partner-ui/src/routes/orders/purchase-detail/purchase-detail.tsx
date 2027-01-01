import { Badge, Container, Heading, Text } from "@medusajs/ui"
import { Link, useParams } from "react-router-dom"

import { ListSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import { Purchase, usePartnerPurchase } from "../../../hooks/api/partner-purchases"
import { feeLine, formatMoney, formatQty, purchaseStatusBadge } from "../common/purchase-format"
import { PurchaseDropSection } from "../../../components/purchase-drop/purchase-drop-section"
import { PurchasePayPanel } from "./components/purchase-pay-panel"

/**
 * One purchase (#2732): what was ordered, at what price, and how much has
 * arrived, and paying for it through JYT (#2732 S1b).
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
        {isPending ? (
          <ListSkeleton rows={4} amount />
        ) : !purchase ? (
          <div className="px-6 py-4">
            <Text size="small" className="text-ui-fg-subtle">This purchase could not be found.</Text>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-x-4 px-6 py-4">
              <div className="flex min-w-0 flex-col gap-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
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
              <div className="flex shrink-0 flex-col items-end">
                <Text size="large" weight="plus">{formatMoney(purchase.buyer_total ?? purchase.total_price, purchase.currency_code)}</Text>
                {purchase.jyt_fee ? (
                  <Text size="xsmall" className="text-ui-fg-muted">
                    {feeLine(purchase.total_price, purchase.jyt_fee, purchase.currency_code)}
                  </Text>
                ) : null}
              </div>
            </div>

            <PurchasePayPanel purchase={purchase} />

            <PurchaseDropSection purchase={purchase} />

            <QualityCheckPanel purchase={purchase} />

            <div className="px-6 py-4">
              <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-4 gap-y-1 sm:grid-cols-[1fr_auto_auto_auto_auto] sm:gap-x-6">
                <Text size="xsmall" className="text-ui-fg-muted">Material</Text>
                <Text size="xsmall" className="text-ui-fg-muted text-right">Ordered</Text>
                <Text size="xsmall" className="text-ui-fg-muted hidden text-right sm:block">Price</Text>
                <Text size="xsmall" className="text-ui-fg-muted text-right">Amount</Text>
                <Text size="xsmall" className="text-ui-fg-muted text-right">Received</Text>
                {purchase.lines.map((l) => (
                  <div key={l.id} className="contents">
                    <div className="min-w-0">
                      <Text size="small" className="break-words">{l.title ?? l.id}</Text>
                      {/* No room for its own column on a phone. */}
                      <Text size="small" className="text-ui-fg-subtle sm:hidden">
                        {formatMoney(l.price, purchase.currency_code)} each
                      </Text>
                    </div>
                    <Text size="small" className="text-right">
                      {formatQty(l.quantity)} {l.unit_of_measure ?? ""}
                    </Text>
                    <Text size="small" className="hidden text-right sm:block">{formatMoney(l.price, purchase.currency_code)}</Text>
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

/**
 * #2732 S1c — JYT's quality check on the goods. Shown once the goods are in:
 * "we're checking" until a decision, then the result, our note and photos.
 * S1c-b: links a failed purchase to its replacement, and back.
 */
const QualityCheckPanel = ({ purchase }: { purchase: Purchase }) => {
  const received = purchase.lines.some((l) => l.received > 0)
  const qc = purchase.quality_check
  if (!qc && !received) {
    return purchase.replaces_order_id ? <ReplacesNote id={purchase.replaces_order_id} /> : null
  }

  const label = !qc
    ? { text: "Checking quality", color: "grey" as const }
    : qc.result === "passed"
      ? { text: "Quality passed", color: "green" as const }
      : qc.outcome === "partial_credit"
        ? { text: "Passed with a credit", color: "orange" as const }
        : { text: "Failed — going back to the weaver", color: "red" as const }

  return (
    <div className="flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center gap-x-2">
        <Text size="small" weight="plus">Quality check</Text>
        <Badge color={label.color} size="2xsmall">{label.text}</Badge>
      </div>
      <Text size="small" className="text-ui-fg-subtle">
        {!qc
          ? "Your materials have arrived. JYT is checking them before the weaver is paid."
          : qc.result === "passed"
            ? "JYT checked your materials and they passed. The weaver will now be paid."
            : qc.outcome === "partial_credit"
              ? `Some of it was not right. The weaver is paid ${formatMoney(
                  qc.credit_amount ?? 0,
                  purchase.currency_code
                )} less, and that amount comes off your bill. If you have already paid it, JYT sends it back to you.`
              : purchase.replaced_by
                ? "The materials did not pass. They go back to the weaver, and JYT has ordered them from another supplier with the money you already paid."
                : "The materials did not pass. They go back to the weaver. JYT is finding you another supplier with the same money; after two tries that fail, the money comes back to you."}
      </Text>
      {purchase.replaced_by && (
        <Link to={`/orders/purchases/${purchase.replaced_by.id}`} className="txt-small text-ui-fg-interactive">
          See the replacement order
        </Link>
      )}
      {purchase.replaces_order_id && (
        <Link to={`/orders/purchases/${purchase.replaces_order_id}`} className="txt-small text-ui-fg-interactive">
          This replaces an earlier order — see it
        </Link>
      )}
      {qc?.notes && <Text size="small">{qc.notes}</Text>}
      {!!qc?.photos?.length && (
        <div className="flex flex-wrap gap-2">
          {qc.photos.map((src) => (
            <a key={src} href={src} target="_blank" rel="noreferrer">
              <img src={src} alt="Quality check photo" className="h-20 w-20 rounded-md border object-cover" />
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

const ReplacesNote = ({ id }: { id: string }) => (
  <div className="px-6 py-4">
    <Text size="small" className="text-ui-fg-subtle">
      This order replaces one that failed JYT's quality check. It is paid from the same bill — nothing more to pay.{" "}
      <Link to={`/orders/purchases/${id}`} className="text-ui-fg-interactive">
        See the earlier order
      </Link>
    </Text>
  </div>
)
