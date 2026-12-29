import { RequiresStore } from "../../../components/common/requires-store/requires-store"
import { FocusModalSkeleton } from "../../../components/common/skeleton"
import { RouteFocusModal } from "../../../components/modals"
import { useStockLocations } from "../../../hooks/api"
import { InventoryCreateForm } from "./components/inventory-create-form"

export function InventoryCreate() {
  const { isPending, stock_locations, isError, error } = useStockLocations({
    limit: 9999,
    fields: "id,name",
  })
  const ready = !isPending && !!stock_locations

  if (isError) {
    throw error
  }

  return (
    <RouteFocusModal>
      <RequiresStore loading={<FocusModalSkeleton />}>
        {isPending && <FocusModalSkeleton />}
        {ready && <InventoryCreateForm locations={stock_locations} />}
      </RequiresStore>
    </RouteFocusModal>
  )
}
