import { useQueryClient } from "@tanstack/react-query"
import { Outlet, useLoaderData, useLocation, useParams } from "react-router-dom"

import { TwoColumnPageSkeleton } from "../../../components/common/skeleton"
import { TwoColumnPage } from "../../../components/layout/pages"
import { InventoryOrderLines } from "../../../components/work-orders/inventory-order-lines"
import { InventoryOrderChangeBanner } from "../../../components/work-orders/inventory-order-change-banner"
import { InventoryOrderDropBanner } from "../../../components/work-orders/inventory-order-drop-banner"
import { DesignOrderLines } from "../../../components/work-orders/design-order-lines"
import { CollatedDesignRuns } from "../../../components/work-orders/collated-design-runs"
import { DesignSectionsSkeleton } from "../../../components/work-orders/design-sections-skeleton"
import { InventorySectionsSkeleton } from "../../../components/work-orders/inventory-sections-skeleton"
import {
  InventoryFulfillmentsSection,
  InventoryPaymentsSection,
  InventoryShipmentsSection,
  InventoryUpcomingPickupCard,
} from "../../../components/work-orders/inventory-order-sections"
import { ProductionRunCard } from "../../../components/work-orders/production-run-card"
import { RunDetailsReveal } from "../../../components/work-orders/run-details-reveal"
import { deriveRunPhase, isPhaseAtLeast } from "../../../lib/run-phase"
import { isCollatedOrder } from "../../../lib/order-kind"
import { WorkOrderActivitySection } from "../../../components/work-orders/work-order-activity-section"
import { WorkOrderSummarySection } from "../../../components/work-orders/work-order-summary-section"
import { DesignInventoryBomSection } from "../../designs/design-detail/components/design-inventory-bom-section"
import { DesignMediaSection } from "../../designs/design-detail/components/design-media-section"
import { DesignSizeSetsSection } from "../../designs/design-detail/components/design-size-sets-section"
import { DesignCostSection } from "../../designs/design-detail/components/design-cost-section"
import { ordersQueryKeys, useOrder, useOrderPreview } from "../../../hooks/api/orders"
import { usePartnerConsumptionLogs } from "../../../hooks/api/partner-consumption-logs"
import { usePartnerDesign } from "../../../hooks/api/partner-designs"
import {
  usePartnerInventoryOrder,
  usePartnerInventoryOrderCharges,
} from "../../../hooks/api/partner-inventory-orders"
import { usePartnerProductionRun } from "../../../hooks/api/partner-production-runs"
import { usePlugins } from "../../../hooks/api/plugins"
import { useExtension } from "../../../providers/extension-provider"
import { ActiveOrderClaimSection } from "./components/active-order-claim-section"
import { ActiveOrderExchangeSection } from "./components/active-order-exchange-section"
import { ActiveOrderReturnSection } from "./components/active-order-return-section"
import { OrderActiveEditSection } from "./components/order-active-edit-section"
import { OrderActivitySection } from "./components/order-activity-section"
import { OrderBalanceSection } from "./components/order-balance-section"
import { OrderCustomerSection } from "./components/order-customer-section"
import { OrderFulfillmentSection } from "./components/order-fulfillment-section"
import { OrderGeneralSection } from "./components/order-general-section"
import { OrderMakerShippingSection } from "./components/order-maker-shipping-section"
import { OrderPaymentLinkAlert } from "./components/order-payment-link-alert"
import { OrderPaymentSection } from "./components/order-payment-section"
import { OrderSummarySection } from "./components/order-summary-section"
import { WorkOrderStatusSection } from "./components/work-order-status-section"
import { DEFAULT_FIELDS } from "./constants"
import { orderLoader } from "./loader"
import { useOrderKind } from "./use-order-kind"

