import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useLocation } from "react-router-dom"

import { OrderListTable } from "./components/order-list-table"

import { LayoutComposer } from "../../../components/layout-composer"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ConfigurableOrderListTable } from "./components/order-list-table/configurable-order-list-table"
import { IncomingJytMaterials } from "./components/incoming-jyt-materials/incoming-jyt-materials"
import { deriveOrderKind } from "./components/order-list-table/order-kind"

export const OrderList = () => {
  const isViewConfigEnabled = useFeatureFlag("view_configurations")
  const { pathname } = useLocation()
  const kind = deriveOrderKind(pathname)

  return (
    <LayoutComposer
      widgetsZonePrefix="order.list"
      preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
      // #2948 — Incoming deliveries open their receipt over the list.
      hasOutlet
      sections={{
        main: (
          <>
            {/* #2990 — JYT fabric for a design this maker is making: counted in here. */}
            {kind === "incoming" ? (
              <LayoutComposer.Entry id="IncomingJytMaterials">
                <IncomingJytMaterials />
              </LayoutComposer.Entry>
            ) : null}
            <LayoutComposer.Entry id="OrderListTable">
              {isViewConfigEnabled ? (
                <ConfigurableOrderListTable />
              ) : (
                <OrderListTable />
              )}
            </LayoutComposer.Entry>
          </>
        ),
      }}
    />
  )
}
