import { Heading } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"
import { FormSkeleton } from "../../../../../components/common/skeleton"
import { RouteDrawer } from "../../../../../components/modals"
import { useInventoryItem } from "../../../../../hooks/api/inventory"
import { useReservationItem } from "../../../../../hooks/api/reservations"
import { useStockLocations } from "../../../../../hooks/api/stock-locations"
import { EditReservationForm } from "./components/edit-reservation-form"

export const ReservationEdit = () => {
  const { id } = useParams()
  const { t } = useTranslation()

  const { reservation, isPending, isError, error } = useReservationItem(id!)
  const { inventory_item: inventoryItem, isError: isItemError, error: itemError } = useInventoryItem(
    reservation?.inventory_item_id!,
    undefined,
    {
      enabled: !!reservation,
    }
  )

  const { stock_locations, isError: isLocationsError, error: locationsError } = useStockLocations(
    {
      id: inventoryItem?.location_levels?.map((l) => l.location_id),
    },
    {
      enabled: !!inventoryItem?.location_levels,
    }
  )

  const ready = !isPending && reservation && inventoryItem && stock_locations
  if (isError) {
    throw error
  }

  if (isItemError) {
    throw itemError
  }

  if (isLocationsError) {
    throw locationsError
  }

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <Heading>{t("inventory.reservation.editItemDetails")}</Heading>
      </RouteDrawer.Header>
      {!ready && <FormSkeleton />}
      {ready && (
        <EditReservationForm
          locations={stock_locations}
          reservation={reservation}
          item={inventoryItem}
        />
      )}
    </RouteDrawer>
  )
}
