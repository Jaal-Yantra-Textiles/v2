import { Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { PurchaseDropSection } from "../../../../components/purchase-drop/purchase-drop-section"
import { usePartnerPurchases } from "../../../../hooks/api/partner-purchases"

/**
 * Fabric bought for this design whose drop place is not chosen yet: the
 * supplier is holding it. Shown only while there is something to choose.
 */
export const DesignDropSection = ({ design }: { design: { id: string; name?: string | null } }) => {
  const { purchases } = usePartnerPurchases({ limit: 100 })
  const waiting = purchases.filter((p) => p.drop?.undecided && p.drop.design_id === design.id)
  if (!waiting.length) return null

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Fabric waiting for a place</Heading>
      </div>
      {waiting.map((p) => (
        <div key={p.id}>
          <div className="px-6 pt-4">
            <Link to={`/orders/purchases/${p.id}`} className="txt-small text-ui-fg-interactive">
              {p.supplier?.name ?? "Purchase"}: {p.lines.map((l) => l.title).filter(Boolean).join(", ") || "fabric"}
            </Link>
            {!p.sent_to_supplier ? (
              <Text size="xsmall" className="text-ui-fg-muted">Not paid yet. You can choose now or after paying.</Text>
            ) : null}
          </div>
          <PurchaseDropSection purchase={p} designName={design.name} />
        </div>
      ))}
    </Container>
  )
}