export const OrderDetail = () => {
  const initialData = useLoaderData() as Awaited<ReturnType<typeof orderLoader>>

  const { id } = useParams()
  const location = useLocation()
  const queryClient = useQueryClient()
  const { getWidgets } = useExtension()
  const { plugins = [] } = usePlugins()

  const { order, isLoading, isError, error } = useOrder(
    id!,
    {
      fields: DEFAULT_FIELDS,
    },
    {
      initialData,
    }
  )

  // TODO: Retrieve endpoints don't have an order ability, so a JS sort until this is available
  if (order) {
    order.items = order.items.sort((itemA: any, itemB: any) => {
      if (itemA.created_at > itemB.created_at) {
        return 1
      }

      if (itemA.created_at < itemB.created_at) {
        return -1
      }

      return 0
    })
  }

  const { order: orderPreview, isLoading: isPreviewLoading } = useOrderPreview(
    id!
  )

  // #342 — a unified order can be a design/inventory work-order. Derive the
  // kind from the reverse execution links the detail route attaches, then fold
  // in the work-specific surfaces (run card / inventory lines + actions) and
  // hide the retail-only sections (edit/returns/exchanges/claims/payment/
  // fulfillment/customer) — work-orders are customer-less.
  const { kind, legacyId, isWorkOrder } = useOrderKind(order)

  // Design work-order: legacy_id is the production_run id → resolve the run,
  // then the design (for the Complete materials form, name, cost currency).
  const { production_run } = usePartnerProductionRun(legacyId ?? "", {
    enabled: kind === "design" && !!legacyId,
  })
  const designId = (production_run as any)?.design_id as string | undefined
  const { design, isError: isDesignError } = usePartnerDesign(designId ?? "", {
    enabled: !!designId,
  })

  // Resolving a design work-order's design takes two hops (order → run →
  // design), so the design sections used to be absent from the tree for a beat
  // and then pop in, shoving the page down. Skeleton that window instead. A
  // design that genuinely 404s for this partner (no design↔partner link) sets
  // isError and falls through — that must not skeleton forever.
  const isDesignResolving =
    kind === "design" &&
    !!legacyId &&
    !isCollatedOrder(order) &&
    !design &&
    !isDesignError
  const { logs: consumptionLogs = [], count: consumptionCount = 0 } =
    usePartnerConsumptionLogs(designId ?? "", undefined, { enabled: !!designId })

  // Inventory work-order: legacy_id is the inventory_order id.
  const { inventoryOrder, isError: isInventoryError } = usePartnerInventoryOrder(
    legacyId ?? "",
    {
      enabled: kind === "inventory" && !!legacyId,
    }
  )

  // #1737 follow-up — what was APPLIED on top of the goods (tax, packing), so
  // the partner sees the figure they will actually be paid against.
  const { charges: appliedCharges, payableCeiling } =
    usePartnerInventoryOrderCharges(legacyId ?? "", {
      enabled: kind === "inventory" && !!legacyId,
    })

  // Resolving an inventory work-order's inventory order takes one hop (order →
  // inventory_order), so the inventory sections used to be absent from the tree
  // for a beat and then pop in, shoving the page down — the same failure the
  // design case skeletons. An inventory order that genuinely 404s sets isError
  // and falls through — that must not skeleton forever.
  const isInventoryResolving =
    kind === "inventory" && !!legacyId && !inventoryOrder && !isInventoryError

  // The inventory order's own currency: its unified copy may carry another one,
  // and every figure below is the inventory order's.
  const inventoryCurrency = inventoryOrder?.currency_code ?? (order as any)?.currency_code

  const invalidateOrder = () =>
    queryClient.invalidateQueries({ queryKey: ordersQueryKeys.detail(id!) })

  if (isLoading || !order) {
    return (
      <TwoColumnPageSkeleton mainSections={4} sidebarSections={2} showJSON />
    )
  }

  if (isError) {
    throw error
  }

  // Design-details is a full sub-page (breadcrumb Orders › id › Design details):
  // render only the nested route, not the order detail beneath it. `.includes`
  // (not endsWith) so its own children — media / moodboard upload modals — also
  // render against the design-details page, not the order detail.
  if (location.pathname.includes("/design-details")) {
    return <Outlet />
  }

  // Retail order preview drives the active claim/exchange/return sections; work
  // orders don't use it, so don't block their render on the preview fetch.
  if (!isWorkOrder && isPreviewLoading) {
    return (
      <TwoColumnPageSkeleton mainSections={4} sidebarSections={2} showJSON />
    )
  }

  return (
    <TwoColumnPage
      widgets={{
        after: getWidgets("order.details.after"),
        before: getWidgets("order.details.before"),
        sideAfter: getWidgets("order.details.side.after"),
        sideBefore: getWidgets("order.details.side.before"),
      }}
      data={order}
      showJSON
      showMetadata
      hasOutlet
    >
      <TwoColumnPage.Main>
        {!isWorkOrder && (
          <>
            <OrderPaymentLinkAlert order={order} />
            <OrderActiveEditSection order={order} />
            <ActiveOrderClaimSection orderPreview={orderPreview!} />
            <ActiveOrderExchangeSection orderPreview={orderPreview!} />
            <ActiveOrderReturnSection orderPreview={orderPreview!} />
            <OrderGeneralSection order={order} />
            {/* #3062: only shows for an order a JYT maker ships (dedicated server). */}
            <OrderMakerShippingSection orderId={order.id} />
            <OrderSummarySection order={order} plugins={plugins} />
            <OrderPaymentSection order={order} plugins={plugins} />
            <OrderFulfillmentSection order={order} />
          </>
        )}
        {isWorkOrder && (
          <>
            <WorkOrderStatusSection
              order={order}
              kind={kind}
              designId={designId}
              productionRun={production_run}
              inventoryOrder={inventoryOrder}
              design={design}
            />
            {/* #826 S3b — a COLLATED design work-order shows one line per design
                (the "one order, many designs" view). Legacy per-run design
                orders (one design each) keep the single-design detail below. */}
            {kind === "design" &&
              isCollatedOrder(order) && (
                <>
                  <DesignOrderLines
                    lines={((order as any).items ?? []) as Array<Record<string, any>>}
                    currencyCode={(order as any).currency_code}
                    totalPrice={(order as any).total}
                  />
                  {/* #826 — per-design production lifecycle (accept → start →
                      finish → complete) for EVERY design of the collated order,
                      driven from this one screen. */}
                  <CollatedDesignRuns
                    lines={((order as any).items ?? []) as Array<Record<string, any>>}
                    onActionSuccess={invalidateOrder}
                  />
                </>
              )}
            {isDesignResolving && <DesignSectionsSkeleton />}
            {/* #2018 — THE ACTION FIRST. This card carries `RunNextAction`, so
                it leads the page; the job's detail follows it. Previously the
                partner scrolled past eight sections to reach the one thing they
                had to do. */}
            {kind === "design" &&
              !isCollatedOrder(order) &&
              production_run &&
              design && (
                <ProductionRunCard
                  run={production_run}
                  design={design}
                  consumptionLogs={consumptionLogs}
                  consumptionCount={consumptionCount}
                  onActionSuccess={invalidateOrder}
                  showTimeline={false}
                  taskLinkBase="tasks"
                />
              )}
            {/* #2018 — revealed as earned. At "offered" the partner has not
                taken the job yet: the spec, sizes, BOM and costing are noise
                against the only decision in front of them, so they collapse
                behind a Details affordance. Hidden, never deleted — a partner
                deciding whether to accept may well want to look first. */}
            {kind === "design" &&
              !isCollatedOrder(order) &&
              design && (
                <RunDetailsReveal
                  /**
                   * ⚠️ `!production_run` reveals. The run resolves a hop after
                   * the design, and `deriveRunPhase(undefined)` is "offered" —
                   * so gating on it alone would collapse the sections of an
                   * already-accepted job for a beat and then pop them open.
                   * Not knowing yet is not the same as knowing it is offered.
                   */
                  revealed={
                    !production_run ||
                    isPhaseAtLeast(deriveRunPhase(production_run), "accepted")
                  }
                >
                  <WorkOrderSummarySection
                    kind="design"
                    design={design}
                    designId={designId}
                    runId={(production_run as any)?.id}
                  />
                  {/* The design's pictures, in the order — the partner sees
                      what they're making without leaving Orders. Links point at
                      the design's media routes nested under this order. */}
                  <DesignMediaSection
                    design={design}
                    linkBase={`design-details/${design.id}`}
                  />
                  {/* Sizes (size_sets or legacy custom_sizes) + BOM inventory
                      with thumbnails — parity with the collated design view (#1, #3). */}
                  <DesignSizeSetsSection design={design} />
                  <DesignInventoryBomSection design={design} />
                  {/* Cost estimate only for partner-owned designs (#5). */}
                  {!!design?.is_owner && (
                    <DesignCostSection design={design} />
                  )}
                </RunDetailsReveal>
              )}
            {isInventoryResolving && <InventorySectionsSkeleton />}
            {kind === "inventory" && inventoryOrder && (
              <>
                <InventoryOrderChangeBanner
                  inventoryOrder={inventoryOrder}
                  currencyCode={inventoryCurrency}
                />
                <InventoryOrderDropBanner inventoryOrder={inventoryOrder as any} />
                <WorkOrderSummarySection kind="inventory" inventoryOrder={inventoryOrder} />
                <InventoryOrderLines
                  orderLines={(inventoryOrder.order_lines ?? []) as Array<Record<string, any>>}
                  currencyCode={inventoryCurrency}
                  totalPrice={(inventoryOrder as any).total_price}
                  charges={appliedCharges}
                  payableCeiling={payableCeiling}
                />
                <InventoryPaymentsSection
                  payments={((inventoryOrder as any).payments ?? []) as Array<Record<string, any>>}
                  currencyCode={inventoryCurrency}
                />
                <InventoryFulfillmentsSection
                  orderLines={(inventoryOrder.order_lines ?? []) as Array<Record<string, any>>}
                />
                <InventoryUpcomingPickupCard
                  shipments={((inventoryOrder as any).shipments ?? []) as Array<Record<string, any>>}
                />
                <InventoryShipmentsSection
                  shipments={((inventoryOrder as any).shipments ?? []) as Array<Record<string, any>>}
                  orderId={(inventoryOrder as any).id}
                />
              </>
            )}
          </>
        )}
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar>
        {!isWorkOrder && <OrderCustomerSection order={order} />}
        {!isWorkOrder && <OrderBalanceSection orderId={order.id} />}
        {kind === "design" ? (
          <WorkOrderActivitySection order={order} productionRun={production_run} />
        ) : (
          <OrderActivitySection order={order} />
        )}
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
  )
}
