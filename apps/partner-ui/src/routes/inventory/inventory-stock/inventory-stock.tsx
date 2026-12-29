import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"
import { RequiresStore } from "../../../components/common/requires-store/requires-store"
import { FocusModalSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal } from "../../../components/modals"
import { useInventoryItems, useStockLocations } from "../../../hooks/api"
import { INVENTORY_ITEM_IDS_KEY } from "../common/constants"
import { InventoryStockForm } from "./components/inventory-stock-form"

export const InventoryStock = () => {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const inventoryItemIds =
    searchParams.get(INVENTORY_ITEM_IDS_KEY)?.split(",") || undefined

  // #2935 — the stock editor works on whatever was selected, products included.
  const { inventory_items, isPending, isError, error } = useInventoryItems({
    id: inventoryItemIds,
    include_products: true,
  } as any)

  const {
    stock_locations,
    isPending: isPendingStockLocations,
    isError: isErrorStockLocations,
    error: errorStockLocations,
  } = useStockLocations({
    limit: 9999,
    fields: "id,name",
  })

  const ready =
    !isPending &&
    !!inventory_items &&
    !isPendingStockLocations &&
    !!stock_locations

  if (isError) {
    throw error
  }

  if (isErrorStockLocations) {
    throw errorStockLocations
  }

  return (
    <RouteFocusModal>
      <RouteFocusModal.Title asChild>
        <span className="sr-only">{t("inventory.stock.title")}</span>
      </RouteFocusModal.Title>
      <RouteFocusModal.Description asChild>
        <span className="sr-only">{t("inventory.stock.description")}</span>
      </RouteFocusModal.Description>
      <RequiresStore loading={<FocusModalSkeleton body="table" />}>
        {(isPending || isPendingStockLocations) && <FocusModalSkeleton body="table" />}
        {ready && (
          <InventoryStockForm
            items={inventory_items}
            locations={stock_locations}
          />
        )}
      </RequiresStore>
    </RouteFocusModal>
  )
}
