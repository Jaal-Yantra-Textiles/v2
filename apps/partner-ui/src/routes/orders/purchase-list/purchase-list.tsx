import { Button, Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { ListSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useExtension } from "../../../providers/extension-provider"
import {
  Purchase,
  usePartnerPurchases,
  usePurchaseSuppliers,
} from "../../../hooks/api/partner-purchases"
import { formatMoney, purchaseStatusBadge } from "../common/purchase-format"

/**
 * Orders → Purchases (#2732).
 *
 * Materials this partner buys from other partners. Only partners on the
 * producer plan can create one; everyone else sees what the plan unlocks.
 *
 * `hasOutlet`: the new-purchase form mounts as a child route in a focus modal.
 */
export const PurchaseList = () => {
  const { getWidgets } = useExtension()
  const { producer, has_warehouse, isPending: eligibilityPending } = usePurchaseSuppliers()
  const { purchases, isPending, isError, error } = usePartnerPurchases({ limit: 50 })

  if (isError) throw error

  return (
    <SingleColumnPage
      widgets={{
        before: getWidgets("purchase.list.before" as any),
        after: getWidgets("purchase.list.after" as any),
      }}
      hasOutlet
    >
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <Heading>Buy handwoven material</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Order handwoven fabric and materials from weavers on JYT for your project. You pay through JYT, and we check the quality before the weaver is paid.
            </Text>
          </div>
          {producer && has_warehouse && (
            <Button size="small" variant="secondary" asChild>
              <Link to="create">Buy material</Link>
            </Button>
          )}
        </div>

        {!eligibilityPending && !producer ? (
          <div className="px-6 py-4">
            <Text size="small" weight="plus">Buy materials from other partners</Text>
            <Text size="small" className="text-ui-fg-subtle">
              Order fabric and materials from weavers and suppliers on JYT, have them checked by us, and turn them into
              your own products. This is part of the Growth plan (₹2,000/month).
            </Text>
            <Button size="small" variant="secondary" className="mt-3" asChild>
              <Link to="/settings/plan?for=producer">See the Growth plan</Link>
            </Button>
          </div>
        ) : !eligibilityPending && !has_warehouse ? (
          // The form itself lives in the "create" pop-up. Showing it here too put
          // the same form behind the pop-up, so closing it looked like nothing happened.
          <div className="px-6 py-4">
            <Text size="small" weight="plus">Add your delivery address</Text>
            <Text size="small" className="text-ui-fg-subtle">
              Other partners need to know where to send what you buy. Fabric from JYT for a design does not need it.
            </Text>
            <Button size="small" variant="secondary" className="mt-3" asChild>
              <Link to="create">Add address or take JYT fabric</Link>
            </Button>
          </div>
        ) : null}

        {isPending ? (
          <ListSkeleton rows={4} amount />
        ) : !purchases.length ? (
          producer ? (
            <div className="px-6 py-4">
              <Text size="small" className="text-ui-fg-subtle">No purchases yet.</Text>
            </div>
          ) : null
        ) : (
          purchases.map((p) => <PurchaseRow key={p.id} purchase={p} />)
        )}
      </Container>
    </SingleColumnPage>
  )
}

const PurchaseRow = ({ purchase: p }: { purchase: Purchase }) => {
  const materials = p.lines.map((l) => l.title ?? "Material").join(", ")
  return (
    <Link to={`/orders/purchases/${p.id}`} className="hover:bg-ui-bg-base-hover block px-6 py-4">
      <div className="flex items-start justify-between gap-x-4">
        <div className="flex flex-col gap-y-1">
          <div className="flex items-center gap-x-2">
            <Text size="small" weight="plus">{p.supplier?.name ?? "Supplier"}</Text>
            {purchaseStatusBadge(p)}
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {materials || "No materials"} · Ordered {p.order_date ? new Date(p.order_date).toLocaleDateString() : "—"}
          </Text>
        </div>
        <Text size="small" weight="plus">{formatMoney(p.buyer_total ?? p.total_price, p.currency_code)}</Text>
      </div>
    </Link>
  )
}
