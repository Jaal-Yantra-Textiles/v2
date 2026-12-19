import { PencilSquare } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { useTranslation } from "react-i18next"

import {
  Action,
  ActionMenu,
} from "../../../../../components/common/action-menu"

export const CustomerActions = ({
  customer,
}: {
  customer: HttpTypes.AdminCustomer
}) => {
  const { t } = useTranslation()

  const actions: Action[] = []

  // Upstream gates this on RBAC (`usePermissions`); the partner portal has
  // no RBAC, so the edit action is always offered.
  actions.push({
    icon: <PencilSquare />,
    label: t("actions.edit"),
    to: `/customers/${customer.id}/edit`,
  })

  if (!actions.length) {
    return null
  }

  return (
    <ActionMenu
      groups={[
        {
          actions,
        },
      ]}
    />
  )
}
