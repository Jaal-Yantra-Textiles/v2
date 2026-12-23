import { createDataTableColumnHelper } from "@medusajs/ui"
import { useMemo } from "react"
import type { AdminPartner } from "../api/partners-admin"
import { describeLastSeen } from "../../lib/partner-last-seen"

const columnHelper = createDataTableColumnHelper<AdminPartner>()

export const usePartnerTableColumns = () => {
  return useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Name",
        cell: ({ getValue }) => String(getValue() ?? "-"),
        enableSorting: true,
        sortLabel: "Name",
        sortAscLabel: "A → Z",
        sortDescLabel: "Z → A",
      }),
      columnHelper.accessor("handle", {
        header: "Handle",
        cell: ({ getValue }) => String(getValue() ?? "-"),
        enableSorting: true,
        sortLabel: "Handle",
        sortAscLabel: "A → Z",
        sortDescLabel: "Z → A",
      }),
      columnHelper.accessor("status", {
        header: "Status",
        cell: ({ getValue }) => String(getValue() ?? "-"),
      }),
      columnHelper.accessor("is_verified", {
        header: "Verified",
        cell: ({ getValue }) => (getValue() ? "Yes" : "No"),
      }),
      // Not sortable: it is worked out from the partner's logins.
      columnHelper.accessor("last_seen_at", {
        header: "Last seen",
        cell: ({ row }) =>
          describeLastSeen(row.original.last_seen_at, row.original.last_seen_client),
      }),
    ],
    [],
  )
}
