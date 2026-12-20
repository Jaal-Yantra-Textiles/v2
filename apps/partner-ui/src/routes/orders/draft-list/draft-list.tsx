import { Button, Container, Heading, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

import { RequiresStore } from "../../../components/common/requires-store/requires-store"
import { SingleColumnPage } from "../../../components/layout/pages"
import { draftBuyerName, usePartnerDraftOrders } from "../../../hooks/api/partner-draft-orders"
import { getStylizedAmount } from "../../../lib/money-amount-helpers"

/**
 * Orders → All → Drafts (#2943, founder note #15): orders for the partner's
 * own customers, built here the way the mobile app builds them. A draft turns
 * into a real order on its own page; payment is then taken on that order.
 *
 * `hasOutlet` because `create` mounts as a child route in a focus modal.
 */
export const DraftList = () => {
  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet>
      <RequiresStore>
        <DraftTable />
      </RequiresStore>
    </SingleColumnPage>
  )
}

const DraftTable = () => {
  const { draft_orders, isPending, isError } = usePartnerDraftOrders({ limit: 50 })

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading>Draft orders</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Orders for your own customers, before they become real orders.
          </Text>
        </div>
        <Link to="/orders/drafts/create">
          <Button size="small" variant="secondary">
            New draft order
          </Button>
        </Link>
      </div>
      {isPending ? (
        <Text size="small" className="text-ui-fg-subtle px-6 py-4">
          Loading…
        </Text>
      ) : isError ? (
        <Text size="small" className="text-ui-fg-error px-6 py-4">
          Couldn't load your draft orders.
        </Text>
      ) : draft_orders.length === 0 ? (
        <Text size="small" className="text-ui-fg-subtle px-6 py-6">
          No drafts yet. Start one with “New draft order”.
        </Text>
      ) : (
        <div>
          {draft_orders.map((d) => (
            <Link
              key={d.id}
              to={`/orders/drafts/${d.id}`}
              className="hover:bg-ui-bg-base-hover flex items-center justify-between gap-x-4 px-6 py-3"
            >
              <div className="min-w-0">
                <Text size="small" weight="plus" className="truncate">
                  {draftBuyerName(d)}
                </Text>
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Draft #{d.display_id ?? d.id.slice(-6)}
                  {d.created_at ? ` · ${new Date(d.created_at).toLocaleDateString()}` : ""}
                </Text>
              </div>
              <Text size="small" className="shrink-0">
                {d.total != null ? getStylizedAmount(Number(d.total), d.currency_code) : "—"}
              </Text>
            </Link>
          ))}
        </div>
      )}
    </Container>
  )
}
