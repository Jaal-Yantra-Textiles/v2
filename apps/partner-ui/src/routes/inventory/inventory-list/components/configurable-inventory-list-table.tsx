import { useTranslation } from "react-i18next"

import { ConfigurableDataTable } from "../../../../components/table/configurable-data-table"
import { useInventoryTableAdapter } from "./inventory-table-adapter"
import { InventoryKindToggle } from "./inventory-kind-toggle"

export const ConfigurableInventoryListTable = () => {
  const { t } = useTranslation()
  const adapter = useInventoryTableAdapter()

  return (
    <>
    <InventoryKindToggle />
    <ConfigurableDataTable
      adapter={adapter}
      heading={t("inventory.domain")}
      subHeading={t("inventory.subtitle")}
      actions={[{ label: t("actions.create"), to: "create" }]}
    />
    </>
  )
}
