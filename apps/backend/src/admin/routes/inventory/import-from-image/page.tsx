import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Photo } from "@medusajs/icons"
import { ImportInventoryFromImage } from "../../../components/ai/import-inventory-from-image"
import { RouteFocusModal } from "../../../components/modal/route-focus-modal"

const ImportInventoryFromImageModal = () => {
  return (
    <RouteFocusModal>
      <ImportInventoryFromImage />
    </RouteFocusModal>
  )
}

export default ImportInventoryFromImageModal

// Lives under Inventory in the sidebar, next to "Import Inventory" (#770). It
// used to be reachable only from a button on the Inventory Orders list.
export const config = defineRouteConfig({
  label: "Import From Image",
  nested: "/inventory",
  icon: Photo,
})
